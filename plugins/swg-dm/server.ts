import type { ContainerState, DockerCall, DockerClient } from "./docker.js";
import { formatOnline, formatStatus, parseLogLines, parseWho, type Who } from "./format.js";

/**
 * The three swg.mjs commands this release ports: status, online, lua.
 * Script install, sql, save, backup, stop, start, restart, logs, and the raw
 * console command are intentionally absent.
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
}

export const LUA_USAGE =
  "usage: lua <function> [args...]   e.g. lua grantSkill Dele combat_brawler_master\n       lua <Module:function> [args...] for a function outside SwgAgent";

const LUA_END =
  /runLuaFunction .*result=|Failed to runLuaFunction|Exception in runLuaFunction|Usage: runLuaFunction/;
const LUA_SHOW = /\[SwgAgent\]|runLuaFunction|Lua|lua|ERROR|error/;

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

export interface SwgServer {
  status(signal?: AbortSignal): Promise<string>;
  online(signal?: AbortSignal): Promise<string>;
  lua(name: unknown, args: unknown, signal?: AbortSignal): Promise<string>;
}

export function createServer(settings: SwgSettings, docker: DockerClient, clock: Clock = realClock): SwgServer {
  const call = (signal?: AbortSignal): DockerCall | undefined => (signal ? { signal } : undefined);

  async function inspect(name: string, signal?: AbortSignal): Promise<ContainerState> {
    return docker.inspect(name, call(signal));
  }

  async function logsSince(container: string, since: string, signal?: AbortSignal): Promise<string[]> {
    const r = await docker.logs(container, dockerSince(since), call(signal));
    return parseLogLines(r.stdout, r.stderr, since);
  }

  async function requireRunning(signal?: AbortSignal): Promise<void> {
    const s = await inspect(settings.serverContainer, signal);
    if (s.status !== "running") {
      throw new Refusal(`${settings.serverContainer} is ${s.status}; start it first (swg.mjs start)`, 3);
    }
  }

  async function readWho(signal?: AbortSignal): Promise<Who | null> {
    const r = await docker.exec(settings.serverContainer, ["cat", "log/who.json"], call(signal));
    if (r.code !== 0) return null;
    return parseWho(r.stdout);
  }

  async function consoleCmd(
    line: string,
    waitMs: number,
    done: (l: string) => boolean,
    signal?: AbortSignal,
  ): Promise<string[]> {
    await requireRunning(signal);
    if (/[\r\n]/.test(line)) throw new Refusal("console commands are one line");
    const since = clock.iso();
    const execed = await docker.exec(settings.serverContainer, ["core3-console", line], call(signal));
    if (execed.code !== 0) {
      throw new Refusal(
        `docker exec ${settings.serverContainer} exited ${execed.code}: ${(execed.stderr || execed.stdout).trim().slice(0, 1500)}`,
        5,
      );
    }
    const deadline = clock.now() + waitMs;
    let lines: string[] = [];
    while (clock.now() < deadline) {
      if (signal?.aborted) throw new Refusal("aborted");
      await clock.sleep(settings.pollIntervalMs);
      if (signal?.aborted) throw new Refusal("aborted");
      lines = await logsSince(settings.serverContainer, since, signal);
      if (lines.some(done)) break;
    }
    return lines;
  }

  return {
    async status(signal) {
      const core = await inspect(settings.serverContainer, signal);
      const db = await inspect(settings.databaseContainer, signal);
      let ready = false;
      let who: Who | null = null;
      if (core.status === "running") {
        if (core.startedAt) {
          const lines = await logsSince(settings.serverContainer, core.startedAt, signal);
          ready = lines.some((l) => l.trim() === "READY");
        }
        who = await readWho(signal);
      }
      return formatStatus({
        serverName: settings.serverContainer,
        core,
        dbName: settings.databaseContainer,
        db,
        ready,
        who,
      });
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
  };
}
