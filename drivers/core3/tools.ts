import { APPROVAL_HOURS_DEFAULT, NeedsApproval, needsPerson } from "../../packages/core/approvals.js";
import { BUDGET_DEFAULTS, BULK_COUNT_DEFAULT, CREDITS_CAP_DEFAULT } from "../../packages/core/budget.js";
import { isHours, isPolicy, perRole, testCharactersNow } from "../../packages/core/modes.js";
import { rulesetConfig } from "../../packages/core/ruleset.js";
import { rulesetNow } from "../../packages/core/ruleset-now.js";
import { parseTellIntake } from "../../packages/core/intake.js";
import { createGiftKeeper } from "../../packages/core/gifts.js";
import { approvalToolIn } from "../../packages/core/mode-approvals.js";
import { sharedStore } from "../../packages/core/store.js";
import type { ToolDefinition } from "../../packages/core/tool.js";
import { docLines } from "./tool-docs.js";
import type { DockerClient } from "../../packages/docker-engine/docker.js";
import { BOOK } from "./roles.js";
import { createServer, FIND_DEFAULT_MAX, KEEP_BACKUPS, realClock, type Clock, type SwgServer, type SwgSettings } from "./server.js";
import { luaString } from "./gm.js";
import { createStaffTools } from "./staff.js";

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
  docsDir?: unknown;
  evalDir?: unknown;
  protectedCharacters?: unknown;
  luaInterpreter?: unknown;
  approvalPolicy?: unknown;
  ruleset?: unknown;
  rules?: unknown;
  approvalHours?: unknown;
  creditsCap?: unknown;
  bulkCount?: unknown;
  budgetCharacterDay?: unknown;
  budgetAgentDay?: unknown;
  databaseUrl?: unknown;
  storyFile?: unknown;
  tellIntake?: unknown;
  agentChatName?: unknown;
  chatUrl?: unknown;
  chatCaFile?: unknown;
  chatInsecure?: unknown;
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
    docsDir: dir(cfg.docsDir) ?? "/core3/docs",
    evalDir: dir(cfg.evalDir) ?? "/tmp/gm-eval",
    protectedCharacters: Array.isArray(cfg.protectedCharacters)
      ? (cfg.protectedCharacters as unknown[]).filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim())
      : [],
    luaInterpreter: str(cfg.luaInterpreter, "lua5.3"),
    approvalPolicy: perRole(cfg.approvalPolicy, isPolicy),
    approvalHours: perRole(cfg.approvalHours, isHours, APPROVAL_HOURS_DEFAULT),
    ...rulesetConfig(cfg.ruleset, cfg.rules),
    testCharacters: [],
    creditsCap: num(cfg.creditsCap, CREDITS_CAP_DEFAULT),
    bulkCount: num(cfg.bulkCount, BULK_COUNT_DEFAULT),
    budgetCharacterDay: num(cfg.budgetCharacterDay, BUDGET_DEFAULTS.characterDay),
    budgetAgentDay: num(cfg.budgetAgentDay, BUDGET_DEFAULTS.agentDay),
    // Off unless a person says otherwise: it needs chatUrl and the chat key, and the inbox is one queue.
    tellIntake: parseTellIntake(cfg.tellIntake, "off"),
    agentChatName: str(cfg.agentChatName, "GM"),
    chatInsecure: cfg.chatInsecure === true,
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
    // Set by main.ts from SWG_MCP_DATABASE_URL and SWG_MCP_STATE_DIR.
    databaseUrl: opt(cfg.databaseUrl),
    storyFile: opt(cfg.storyFile),
    chatUrl: opt(cfg.chatUrl)?.replace(/\/+$/, ""),
    chatCaFile: opt(cfg.chatCaFile),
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
    "Does not install scripts, run SQL, save, back up, or start/stop/restart the server; those are separate tools.",
  ].join("\n");
}

const CONSOLE_DESCRIPTION = [
  "Send one raw line to the SWGEmu server console and return every log line it printed within 5 seconds. Try command `help` for the list.",
  "`command` is the line (it may contain spaces). Optional `args` are appended with spaces; an argument containing whitespace is rejected, because the console splits on spaces.",
  "Limits: one line, newlines are rejected. `shutdown` is refused: stop the server with restart, which checks nobody is online and a backup is fresh. For Lua use lua.",
].join("\n");

function scriptDescription(s: SwgSettings): string {
  return [
    `Manage your own Lua modules on the server (${s.agentScriptsDir ?? "config agentScriptsDir"}).`,
    "- list: the .lua files installed on the server",
    "- cat <name.lua>: print one installed file",
    `- put <name.lua>: install scripts/<name.lua> from your workspace (always from there, so git and the server agree): pre-install check, then \`${s.luaCheck} -p\` syntax check inside the server (a syntax error installs nothing), then regenerate init.lua and \`reloadscreenplays\`. No restart`,
    "- sync: make the server match scripts/: install every module, remove any not in scripts/, regenerate init.lua, reload. Use after a rebuild or a restore. A module the check or luac refuses is skipped and reported; the others install",
    `Pre-install check: a call that destroys database rows (:destroyObjectFromDatabase, :destroyBuilding${s.luaApiDir ? ", and any global or method the Lua API reference marks destroys_database_rows" : ""}) is refused unless the script has the line \`-- precu: allow-destructive\`; the refusal lists each call with its line.${s.luaApiDir ? " Warnings (the install still goes ahead) for a call to a name that is not a server global, Lua builtin or defined in the script, and for an argument count no signature accepts. Read them before you run the module." : ""}`,
    "- rm <name.lua>: remove one from the server and reload. Also delete scripts/<name.lua>, or the next sync reinstalls it",
    "Names: letters, digits, _ and -, ending .lua. init.lua is generated and cannot be put or removed.",
  ].join("\n");
}

function backupDescription(s: SwgSettings): string {
  return [
    `Back up the world: console \`save\` (waits for it), then tar the Berkeley DB object databases into ${s.backupsDir ?? "<backupsDir>"}/<time>-<label>/world.tgz, then dump MariaDB ${s.databaseName} into ${s.databaseName}.sql in the same folder. Keeps the newest ${KEEP_BACKUPS}. Take one before anything destructive or wide, and before restart.`,
    "Works with the server running: the Berkeley DB region files (__db.*) are left out, and tar's 'file changed as we read it' (exit 1) is a warning as long as the archive reads back. The database dump is always taken. Each part is reported separately; a FAILED part makes the backup incomplete, and an incomplete backup does not prune older ones or satisfy restart.",
    "Can take several minutes.",
  ].join("\n");
}

function restartDescription(s: SwgSettings): string {
  return [
    "Stop, start, or restart the SWGEmu game server container. Stop is graceful: Docker sends the stop signal and allows 300 s before killing; the server image's stop handling is expected to save the world.",
    "start and restart wait up to 10 minutes for the READY line.",
    `Stopping or restarting a RUNNING server is refused unless nobody is online (${s.onlineFile ?? "config onlineFile"}) AND backup completed less than 15 minutes ago since this server started. Restarts kick everyone; run online first and say who is on.`,
    "start, and any action on a server that is not running, has no guard.",
    "stop and restart wait for a person on the Approvals page.",
  ].join("\n");
}

type Run = (server: SwgServer, params: Record<string, unknown>, signal?: AbortSignal) => Promise<string>;

function tool(
  server: SwgServer,
  def: Omit<ToolDefinition, "execute">,
  runIt: Run,
): ToolDefinition {
  return withDocs({
    ...def,
    async execute(_id, params, signal) {
      try {
        return textResult(await runIt(server, params, signal));
      } catch (e) {
        // A risky call waits for a person: the service parks it (mcp.ts). It is not the tool's error.
        if (e instanceof NeedsApproval) throw e;
        return textResult(`error: ${message(e)}`);
      }
    },
  });
}

/**
 * What the operator cannot run from the web application, and why. The web application is behind a
 * password at most; these run code on the game server, change what it loads, or stop it, and stay
 * with an agent that holds the token.
 */
export const OPERATOR_BLOCKED: Readonly<Record<string, string>> = {
  eval: "it runs code inside the game server; an agent with the token does that",
  lua: "it runs a Lua function inside the game server; an agent with the token does that",
  console: "it sends a line to the game server's console; an agent with the token does that",
  script: "it installs Lua the game server loads; an agent with the token does that",
  override: "it changes what the game server loads at its next start; an agent with the token does that",
  restart: "it stops or restarts the game server; an agent with the token asks for that",
};

/** Append the tool's use case and examples (tool-docs.ts) to its description. */
export function withDocs(def: ToolDefinition): ToolDefinition {
  return { ...def, description: [def.description, ...docLines(def.name)].join("\n") };
}

export function createTools(
  settings: SwgSettings,
  docker: DockerClient,
  clock?: Clock,
): ToolDefinition[] {
  const server = createServer(settings, docker, clock);
  // What is given is held to the cap and the budgets and recorded, as in every driver (packages/core/gifts.ts).
  const gifts = createGiftKeeper({
    store: () => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings),
    budgets: { characterDay: settings.budgetCharacterDay, agentDay: settings.budgetAgentDay, arc: BUDGET_DEFAULTS.arc },
    iso: () => (clock ?? realClock).iso(),
    // the ruleset and the test list as they stand: a grant by hand is held under a ruleset that holds it (#323)
    rules: () => rulesetNow(settings),
    testCharacters: () => testCharactersNow(settings),
    levelOf: async (player, signal) => {
      const { result } = await server.act(`inspect ${player}`, () => `return inspect(${luaString(player)}, 0)`, { read: true }, signal).catch(() => ({ result: {} as Record<string, unknown> }));
      return typeof result.level === "number" && result.level > 0 ? result.level : undefined;
    },
  });

  return [
    // The typed tools a turn of the runner may hold (the staff mode): Lua written by the service, never by a model.
    ...createStaffTools(settings, server, gifts),
    withDocs(approvalToolIn(BOOK, settings)),
    tool(
      server,
      {
        name: "status",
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
        name: "find",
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
        name: "online",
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
        name: "lua",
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
        name: "console",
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
        name: "logs",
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
        name: "script",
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
        name: "sql",
        label: "SQL query",
        description: [
          `Run one SQL query against the MariaDB database ${settings.databaseName} (accounts, galaxy, characters) and return the table output. Runs inside the database container with its own root password; this service never sees it.`,
          "Read-only by default: one SELECT, SHOW, DESCRIBE, EXPLAIN or WITH statement. A write needs write=true and waits for a person on the Approvals page (say what it changes); a full backup is taken before it runs, and it is journalled. Account changes such as admin_level apply at next login.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["query"],
          properties: {
            query: { type: "string", description: "One query. A trailing ';' is added if missing." },
            write: { type: "boolean", description: "This query writes. Default false." },
          },
        },
      },
      (s, p, signal) => s.guardedSql(p.query, p.write, signal),
    ),
    tool(
      server,
      {
        name: "read",
        label: "Read a server file",
        description: [
          `Read-only. Read a whole file, with line numbers, or list a folder, from the game server: scripts/... (every Lua script: screenplays, mobiles, objects, loot, managers, custom_scripts, your own modules in custom_scripts/agent), doc/... (the Lua API reference: doc/lua-api/index.md, globals, classes), conf/... (config.lua and friends), docs/... (what this server adds: docs/README.md, docs/systems/*).`,
          "Files that hold secrets (config-local.lua, rest/, keys) are refused.",
          `Returns up to ${400} lines from from_line; read on with a larger from_line. Use find to locate, read to understand.`,
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["path"],
          properties: {
            path: { type: "string", description: "e.g. scripts/screenplays/gcw/city_control_landing.lua, doc/lua-api/index.md, docs/systems/server-rates.md" },
            from_line: { type: "integer", minimum: 1, description: "First line. Default 1." },
            max_lines: { type: "integer", minimum: 1, maximum: 400, description: "Default 400." },
          },
        },
      },
      (s, p, signal) => s.read(p.path, p.from_line, p.max_lines, signal),
    ),
    tool(
      server,
      {
        name: "eval",
        label: "Run Lua",
        description: [
          "Run a Lua snippet on the live server now and get its return values back as JSON (pointers come back as object descriptions), plus anything it print()s. No module, no reload, real types.",
          "Runs in the GameMaster sandbox: spawn and item budgets, an instruction budget, checked object wrappers, no os, io or debug. Helpers inside the snippet: inspect(target, depth) — a character, NPC or item as a table (target: a pointer, an object id, or a player name); find(target) — a pointer; datatable(path, first, count) — a client datatable, e.g. datatables/skill/skills.iff; str('@skl_n:combat_marksman') — a client string.",
          "Modes:",
          "- read: any state-changing method or global is refused. Use it for every lookup.",
          "- change (default): changes the world. `undo` is required: a snippet that reverses it (undo runs it). Journalled.",
          "- dangerous / destructive: os and io, and database deletes. They wait for a person on the Approvals page; a full backup is taken first. Journalled.",
          `Protected characters${settings.protectedCharacters.length ? ` (${settings.protectedCharacters.join(", ")})` : " (none configured)"} can only be read unless allow_protected is set, and such a call waits for a person on the Approvals page.`,
          "Examples: `return inspect('Dele', 1)` (read); `local p = find('Dele'); CreatureObject(p):addCashCredits(1000, true); return 'ok'` with undo `CreatureObject(find('Dele')):subtractCashCredits(1000)` (change).",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["code"],
          properties: {
            code: { type: "string", description: "Lua source. `return` the values you want back." },
            mode: { type: "string", enum: ["read", "change", "dangerous", "destructive"], description: "Default change." },
            undo: { type: "string", description: "Lua that reverses this change. Required for mode=change." },
            allow_protected: { type: "boolean", description: "Allow changes to protected characters (waits for a person)." },
            instruction_budget: { type: "integer", minimum: 1, description: "Lua instructions before the snippet is stopped. Default 100000." },
            spawn_budget: { type: "integer", minimum: 1, description: "Raise the spawn budget for this snippet." },
            item_budget: { type: "integer", minimum: 1, description: "Raise the item budget for this snippet." },
          },
        },
      },
      (s, p, signal) => s.eval(p, signal),
    ),
    tool(
      server,
      {
        name: "undo",
        label: "Undo a change",
        description:
          "Run the undo snippet of the newest journalled eval change that has not been undone yet (or of the change with `id`), and journal it. Say what it reverses before you run it.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: { id: { type: "string", description: "The eval id from the journal. Default: the newest change." } },
        },
      },
      (s, p, signal) => s.undo(p.id, signal),
    ),
    tool(
      server,
      {
        name: "journal",
        label: "Change journal",
        description: "Read-only. The newest entries of the game master's journal: every change, undo, override, SQL write and tell, with its code. Use it to answer 'what did you change?'.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: { limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 20." } },
        },
      },
      (s, p, signal) => s.history(p.limit, signal),
    ),
    tool(
      server,
      {
        name: "override",
        label: "Lasting server overrides",
        description: [
          "Lasting changes to how the server plays, kept on your volume so they survive image rebuilds. They apply at the next restart (restart, with nobody online and a fresh backup).",
          "- managers/<file>.lua: Lua globals of a manager config, loaded after the stock file and the server profile, e.g. managers/loot_manager.lua with `yellowChance = 1`. Wired managers: player_manager, loot_manager, resource_manager, mission/mission_manager, player_creation_manager, planet/planet_manager, jedi/frs_manager. Read the stock file first with read scripts/managers/<file>.",
          "- config/config-gm.lua: Core3 config lines appended to config-local.lua at start, e.g. `Core3.Rates = Core3.Rates or {}` then `Core3.Rates.LootCredits = 20`. It must run on an empty Core3 table (create every table you index); it is tested before install. Keys: docs/systems/server-rates.md.",
          "Actions: list, cat, put (content = the whole file), rm. put and rm wait for a person on the Approvals page under the default policy, and are journalled. For a change that applies now, use eval.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["action"],
          properties: {
            action: { type: "string", enum: ["list", "cat", "put", "rm"] },
            path: { type: "string", description: "managers/<file>.lua or config/config-gm.lua" },
            content: { type: "string", description: "The whole file, for put." },
          },
        },
      },
      (s, p, signal) => s.override(p.action, p.path, p.content, signal),
    ),
    tool(
      server,
      {
        name: "tell",
        label: "Message a player",
        description:
          "Send a player a message on your own initiative: a system message if they are online, mail if not. For greetings, announcing an event, or a follow-up. Journalled. Keep it short and in character; do not spam.",
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["name", "text"],
          properties: {
            name: { type: "string", description: "The character's first name." },
            text: { type: "string", description: "The message." },
          },
        },
      },
      (s, p, signal) => s.tell(p.name, p.text, signal),
    ),
    tool(
      server,
      {
        name: "save",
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
        name: "backup",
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
        name: "restart",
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
      (s, p, signal) => {
        // Stopping the game reaches everyone in it: a person decides, on the Approvals page.
        if (p.action === "stop" || p.action === "restart") needsPerson(`${p.action} of the game server: it ends every player's session`);
        return s.restart(p.action, signal);
      },
    ),
  ];
}
