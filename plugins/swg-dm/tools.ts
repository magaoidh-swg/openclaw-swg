import type { OpenClawToolDefinition } from "openclaw/plugin-sdk/plugin-entry";
import type { DockerClient } from "./docker.js";
import { createServer, KEEP_BACKUPS, type Clock, type SwgServer, type SwgSettings } from "./server.js";

type PluginCfg = {
  serverContainer?: unknown;
  databaseContainer?: unknown;
  socketPath?: unknown;
  requestTimeoutMs?: unknown;
  luaWaitMs?: unknown;
  pollIntervalMs?: unknown;
  scriptsDir?: unknown;
};

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export const DEFAULT_SCRIPTS_DIR = "/root/.openclaw/workspace-swgemu/scripts";

export function resolveSettings(raw: unknown): SwgSettings {
  const cfg = (raw ?? {}) as PluginCfg;
  return {
    serverContainer: str(cfg.serverContainer, "swgprecu"),
    databaseContainer: str(cfg.databaseContainer, "swgprecu-db"),
    socketPath: str(cfg.socketPath, "/var/run/docker.sock"),
    requestTimeoutMs: num(cfg.requestTimeoutMs, 120_000),
    luaWaitMs: num(cfg.luaWaitMs, 15_000),
    pollIntervalMs: num(cfg.pollIntervalMs, 500),
    scriptsDir: str(cfg.scriptsDir, DEFAULT_SCRIPTS_DIR),
  };
}

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const NO_PARAMS = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

const LUA_DESCRIPTION = [
  "Call one named Lua function on the SWGEmu server console and return the matching log lines. Same mechanism as `swg.mjs lua`.",
  "The console line is `runLuaFunction <target>:<arg>:<arg>...`. `name` becomes `SwgAgent:<name>` unless it already contains a colon (`Module:function` runs a function outside SwgAgent).",
  "Limits:",
  "- arguments are strings; an argument containing ':' is rejected because the console uses ':' as the separator",
  "- the command is one line; newlines are rejected",
  "- waits up to luaWaitMs (default 15 seconds), polling container logs every pollIntervalMs (default 500ms), and stops early when a line matches `runLuaFunction ... result=`, `Failed to runLuaFunction`, `Exception in runLuaFunction`, or `Usage: runLuaFunction`",
  "- returns lines matching [SwgAgent], runLuaFunction, Lua, lua, ERROR, or error; if none match, returns every log line since the call; if nothing arrived, says so",
  "- lines containing Failed to runLuaFunction, Exception in runLuaFunction, or [SwgAgent] ERROR mean the call failed (the CLI would exit 1)",
  "Does not install scripts, run SQL, save, back up, or start/stop/restart the server; those are separate swg_* tools.",
].join("\n");

const CONSOLE_DESCRIPTION = [
  "Send one raw line to the SWGEmu server console and return every log line it printed within 5 seconds. Same as `swg.mjs console`. Try command `help` for the list.",
  "`command` is the line (it may contain spaces). Optional `args` are appended with spaces; an argument containing whitespace is rejected, because the console splits on spaces.",
  "Limits: one line, newlines are rejected. `shutdown` is refused: stop the server with swg_restart, which checks nobody is online and a backup is fresh. For Lua use swg_lua.",
].join("\n");

const SCRIPT_DESCRIPTION = [
  "Manage your own Lua modules on the server (custom_scripts/agent). Same as `swg.mjs script`.",
  "- list: the .lua files installed on the server",
  "- cat <name.lua>: print one installed file",
  "- put <name.lua>: install scripts/<name.lua> from your workspace (always from there, so git and the server agree): `luac5.3 -p` syntax check inside the server first (a syntax error installs nothing), then regenerate init.lua and `reloadscreenplays`. No restart",
  "- sync: make the server match scripts/: install every module, remove any not in scripts/, regenerate init.lua, reload. Use after a rebuild or a restore",
  "- rm <name.lua>: remove one from the server and reload. Also delete scripts/<name.lua>, or the next sync reinstalls it",
  "Names: letters, digits, _ and -, ending .lua. init.lua is generated and cannot be put or removed.",
].join("\n");

const BACKUP_DESCRIPTION = [
  "Back up the world: console `save` (waits for it), then tar the Berkeley DB object databases into /backups/<time>-<label>/world.tgz, then dump MariaDB swgemu into swgemu.sql in the same folder. Keeps the newest " +
    `${KEEP_BACKUPS}. Take one before anything destructive or wide, and before swg_restart.`,
  "Works with the server running: the Berkeley DB region files (__db.*) are left out, and tar's 'file changed as we read it' (exit 1) is a warning as long as the archive reads back. The database dump is always taken. Each part is reported separately; a FAILED part makes the backup incomplete, and an incomplete backup does not prune older ones or satisfy swg_restart.",
  "Can take several minutes.",
].join("\n");

const RESTART_DESCRIPTION = [
  "Stop, start, or restart the SWGEmu game server container. Same as `swg.mjs stop|start|restart`. Stop is graceful: the entrypoint turns it into the console `shutdown 0`, which saves the world (up to 300 s).",
  "start and restart wait up to 10 minutes for the READY line.",
  "Stopping or restarting a RUNNING server is refused unless nobody is online (log/who.json) AND swg_backup completed less than 15 minutes ago in this gateway session. Restarts kick everyone; run swg_online first and say who is on.",
  "start, and any action on a server that is not running, has no guard.",
].join("\n");

type Run = (server: SwgServer, params: Record<string, unknown>, signal?: AbortSignal) => Promise<string>;

function tool(
  server: SwgServer,
  def: Omit<OpenClawToolDefinition, "execute" | "catalogMode">,
  runIt: Run,
): OpenClawToolDefinition {
  return {
    ...def,
    catalogMode: "direct-only",
    async execute(_id, params, signal) {
      try {
        return textResult(await runIt(server, params, signal));
      } catch (e) {
        return textResult(`error: ${message(e)}`);
      }
    },
  };
}

export function createTools(
  settings: SwgSettings,
  docker: DockerClient,
  clock?: Clock,
): OpenClawToolDefinition[] {
  const server = createServer(settings, docker, clock);

  return [
    tool(
      server,
      {
        name: "swg_status",
        label: "Server status",
        description:
          "Read-only. Report the SWGEmu game server and database containers: status, image, restart count, whether the console has printed READY, and how many players are online. Same report as `swg.mjs status`. Does not start, stop, or change the server.",
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.status(signal),
    ),
    tool(
      server,
      {
        name: "swg_online",
        label: "Who is online",
        description:
          "Read-only. List who is online on the SWGEmu server, one player per line: first name, account id, admin level, zone, x/y, ip, session seconds. Same report as `swg.mjs online`. An empty server returns \"nobody online\". Fails if log/who.json is not readable yet (the server writes it about every 15 seconds once it is up).",
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.online(signal),
    ),
    tool(
      server,
      {
        name: "swg_lua",
        label: "Run Lua function",
        description: LUA_DESCRIPTION,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["name"],
          properties: {
            name: {
              type: "string",
              description:
                "Function name. Prefixed with SwgAgent: unless it already contains a colon (Module:function).",
            },
            args: {
              type: "array",
              items: { type: "string" },
              description: "String arguments, in order. None may contain ':'. Omit when the function takes none.",
            },
          },
        },
      },
      (s, p, signal) => s.lua(p.name, p.args, signal),
    ),
    tool(
      server,
      {
        name: "swg_console",
        label: "Server console",
        description: CONSOLE_DESCRIPTION,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["command"],
          properties: {
            command: { type: "string", description: "The console line, e.g. `help` or `getplayerinfo Dele`." },
            args: {
              type: "array",
              items: { type: "string" },
              description: "Optional words appended with spaces. None may contain whitespace.",
            },
          },
        },
      },
      (s, p, signal) => s.console(p.command, p.args, signal),
    ),
    tool(
      server,
      {
        name: "swg_logs",
        label: "Server log",
        description:
          "Read-only. The game server's container log. Same as `swg.mjs logs`. Defaults: since 10m, last 200 lines. Returns \"(nothing)\" when no line matches.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            since: {
              type: "string",
              description: "How far back: a duration (10m, 1h30m, 45s) or an ISO time. Default 10m.",
            },
            tail: { type: "integer", minimum: 1, description: "Keep only the last N lines. Default 200." },
            grep: { type: "string", description: "Case-insensitive regular expression; keep only matching lines." },
          },
        },
      },
      (s, p, signal) => s.logs({ since: p.since, tail: p.tail, grep: p.grep }, signal),
    ),
    tool(
      server,
      {
        name: "swg_script",
        label: "Agent Lua scripts",
        description: SCRIPT_DESCRIPTION,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["action"],
          properties: {
            action: { type: "string", enum: ["list", "cat", "put", "sync", "rm"] },
            name: { type: "string", description: "<Name>.lua, for cat, put and rm." },
          },
        },
      },
      (s, p, signal) => s.script(p.action, p.name, signal),
    ),
    tool(
      server,
      {
        name: "swg_sql",
        label: "SQL query",
        description:
          "Run one SQL query against the MariaDB `swgemu` database as root (accounts, galaxy, characters) and return the table output. Same as `swg.mjs sql`. Runs inside the database container with its own root password; the plugin never sees it. Writes take effect immediately; account changes such as admin_level apply at next login.",
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["query"],
          properties: {
            query: { type: "string", description: "The query. A trailing ';' is added if missing." },
          },
        },
      },
      (s, p, signal) => s.sql(p.query, signal),
    ),
    tool(
      server,
      {
        name: "swg_save",
        label: "World save",
        description:
          "Console `save`: write the world to the object databases, and wait up to 120 s for the backup-finished line. Same as `swg.mjs save`. Returns the last ObjectManager lines, or says no completion line arrived.",
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.save(signal),
    ),
    tool(
      server,
      {
        name: "swg_backup",
        label: "World backup",
        description: BACKUP_DESCRIPTION,
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            label: {
              type: "string",
              description: "Short label for the folder name: letters, digits, _ and -, up to 40 (others are dropped).",
            },
          },
        },
      },
      (s, p, signal) => s.backup(p.label, signal),
    ),
    tool(
      server,
      {
        name: "swg_restart",
        label: "Stop, start, restart",
        description: RESTART_DESCRIPTION,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["action"],
          properties: {
            action: { type: "string", enum: ["stop", "start", "restart"] },
          },
        },
      },
      (s, p, signal) => s.restart(p.action, signal),
    ),
  ];
}
