import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { HEALTH_PATH, MCP_PATH, serveHttp, type McpOptions } from "./mcp.ts";
import { textResult, type ToolDefinition } from "./tool.ts";

const TOKEN = "t".repeat(32);

const echo: ToolDefinition = {
  name: "echo",
  label: "Echo",
  description: "Returns text.",
  parameters: { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string" } } },
  execute: (_id, p) => textResult(String(p.text)),
};
const refuse: ToolDefinition = { name: "refuse", description: "Always refuses.", parameters: { type: "object", properties: {} }, execute: () => textResult("error: no") };
const crash: ToolDefinition = {
  name: "crash",
  description: "Throws.",
  parameters: { type: "object", properties: {} },
  execute: () => {
    throw new Error("boom");
  },
};

const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "Read before you write.", tools: [echo, refuse, crash] };

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function start(): Promise<string> {
  const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN });
  closers.push(() => new Promise((r) => http.close(r)));
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

async function connect(base: string, token = TOKEN): Promise<Client> {
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + MCP_PATH), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  closers.push(() => client.close());
  return client;
}

const text = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0]?.text;

describe("MCP over HTTP", () => {
  it("hands a client the instructions and the tools, and runs one", async () => {
    const client = await connect(await start());
    expect(client.getInstructions()).toBe("Read before you write.");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["echo", "refuse", "crash"]);
    expect(tools[0]).toMatchObject({ title: "Echo", description: "Returns text.", inputSchema: echo.parameters });
    const result = await client.callTool({ name: "echo", arguments: { text: "hello" } });
    expect(text(result)).toBe("hello");
    expect(result.isError).toBe(false);
  });

  it("marks a refusal, a throw and an unknown tool as errors without failing the call", async () => {
    const client = await connect(await start());
    const refused = await client.callTool({ name: "refuse", arguments: {} });
    expect([text(refused), refused.isError]).toEqual(["error: no", true]);
    const crashed = await client.callTool({ name: "crash", arguments: {} });
    expect([text(crashed), crashed.isError]).toEqual(["error: boom", true]);
    const unknown = await client.callTool({ name: "nope", arguments: {} });
    expect([text(unknown), unknown.isError]).toEqual(["error: unknown tool nope", true]);
  });

  it("refuses a wrong or missing token, and answers health without one", async () => {
    const base = await start();
    await expect(connect(base, "x".repeat(32))).rejects.toThrow();
    const post = (headers: Record<string, string>) => fetch(base + MCP_PATH, { method: "POST", headers, body: "{}" });
    expect((await post({})).status).toBe(401);
    expect((await post({ authorization: `Bearer ${TOKEN}x` })).status).toBe(401);
    expect((await fetch(base + MCP_PATH, { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(405);
    expect((await fetch(base + HEALTH_PATH)).status).toBe(200);
    expect((await fetch(base + "/other")).status).toBe(404);
  });

  it("will not start with a short token or duplicate tool names", async () => {
    expect(() => serveHttp(OPTIONS, { port: 0, token: "short" })).toThrow(/at least/);
    expect(() => serveHttp({ ...OPTIONS, tools: [echo, echo] }, { port: 0, token: TOKEN })).toThrow(/duplicate tool name echo/);
  });
});
