/**
 * The MCP server for one Core3 (SWGEmu, Pre-CU) game server.
 *
 *   node core3-mcp.mjs            Streamable HTTP on SWG_MCP_PORT, bearer token required
 *   node core3-mcp.mjs --stdio    stdio, for a client on the same machine
 *
 * Settings: the JSON file named by SWG_MCP_CONFIG (the keys of resolveSettings
 * in tools.ts: container names, the console command, the script and backup
 * directories, protectedCharacters), with SWG_MCP_SERVER_CONTAINER and
 * SWG_MCP_DATABASE_CONTAINER on top. Token: SWG_MCP_TOKEN, or the file
 * SWG_MCP_TOKEN_FILE.
 */
import { readFileSync } from "node:fs";
import { guidePrompts, guideResources, guideTool } from "../../packages/core/guides.js";
import { serveHttp, serveStdio, type McpOptions } from "../../packages/core/mcp.js";
import { createDockerClient } from "../../packages/docker-engine/docker.js";
import { GUIDES, SYSTEM_PROMPT } from "./guides.generated.js";
import { instructions } from "./instructions.js";
import { REQUIRED_KEYS } from "./server.js";
import { createTools, resolveSettings, withDocs } from "./tools.js";

/** The repository's version (package.json); tests/version.test.ts holds them together. */
export const VERSION = "0.24.1";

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

async function main(): Promise<void> {
  const env = process.env;
  const settings = resolveSettings(readConfig(env));
  const unset = Object.keys(REQUIRED_KEYS).filter((key) => settings[key as keyof typeof REQUIRED_KEYS] === undefined);
  const docker = createDockerClient({ socketPath: settings.socketPath, timeoutMs: settings.requestTimeoutMs });
  const options: McpOptions = {
    name: "swg-gamemaster (core3)",
    version: VERSION,
    instructions: instructions(settings),
    tools: [...createTools(settings, docker), withDocs(guideTool("precu_guide", GUIDES))],
    resources: guideResources(GUIDES, SYSTEM_PROMPT),
    prompts: guidePrompts(SYSTEM_PROMPT, "Core3 (SWGEmu, Pre-CU)"),
  };
  // stdout belongs to the protocol in stdio mode: log to stderr only
  console.error(
    `[swg-gamemaster] core3 ${VERSION}: ${options.tools.length} tools, server=${settings.serverContainer ?? "-"} database=${settings.databaseContainer ?? "-"}` +
      (unset.length ? `; not set: ${unset.join(", ")} (tools that need them refuse)` : ""),
  );
  if (process.argv.includes("--stdio")) {
    await serveStdio(options);
    return;
  }
  const port = Number(env.SWG_MCP_PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail("SWG_MCP_PORT must be a port number");
  const http = await serveHttp(options, { port, host: env.SWG_MCP_HOST, token: readToken(env) });
  console.error(`[swg-gamemaster] listening on ${env.SWG_MCP_HOST ?? "0.0.0.0"}:${port}/mcp`);
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => http.close(() => process.exit(0)));
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
