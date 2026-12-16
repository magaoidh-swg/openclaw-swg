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
 *
 * The activity log and the web application's data API are the service's, as with every driver:
 * the store is SWG_MCP_DATABASE_URL (PostgreSQL), or stories.db under SWG_MCP_STATE_DIR, or kept
 * in memory; the data API is switched on with SWG_MCP_WEB or SWG_MCP_WEB_PASSWORD
 * (packages/web/api.ts). The web application shows what this driver's tools make possible.
 */
import { readFileSync } from "node:fs";
import { callLog } from "../../packages/core/calllog.js";
import { guidePrompts, guideResources, guideTool } from "../../packages/core/guides.js";
import { runTool, serveHttp, serveStdio, type McpOptions } from "../../packages/core/mcp.js";
import { sharedStore } from "../../packages/core/store.js";
import { createWeb, webEnv } from "../../packages/web/api.js";
import { createDockerClient } from "../../packages/docker-engine/docker.js";
import { GUIDES, SYSTEM_PROMPT } from "./guides.generated.js";
import { instructions } from "./instructions.js";
import { createServer, REQUIRED_KEYS } from "./server.js";
import { createTools, OPERATOR_BLOCKED, resolveSettings, withDocs } from "./tools.js";

/** The repository's version (package.json); tests/version.test.ts holds them together. */
export const VERSION = "0.34.0";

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
  // Where the activity log is kept. Neither set: in memory, and gone with the process.
  const kept = { databaseUrl: env.SWG_MCP_DATABASE_URL?.trim() || undefined, storyFile: env.SWG_MCP_STATE_DIR ? `${env.SWG_MCP_STATE_DIR.replace(/\/+$/, "")}/stories.db` : undefined };
  const store = () => sharedStore({ databaseUrl: kept.databaseUrl, file: kept.storyFile }, kept);
  const options: McpOptions = {
    name: "swg-gamemaster (core3)",
    version: VERSION,
    // The one token is the developer's, as with every driver: its calls are recorded under that role.
    role: "developer",
    instructions: instructions(settings),
    tools: [...createTools(settings, docker), withDocs(guideTool("guide", GUIDES))],
    resources: guideResources(GUIDES, SYSTEM_PROMPT),
    prompts: guidePrompts(SYSTEM_PROMPT, "Core3 (SWGEmu, Pre-CU)"),
    // The activity log: every call an agent or the operator makes.
    onCall: callLog(kept),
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
  // Open the store at start, so a wrong database URL is reported now and not on the first call.
  await store().then(
    (s) => console.error(`[swg-gamemaster] store: ${s.kind} (${s.where})`),
    (e: unknown) => console.error(`[swg-gamemaster] the store cannot be opened; the activity log is unavailable until it can: ${e instanceof Error ? e.message : String(e)}`),
  );
  // The web application: the same data API as every driver. What it shows is what these tools make possible.
  const { on: webOn, password: webPassword, actions: webActions } = webEnv(env, (file) => readFileSync(file, "utf8"));
  const game = createServer(settings, docker);
  let runs = 0;
  const web = webOn
    ? createWeb({
        driver: "core3",
        password: webPassword,
        store,
        info: async () => ({
          version: VERSION,
          driver: "core3",
          tools: options.tools.length,
          roles: [],
          online: settings.serverContainer && settings.onlineFile ? await game.online().catch((e: unknown) => `unavailable: ${e instanceof Error ? e.message : String(e)}`) : undefined,
        }),
        tools: () => options.tools.map((t) => ({ name: t.name, label: t.label, description: t.description, parameters: t.parameters, roles: [], blocked: OPERATOR_BLOCKED[t.name] })),
        // The operator is a person. This driver keeps no approvals: its risky tools ask for confirmed_by_owner, as they do of an agent.
        runTool: webActions ? (name, args, signal) => runTool(options, name, args, { id: `web-${++runs}`, client: "web", role: "operator", person: "operator", signal }) : undefined,
      })
    : undefined;
  const http = await serveHttp(options, { port, host: env.SWG_MCP_HOST, token: readToken(env), web });
  console.error(
    `[swg-gamemaster] data API (/api): ${web ? `${webPassword ? "on, behind the operator password" : "on, OPEN: no sign-in"}; the operator's actions (running tools from the web application): ${webActions ? "on" : "off"}` : "off (set SWG_MCP_WEB_PASSWORD, or SWG_MCP_WEB=open on a trusted network)"}`,
  );
  console.error(`[swg-gamemaster] listening on ${env.SWG_MCP_HOST ?? "0.0.0.0"}:${port}/mcp`);
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => http.close(() => process.exit(0)));
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
