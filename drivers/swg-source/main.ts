/**
 * The MCP server for one SWG Source game server (NGE, or the CU hybrid).
 *
 *   node swg-source-mcp.mjs            Streamable HTTP on SWG_MCP_PORT, bearer token required
 *   node swg-source-mcp.mjs --stdio    stdio, for a client on the same machine
 *
 * Settings: the JSON file named by SWG_MCP_CONFIG (the keys of resolveSettings
 * in tools.ts), with SWG_MCP_SERVER_CONTAINER, SWG_MCP_DATABASE_CONTAINER and
 * SWG_MCP_DB_CONNECT on top. SWG_MCP_STATE_DIR: a directory for the journal and the story store. Token: SWG_MCP_TOKEN, or the file SWG_MCP_TOKEN_FILE.
 * Roles (roles.ts): SWG_MCP_TOKEN_<ROLE> or SWG_MCP_TOKEN_<ROLE>_FILE gives that role its own token.
 */
import { readFileSync } from "node:fs";
import { serveHttp, serveStdio, type McpOptions } from "../../packages/core/mcp.js";
import { createDockerClient } from "../../packages/docker-engine/docker.js";
import { guidePrompts, guideResources } from "./guides.js";
import { instructions } from "./instructions.js";
import { roleOptions, ROLES } from "./roles.js";
import { REQUIRED_KEYS } from "./server.js";
import { createTools, resolveSettings } from "./tools.js";

/** The repository's version (package.json); tests/version.test.ts holds them together. */
export const VERSION = "0.11.0";

function fail(message: string): never {
  console.error(`[swg-gamemaster] ${message}`);
  process.exit(2);
}

function readConfig(env: NodeJS.ProcessEnv): Record<string, unknown> {
  let config: Record<string, unknown> = {};
  if (env.SWG_MCP_CONFIG) {
    try {
      config = JSON.parse(readFileSync(env.SWG_MCP_CONFIG, "utf8")) as Record<string, unknown>;
    } catch (e) {
      fail(`cannot read SWG_MCP_CONFIG ${env.SWG_MCP_CONFIG}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (env.SWG_MCP_SERVER_CONTAINER) config.serverContainer = env.SWG_MCP_SERVER_CONTAINER;
  if (env.SWG_MCP_DATABASE_CONTAINER) config.databaseContainer = env.SWG_MCP_DATABASE_CONTAINER;
  if (env.SWG_MCP_DB_CONNECT) config.dbConnect = env.SWG_MCP_DB_CONNECT;
  // The journal survives a restart when a state directory is mounted.
  if (env.SWG_MCP_STATE_DIR && config.journalFile === undefined) config.journalFile = `${env.SWG_MCP_STATE_DIR.replace(/\/+$/, "")}/journal.jsonl`;
  if (env.SWG_MCP_STATE_DIR && config.storyFile === undefined) config.storyFile = `${env.SWG_MCP_STATE_DIR.replace(/\/+$/, "")}/stories.db`;
  return config;
}

function readToken(env: NodeJS.ProcessEnv): string {
  if (env.SWG_MCP_TOKEN) return env.SWG_MCP_TOKEN.trim();
  if (env.SWG_MCP_TOKEN_FILE) {
    try {
      return readFileSync(env.SWG_MCP_TOKEN_FILE, "utf8").trim();
    } catch (e) {
      fail(`cannot read SWG_MCP_TOKEN_FILE: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return fail("set SWG_MCP_TOKEN or SWG_MCP_TOKEN_FILE (or run with --stdio)");
}

/** A role's token from SWG_MCP_TOKEN_<ROLE> or the file SWG_MCP_TOKEN_<ROLE>_FILE; undefined when the role is not switched on. */
function readRoleToken(env: NodeJS.ProcessEnv, role: string): string | undefined {
  const key = `SWG_MCP_TOKEN_${role.toUpperCase()}`;
  if (env[key]) return env[key]?.trim();
  const file = env[`${key}_FILE`];
  if (!file) return undefined;
  try {
    return readFileSync(file, "utf8").trim();
  } catch (e) {
    return fail(`cannot read ${key}_FILE: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function main(): Promise<void> {
  const env = process.env;
  const settings = resolveSettings(readConfig(env));
  const unset = Object.keys(REQUIRED_KEYS).filter((key) => settings[key as keyof typeof REQUIRED_KEYS] === undefined);
  const docker = createDockerClient({ socketPath: settings.socketPath, timeoutMs: settings.requestTimeoutMs });
  const options: McpOptions = {
    name: "swg-gamemaster (swg-source)",
    version: VERSION,
    instructions: instructions(settings),
    tools: createTools(settings, docker),
    resources: guideResources(),
    prompts: guidePrompts(),
  };
  // stdout belongs to the protocol in stdio mode: log to stderr only
  console.error(
    `[swg-gamemaster] swg-source ${VERSION}: ${options.tools.length} tools, server=${settings.serverContainer ?? "-"} database=${settings.databaseContainer ?? "-"}` +
      (unset.length ? `; not set: ${unset.join(", ")} (tools that need them refuse)` : ""),
  );
  if (process.argv.includes("--stdio")) {
    await serveStdio(options);
    return;
  }
  const port = Number(env.SWG_MCP_PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail("SWG_MCP_PORT must be a port number");
  const roles = ROLES.flatMap((role) => {
    const token = readRoleToken(env, role.name);
    return token ? [{ name: role.name, token, options: roleOptions(options, role) }] : [];
  });
  const http = await serveHttp(options, { port, host: env.SWG_MCP_HOST, token: readToken(env), roles });
  console.error(`[swg-gamemaster] listening on ${env.SWG_MCP_HOST ?? "0.0.0.0"}:${port}/mcp${roles.length ? `; roles with a token: ${roles.map((r) => `${r.name} (${r.options.tools.length} tools)`).join(", ")}` : ""}`);
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => http.close(() => process.exit(0)));
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
