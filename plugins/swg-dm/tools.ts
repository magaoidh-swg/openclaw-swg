import type { OpenClawToolDefinition } from "openclaw/plugin-sdk/plugin-entry";
import type { DockerClient } from "./docker.js";
import { createServer, type Clock, type SwgSettings } from "./server.js";

type PluginCfg = {
  serverContainer?: unknown;
  databaseContainer?: unknown;
  socketPath?: unknown;
  requestTimeoutMs?: unknown;
  luaWaitMs?: unknown;
  pollIntervalMs?: unknown;
};

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function resolveSettings(raw: unknown): SwgSettings {
  const cfg = (raw ?? {}) as PluginCfg;
  return {
    serverContainer: str(cfg.serverContainer, "swgprecu"),
    databaseContainer: str(cfg.databaseContainer, "swgprecu-db"),
    socketPath: str(cfg.socketPath, "/var/run/docker.sock"),
    requestTimeoutMs: num(cfg.requestTimeoutMs, 120_000),
    luaWaitMs: num(cfg.luaWaitMs, 15_000),
    pollIntervalMs: num(cfg.pollIntervalMs, 500),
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
  "Does not install scripts, run SQL, save, back up, or start/stop/restart the server.",
].join("\n");

export function createTools(
  settings: SwgSettings,
  docker: DockerClient,
  clock?: Clock,
): OpenClawToolDefinition[] {
  const server = createServer(settings, docker, clock);

  return [
    {
      name: "swg_status",
      label: "Server status",
      catalogMode: "direct-only",
      description:
        "Read-only. Report the SWGEmu game server and database containers: status, image, restart count, whether the console has printed READY, and how many players are online. Same report as `swg.mjs status`. Does not start, stop, or change the server.",
      parameters: NO_PARAMS,
      async execute(_id, _params, signal) {
        try {
          return textResult(await server.status(signal));
        } catch (e) {
          return textResult(`error: ${message(e)}`);
        }
      },
    },
    {
      name: "swg_online",
      label: "Who is online",
      catalogMode: "direct-only",
      description:
        "Read-only. List who is online on the SWGEmu server, one player per line: first name, account id, admin level, zone, x/y, ip, session seconds. Same report as `swg.mjs online`. An empty server returns \"nobody online\". Fails if log/who.json is not readable yet (the server writes it about every 15 seconds once it is up).",
      parameters: NO_PARAMS,
      async execute(_id, _params, signal) {
        try {
          return textResult(await server.online(signal));
        } catch (e) {
          return textResult(`error: ${message(e)}`);
        }
      },
    },
    {
      name: "swg_lua",
      label: "Run Lua function",
      catalogMode: "direct-only",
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
      async execute(_id, params, signal) {
        try {
          return textResult(await server.lua(params.name, params.args, signal));
        } catch (e) {
          return textResult(`error: ${message(e)}`);
        }
      },
    },
  ];
}
