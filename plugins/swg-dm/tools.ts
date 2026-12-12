import type { OpenClawToolDefinition } from "openclaw/plugin-sdk/plugin-entry";
import type { DockerClient } from "./docker.js";
import { createServer, FIND_DEFAULT_MAX, KEEP_BACKUPS, type Clock, type SwgServer, type SwgSettings } from "./server.js";

type PluginCfg = {
  serverContainer?: unknown;
  databaseContainer?: unknown;
  socketPath?: unknown;
  requestTimeoutMs?: unknown;
  luaWaitMs?: unknown;
  pollIntervalMs?: unknown;
  scriptsDir?: unknown;
  consoleCommand?: unknown;
  onlineFile?: unknown;
  agentScriptsDir?: unknown;
  backupsDir?: unknown;
  defaultLuaModule?: unknown;
  coreDir?: unknown;
  databaseName?: unknown;
  dbPasswordEnv?: unknown;
  luaCheck?: unknown;
  luaApiDir?: unknown;
};

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/** A string with no default: undefined when unset or blank. */
function opt(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A directory path with no trailing slash (but "/" stays "/"). */
function dir(value: unknown): string | undefined {
  const s = opt(value);
  return s === undefined ? undefined : s.replace(/\/+$/, "") || "/";
}

/** A command as a string (one executable) or an argv array; the console line is appended. */
function argv(value: unknown): string[] | undefined {
  if (typeof value === "string") return value.trim() ? [value.trim()] : undefined;
  if (Array.isArray(value) && value.length && value.every((v) => typeof v === "string" && v !== "")) {
    return [...(value as string[])];
  }
  return undefined;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Plugin config to settings. Keys that name a deployment (containers, paths,
 * the console command, the Lua module) have no default; the tools that need
 * one refuse until it is set. The defaults that remain are Core3 and upstream
 * image conventions.
 */
export function resolveSettings(raw: unknown): SwgSettings {
  const cfg = (raw ?? {}) as PluginCfg;
  const settings: SwgSettings = {
    socketPath: str(cfg.socketPath, "/var/run/docker.sock"),
    requestTimeoutMs: num(cfg.requestTimeoutMs, 120_000),
    luaWaitMs: num(cfg.luaWaitMs, 15_000),
    pollIntervalMs: num(cfg.pollIntervalMs, 500),
    coreDir: dir(cfg.coreDir) ?? "/core3/bin",
    databaseName: str(cfg.databaseName, "swgemu"),
    dbPasswordEnv: str(cfg.dbPasswordEnv, "MARIADB_ROOT_PASSWORD"),
    luaCheck: str(cfg.luaCheck, "luac5.3"),
  };
  const optional: Partial<SwgSettings> = {
    serverContainer: opt(cfg.serverContainer),
    databaseContainer: opt(cfg.databaseContainer),
    scriptsDir: dir(cfg.scriptsDir),
    consoleCommand: argv(cfg.consoleCommand),
    onlineFile: opt(cfg.onlineFile),
    agentScriptsDir: dir(cfg.agentScriptsDir),
    backupsDir: dir(cfg.backupsDir),
    luaApiDir: dir(cfg.luaApiDir),
    defaultLuaModule: opt(cfg.defaultLuaModule)?.replace(/:+$/, "") || undefined,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) (settings as unknown as Record<string, unknown>)[key] = value;
  }
  return settings;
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

function luaDescription(s: SwgSettings): string {
  const mod = s.defaultLuaModule;
  return [
    "Call one named Lua function on the SWGEmu server console and return the matching log lines.",
    mod
      ? `The console line is \`runLuaFunction <target>:<arg>:<arg>...\`. \`name\` becomes \`${mod}:<name>\` unless it already contains a colon (\`Module:function\` runs a function outside ${mod}).`
      : "The console line is `runLuaFunction <Module:function>:<arg>:<arg>...`. `name` must be `Module:function`.",
    "Limits:",
    "- arguments are strings; an argument containing ':' is rejected because the console uses ':' as the separator",
    "- the command is one line; newlines are rejected",
    `- waits up to ${Math.round(s.luaWaitMs / 1000)} seconds, polling container logs every ${s.pollIntervalMs}ms, and stops early when a line matches \`runLuaFunction ... result=\`, \`Failed to runLuaFunction\`, \`Exception in runLuaFunction\`, or \`Usage: runLuaFunction\``,
    `- returns lines matching ${mod ? `[${mod}], ` : ""}runLuaFunction, Lua, lua, ERROR, or error; if none match, returns every log line since the call; if nothing arrived, says so`,
    `- lines containing Failed to runLuaFunction, Exception in runLuaFunction${mod ? `, or [${mod}] ERROR` : ", or ERROR"} mean the call failed`,
    "Does not install scripts, run SQL, save, back up, or start/stop/restart the server; those are separate swg_* tools.",
  ].join("\n");
}

const CONSOLE_DESCRIPTION = [
  "Send one raw line to the SWGEmu server console and return every log line it printed within 5 seconds. Try command `help` for the list.",
  "`command` is the line (it may contain spaces). Optional `args` are appended with spaces; an argument containing whitespace is rejected, because the console splits on spaces.",
  "Limits: one line, newlines are rejected. `shutdown` is refused: stop the server with swg_restart, which checks nobody is online and a backup is fresh. For Lua use swg_lua.",
].join("\n");

function scriptDescription(s: SwgSettings): string {
  return [
    `Manage your own Lua modules on the server (${s.agentScriptsDir ?? "config agentScriptsDir"}).`,
    "- list: the .lua files installed on the server",
    "- cat <name.lua>: print one installed file",
    `- put <name.lua>: install scripts/<name.lua> from your workspace (always from there, so git and the server agree): pre-install check, then \`${s.luaCheck} -p\` syntax check inside the server (a syntax error installs nothing), then regenerate init.lua and \`reloadscreenplays\`. No restart`,
    "- sync: make the server match scripts/: install every module, remove any not in scripts/, regenerate init.lua, reload. Use after a rebuild or a restore. A module the check or luac refuses is skipped and reported; the others install",
    `Pre-install check: a call that destroys database rows (:destroyObjectFromDatabase, :destroyBuilding${s.luaApiDir ? ", and any global or method the Lua API reference marks destroys_database_rows" : ""}) is refused unless the script has the line \`-- swg-dm: allow-destructive\`; the refusal lists each call with its line.${s.luaApiDir ? " Warnings (the install still goes ahead) for a call to a name that is not a server global, Lua builtin or defined in the script, and for an argument count no signature accepts. Read them before you run the module." : ""}`,
    "- rm <name.lua>: remove one from the server and reload. Also delete scripts/<name.lua>, or the next sync reinstalls it",
    "Names: letters, digits, _ and -, ending .lua. init.lua is generated and cannot be put or removed.",
  ].join("\n");
}

function backupDescription(s: SwgSettings): string {
  return [
    `Back up the world: console \`save\` (waits for it), then tar the Berkeley DB object databases into ${s.backupsDir ?? "<backupsDir>"}/<time>-<label>/world.tgz, then dump MariaDB ${s.databaseName} into ${s.databaseName}.sql in the same folder. Keeps the newest ${KEEP_BACKUPS}. Take one before anything destructive or wide, and before swg_restart.`,
    "Works with the server running: the Berkeley DB region files (__db.*) are left out, and tar's 'file changed as we read it' (exit 1) is a warning as long as the archive reads back. The database dump is always taken. Each part is reported separately; a FAILED part makes the backup incomplete, and an incomplete backup does not prune older ones or satisfy swg_restart.",
    "Can take several minutes.",
  ].join("\n");
}

function restartDescription(s: SwgSettings): string {
  return [
    "Stop, start, or restart the SWGEmu game server container. Stop is graceful: Docker sends the stop signal and allows 300 s before killing; the server image's stop handling is expected to save the world.",
    "start and restart wait up to 10 minutes for the READY line.",
    `Stopping or restarting a RUNNING server is refused unless nobody is online (${s.onlineFile ?? "config onlineFile"}) AND swg_backup completed less than 15 minutes ago in this gateway session. Restarts kick everyone; run swg_online first and say who is on.`,
    "start, and any action on a server that is not running, has no guard.",
  ].join("\n");
}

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
          "Read-only. Report the SWGEmu game server and database containers: status, image, restart count, whether the console has printed READY, and how many players are online. Does not start, stop, or change the server.",
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.status(signal),
    ),
    tool(
      server,
      {
        name: "swg_find",
        label: "Search server scripts",
        description: [
          `Read-only. Search the server's Lua scripts under ${settings.coreDir}/scripts (object templates, mobiles, loot, skills, planets, screenplays) and return matching lines as \`<file>:<line>: <text>\`, file relative to scripts/.`,
          "`pattern` is a fixed string unless `regex` is true (then a POSIX extended regex, as grep -E). One line only.",
          "`path` narrows the search to a file or folder under scripts/, e.g. `object/weapon` or `mobile/tatooine`; relative, no `..`.",
          `Returns at most \`max\` lines (default ${FIND_DEFAULT_MAX}) and says how many more there were. Use it to check a template, mobile, skill or location name exists before using it.`,
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["pattern"],
          properties: {
            pattern: { type: "string", description: "Text to find (fixed string), or an extended regex when regex is true. One line." },
            regex: { type: "boolean", description: "Treat pattern as an extended regular expression (grep -E). Default false." },
            path: {
              type: "string",
              description: "Optional file or folder under scripts/ to search, e.g. object/tangible/wearables or mobile. Relative; no `..`.",
            },
            max: { type: "integer", minimum: 1, description: `Most lines to return. Default ${FIND_DEFAULT_MAX}.` },
          },
        },
      },
      (s, p, signal) => s.find({ pattern: p.pattern, regex: p.regex, path: p.path, max: p.max }, signal),
    ),
    tool(
      server,
      {
        name: "swg_online",
        label: "Who is online",
        description:
          `Read-only. List who is online on the SWGEmu server, one player per line: first name, account id, admin level, zone, x/y, ip, session seconds. An empty server returns "nobody online". Reads ${settings.onlineFile ?? "config onlineFile"}; fails if it is not readable yet (the server writes it periodically once it is up).`,
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.online(signal),
    ),
    tool(
      server,
      {
        name: "swg_lua",
        label: "Run Lua function",
        description: luaDescription(settings),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["name"],
          properties: {
            name: {
              type: "string",
              description:
                settings.defaultLuaModule
                  ? `Function name. Prefixed with ${settings.defaultLuaModule}: unless it already contains a colon (Module:function).`
                  : "Module:function. No default module is configured, so the module is required.",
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
            command: { type: "string", description: "The console line, e.g. `info` or `lookupcrc 0x12345678`." },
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
          "Read-only. The game server's container log. Defaults: since 10m, last 200 lines. Returns \"(nothing)\" when no line matches.",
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
        description: scriptDescription(settings),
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
          `Run one SQL query against the MariaDB database ${settings.databaseName} as root (accounts, galaxy, characters) and return the table output. Runs inside the database container with its own root password; the plugin never sees it. Writes take effect immediately; account changes such as admin_level apply at next login.`,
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
          "Console `save`: write the world to the object databases, and wait up to 120 s for the backup-finished line. Returns the last ObjectManager lines, or says no completion line arrived.",
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.save(signal),
    ),
    tool(
      server,
      {
        name: "swg_backup",
        label: "World backup",
        description: backupDescription(settings),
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
        description: restartDescription(settings),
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
