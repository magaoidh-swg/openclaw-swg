import { readdir, readFile, stat } from "node:fs/promises";
import { join, posix } from "node:path";
import type { ApprovalPolicy } from "../../packages/core/approvals.js";
import type { Ruleset, SwitchId } from "../../packages/core/ruleset.js";
import type { TellIntakeMode } from "../../packages/core/intake.js";
import type { ContainerState, DockerCall, DockerClient, ExecOptions, ExecResult } from "../../packages/docker-engine/docker.js";
import { formatOnline, formatStatus, parseWho, type Who } from "./format.js";
import { dockerSince, parseLogLines, resolveSince } from "../../packages/server-driver/logs.js";
import { buildReference, destructiveRefusal, formatWarnings, lintLua, type LuaApiReference } from "./lint.js";
import { createGm, type EvalParams, type Gm } from "./gm.js";
import type { BackupRecordBase, FindOptions, LogsOptions, ServerDriver } from "../../packages/server-driver/driver.js";

export type { FindOptions, LogsOptions };
export { dockerSince, resolveSince };

/**
 * Game-master calls over the Docker Engine socket: status, online, lua,
 * console, logs, script, sql, save, backup, stop/start/restart.
 *
 * Nothing here names a deployment. Container names, paths inside the server
 * image, the console command and the Lua module all come from SwgSettings.
 */

export class Refusal extends Error {
  readonly code: number;
  constructor(message: string, code = 2) {
    super(message);
    this.name = "Refusal";
    this.code = code;
  }
}

export interface Clock {
  now(): number;
  iso(): string;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  iso: () => new Date().toISOString(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Test clock. `sleep` advances time and does not wait. */
export function manualClock(startIso: string): Clock {
  let at = Date.parse(startIso);
  return {
    now: () => at,
    iso: () => new Date(at).toISOString(),
    sleep: async (ms: number) => {
      at += ms;
    },
  };
}

export interface SwgSettings {
  /** Docker container of the Core3 game server. No default. */
  serverContainer?: string;
  /** Docker container of MariaDB. No default. */
  databaseContainer?: string;
  socketPath: string;
  requestTimeoutMs: number;
  luaWaitMs: number;
  pollIntervalMs: number;
  /** Where this service reads the agent's own Lua modules from. No default. */
  scriptsDir?: string;
  /** Command (argv) run in the server container to send one console line; the line is appended as the last argument. No default. */
  consoleCommand?: string[];
  /** The online-players JSON file, relative to coreDir unless absolute. No default. */
  onlineFile?: string;
  /** Server-side directory the agent's Lua is installed into. No default. */
  agentScriptsDir?: string;
  /** Server-side directory backups are written into. No default. */
  backupsDir?: string;
  /** Lua module a bare lua name is prefixed with. Optional. */
  defaultLuaModule?: string;
  /** Core3 bin directory in the server container (default /core3/bin, the Core3 build's run directory). */
  coreDir: string;
  /** MariaDB database (default swgemu, Core3's). */
  databaseName: string;
  /** Variable in the database container that holds the root password (default MARIADB_ROOT_PASSWORD, the official mariadb image's). */
  dbPasswordEnv: string;
  /** Lua compiler run with -p in the server container (default luac5.3). */
  luaCheck: string;
  /** The fork's documentation in the server container, read by read docs/... (default /core3/docs). */
  docsDir: string;
  /** Scratch directory in the server container for eval snippets and results (default /tmp/gm-eval). */
  evalDir: string;
  /** Characters the game master changes only with the owner's OK (first names). Default none. */
  protectedCharacters: string[];
  /** Lua interpreter in the server container, used to test config-gm.lua (default lua5.3). */
  luaInterpreter: string;
  /** Lua API reference directory in the server container (globals.json, index.json, classes/). Optional. */
  luaApiDir?: string;
  /** Each mode's approval policy from the settings file, and `default` for every mode; a person's choice on the Team page wins. */
  /** The ruleset until a person saves one on the Rules page: `ruleset` in the settings file or SWG_MCP_RULESET (official, developer, custom; `relaxed` is refused at the start, packages/core/ruleset.ts `configuredProblem`), and under custom `rules`, a value for each switch (packages/core/ruleset.ts). Unset: Official. */
  ruleset?: Ruleset;
  /** Under the configuration's Custom: a value for each switch; a switch left out is Official's. */
  rules?: Partial<Record<SwitchId, string>>;
  approvalPolicy: Record<string, ApprovalPolicy>;
  /** How long a parked call waits for a person, per mode and `default`. */
  approvalHours: Record<string, number>;
  /** This driver has no QA mode: always empty, read by the modes' settings. */
  testCharacters: string[];
  /** Credits a single grant may give before it waits for a person (default 10,000). */
  creditsCap: number;
  /** Objects a single grant may give before it is a bulk grant that waits for a person (default 5). */
  bulkCount: number;
  /** Credits' worth one character may be given in a UTC day before a gift waits for a person. */
  budgetCharacterDay: number;
  /** Credits' worth one agent may give in a UTC day before a gift waits for a person. */
  budgetAgentDay: number;
  /**
   * Whether this service reads the game's agent inbox and answers it (intake.ts): `off` (the
   * default: it needs `chatUrl` and the chat key) or `on`. Nothing else may read that inbox.
   */
  tellIntake: TellIntakeMode;
  /** The agent's name in game (Core3.AgentChat.Name), for the Team page; the inbox says it too. Default `GM`. */
  agentChatName: string;
  /** The game's REST server, e.g. https://game:44443. Unset: the inbox is not read. The key is SWG_MCP_CHAT_TOKEN or the file SWG_MCP_CHAT_TOKEN_FILE. */
  chatUrl?: string;
  /** A PEM file the service trusts for the REST server's certificate. */
  chatCaFile?: string;
  /** Do not check the REST server's certificate (a server on the same private network only). Default false. */
  chatInsecure: boolean;
  /** The store: a PostgreSQL URL (SWG_MCP_DATABASE_URL), else a SQLite file (stories.db under SWG_MCP_STATE_DIR), else memory. Set by main.ts. */
  databaseUrl?: string;
  storyFile?: string;
}

/** What each key without a default is for, quoted in the refusal when it is missing. */
export const REQUIRED_KEYS = {
  serverContainer: "the Docker container name of the Core3 game server",
  databaseContainer: "the Docker container name of the MariaDB database",
  scriptsDir: "the directory this service reads the agent's Lua modules from",
  consoleCommand: "the command run in the server container to send one console line",
  onlineFile: "the online-players JSON file, relative to coreDir",
  agentScriptsDir: "the server-side directory the agent's Lua is installed into",
  backupsDir: "the server-side directory backups are written into",
} as const;

export type RequiredKey = keyof typeof REQUIRED_KEYS;

export function missingConfig(key: RequiredKey): Refusal {
  return new Refusal(`${key} is not set (${REQUIRED_KEYS[key]}); set it in the server's configuration`);
}

export const KEEP_BACKUPS = 10;
/** restart refuses to stop a running server without a backup this recent. */
export const BACKUP_MAX_AGE_MS = 15 * 60_000;

const CONSOLE_WAIT_MS = 5_000;
const RELOAD_WAIT_MS = 3_000;
const SAVE_WAIT_MS = 120_000;
const READY_WAIT_MS = 600_000;
const READY_POLL_MS = 3_000;
const TRE_GIVE_UP_MS = 90_000;
const STOP_GRACE_S = 300;
const STOP_TIMEOUT_MS = 330_000;
const TAR_TIMEOUT_MS = 900_000;
const DUMP_TIMEOUT_MS = 300_000;
/** The Lua API reference is read again after this long. */
export const LUA_API_CACHE_MS = 10 * 60_000;
/** Separates the class files in one exec's output (ASCII record separator). */
const RS = "\u001e";
/** Prints every classes/*.json that marks a method destroys_database_rows, each followed by RS. */
const DESTRUCTIVE_CLASSES_SH =
  'cd "$1/classes" 2>/dev/null || exit 0; ' +
  "for f in $(grep -l '\"destroys_database_rows\": *true' *.json 2>/dev/null); do cat \"$f\"; printf '\\036'; done";

export function luaUsage(defaultModule?: string): string {
  return defaultModule
    ? `usage: lua <function> [args...]   e.g. lua grantSkill Han combat_brawler_master (runs ${defaultModule}:grantSkill)\n       lua <Module:function> [args...] for a function outside ${defaultModule}`
    : "usage: lua <Module:function> [args...]   e.g. lua MyModule:grantSkill Han combat_brawler_master\n       (set config defaultLuaModule to call bare function names)";
}
export const SCRIPT_USAGE = "usage: script list | cat <name.lua> | put <name.lua> | sync | rm <name.lua>";
export const SCRIPT_NAME = /^[A-Za-z0-9_-]+\.lua$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DB_NAME = /^[A-Za-z0-9_$]+$/;

const LUA_END =
  /runLuaFunction .*result=|Failed to runLuaFunction|Exception in runLuaFunction|Usage: runLuaFunction/;
const SAVE_END = /backup finished|master transaction commited/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lines lua keeps: `[<defaultLuaModule>]` when one is set, plus the generic Lua and error lines. */
export function luaShow(defaultModule?: string): RegExp {
  const generic = "runLuaFunction|Lua|lua|ERROR|error";
  return new RegExp(defaultModule ? `\\[${escapeRegExp(defaultModule)}\\]|${generic}` : generic);
}

/** Core3's includeFile() resolves paths against <coreDir>/scripts/screenplays. */
export function includePrefix(coreDir: string, agentScriptsDir: string): string {
  return posix.relative(posix.join(coreDir, "scripts/screenplays"), agentScriptsDir) || ".";
}

export type BackupPart = "ok" | "warning" | "failed";

export interface BackupRecord extends BackupRecordBase {
  world: BackupPart;
  dump: BackupPart;
}

export const FIND_DEFAULT_MAX = 50;
const FIND_LINE_MAX = 300;
const FIND_TIMEOUT_MS = 120_000;

/**
 * A path under <coreDir>/scripts for find: relative, no `..` segment, one
 * line. Returns the cleaned relative path ("" for the whole tree).
 */
export function findSubpath(path: unknown): string {
  if (path === undefined || path === "") return "";
  if (typeof path !== "string") throw new Refusal("path must be a string relative to the scripts directory");
  if (/[\r\n\0]/.test(path)) throw new Refusal("path must be one line");
  const p = path.trim().replace(/\\/g, "/");
  if (posix.isAbsolute(p)) throw new Refusal(`path "${path}" must be relative to the scripts directory, not absolute`);
  const parts = p.split("/").filter((seg) => seg !== "" && seg !== ".");
  if (parts.includes("..")) throw new Refusal(`path "${path}" must not contain ..`);
  return parts.join("/");
}

/** grep -rn output (`<abs path>:<line>:<text>`) as `<path under scripts>:<line>: <trimmed text>`. */
export function formatFindLines(stdout: string, scriptsRoot: string): string[] {
  const prefix = scriptsRoot.endsWith("/") ? scriptsRoot : `${scriptsRoot}/`;
  const out: string[] = [];
  for (const raw of stdout.split("\n")) {
    if (!raw) continue;
    const m = /^(.*?):(\d+):(.*)$/.exec(raw);
    if (!m) continue;
    const path = m[1] ?? "";
    const file = path.startsWith(prefix) ? path.slice(prefix.length) : path;
    let text = (m[3] ?? "").trim();
    if (text.length > FIND_LINE_MAX) text = `${text.slice(0, FIND_LINE_MAX)}…`;
    out.push(`${file}:${m[2]}: ${text}`);
  }
  return out;
}

/** The Core3 driver: the shared ServerDriver calls plus Core3-only Lua, console, scripts and game-master calls. */
export interface SwgServer extends ServerDriver<BackupRecord> {
  /**
   * An online character's account admin level, from the game's online file (onlineFile); undefined when they are not
   * in it or it cannot be read. What a name's access asks of an event's character (issue #264).
   */
  adminLevel(name: string, signal?: AbortSignal): Promise<number | undefined>;
  lua(name: unknown, args: unknown, signal?: AbortSignal): Promise<string>;
  console(command: unknown, args: unknown, signal?: AbortSignal): Promise<string>;
  script(action: unknown, name: unknown, signal?: AbortSignal): Promise<string>;
  /** Game master (gm.ts): eval Lua, undo, journal, overrides, tells, guarded SQL. */
  eval(params: EvalParams, signal?: AbortSignal): Promise<string>;
  undo(id: unknown, signal?: AbortSignal): Promise<string>;
  history(limit: unknown, signal?: AbortSignal): Promise<string>;
  override(action: unknown, path: unknown, content: unknown, signal?: AbortSignal): Promise<string>;
  tell(name: unknown, text: unknown, signal?: AbortSignal): Promise<string>;
  guardedSql(query: unknown, write: unknown, signal?: AbortSignal): Promise<string>;
  /** A typed call of the game master module, with Lua the service writes (gm.ts, `act`; staff.ts). */
  act: Gm["act"];
  /** Does this file exist under the server's scripts? */
  scriptExists: Gm["scriptExists"];
  /** Does a mobile template of this name exist under scripts/mobile? */
  mobileExists: Gm["mobileExists"];
}

function clip(text: string, max = 1500): string {
  return text.trim().slice(0, max);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export function createServer(settings: SwgSettings, docker: DockerClient, clock: Clock = realClock): SwgServer {
  let lastBackup: BackupRecord | null = null;

  /** A key without a default, or a refusal naming it. Checked before any socket call. */
  function need<K extends RequiredKey>(key: K): NonNullable<SwgSettings[K]> {
    const value = settings[key];
    if (value === undefined || (Array.isArray(value) && value.length === 0)) throw missingConfig(key);
    return value as NonNullable<SwgSettings[K]>;
  }

  function dbShellArgs(): { env: string; db: string } {
    if (!ENV_NAME.test(settings.dbPasswordEnv)) {
      throw new Refusal(`the setting dbPasswordEnv "${settings.dbPasswordEnv}" is not a variable name`);
    }
    if (!DB_NAME.test(settings.databaseName)) {
      throw new Refusal(`the setting databaseName "${settings.databaseName}" is not a plain database name`);
    }
    return { env: settings.dbPasswordEnv, db: settings.databaseName };
  }

  function onlinePath(): string {
    const file = need("onlineFile");
    return posix.isAbsolute(file) ? file : posix.join(settings.coreDir, file);
  }

  const call = (signal?: AbortSignal, timeoutMs?: number): DockerCall | undefined => {
    if (!signal && timeoutMs === undefined) return undefined;
    const c: DockerCall = {};
    if (signal) c.signal = signal;
    if (timeoutMs !== undefined) c.timeoutMs = timeoutMs;
    return c;
  };

  async function inspect(name: string, signal?: AbortSignal): Promise<ContainerState> {
    return docker.inspect(name, call(signal));
  }

  async function logsSince(container: string, since: string, signal?: AbortSignal): Promise<string[]> {
    const r = await docker.logs(container, dockerSince(since), call(signal));
    return parseLogLines(r.stdout, r.stderr, since);
  }

  /** `docker exec`: throws on a non-zero exit unless allowFail. */
  async function run(
    container: string,
    cmd: string[],
    opts: { signal?: AbortSignal; timeoutMs?: number; allowFail?: boolean } & ExecOptions = {},
  ): Promise<ExecResult> {
    const execOpts: ExecOptions | undefined = opts.input !== undefined ? { input: opts.input } : undefined;
    const r = await docker.exec(container, cmd, call(opts.signal, opts.timeoutMs), execOpts);
    if (!opts.allowFail && r.code !== 0) {
      throw new Refusal(`docker exec ${container} exited ${r.code}: ${clip(r.stderr || r.stdout)}`, 5);
    }
    return r;
  }

  async function requireRunning(signal?: AbortSignal): Promise<string> {
    const core = need("serverContainer");
    const s = await inspect(core, signal);
    if (s.status !== "running") {
      throw new Refusal(`${core} is ${s.status}; start it first (restart action=start)`, 3);
    }
    return core;
  }

  async function readWho(signal?: AbortSignal): Promise<Who | null> {
    const r = await docker.exec(need("serverContainer"), ["cat", onlinePath()], call(signal));
    if (r.code !== 0) return null;
    return parseWho(r.stdout);
  }

  async function consoleCmd(
    line: string,
    waitMs: number,
    done: ((l: string) => boolean) | undefined,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const command = need("consoleCommand");
    if (/[\r\n]/.test(line)) throw new Refusal("console commands are one line");
    const core = await requireRunning(signal);
    const since = clock.iso();
    const execed = await docker.exec(core, [...command, line], call(signal));
    if (execed.code !== 0) {
      throw new Refusal(`docker exec ${core} exited ${execed.code}: ${clip(execed.stderr || execed.stdout)}`, 5);
    }
    const deadline = clock.now() + waitMs;
    let lines: string[] = [];
    while (clock.now() < deadline) {
      if (signal?.aborted) throw new Refusal("aborted");
      await clock.sleep(settings.pollIntervalMs);
      if (signal?.aborted) throw new Refusal("aborted");
      lines = await logsSince(core, since, signal);
      if (done && lines.some(done)) break;
    }
    return lines;
  }

  // ── scripts ────────────────────────────────────────────────────────────────

  async function agentFiles(signal?: AbortSignal): Promise<string[]> {
    const r = await run(need("serverContainer"), ["ls", "-1", need("agentScriptsDir")], { signal, allowFail: true });
    return r.stdout.split("\n").filter((f) => f.endsWith(".lua"));
  }

  // The Lua API reference, read with docker exec cat and kept for LUA_API_CACHE_MS.
  let apiCache: { at: number; ref: LuaApiReference } | null = null;

  /** The reference, or a note saying why the check runs without it. A missing reference never blocks an install. */
  async function luaApi(signal?: AbortSignal): Promise<{ ref?: LuaApiReference; note?: string }> {
    const dir = settings.luaApiDir;
    if (dir === undefined) return {};
    if (apiCache && clock.now() - apiCache.at < LUA_API_CACHE_MS) return { ref: apiCache.ref };
    const core = need("serverContainer");
    try {
      const g = await run(core, ["cat", posix.join(dir, "globals.json")], { signal });
      const idx = await run(core, ["cat", posix.join(dir, "index.json")], { signal, allowFail: true });
      const cls = await run(core, ["sh", "-c", DESTRUCTIVE_CLASSES_SH, "sh", dir], { signal, allowFail: true });
      const classes = cls.code === 0 ? cls.stdout.split(RS).filter((c) => c.trim()).map((c) => JSON.parse(c) as unknown) : [];
      const ref = buildReference(JSON.parse(g.stdout), idx.code === 0 ? JSON.parse(idx.stdout) : undefined, classes);
      apiCache = { at: clock.now(), ref };
      return { ref };
    } catch (e) {
      if (signal?.aborted) throw e;
      const why = e instanceof Error ? e.message : String(e);
      return { note: `check: could not read the Lua API reference in ${dir} (${clip(why, 300)}); only the destructive-call scan ran` };
    }
  }

  /**
   * Check scripts/<name> (destructive calls are refused, the rest are
   * warnings), syntax-check it inside the server, then install it. Returns the
   * warnings followed by the install line.
   */
  async function install(name: string, ref: LuaApiReference | undefined, signal?: AbortSignal): Promise<string> {
    const core = need("serverContainer");
    const agentDir = need("agentScriptsDir");
    const src = join(need("scriptsDir"), name);
    let code: string;
    try {
      code = await readFile(src, "utf8");
    } catch {
      throw new Refusal(`${src} does not exist — write the module there first`);
    }
    const lint = lintLua(code, ref);
    const refused = destructiveRefusal(name, lint);
    if (refused) throw new Refusal(refused, 4);
    const tmp = `/tmp/swg-emu-precu-${process.pid}-${clock.now()}.lua`;
    await run(core, ["sh", "-c", 'cat > "$1"', "sh", tmp], { signal, input: code });
    const chk = await run(core, [settings.luaCheck, "-p", tmp], { signal, allowFail: true });
    if (chk.code !== 0) {
      await run(core, ["rm", "-f", tmp], { signal, allowFail: true });
      throw new Refusal(`${name}: syntax error, NOT installed:\n${(chk.stderr || chk.stdout).trim().replace(tmp, name)}`, 4);
    }
    await run(core, ["mv", tmp, `${agentDir}/${name}`], { signal });
    const allowed = lint.allowDestructive && lint.destructive.length
      ? `; ${lint.destructive.length} destructive call(s) allowed by the script`
      : "";
    return [...formatWarnings(name, lint), `installed ${name} (${code.length} bytes, syntax OK${allowed})`].join("\n");
  }

  async function regenerateInitAndReload(signal?: AbortSignal): Promise<string[]> {
    const agentDir = need("agentScriptsDir");
    const prefix = includePrefix(settings.coreDir, agentDir);
    const files = (await agentFiles(signal)).filter((f) => f !== "init.lua").sort();
    const body = [
      "-- Generated by swg-emu-precu: includes every other .lua file in this directory.",
      ...files.map((f) => `includeFile("${prefix}/${f}")`),
      "",
    ].join("\n");
    await run(need("serverContainer"), ["sh", "-c", 'cat > "$1"', "sh", `${agentDir}/init.lua`], { signal, input: body });
    const lines = await consoleCmd("reloadscreenplays", RELOAD_WAIT_MS, undefined, signal);
    const errs = lines.filter((l) => /error|running file/i.test(l));
    return [
      `init.lua includes ${files.length} file(s); screenplays reload requested (Lua instances pick it up on their next call)`,
      ...errs,
    ];
  }

  async function sourceScripts(): Promise<string[]> {
    try {
      const names = await readdir(need("scriptsDir"));
      return names.filter((f) => SCRIPT_NAME.test(f) && f !== "init.lua").sort();
    } catch (e) {
      if (e instanceof Refusal) throw e;
      return [];
    }
  }

  // ── save and backup ────────────────────────────────────────────────────────

  async function saveLines(signal?: AbortSignal): Promise<string | null> {
    const lines = await consoleCmd("save", SAVE_WAIT_MS, (l) => SAVE_END.test(l), signal);
    const tail = lines.filter((l) => /ObjectManager|ObjectBroker/.test(l)).slice(-3);
    return tail.length ? tail.join("\n") : null;
  }

  async function waitReady(core: string, sinceIso: string, out: string[], signal?: AbortSignal): Promise<boolean> {
    const start = clock.now();
    const deadline = start + READY_WAIT_MS;
    while (clock.now() < deadline) {
      if (signal?.aborted) throw new Refusal("aborted");
      await clock.sleep(READY_POLL_MS);
      const lines = await logsSince(core, sinceIso, signal);
      if (lines.some((l) => l.trim() === "READY")) return true;
      const tre = lines.filter((l) => /waiting for TRE/.test(l)).pop();
      if (tre && clock.now() > start + TRE_GIVE_UP_MS) {
        out.push(tre);
        return false;
      }
    }
    return false;
  }

  // Game master operations (gm.ts), built on this server's own primitives.
  let gmInstance: ReturnType<typeof createGm> | undefined;
  const gm = () =>
    (gmInstance ??= createGm({
      coreDir: settings.coreDir,
      docsDir: settings.docsDir,
      evalDir: settings.evalDir,
      agentScriptsDir: () => need("agentScriptsDir"),
      protectedCharacters: settings.protectedCharacters,
      luaCheck: settings.luaCheck,
      luaInterpreter: settings.luaInterpreter,
      now: () => clock.now(),
      iso: () => clock.iso(),
      random: () => Math.random(),
      exec: (cmd, opts = {}) => run(need("serverContainer"), cmd, opts),
      consoleLine: (line, done, signal) => consoleCmd(line, settings.luaWaitMs, done, signal),
      backup: async (label, signal) => {
        const text = await api.backup(label, signal);
        const b = api.lastBackup();
        if (!b || b.world === "failed" || b.dump === "failed") throw new Refusal(`backup incomplete, nothing done:\n${text}`, 4);
        return text;
      },
      sql: (query, signal) => api.sql(query, signal),
    }));

  const api: SwgServer = {
    async status(signal) {
      // Reports what it can: an unset container is shown as not configured.
      const CORE = settings.serverContainer;
      const DB = settings.databaseContainer;
      const core = CORE ? await inspect(CORE, signal) : null;
      const db = DB ? await inspect(DB, signal) : null;
      let ready = false;
      let who: Who | null = null;
      if (CORE && core?.status === "running") {
        if (core.startedAt) {
          const lines = await logsSince(CORE, core.startedAt, signal);
          ready = lines.some((l) => l.trim() === "READY");
        }
        if (settings.onlineFile) who = await readWho(signal);
      }
      return formatStatus({
        serverName: CORE,
        core,
        dbName: DB,
        db,
        ready,
        who,
        onlineConfigured: settings.onlineFile !== undefined,
      });
    },

    async adminLevel(name, signal) {
      if (!settings.onlineFile || !settings.serverContainer) return undefined;
      const who = await readWho(signal).catch(() => null);
      const c = who?.clients.find((x) => typeof x.firstName === "string" && x.firstName.toLowerCase() === name.trim().toLowerCase());
      const level = c === undefined ? NaN : Number(c.admin_level);
      return Number.isInteger(level) && level >= 0 ? level : undefined;
    },

    async online(signal) {
      need("serverContainer");
      const file = onlinePath();
      await requireRunning(signal);
      const who = await readWho(signal);
      if (!who) {
        throw new Refusal(`${file} not readable yet (the server writes it periodically once it is up)`, 3);
      }
      return formatOnline(who);
    },

    async lua(name, args, signal) {
      const mod = settings.defaultLuaModule;
      if (typeof name !== "string" || !name) throw new Refusal(luaUsage(mod));
      if (!name.includes(":") && !mod) {
        throw new Refusal(`"${name}" has no module and config defaultLuaModule is not set; call it as Module:${name}\n${luaUsage()}`);
      }
      const list = args === undefined ? [] : args;
      if (!Array.isArray(list)) throw new Refusal("args must be an array of strings");
      const strings: string[] = [];
      for (let i = 0; i < list.length; i++) {
        const arg = list[i];
        if (typeof arg !== "string") throw new Refusal(`argument at index ${i} is not a string`);
        if (arg.includes(":")) {
          throw new Refusal(`argument "${arg}" contains ':' — the console uses ':' as its separator`);
        }
        strings.push(arg);
      }
      const target = name.includes(":") ? name : `${mod}:${name}`;
      const line = [`runLuaFunction ${target}`, ...strings].join(":");
      const lines = await consoleCmd(line, settings.luaWaitMs, (l) => LUA_END.test(l), signal);
      const show = luaShow(mod);
      const shown = lines.filter((l) => show.test(l));
      const secs = Math.round(settings.luaWaitMs / 1000);
      return (shown.length ? shown : lines).join("\n") || `(no output in ${secs} s)`;
    },

    async console(command, args, signal) {
      if (typeof command !== "string" || !command.trim()) {
        throw new Refusal("usage: console <command> [args]   (try: console help)");
      }
      const list = args === undefined ? [] : args;
      if (!Array.isArray(list)) throw new Refusal("args must be an array of strings");
      const words = [command.trim()];
      for (let i = 0; i < list.length; i++) {
        const arg = list[i];
        if (typeof arg !== "string") throw new Refusal(`argument at index ${i} is not a string`);
        if (/\s/.test(arg)) {
          throw new Refusal(`argument "${arg}" contains whitespace — the console splits arguments on spaces`);
        }
        if (arg) words.push(arg);
      }
      const line = words.join(" ");
      if (/[\r\n]/.test(line)) throw new Refusal("console commands are one line");
      if (/^shutdown\b/i.test(line)) {
        throw new Refusal(
          "shutdown stops the server without the restart checks; use restart action=stop (nobody online, fresh backup)",
        );
      }
      const lines = await consoleCmd(line, CONSOLE_WAIT_MS, undefined, signal);
      return lines.join("\n") || "(no output within 5 s — check: logs since=1m)";
    },

    async logs(opts, signal) {
      const core = need("serverContainer");
      const sinceRaw = opts.since === undefined ? "10m" : opts.since;
      if (typeof sinceRaw !== "string") throw new Refusal("since must be a string like 10m, 1h30m, or an ISO time");
      const since = resolveSince(sinceRaw, clock.now());
      if (!since) throw new Refusal(`since "${sinceRaw}" is not a duration (10m, 1h30m, 45s) or a time`);
      const tail = opts.tail === undefined ? 200 : opts.tail;
      if (typeof tail !== "number" || !Number.isInteger(tail) || tail < 1) {
        throw new Refusal("tail must be a whole number of lines, 1 or more");
      }
      let grep: RegExp | null = null;
      if (opts.grep !== undefined && opts.grep !== "") {
        if (typeof opts.grep !== "string") throw new Refusal("grep must be a regular expression string");
        try {
          grep = new RegExp(opts.grep, "i");
        } catch (e) {
          throw new Refusal(`grep is not a valid regular expression: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      let lines = await logsSince(core, since, signal);
      if (grep) lines = lines.filter((l) => (grep as RegExp).test(l));
      return lines.slice(-tail).join("\n") || "(nothing)";
    },

    async script(action, name, signal) {
      const n = typeof name === "string" ? name : "";
      switch (action) {
        case "list":
          need("serverContainer");
          need("agentScriptsDir");
          return (await agentFiles(signal)).join("\n") || "(none)";
        case "cat": {
          if (!SCRIPT_NAME.test(n)) throw new Refusal("usage: script cat <name.lua>");
          const core = need("serverContainer");
          return (await run(core, ["cat", `${need("agentScriptsDir")}/${n}`], { signal })).stdout;
        }
        case "put": {
          if (!SCRIPT_NAME.test(n) || n === "init.lua") {
            throw new Refusal(
              "usage: script put <name.lua>   (installs scripts/<name.lua>; name: letters, digits, _ -; init.lua is generated)",
            );
          }
          need("serverContainer");
          need("agentScriptsDir");
          need("scriptsDir");
          need("consoleCommand");
          const api = await luaApi(signal);
          const out = api.note ? [api.note] : [];
          out.push(await install(n, api.ref, signal));
          out.push(...(await regenerateInitAndReload(signal)));
          return out.join("\n");
        }
        case "sync": {
          // Make the server match scripts/: install every module, remove any the
          // workspace no longer has. Use after a rebuild or a restore.
          const core = need("serverContainer");
          const agentDir = need("agentScriptsDir");
          need("scriptsDir");
          need("consoleCommand");
          const want = await sourceScripts();
          const api = await luaApi(signal);
          const out: string[] = api.note ? [api.note] : [];
          const failed: string[] = [];
          for (const f of want) {
            try {
              out.push(await install(f, api.ref, signal));
            } catch (e) {
              if (!(e instanceof Refusal)) throw e;
              failed.push(f);
              out.push(e.message);
            }
          }
          for (const f of await agentFiles(signal)) {
            if (f !== "init.lua" && !want.includes(f)) {
              await run(core, ["rm", "-f", `${agentDir}/${f}`], { signal });
              out.push(`removed ${f} (not in scripts/)`);
            }
          }
          out.push(...(await regenerateInitAndReload(signal)));
          if (failed.length) out.push(`NOT installed: ${failed.join(", ")}`);
          return out.join("\n");
        }
        case "rm": {
          if (!SCRIPT_NAME.test(n) || n === "init.lua") {
            throw new Refusal("usage: script rm <name.lua>   (also delete scripts/<name.lua> so git drops it)");
          }
          const core = need("serverContainer");
          const agentDir = need("agentScriptsDir");
          need("consoleCommand");
          await run(core, ["rm", "-f", `${agentDir}/${n}`], { signal });
          const still = settings.scriptsDir !== undefined && (await exists(join(settings.scriptsDir, n)));
          const out = [
            `removed ${n} from the server${still ? ` — scripts/${n} still exists; delete it too or the next sync reinstalls it` : ""}`,
          ];
          out.push(...(await regenerateInitAndReload(signal)));
          return out.join("\n");
        }
        default:
          throw new Refusal(SCRIPT_USAGE);
      }
    },

    async find(opts, signal) {
      const pattern = opts.pattern;
      if (typeof pattern !== "string" || pattern === "") {
        throw new Refusal("usage: find <pattern> [path] [max]   (pattern is a fixed string unless regex is true)");
      }
      if (/[\r\n]/.test(pattern)) throw new Refusal("pattern must be one line");
      if (opts.regex !== undefined && typeof opts.regex !== "boolean") throw new Refusal("regex must be true or false");
      const max = opts.max === undefined ? FIND_DEFAULT_MAX : opts.max;
      if (typeof max !== "number" || !Number.isInteger(max) || max < 1) {
        throw new Refusal("max must be a whole number of lines, 1 or more");
      }
      const sub = findSubpath(opts.path);
      const core = need("serverContainer");
      const root = posix.join(settings.coreDir, "scripts");
      const target = sub ? posix.join(root, sub) : root;
      // An argv, never a shell string: the pattern and path reach grep as-is.
      const cmd = ["grep", "-rnI", opts.regex === true ? "-E" : "-F", "-e", pattern, "--", target];
      const r = await run(core, cmd, { signal, timeoutMs: FIND_TIMEOUT_MS, allowFail: true });
      if (r.code === 1) return `(no match for ${JSON.stringify(pattern)} under scripts/${sub})`;
      const lines = formatFindLines(r.stdout, root);
      // Exit 2 is an error, but grep still prints what it found elsewhere.
      if (r.code !== 0 && !lines.length) throw new Refusal(`grep exited ${r.code}: ${clip(r.stderr || r.stdout)}`, 5);
      const out = lines.slice(0, max);
      if (lines.length > max) {
        out.push(`(${lines.length - max} more line(s) not shown; narrow the pattern or path, or raise max)`);
      }
      if (r.code !== 0) out.push(`(grep exited ${r.code}: ${clip(r.stderr, 300)})`);
      return out.join("\n");
    },

    async sql(query, signal) {
      const q = typeof query === "string" ? query.trim() : "";
      if (!q) throw new Refusal(`usage: sql "<query>"   (database ${settings.databaseName}, as root)`);
      const DB = need("databaseContainer");
      const { env, db } = dbShellArgs();
      const r = await run(
        DB,
        ["sh", "-c", `mariadb -u root -p"$${env}" --table ${db}`],
        { signal, input: q.endsWith(";") ? q : `${q};`, allowFail: true },
      );
      const out = (r.stdout + r.stderr).trim();
      if (r.code === 0) return out || "(ok, no rows)";
      return out ? `${out}\n(mariadb exited ${r.code})` : `(mariadb exited ${r.code} with no output)`;
    },

    async save(signal) {
      need("serverContainer");
      return (await saveLines(signal)) ?? "(save sent; no completion line within 120 s)";
    },

    async backup(label, signal) {
      const CORE = need("serverContainer");
      const DB = need("databaseContainer");
      const backupsDir = need("backupsDir");
      need("consoleCommand");
      const { env, db } = dbShellArgs();
      const clean = (typeof label === "string" ? label : "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      const saved = await saveLines(signal);
      const stamp = clock.iso().replace(/[:.]/g, "-").slice(0, 19) + (clean ? `-${clean}` : "");
      const dir = posix.join(backupsDir, stamp);
      const sqlName = `${db}.sql`;
      const out = [`backup ${dir}`, `  save: ${saved ? saved.replace(/\n/g, "\n        ") : "no completion line within 120 s"}`];
      await run(CORE, ["mkdir", "-p", dir], { signal });

      // World: the Berkeley DB object databases. __db.* are the environment's
      // region files, rewritten constantly while core3 runs and rebuilt on
      // start; they are not world data.
      let world: BackupPart;
      const tgz = `${dir}/world.tgz`;
      const tar = await run(
        CORE,
        ["tar", "czf", tgz, "--exclude=__db.*", "-C", settings.coreDir, "databases"],
        { signal, timeoutMs: TAR_TIMEOUT_MS, allowFail: true },
      );
      const tarMsg = clip(tar.stderr || tar.stdout, 600);
      if (tar.code === 0) {
        world = "ok";
        out.push("  world.tgz: ok");
      } else if (tar.code === 1) {
        // GNU tar exit 1: some file changed while it was read. The archive is
        // still complete if gzip can read it to the end.
        const check = await run(CORE, ["gzip", "-t", tgz], { signal, timeoutMs: TAR_TIMEOUT_MS, allowFail: true });
        if (check.code === 0) {
          world = "warning";
          out.push(`  world.tgz: ok, with a warning (tar exit 1, files changed while read): ${tarMsg}`);
        } else {
          world = "failed";
          out.push(`  world.tgz: FAILED (tar exit 1 and the archive does not read back: ${clip(check.stderr || check.stdout, 300)}): ${tarMsg}`);
        }
      } else {
        world = "failed";
        out.push(`  world.tgz: FAILED (tar exit ${tar.code}): ${tarMsg}`);
      }

      // MariaDB: always taken, whatever the tar step did.
      let dump: BackupPart;
      const dumped = await run(
        DB,
        ["sh", "-c", `mariadb-dump -u root -p"$${env}" --single-transaction ${db}`],
        { signal, timeoutMs: DUMP_TIMEOUT_MS, allowFail: true },
      );
      if (dumped.code !== 0) {
        dump = "failed";
        out.push(`  ${sqlName}: FAILED (mariadb-dump exit ${dumped.code}): ${clip(dumped.stderr || dumped.stdout, 600)}`);
      } else {
        const wrote = await run(CORE, ["sh", "-c", 'cat > "$1"', "sh", `${dir}/${sqlName}`], {
          signal,
          timeoutMs: DUMP_TIMEOUT_MS,
          input: dumped.stdoutBytes,
          allowFail: true,
        });
        if (wrote.code === 0) {
          dump = "ok";
          out.push(`  ${sqlName}: ok (${dumped.stdoutBytes.length} bytes)`);
        } else {
          dump = "failed";
          out.push(`  ${sqlName}: FAILED (write exit ${wrote.code}): ${clip(wrote.stderr || wrote.stdout, 600)}`);
        }
      }

      const complete = world !== "failed" && dump !== "failed";
      lastBackup = { at: clock.now(), dir, world, dump };
      if (complete) {
        await run(
          CORE,
          ["sh", "-c", `cd "$1" && ls -1d */ | sort | head -n -${KEEP_BACKUPS} | xargs -r rm -rf`, "sh", backupsDir],
          { signal, allowFail: true },
        );
      }
      const listing = await run(CORE, ["sh", "-c", 'du -sh "$1"; echo; ls -1 "$2"', "sh", dir, backupsDir], {
        signal,
        allowFail: true,
      });
      out.push("", listing.stdout.trim());
      out.push(
        complete
          ? `backup complete; newest ${KEEP_BACKUPS} kept`
          : "backup INCOMPLETE: older backups were not pruned, and restart will not accept this one",
      );
      return out.join("\n");
    },

    async restart(action, signal) {
      if (action !== "stop" && action !== "start" && action !== "restart") {
        throw new Refusal("usage: stop | start | restart");
      }
      const CORE = need("serverContainer");
      const state = await inspect(CORE, signal);
      if (state.status === "missing") throw new Refusal(`${CORE} is missing`, 3);
      if (action !== "start" && state.status === "running") {
        // Guard: a stop kicks everyone and is the point where an unsaved or
        // corrupt world would be lost.
        if (settings.onlineFile === undefined) {
          throw new Refusal(
            `refused: cannot tell who is online (config onlineFile is not set); ${action} needs nobody online`,
            3,
          );
        }
        const who = await readWho(signal);
        if (!who) {
          throw new Refusal(
            `refused: cannot tell who is online (${onlinePath()} not readable); ${action} needs nobody online`,
            3,
          );
        }
        if (who.clients.length) {
          const names = who.clients.map((c) => c.firstName ?? "?").join(", ");
          throw new Refusal(`refused: ${who.clients.length} player(s) online (${names}); ${action} needs nobody online`, 3);
        }
        const b = lastBackup;
        const fresh = b && b.world !== "failed" && b.dump !== "failed" && clock.now() - b.at < BACKUP_MAX_AGE_MS;
        if (!fresh) {
          const why = !b
            ? "no backup taken by backup since this server started"
            : b.world === "failed" || b.dump === "failed"
              ? `the last backup (${b.dir}) is incomplete`
              : `the last backup (${b.dir}) is ${Math.round((clock.now() - b.at) / 60_000)} min old`;
          throw new Refusal(
            `refused: ${why}; run backup first (it must be complete and under ${BACKUP_MAX_AGE_MS / 60_000} min old)`,
            3,
          );
        }
      }

      const since = clock.iso();
      if (action === "stop") {
        const r = await docker.lifecycle(CORE, "stop", STOP_GRACE_S, call(signal, STOP_TIMEOUT_MS));
        return r.changed
          ? `${CORE} stopped (graceful stop, up to ${STOP_GRACE_S} s)`
          : `${CORE} was already stopped`;
      }
      if (action === "start") {
        const r = await docker.lifecycle(CORE, "start", undefined, call(signal));
        if (!r.changed) return `${CORE} is already running`;
      } else {
        await docker.lifecycle(CORE, "restart", STOP_GRACE_S, call(signal, STOP_TIMEOUT_MS));
      }
      const out: string[] = [];
      const ok = await waitReady(CORE, since, out, signal);
      out.push(ok ? `${CORE} is READY` : `${CORE} did not report READY within 10 min — logs since=15m`);
      return out.join("\n");
    },

    lastBackup() {
      return lastBackup;
    },

    read: (path, fromLine, maxLines, signal) => gm().read(path, fromLine, maxLines, signal),
    eval: (params, signal) => gm().eval(params, signal),
    undo: (id, signal) => gm().undo(id, signal),
    history: (limit, signal) => gm().history(limit, signal),
    override: (action, path, content, signal) => gm().override(action, path, content, signal),
    tell: (name, text, signal) => gm().tell(name, text, signal),
    guardedSql: (query, write, signal) => gm().sql(query, write, signal),
    act: (what, code, opts, signal) => gm().act(what, code, opts, signal),
    scriptExists: (rel, signal) => gm().scriptExists(rel, signal),
    mobileExists: (name, signal) => gm().mobileExists(name, signal),
  };

  return api;
}
