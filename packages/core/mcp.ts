/**
 * Serve a driver's tools over MCP: stdio for a local client, Streamable HTTP
 * with a bearer token for everything else. One instance serves one game server.
 *
 * HTTP is stateless (no sessions, no server-to-client stream): each POST gets
 * its own protocol server over the same tool list, so the tools' own state
 * (the journal) lives as long as the process.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { ERROR_PREFIX, type PromptDefinition, type ResourceDefinition, type ToolDefinition } from "./tool.js";

export interface McpOptions {
  name: string;
  version: string;
  /** Rules that span tools; clients put this in the agent's system prompt. */
  instructions: string;
  tools: readonly ToolDefinition[];
  /** Reference text: guides, the system prompt example. */
  resources?: readonly ResourceDefinition[];
  prompts?: readonly PromptDefinition[];
  /** The role this view of the server belongs to; "gm" when unset. */
  role?: string;
  /** Told about every tool call after it finishes. Must not throw. */
  onCall?: (call: { tool: string; args: Record<string, unknown>; result: string; isError: boolean; ms: number; role: string; client: string }) => void;
}

export interface HttpOptions {
  port: number;
  /** Default 0.0.0.0 (a container); bind 127.0.0.1 for a local server. */
  host?: string;
  /** Bearer token every request must carry. */
  token: string;
  /** Anything else this server answers besides /mcp and /healthz (the web application). True when it handled the request. */
  web?: (req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>;
  /** Further tokens, each with its own view of the server (fewer tools, its own instructions and prompt). */
  roles?: ReadonlyArray<{ name: string; token: string; options: McpOptions }>;
}

/** Shortest token the HTTP server accepts: these tools change a live game server. */
export const TOKEN_MIN = 24;
export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";

export function createMcpServer(o: McpOptions): Server {
  const names = new Set<string>();
  for (const t of o.tools) {
    if (names.has(t.name)) throw new Error(`duplicate tool name ${t.name}`);
    names.add(t.name);
  }
  const resources = o.resources ?? [];
  const prompts = o.prompts ?? [];
  const server = new Server(
    { name: o.name, version: o.version },
    { capabilities: { tools: {}, ...(resources.length ? { resources: {} } : {}), ...(prompts.length ? { prompts: {} } : {}) }, instructions: o.instructions },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: o.tools.map((t) => ({
      name: t.name,
      ...(t.label ? { title: t.label } : {}),
      description: t.description,
      inputSchema: t.parameters as { type: "object" },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const done = await runTool(o, request.params.name, request.params.arguments ?? {}, { id: String(extra.requestId), client: server.getClientVersion()?.name || callerOf(extra.requestInfo?.headers?.["user-agent"]), signal: extra.signal });
    return { content: done.content, isError: done.isError };
  });
  if (resources.length) {
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: resources.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })),
    }));
    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const r = resources.find((x) => x.uri === request.params.uri);
      if (!r) throw new Error(`unknown resource ${request.params.uri}`);
      return { contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.text }] };
    });
  }
  if (prompts.length) {
    server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: prompts.map(({ name, description }) => ({ name, description })) }));
    server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      const p = prompts.find((x) => x.name === request.params.name);
      if (!p) throw new Error(`unknown prompt ${request.params.name}`);
      return { description: p.description, messages: [{ role: "user" as const, content: { type: "text" as const, text: p.text } }] };
    });
  }
  return server;
}

/**
 * Who is calling, when the client did not say in this connection (over HTTP every request stands alone, so it
 * usually did not): the product name its User-Agent begins with, such as "swg-gamemaster-studio".
 */
export function callerOf(userAgent: string | string[] | undefined): string {
  const first = (Array.isArray(userAgent) ? userAgent[0] : userAgent) ?? "";
  return /^[A-Za-z0-9._-]{1,48}/.exec(first.trim())?.[0] ?? "";
}

/**
 * Run one tool of a view and tell `onCall` about it. Every caller comes through here: an agent
 * over MCP, and the operator in the web application, so both are guarded and recorded alike.
 */
export async function runTool(
  o: McpOptions,
  name: string,
  args: Record<string, unknown>,
  by: { id: string; client: string; role?: string; signal?: AbortSignal },
): Promise<{ content: Array<{ type: "text"; text: string }>; text: string; isError: boolean }> {
  const started = Date.now();
  const tool = o.tools.find((t) => t.name === name);
  let content: Array<{ type: "text"; text: string }>;
  if (!tool) {
    // Recorded too: a role reaching for a tool it does not hold is worth seeing.
    content = [{ type: "text", text: `${ERROR_PREFIX}unknown tool ${name}` }];
  } else {
    try {
      content = (await tool.execute(by.id, args, by.signal)).content;
    } catch (e) {
      content = [{ type: "text", text: `${ERROR_PREFIX}${e instanceof Error ? e.message : String(e)}` }];
    }
  }
  const isError = content[0]?.text.startsWith(ERROR_PREFIX) === true;
  const text = content.map((c) => c.text).join("\n");
  try {
    o.onCall?.({ tool: name, args, result: text, isError, ms: Date.now() - started, role: by.role ?? o.role ?? "gm", client: by.client });
  } catch (e) {
    console.error(`[mcp] onCall failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { content, text, isError };
}

export async function serveStdio(o: McpOptions): Promise<void> {
  await createMcpServer(o).connect(new StdioServerTransport());
}

function sameToken(header: string | undefined, token: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${token}`));
}

function plain(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...headers }).end(text);
}

/** Resolves once listening. `GET /healthz` needs no token and says nothing about the game. */
export function serveHttp(o: McpOptions, http: HttpOptions): Promise<HttpServer> {
  if (http.token.length < TOKEN_MIN) throw new Error(`the bearer token must be at least ${TOKEN_MIN} characters`);
  void createMcpServer(o).close(); // fail at start, not on the first request, when the tool list is bad
  const roles = http.roles ?? [];
  const tokens = new Set([http.token]);
  for (const role of roles) {
    if (role.token.length < TOKEN_MIN) throw new Error(`the bearer token of role ${role.name} must be at least ${TOKEN_MIN} characters`);
    if (tokens.has(role.token)) throw new Error(`the bearer token of role ${role.name} is already in use: every role needs its own`);
    tokens.add(role.token);
    void createMcpServer(role.options).close();
  }
  /** The view the request's token opens: the whole server, a role's, or none. Every token is compared. */
  const viewFor = (header: string | undefined): McpOptions | undefined => {
    let view = sameToken(header, http.token) ? o : undefined;
    for (const role of roles) if (sameToken(header, role.token)) view = role.options;
    return view;
  };
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? "").split("?")[0];
    if (path === HEALTH_PATH) return plain(res, 200, "ok\n");
    if (path !== MCP_PATH) {
      if (http.web && (await http.web(req, res, path ?? ""))) return;
      return plain(res, 404, "not found\n");
    }
    const view = viewFor(req.headers.authorization);
    if (!view) return plain(res, 401, "unauthorized\n", { "www-authenticate": "Bearer" });
    if (req.method !== "POST") return plain(res, 405, "method not allowed\n", { allow: "POST" });
    const server = createMcpServer(view);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };
  const httpServer = createHttpServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(`[mcp] request failed: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) plain(res, 500, "internal error\n");
      else res.end();
    });
  });
  return new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(http.port, http.host ?? "0.0.0.0", () => resolve(httpServer));
  });
}
