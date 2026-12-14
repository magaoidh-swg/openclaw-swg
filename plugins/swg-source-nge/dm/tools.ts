import type { OpenClawToolDefinition } from "openclaw/plugin-sdk/plugin-entry";
import type { DockerClient } from "../../../packages/docker-engine/docker.js";
import { CONSOLE_ALLOWED } from "./parse.js";
import { createServer, FIND_DEFAULT_MAX, READ_MAX_LINES, type Clock, type NgeServer, type NgeSettings } from "./server.js";

type PluginCfg = {
  serverContainer?: unknown;
  databaseContainer?: unknown;
  dbConnect?: unknown;
  socketPath?: unknown;
  requestTimeoutMs?: unknown;
  swgMainDir?: unknown;
  consoleAddress?: unknown;
  consolePort?: unknown;
  readyLine?: unknown;
  chatLog?: unknown;
  chatDb?: unknown;
  readRoots?: unknown;
  findDefaultPath?: unknown;
};

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function opt(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function dir(value: unknown, fallback: string): string {
  const s = opt(value);
  return s === undefined ? fallback : s.replace(/\/+$/, "") || "/";
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** The swg-main folders nge_find and nge_read look in by default: scripts and data, configs, server data. */
export const DEFAULT_READ_ROOTS = ["dsrc", "exe", "serverdata"];

/**
 * Plugin config to settings. Container names and the connect string name a
 * deployment and have no default; the tools that need them refuse until set.
 * The other defaults are the upstream swg-main Docker layout.
 */
export function resolveSettings(raw: unknown): NgeSettings {
  const cfg = (raw ?? {}) as PluginCfg;
  const roots = Array.isArray(cfg.readRoots)
    ? (cfg.readRoots as unknown[]).filter((v): v is string => typeof v === "string" && /^[A-Za-z0-9_.-]+$/.test(v) && v !== "..")
    : [];
  const settings: NgeSettings = {
    socketPath: str(cfg.socketPath, "/var/run/docker.sock"),
    requestTimeoutMs: num(cfg.requestTimeoutMs, 120_000),
    swgMainDir: dir(cfg.swgMainDir, "/swg-main"),
    consoleAddress: str(cfg.consoleAddress, "127.0.0.1"),
    consolePort: num(cfg.consolePort, 61000),
    readyLine: str(cfg.readyLine, "Cluster swg is ready for players"),
    chatLog: str(cfg.chatLog, "chat/var/log/swgchat.log"),
    chatDb: str(cfg.chatDb, "chat/var/stationapi/stationchat.db"),
    readRoots: roots.length ? roots : [...DEFAULT_READ_ROOTS],
    findDefaultPath: str(cfg.findDefaultPath, "dsrc/sku.0/sys.server/compiled/game").replace(/^\/+|\/+$/g, ""),
  };
  const serverContainer = opt(cfg.serverContainer);
  const databaseContainer = opt(cfg.databaseContainer);
  const dbConnect = opt(cfg.dbConnect);
  if (serverContainer) settings.serverContainer = serverContainer;
  if (databaseContainer) settings.databaseContainer = databaseContainer;
  if (dbConnect) settings.dbConnect = dbConnect;
  return settings;
}

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

const NO_PARAMS = { type: "object", additionalProperties: false, properties: {} };

type Run = (server: NgeServer, params: Record<string, unknown>, signal?: AbortSignal) => Promise<string>;

function tool(server: NgeServer, def: Omit<OpenClawToolDefinition, "execute" | "catalogMode">, runIt: Run): OpenClawToolDefinition {
  return {
    ...def,
    catalogMode: "direct-only",
    async execute(_id, params, signal) {
      try {
        return textResult(await runIt(server, params, signal));
      } catch (e) {
        return textResult(`error: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  };
}

export function createTools(settings: NgeSettings, docker: DockerClient, clock?: Clock): OpenClawToolDefinition[] {
  const server = createServer(settings, docker, clock);
  const roots = settings.readRoots.map((r) => `${r}/`).join(", ");
  return [
    tool(
      server,
      {
        name: "nge_status",
        label: "Server status",
        description: [
          "Read-only. Report the SWG Source (NGE) cluster and Oracle containers: status, image, restarts; whether the cluster is ready for players (its last readiness line); CentralServer's run state with the planet and game server counts; who is online; and when the world was last saved to Oracle.",
          "Each part says `unknown (...)` with the reason when it cannot be read. Changes nothing.",
        ].join("\n"),
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.status(signal),
    ),
    tool(
      server,
      {
        name: "nge_online",
        label: "Who is online",
        description: [
          "Read-only. Characters in the world now, with the time each entered (chat-log time).",
          "The NGE server keeps no online flag in Oracle, so this replays stationchat's log: a character is online from its LOGINAVATAR line until the LOGOUTAVATAR line for its avatar id; a stationchat restart means everyone left. Names are as stationchat has them (first name, lower case).",
        ].join("\n"),
        parameters: NO_PARAMS,
      },
      (s, _p, signal) => s.online(signal),
    ),
    tool(
      server,
      {
        name: "nge_logs",
        label: "Server logs",
        description: [
          "Read-only. Recent log lines.",
          "- source=server (default): the cluster container's log (startup, readiness, connections, crashes reported by TaskManager). Sparse: the per-server log files are off.",
          "- source=chat: stationchat's log (logins/logouts, tells, mail, rooms), without the ~2,000 harmless ROOM_ALREADYEXISTS lines it writes at startup. `since` does not apply to it; use tail and grep.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            source: { type: "string", enum: ["server", "chat"], description: "Which log. Default server." },
            since: { type: "string", description: "source=server only. How far back: a duration (10m, 1h30m, 45s) or an ISO time. Default 10m." },
            tail: { type: "integer", minimum: 1, description: "Keep only the last N lines. Default 200." },
            grep: { type: "string", description: "Case-insensitive regular expression; keep only matching lines." },
          },
        },
      },
      (s, p, signal) => s.logs({ source: p.source, since: p.since, tail: p.tail, grep: p.grep }, signal),
    ),
    tool(
      server,
      {
        name: "nge_console",
        label: "Console (read-only)",
        description: [
          "Send one read-only command to CentralServer's console and return its reply.",
          `Allowed: ${CONSOLE_ALLOWED.join(", ")}.`,
          "- `game enumerate`: one `pid, ospid, address, scene` row per game server (the `database` row is the database process).",
          "- `game any info`: objects, AI, buildings and number of players on ONE random game server, not the whole galaxy.",
          "Anything else is refused: the rest of the console stops servers, runs scripts or changes the galaxy, and arrives later as typed tools with guards.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["command"],
          properties: { command: { type: "string", description: "e.g. `runState`, `game enumerate`, `hasPlanetServer tatooine`." } },
        },
      },
      (s, p, signal) => s.console(p.command, signal),
    ),
    tool(
      server,
      {
        name: "nge_sql",
        label: "Oracle query (read-only)",
        description: [
          "Run one read-only query against the world database (Oracle) and return sqlplus's table.",
          "One SELECT or WITH statement; newlines are joined into one line and a trailing ';' is dropped. The transaction is READ ONLY, so a write fails in the database as well as being refused here.",
          "Useful tables: players (character_object, last_login_time), swg_characters, objects (object_id, scene_id, x, y, z, object_name), accounts, clock (last_save_timestamp). Names and columns are upper case in the data dictionary: `select column_name from user_tab_columns where table_name = 'PLAYERS'`. Dates print as DD-MON-YY; use to_char(col, 'YYYY-MM-DD HH24:MI') for the time.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["query"],
          properties: { query: { type: "string", description: "One SELECT or WITH query." } },
        },
      },
      (s, p, signal) => s.sql(p.query, signal),
    ),
    tool(
      server,
      {
        name: "nge_find",
        label: "Search scripts and data",
        description: [
          `Read-only. grep the server's sources inside the cluster container (paths are relative to the swg-main checkout; allowed: ${roots}).`,
          `Without a path it searches ${settings.findDefaultPath}: the Java game scripts (script/), datatables (.tab), object templates and buildouts. exe/linux holds the server configs. Compiled .class files and binary IFFs are skipped.`,
          "Returns `<path>:<line>: <text>`; open a hit with nge_read.",
        ].join("\n"),
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["pattern"],
          properties: {
            pattern: { type: "string", description: "Text to find (fixed string), or an extended regex when regex is true. One line." },
            regex: { type: "boolean", description: "Treat pattern as an extended regular expression (grep -E). Default false." },
            path: { type: "string", description: `Optional folder or file, e.g. dsrc/sku.0/sys.server/compiled/game/script/library or exe/linux. Relative; no \`..\`.` },
            max: { type: "integer", minimum: 1, description: `Most lines to return. Default ${FIND_DEFAULT_MAX}.` },
          },
        },
      },
      (s, p, signal) => s.find({ pattern: p.pattern, regex: p.regex, path: p.path, max: p.max }, signal),
    ),
    tool(
      server,
      {
        name: "nge_read",
        label: "Read a file",
        description: `Read-only. Print part of one text file in the swg-main checkout with line numbers (allowed: ${roots}). Say where to continue when there is more.`,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["path"],
          properties: {
            path: { type: "string", description: "e.g. dsrc/sku.0/sys.server/compiled/game/script/test/qatool.java or exe/linux/localOptions.cfg" },
            from_line: { type: "integer", minimum: 1, description: "First line. Default 1." },
            max_lines: { type: "integer", minimum: 1, maximum: READ_MAX_LINES, description: `Default ${READ_MAX_LINES}.` },
          },
        },
      },
      (s, p, signal) => s.read(p.path, p.from_line, p.max_lines, signal),
    ),
  ];
}
