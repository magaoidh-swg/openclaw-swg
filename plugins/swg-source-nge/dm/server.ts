import { posix } from "node:path";
import type { ContainerState, DockerCall, DockerClient, ExecOptions, ExecResult } from "../../../packages/docker-engine/docker.js";
import type { BackupRecordBase, FindOptions, LogsOptions, ServerDriver } from "../../../packages/server-driver/driver.js";
import { dockerSince, parseLogLines, resolveSince } from "../../../packages/server-driver/logs.js";
import {
  CHAT_NOISE,
  cleanSqlOutput,
  consoleLine,
  formatGrepLines,
  formatOnline,
  lastReadiness,
  parseAvatars,
  parseEnumerate,
  readOnlyQuery,
  Refusal,
  replayOnline,
  rootedPath,
  sqlScript,
  type OnlineReplay,
} from "./parse.js";

export { Refusal };

/**
 * The SWG Source (swg-main) driver over the Docker Engine socket, read-only
 * part (openclaw-swg #28): status, online, logs, console (read-only commands),
 * sql (read-only), find, read.
 *
 * Nothing here names a deployment: container names and the database connect
 * string come from NgeSettings. Paths inside the server image default to the
 * upstream swg-main Docker layout (/swg-main, its chat/ and exe/linux/).
 */

export interface NgeSettings {
  /** Docker container of the cluster (LoginServer, TaskManager and everything it starts, stationchat). No default. */
  serverContainer?: string;
  /** Docker container of Oracle. No default. */
  databaseContainer?: string;
  /** sqlplus connect string inside the database container, e.g. user/password@localhost/FREEPDB1. No default. */
  dbConnect?: string;
  socketPath: string;
  requestTimeoutMs: number;
  /** The swg-main checkout inside the server container (default /swg-main). */
  swgMainDir: string;
  /** CentralServer's console address and port inside the server container (default 127.0.0.1:61000). */
  consoleAddress: string;
  consolePort: number;
  /** The line CentralServer prints when every server is up (default "Cluster swg is ready for players"). */
  readyLine: string;
  /** stationchat's log and database, relative to swgMainDir unless absolute. */
  chatLog: string;
  chatDb: string;
  /** Top-level folders of swgMainDir that nge_find and nge_read may look in. */
  readRoots: string[];
  /** Where nge_find searches when no path is given, relative to swgMainDir. */
  findDefaultPath: string;
}

export const REQUIRED_KEYS = {
  serverContainer: "the Docker container name of the SWG Source cluster",
  databaseContainer: "the Docker container name of the Oracle database",
  dbConnect: "the sqlplus connect string inside the database container (user/password@localhost/FREEPDB1)",
} as const;

export type RequiredKey = keyof typeof REQUIRED_KEYS;

export function missingConfig(key: RequiredKey): Refusal {
  return new Refusal(`swg-source-nge config ${key} is not set (${REQUIRED_KEYS[key]}); set plugins.entries.swg-source-nge.config.${key}`);
}

export const FIND_DEFAULT_MAX = 50;
export const READ_MAX_LINES = 400;
const FIND_TIMEOUT_MS = 120_000;
const CONSOLE_TIMEOUT_S = 20;
const SQL_TIMEOUT_MS = 60_000;
/** Chat-log lines nge_logs source=chat reads before filtering. */
const CHAT_TAIL = 20_000;

export interface Clock {
  now(): number;
}

export const realClock: Clock = { now: () => Date.now() };

export interface NgeLogsOptions extends LogsOptions {
  /** server (docker logs, default) or chat (stationchat's log). */
  source?: unknown;
}

/** The NGE driver: the shared ServerDriver calls plus the read-only console. */
export interface NgeServer extends ServerDriver<BackupRecordBase> {
  logs(opts: NgeLogsOptions, signal?: AbortSignal): Promise<string>;
  console(command: unknown, signal?: AbortSignal): Promise<string>;
}

function clip(text: string, max = 1500): string {
  return text.trim().slice(0, max);
}

/**
 * The console exec: ServerConsole reads one line on stdin, sends it to
 * CentralServer, prints the reply and exits. Arguments are positional so
 * nothing from the agent is parsed by the shell.
 */
const CONSOLE_SH =
  'cd "$1/exe/linux" && printf "%s\\n" "$2" | timeout "$3" ./bin/ServerConsole -- -s ServerConsole serverAddress="$4" serverPort="$5"';

export function createServer(settings: NgeSettings, docker: DockerClient, clock: Clock = realClock): NgeServer {
  function need<K extends RequiredKey>(key: K): NonNullable<NgeSettings[K]> {
    const value = settings[key];
    if (value === undefined) throw missingConfig(key);
    return value as NonNullable<NgeSettings[K]>;
  }

  const inMain = (p: string) => (posix.isAbsolute(p) ? p : posix.join(settings.swgMainDir, p));

  const call = (signal?: AbortSignal, timeoutMs?: number): DockerCall | undefined => {
    if (!signal && timeoutMs === undefined) return undefined;
    const c: DockerCall = {};
    if (signal) c.signal = signal;
    if (timeoutMs !== undefined) c.timeoutMs = timeoutMs;
    return c;
  };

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
    const name = need("serverContainer");
    const s = await docker.inspect(name, call(signal));
    if (s.status !== "running") throw new Refusal(`${name} is ${s.status}`, 3);
    return name;
  }

  async function consoleRaw(line: string, signal?: AbortSignal): Promise<string> {
    const name = need("serverContainer");
    const r = await run(
      name,
      ["sh", "-c", CONSOLE_SH, "sh", settings.swgMainDir, line, String(CONSOLE_TIMEOUT_S), settings.consoleAddress, String(settings.consolePort)],
      { signal, timeoutMs: (CONSOLE_TIMEOUT_S + 10) * 1000, allowFail: true },
    );
    if (r.code === 124) throw new Refusal(`console did not answer "${line}" within ${CONSOLE_TIMEOUT_S}s`, 5);
    if (r.code !== 0) throw new Refusal(`console exited ${r.code}: ${clip(r.stderr || r.stdout)}`, 5);
    return r.stdout.trim();
  }

  async function sqlRaw(q: string, signal?: AbortSignal): Promise<{ code: number; out: string }> {
    const db = need("databaseContainer");
    const connect = need("dbConnect");
    // -L: one login attempt, no prompt. -S: silent banner. The script is stdin.
    const r = await run(db, ["sqlplus", "-S", "-L", connect], {
      signal,
      timeoutMs: SQL_TIMEOUT_MS,
      input: sqlScript(q),
      allowFail: true,
    });
    return { code: r.code, out: cleanSqlOutput(r.stdout + r.stderr) };
  }

  async function online(signal?: AbortSignal): Promise<OnlineReplay> {
    const name = need("serverContainer");
    const log = await run(
      name,
      ["grep", "-E", "Registrar listening|LOGINAVATAR request|LOGOUTAVATAR request", "--", inMain(settings.chatLog)],
      { signal, allowFail: true },
    );
    if (log.code > 1) throw new Refusal(`cannot read the chat log ${settings.chatLog}: ${clip(log.stderr)}`, 5);
    const avatars = await run(
      name,
      ["sqlite3", inMain(settings.chatDb), "select id || '|' || name from avatar;"],
      { signal, allowFail: true },
    );
    if (avatars.code !== 0) throw new Refusal(`cannot read the chat database ${settings.chatDb}: ${clip(avatars.stderr)}`, 5);
    return replayOnline(log.stdout, parseAvatars(avatars.stdout));
  }

  async function logLinesSince(container: string, since: string, signal?: AbortSignal): Promise<string[]> {
    const r = await docker.logs(container, dockerSince(since), call(signal));
    return parseLogLines(r.stdout, r.stderr, since);
  }

  function refuse(what: string, why: string): never {
    throw new Refusal(`${what} is not available yet: ${why}`, 4);
  }

  return {
    async status(signal) {
      const lines: string[] = [];
      const serverName = settings.serverContainer;
      const dbName = settings.databaseContainer;
      let server: ContainerState | null = null;
      if (!serverName) lines.push("cluster: not configured (set config serverContainer)");
      else {
        server = await docker.inspect(serverName, call(signal));
        let head = `${serverName}: ${server.status}`;
        if (server.startedAt) head += ` since ${server.startedAt}`;
        if (server.restarts) head += `, ${server.restarts} restarts`;
        lines.push(head);
        if (server.image) lines.push(`  image ${server.image}`);
      }
      let db: ContainerState | null = null;
      if (!dbName) lines.push("database: not configured (set config databaseContainer)");
      else {
        db = await docker.inspect(dbName, call(signal));
        lines.push(`${dbName}: ${db.status}`);
      }
      if (serverName && server?.status === "running") {
        const part = async (label: string, fn: () => Promise<string>) => {
          try {
            lines.push(`  ${label}: ${await fn()}`);
          } catch (e) {
            lines.push(`  ${label}: unknown (${e instanceof Error ? e.message : String(e)})`);
          }
        };
        await part("cluster", async () => {
          const since = server?.startedAt && !server.startedAt.startsWith("0001") ? server.startedAt : "0";
          const r = lastReadiness(await logLinesSince(serverName, since, signal), settings.readyLine);
          return r.state === "unknown" ? "no readiness line yet" : r.state;
        });
        await part("central", async () => {
          const state = await consoleRaw("runState", signal);
          const planets = await consoleRaw("getPlanetServersCount", signal);
          const games = parseEnumerate(await consoleRaw("game enumerate", signal));
          const scenes = games.filter((g) => g.scene !== "database").length;
          return `${state || "?"}, ${planets || "?"} planet servers, ${scenes} game servers`;
        });
        await part("online", async () => {
          const r = await online(signal);
          return r.online.length ? `${r.online.length} (${r.online.map((a) => a.name).join(", ")})` : "nobody";
        });
      }
      if (dbName && db?.status === "running" && settings.dbConnect) {
        try {
          const r = await sqlRaw("select to_char(last_save_timestamp, 'YYYY-MM-DD HH24:MI:SS') last_save from clock", signal);
          const m = /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.exec(r.out);
          lines.push(`  last world save: ${r.code === 0 && m ? m[0] : `unknown (${clip(r.out, 200)})`}`);
        } catch (e) {
          lines.push(`  last world save: unknown (${e instanceof Error ? e.message : String(e)})`);
        }
      }
      return lines.join("\n");
    },

    async online(signal) {
      await requireRunning(signal);
      return formatOnline(await online(signal));
    },

    async logs(opts, signal) {
      const name = need("serverContainer");
      const source = opts.source === undefined ? "server" : opts.source;
      if (source !== "server" && source !== "chat") throw new Refusal('source must be "server" or "chat"');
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
      let lines: string[];
      if (source === "chat") {
        // The chat log has its own local-time stamps; `since` does not apply.
        const r = await run(name, ["tail", "-n", String(CHAT_TAIL), "--", inMain(settings.chatLog)], { signal, allowFail: true });
        if (r.code !== 0) throw new Refusal(`cannot read the chat log ${settings.chatLog}: ${clip(r.stderr)}`, 5);
        lines = r.stdout.split("\n").filter((l) => l.trim() && !CHAT_NOISE.test(l));
      } else {
        const sinceRaw = opts.since === undefined ? "10m" : opts.since;
        if (typeof sinceRaw !== "string") throw new Refusal("since must be a string like 10m, 1h30m, or an ISO time");
        const since = resolveSince(sinceRaw, clock.now());
        if (!since) throw new Refusal(`since "${sinceRaw}" is not a duration (10m, 1h30m, 45s) or a time`);
        lines = await logLinesSince(name, since, signal);
      }
      if (grep) lines = lines.filter((l) => (grep as RegExp).test(l));
      return lines.slice(-tail).join("\n") || "(nothing)";
    },

    async console(command, signal) {
      const line = consoleLine(command);
      await requireRunning(signal);
      return (await consoleRaw(line, signal)) || "(no reply)";
    },

    async find(opts: FindOptions, signal) {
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
      const sub =
        opts.path === undefined || opts.path === ""
          ? settings.findDefaultPath
          : rootedPath(opts.path, settings.readRoots, "path");
      const name = need("serverContainer");
      const target = posix.join(settings.swgMainDir, sub);
      // An argv, never a shell string: the pattern and path reach grep as-is.
      // Compiled Java (.class) and binary IFFs are skipped; sources and .tab are text.
      const cmd = ["grep", "-rnI", "--exclude=*.class", opts.regex === true ? "-E" : "-F", "-e", pattern, "--", target];
      const r = await run(name, cmd, { signal, timeoutMs: FIND_TIMEOUT_MS, allowFail: true });
      if (r.code === 1) return `(no match for ${JSON.stringify(pattern)} under ${sub})`;
      const lines = formatGrepLines(r.stdout, settings.swgMainDir);
      if (r.code !== 0 && !lines.length) throw new Refusal(`grep exited ${r.code}: ${clip(r.stderr || r.stdout)}`, 5);
      const out = lines.slice(0, max);
      if (lines.length > max) out.push(`(${lines.length - max} more line(s) not shown; narrow the pattern or path, or raise max)`);
      if (r.code !== 0) out.push(`(grep exited ${r.code}: ${clip(r.stderr, 300)})`);
      return out.join("\n");
    },

    async read(path, fromLine, maxLines, signal) {
      const rel = rootedPath(path, settings.readRoots, "path");
      const from = fromLine === undefined ? 1 : fromLine;
      const count = maxLines === undefined ? READ_MAX_LINES : maxLines;
      if (typeof from !== "number" || !Number.isInteger(from) || from < 1) throw new Refusal("from_line must be 1 or more");
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > READ_MAX_LINES) {
        throw new Refusal(`max_lines must be between 1 and ${READ_MAX_LINES}`);
      }
      const name = need("serverContainer");
      const abs = posix.join(settings.swgMainDir, rel);
      const to = from + count - 1;
      // awk prints the range, then the file's line count on a line of its own
      // (print always ends the line, even when the file's last line has no newline).
      const r = await run(
        name,
        ["awk", "-v", `a=${from}`, "-v", `b=${to}`, "NR >= a && NR <= b { print } END { print NR }", abs],
        { signal, allowFail: true },
      );
      if (r.code !== 0) throw new Refusal(`cannot read ${rel}: ${clip(r.stderr || r.stdout, 300)}`, 5);
      const all = (r.stdout.endsWith("\n") ? r.stdout.slice(0, -1) : r.stdout).split("\n");
      const total = Number(all.pop() ?? "0") || 0;
      const shown = all;
      if (!total) return `${rel}: (empty file)`;
      if (from > total) return `${rel}: only ${total} line(s)`;
      const width = String(from + shown.length - 1).length;
      const numbered = shown.map((line, i) => `${String(from + i).padStart(width)}  ${line}`);
      const end = from + shown.length - 1;
      numbered.unshift(`${rel} lines ${from}-${end} of ${total}`);
      if (end < total) numbered.push(`(more: from_line=${end + 1})`);
      return numbered.join("\n");
    },

    async sql(query, signal) {
      const q = readOnlyQuery(query);
      const r = await sqlRaw(q, signal);
      if (r.code === 0) return r.out || "(no rows)";
      return r.out ? `${r.out}\n(sqlplus exited ${r.code})` : `(sqlplus exited ${r.code} with no output)`;
    },

    async save() {
      refuse(
        "an on-demand save",
        "the NGE console has no save command (only the in-game god command /server startSave). The cluster saves on its own schedule; nge_status shows the last save. A save verb arrives with the agent bridge (openclaw-swg #29).",
      );
    },

    async backup() {
      refuse("nge_backup", "Oracle Data Pump needs a backups volume on the database container first (openclaw-swg #28, second part).");
    },

    async restart() {
      refuse("nge_restart", "it needs nge_backup for its fresh-backup guard (openclaw-swg #28, second part).");
    },

    lastBackup() {
      return null;
    },
  };
}
