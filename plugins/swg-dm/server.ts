import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ContainerState, DockerCall, DockerClient, ExecOptions, ExecResult } from "./docker.js";
import { formatOnline, formatStatus, parseLogLines, parseWho, type Who } from "./format.js";

/**
 * Every swg.mjs command, as plugin calls over the Docker Engine socket:
 * status, online, lua (0.1.0), and script, sql, save, backup,
 * stop/start/restart, logs, console (0.2.0).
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
  serverContainer: string;
  databaseContainer: string;
  socketPath: string;
  requestTimeoutMs: number;
  luaWaitMs: number;
  pollIntervalMs: number;
  /** Source of the agent's own Lua modules, read by the gateway process. */
  scriptsDir: string;
}

/** Where the server loads the agent's Lua from (a bind mount in the stack). */
export const AGENT_DIR = "/core3/bin/scripts/custom_scripts/agent";
export const BACKUPS_DIR = "/backups";
export const KEEP_BACKUPS = 10;
/** swg_restart refuses to stop a running server without a backup this recent. */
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

export const LUA_USAGE =
  "usage: lua <function> [args...]   e.g. lua grantSkill Dele combat_brawler_master\n       lua <Module:function> [args...] for a function outside SwgAgent";
export const SCRIPT_USAGE = "usage: script list | cat <name.lua> | put <name.lua> | sync | rm <name.lua>";
export const SCRIPT_NAME = /^[A-Za-z0-9_-]+\.lua$/;

const LUA_END =
  /runLuaFunction .*result=|Failed to runLuaFunction|Exception in runLuaFunction|Usage: runLuaFunction/;
const LUA_SHOW = /\[SwgAgent\]|runLuaFunction|Lua|lua|ERROR|error/;
const SAVE_END = /backup finished|master transaction commited/;

/**
 * Docker's `since` is an integer second. swg.mjs subtracts one second, then
 * `parseLogLines` drops anything older than the exact timestamp.
 */
export function dockerSince(since: string): string {
  if (/^\d{4}-\d\d-\d\dT/.test(since)) {
    const exact = Date.parse(since);
    if (!Number.isNaN(exact)) return String(Math.floor((exact - 1000) / 1000));
  }
  return since;
}

const DURATION_UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

/**
 * `docker logs --since` takes an RFC 3339 time, a Unix time, or a Go duration
 * (`10m`, `1h30m`), and the CLI turns a duration into a time before calling
 * the API. The API itself takes only a Unix time, so this does the CLI's part.
 * Returns an ISO time, or null if the text is none of those.
 */
export function resolveSince(since: string, nowMs: number): string | null {
  const text = since.trim();
  if (/^\d{4}-\d\d-\d\dT/.test(text)) return Number.isNaN(Date.parse(text)) ? null : text;
  if (/^\d+(\.\d+)?$/.test(text)) return new Date(Number(text) * 1000).toISOString();
  if (!/^(\d+(\.\d+)?(ms|s|m|h))+$/.test(text)) return null;
  let ms = 0;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)) {
    ms += Number(m[1]) * (DURATION_UNITS[m[2] ?? "s"] ?? 0);
  }
  return new Date(nowMs - ms).toISOString();
}

export type BackupPart = "ok" | "warning" | "failed";

export interface BackupRecord {
  at: number;
  dir: string;
  world: BackupPart;
  dump: BackupPart;
}

export interface LogsOptions {
  since?: unknown;
  tail?: unknown;
  grep?: unknown;
}

export interface SwgServer {
  status(signal?: AbortSignal): Promise<string>;
  online(signal?: AbortSignal): Promise<string>;
  lua(name: unknown, args: unknown, signal?: AbortSignal): Promise<string>;
  console(command: unknown, args: unknown, signal?: AbortSignal): Promise<string>;
  logs(opts: LogsOptions, signal?: AbortSignal): Promise<string>;
  script(action: unknown, name: unknown, signal?: AbortSignal): Promise<string>;
  sql(query: unknown, signal?: AbortSignal): Promise<string>;
  save(signal?: AbortSignal): Promise<string>;
  backup(label: unknown, signal?: AbortSignal): Promise<string>;
  restart(action: unknown, signal?: AbortSignal): Promise<string>;
  /** The newest backup this server object took, complete or not. */
  lastBackup(): BackupRecord | null;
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
  const CORE = settings.serverContainer;
  const DB = settings.databaseContainer;
  let lastBackup: BackupRecord | null = null;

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

  /** swg.mjs `docker(args)`: throws on a non-zero exit unless allowFail. */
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

  async function requireRunning(signal?: AbortSignal): Promise<void> {
    const s = await inspect(CORE, signal);
    if (s.status !== "running") {
      throw new Refusal(`${CORE} is ${s.status}; start it first (swg_restart action=start)`, 3);
    }
  }

  async function readWho(signal?: AbortSignal): Promise<Who | null> {
    const r = await docker.exec(CORE, ["cat", "log/who.json"], call(signal));
    if (r.code !== 0) return null;
    return parseWho(r.stdout);
  }

  async function consoleCmd(
    line: string,
    waitMs: number,
    done: ((l: string) => boolean) | undefined,
    signal?: AbortSignal,
  ): Promise<string[]> {
    await requireRunning(signal);
    if (/[\r\n]/.test(line)) throw new Refusal("console commands are one line");
    const since = clock.iso();
    const execed = await docker.exec(CORE, ["core3-console", line], call(signal));
    if (execed.code !== 0) {
      throw new Refusal(`docker exec ${CORE} exited ${execed.code}: ${clip(execed.stderr || execed.stdout)}`, 5);
    }
    const deadline = clock.now() + waitMs;
    let lines: string[] = [];
    while (clock.now() < deadline) {
      if (signal?.aborted) throw new Refusal("aborted");
      await clock.sleep(settings.pollIntervalMs);
      if (signal?.aborted) throw new Refusal("aborted");
      lines = await logsSince(CORE, since, signal);
      if (done && lines.some(done)) break;
    }
    return lines;
  }

  // ── scripts ────────────────────────────────────────────────────────────────

  async function agentFiles(signal?: AbortSignal): Promise<string[]> {
    const r = await run(CORE, ["ls", "-1", AGENT_DIR], { signal, allowFail: true });
    return r.stdout.split("\n").filter((f) => f.endsWith(".lua"));
  }

  /** Syntax-check scripts/<name> with luac inside the server, then install it. */
  async function install(name: string, signal?: AbortSignal): Promise<string> {
    const src = join(settings.scriptsDir, name);
    let code: string;
    try {
      code = await readFile(src, "utf8");
    } catch {
      throw new Refusal(`${src} does not exist — write the module there first`);
    }
    const tmp = `/tmp/swg-agent-${process.pid}-${clock.now()}.lua`;
    await run(CORE, ["sh", "-c", 'cat > "$1"', "sh", tmp], { signal, input: code });
    const chk = await run(CORE, ["luac5.3", "-p", tmp], { signal, allowFail: true });
    if (chk.code !== 0) {
      await run(CORE, ["rm", "-f", tmp], { signal, allowFail: true });
      throw new Refusal(`${name}: syntax error, NOT installed:\n${(chk.stderr || chk.stdout).trim().replace(tmp, name)}`, 4);
    }
    await run(CORE, ["mv", tmp, `${AGENT_DIR}/${name}`], { signal });
    return `installed ${name} (${code.length} bytes, syntax OK)`;
  }

  async function regenerateInitAndReload(signal?: AbortSignal): Promise<string[]> {
    const files = (await agentFiles(signal)).filter((f) => f !== "init.lua").sort();
    const body = [
      "-- Generated by swg.mjs: includes every other .lua file in this directory.",
      ...files.map((f) => `includeFile("../custom_scripts/agent/${f}")`),
      "",
    ].join("\n");
    await run(CORE, ["sh", "-c", 'cat > "$1"', "sh", `${AGENT_DIR}/init.lua`], { signal, input: body });
    const lines = await consoleCmd("reloadscreenplays", RELOAD_WAIT_MS, undefined, signal);
    const errs = lines.filter((l) => /error|running file/i.test(l));
    return [
      `init.lua includes ${files.length} file(s); screenplays reload requested (Lua instances pick it up on their next call)`,
      ...errs,
    ];
  }

  async function sourceScripts(): Promise<string[]> {
    try {
      const names = await readdir(settings.scriptsDir);
      return names.filter((f) => SCRIPT_NAME.test(f) && f !== "init.lua").sort();
    } catch {
      return [];
    }
  }

  // ── save and backup ────────────────────────────────────────────────────────

  async function saveLines(signal?: AbortSignal): Promise<string | null> {
    const lines = await consoleCmd("save", SAVE_WAIT_MS, (l) => SAVE_END.test(l), signal);
    const tail = lines.filter((l) => /ObjectManager|ObjectBroker/.test(l)).slice(-3);
    return tail.length ? tail.join("\n") : null;
  }

  async function waitReady(sinceIso: string, out: string[], signal?: AbortSignal): Promise<boolean> {
    const start = clock.now();
    const deadline = start + READY_WAIT_MS;
    while (clock.now() < deadline) {
      if (signal?.aborted) throw new Refusal("aborted");
      await clock.sleep(READY_POLL_MS);
      const lines = await logsSince(CORE, sinceIso, signal);
      if (lines.some((l) => l.trim() === "READY")) return true;
      const tre = lines.filter((l) => /waiting for TRE/.test(l)).pop();
      if (tre && clock.now() > start + TRE_GIVE_UP_MS) {
        out.push(tre);
        return false;
      }
    }
    return false;
  }

  return {
    async status(signal) {
      const core = await inspect(CORE, signal);
      const db = await inspect(DB, signal);
      let ready = false;
      let who: Who | null = null;
      if (core.status === "running") {
        if (core.startedAt) {
          const lines = await logsSince(CORE, core.startedAt, signal);
          ready = lines.some((l) => l.trim() === "READY");
        }
        who = await readWho(signal);
      }
      return formatStatus({ serverName: CORE, core, dbName: DB, db, ready, who });
    },

    async online(signal) {
      await requireRunning(signal);
      const who = await readWho(signal);
      if (!who) {
        throw new Refusal("log/who.json not readable yet (written every 15 s once the server is up)", 3);
      }
      return formatOnline(who);
    },

    async lua(name, args, signal) {
      if (typeof name !== "string" || !name) throw new Refusal(LUA_USAGE);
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
      const target = name.includes(":") ? name : `SwgAgent:${name}`;
      const line = [`runLuaFunction ${target}`, ...strings].join(":");
      const lines = await consoleCmd(line, settings.luaWaitMs, (l) => LUA_END.test(l), signal);
      const shown = lines.filter((l) => LUA_SHOW.test(l));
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
          "shutdown stops the server without the restart checks; use swg_restart action=stop (nobody online, fresh backup)",
        );
      }
      const lines = await consoleCmd(line, CONSOLE_WAIT_MS, undefined, signal);
      return lines.join("\n") || "(no output within 5 s — check: swg_logs since=1m)";
    },

    async logs(opts, signal) {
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
      let lines = await logsSince(CORE, since, signal);
      if (grep) lines = lines.filter((l) => (grep as RegExp).test(l));
      return lines.slice(-tail).join("\n") || "(nothing)";
    },

    async script(action, name, signal) {
      const n = typeof name === "string" ? name : "";
      switch (action) {
        case "list":
          return (await agentFiles(signal)).join("\n") || "(none)";
        case "cat": {
          if (!SCRIPT_NAME.test(n)) throw new Refusal("usage: script cat <name.lua>");
          return (await run(CORE, ["cat", `${AGENT_DIR}/${n}`], { signal })).stdout;
        }
        case "put": {
          if (!SCRIPT_NAME.test(n) || n === "init.lua") {
            throw new Refusal(
              "usage: script put <name.lua>   (installs scripts/<name.lua>; name: letters, digits, _ -; init.lua is generated)",
            );
          }
          const out = [await install(n, signal)];
          out.push(...(await regenerateInitAndReload(signal)));
          return out.join("\n");
        }
        case "sync": {
          // Make the server match scripts/: install every module, remove any the
          // workspace no longer has. Use after a rebuild or a restore.
          const want = await sourceScripts();
          const out: string[] = [];
          const failed: string[] = [];
          for (const f of want) {
            try {
              out.push(await install(f, signal));
            } catch (e) {
              if (!(e instanceof Refusal)) throw e;
              failed.push(f);
              out.push(e.message);
            }
          }
          for (const f of await agentFiles(signal)) {
            if (f !== "init.lua" && !want.includes(f)) {
              await run(CORE, ["rm", "-f", `${AGENT_DIR}/${f}`], { signal });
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
          await run(CORE, ["rm", "-f", `${AGENT_DIR}/${n}`], { signal });
          const still = await exists(join(settings.scriptsDir, n));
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

    async sql(query, signal) {
      const q = typeof query === "string" ? query.trim() : "";
      if (!q) throw new Refusal('usage: sql "<query>"   (database swgemu, as root)');
      const r = await run(
        DB,
        ["sh", "-c", 'mariadb -u root -p"$MARIADB_ROOT_PASSWORD" --table swgemu'],
        { signal, input: q.endsWith(";") ? q : `${q};`, allowFail: true },
      );
      const out = (r.stdout + r.stderr).trim();
      if (r.code === 0) return out || "(ok, no rows)";
      // swg.mjs prints the output and exits 1; say so in the text.
      return out ? `${out}\n(mariadb exited ${r.code})` : `(mariadb exited ${r.code} with no output)`;
    },

    async save(signal) {
      return (await saveLines(signal)) ?? "(save sent; no completion line within 120 s)";
    },

    async backup(label, signal) {
      const clean = (typeof label === "string" ? label : "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      const saved = await saveLines(signal);
      const stamp = clock.iso().replace(/[:.]/g, "-").slice(0, 19) + (clean ? `-${clean}` : "");
      const dir = `${BACKUPS_DIR}/${stamp}`;
      const out = [`backup ${dir}`, `  save: ${saved ? saved.replace(/\n/g, "\n        ") : "no completion line within 120 s"}`];
      await run(CORE, ["mkdir", "-p", dir], { signal });

      // World: the Berkeley DB object databases. __db.* are the environment's
      // region files, rewritten constantly while core3 runs and rebuilt on
      // start; they are not world data (#8).
      let world: BackupPart;
      const tgz = `${dir}/world.tgz`;
      const tar = await run(
        CORE,
        ["tar", "czf", tgz, "--exclude=__db.*", "-C", "/core3/bin", "databases"],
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
        ["sh", "-c", 'mariadb-dump -u root -p"$MARIADB_ROOT_PASSWORD" --single-transaction swgemu'],
        { signal, timeoutMs: DUMP_TIMEOUT_MS, allowFail: true },
      );
      if (dumped.code !== 0) {
        dump = "failed";
        out.push(`  swgemu.sql: FAILED (mariadb-dump exit ${dumped.code}): ${clip(dumped.stderr || dumped.stdout, 600)}`);
      } else {
        const wrote = await run(CORE, ["sh", "-c", 'cat > "$1"', "sh", `${dir}/swgemu.sql`], {
          signal,
          timeoutMs: DUMP_TIMEOUT_MS,
          input: dumped.stdoutBytes,
          allowFail: true,
        });
        if (wrote.code === 0) {
          dump = "ok";
          out.push(`  swgemu.sql: ok (${dumped.stdoutBytes.length} bytes)`);
        } else {
          dump = "failed";
          out.push(`  swgemu.sql: FAILED (write exit ${wrote.code}): ${clip(wrote.stderr || wrote.stdout, 600)}`);
        }
      }

      const complete = world !== "failed" && dump !== "failed";
      lastBackup = { at: clock.now(), dir, world, dump };
      if (complete) {
        await run(
          CORE,
          ["sh", "-c", `cd ${BACKUPS_DIR} && ls -1d */ | sort | head -n -${KEEP_BACKUPS} | xargs -r rm -rf`],
          { signal, allowFail: true },
        );
      }
      const listing = await run(CORE, ["sh", "-c", 'du -sh "$1"; echo; ls -1 "$2"', "sh", dir, BACKUPS_DIR], {
        signal,
        allowFail: true,
      });
      out.push("", listing.stdout.trim());
      out.push(
        complete
          ? `backup complete; newest ${KEEP_BACKUPS} kept`
          : "backup INCOMPLETE: older backups were not pruned, and swg_restart will not accept this one",
      );
      return out.join("\n");
    },

    async restart(action, signal) {
      if (action !== "stop" && action !== "start" && action !== "restart") {
        throw new Refusal("usage: stop | start | restart");
      }
      const state = await inspect(CORE, signal);
      if (state.status === "missing") throw new Refusal(`${CORE} is missing`, 3);
      if (action !== "start" && state.status === "running") {
        // Guard: a stop kicks everyone and is the point where an unsaved or
        // corrupt world would be lost.
        const who = await readWho(signal);
        if (!who) {
          throw new Refusal(
            `refused: cannot tell who is online (log/who.json not readable); ${action} needs nobody online`,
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
            ? "no backup taken by swg_backup since the gateway started"
            : b.world === "failed" || b.dump === "failed"
              ? `the last backup (${b.dir}) is incomplete`
              : `the last backup (${b.dir}) is ${Math.round((clock.now() - b.at) / 60_000)} min old`;
          throw new Refusal(
            `refused: ${why}; run swg_backup first (it must be complete and under ${BACKUP_MAX_AGE_MS / 60_000} min old)`,
            3,
          );
        }
      }

      const since = clock.iso();
      if (action === "stop") {
        const r = await docker.lifecycle(CORE, "stop", STOP_GRACE_S, call(signal, STOP_TIMEOUT_MS));
        return r.changed
          ? `${CORE} stopped (world saved by the entrypoint's shutdown 0)`
          : `${CORE} was already stopped`;
      }
      if (action === "start") {
        const r = await docker.lifecycle(CORE, "start", undefined, call(signal));
        if (!r.changed) return `${CORE} is already running`;
      } else {
        await docker.lifecycle(CORE, "restart", STOP_GRACE_S, call(signal, STOP_TIMEOUT_MS));
      }
      const out: string[] = [];
      const ok = await waitReady(since, out, signal);
      out.push(ok ? `${CORE} is READY` : `${CORE} did not report READY within 10 min — swg_logs since=15m`);
      return out.join("\n");
    },

    lastBackup() {
      return lastBackup;
    },
  };
}
