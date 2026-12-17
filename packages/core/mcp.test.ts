import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { callerOf, HEALTH_PATH, MCP_PATH, RENAMED_TOOLS, serveHttp, toolName, type McpOptions } from "./mcp.ts";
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

const OPTIONS: McpOptions = {
  name: "test",
  version: "0.0.0",
  instructions: "Read before you write.",
  tools: [echo, refuse, crash],
  resources: [{ uri: "swg://skills/demo", name: "demo", description: "A guide.", mimeType: "text/markdown", text: "# Demo" }],
  prompts: [{ name: "system_prompt", description: "A prompt.", text: "You are a game master." }],
};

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

  it("serves resources and prompts", async () => {
    const client = await connect(await start());
    const { resources } = await client.listResources();
    expect(resources).toEqual([{ uri: "swg://skills/demo", name: "demo", description: "A guide.", mimeType: "text/markdown" }]);
    const read = await client.readResource({ uri: "swg://skills/demo" });
    expect(read.contents[0]).toMatchObject({ uri: "swg://skills/demo", text: "# Demo" });
    await expect(client.readResource({ uri: "swg://skills/none" })).rejects.toThrow(/unknown resource/);
    expect((await client.listPrompts()).prompts).toEqual([{ name: "system_prompt", description: "A prompt." }]);
    const prompt = await client.getPrompt({ name: "system_prompt" });
    expect(prompt.messages[0]).toEqual({ role: "user", content: { type: "text", text: "You are a game master." } });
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

describe("roles", () => {
  const ROLE_TOKEN = "r".repeat(32);
  const narrow: McpOptions = { ...OPTIONS, name: "test [reader]", instructions: "You only echo.", tools: [echo], prompts: [{ name: "system_prompt", description: "Reader.", text: "You read." }] };

  async function startWithRole(): Promise<string> {
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, roles: [{ name: "reader", token: ROLE_TOKEN, options: narrow }] });
    closers.push(() => new Promise((r) => http.close(r)));
    return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  }

  it("gives a role's token only that role's tools, instructions and prompt", async () => {
    const base = await startWithRole();
    const role = await connect(base, ROLE_TOKEN);
    expect(role.getInstructions()).toBe("You only echo.");
    expect((await role.listTools()).tools.map((t) => t.name)).toEqual(["echo"]);
    expect(text(await role.callTool({ name: "echo", arguments: { text: "hi" } }))).toBe("hi");
    const denied = await role.callTool({ name: "refuse", arguments: {} });
    expect([text(denied), denied.isError]).toEqual(["error: unknown tool refuse", true]);
    expect((await role.getPrompt({ name: "system_prompt" })).messages[0]?.content).toEqual({ type: "text", text: "You read." });
    const full = await connect(base);
    expect((await full.listTools()).tools.map((t) => t.name)).toEqual(["echo", "refuse", "crash"]);
  });

  it("refuses a short or repeated role token at start", () => {
    expect(() => serveHttp(OPTIONS, { port: 0, token: TOKEN, roles: [{ name: "reader", token: "short", options: narrow }] })).toThrow(/role reader must be at least/);
    expect(() => serveHttp(OPTIONS, { port: 0, token: TOKEN, roles: [{ name: "reader", token: TOKEN, options: narrow }] })).toThrow(/already in use/);
  });
});

describe("the activity hook", () => {
  it("is told about every call, with the role, the result and whether it failed", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const http = await serveHttp({ ...OPTIONS, role: "stage", onCall: (c) => seen.push(c) }, { port: 0, host: "127.0.0.1", token: TOKEN });
    closers.push(() => new Promise((r) => http.close(r)));
    const client = await connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`);
    await client.callTool({ name: "echo", arguments: { text: "hello" } });
    await client.callTool({ name: "refuse", arguments: {} });
    await client.callTool({ name: "nope", arguments: { x: 1 } });
    expect(seen.map((c) => [c.tool, c.result, c.isError, c.role])).toEqual([
      ["echo", "hello", false, "stage"],
      ["refuse", "error: no", true, "stage"],
      ["nope", "error: unknown tool nope", true, "stage"],
    ]);
    expect(seen[0]?.args).toEqual({ text: "hello" });
    expect(typeof seen[0]?.ms).toBe("number");
  });

  it("answers a name with the prefix tools once had, and records the call under the name of today", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const limited: string[] = [];
    const options = { ...OPTIONS, onCall: (c: Record<string, unknown>) => seen.push(c), limits: (tool: string) => void limited.push(tool) };
    const http = await serveHttp(options, { port: 0, host: "127.0.0.1", token: TOKEN });
    closers.push(() => new Promise((r) => http.close(r)));
    const client = await connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`);
    expect(text(await client.callTool({ name: "nge_echo", arguments: { text: "old" } }))).toBe("old");
    expect(text(await client.callTool({ name: "precu_echo", arguments: { text: "older" } }))).toBe("older");
    // only a prefix is read away, only at the start, and only when a tool has the rest as its name
    expect(text(await client.callTool({ name: "nge_nope", arguments: {} }))).toBe("error: unknown tool nge_nope");
    expect(text(await client.callTool({ name: "nge_nge_echo", arguments: {} }))).toBe("error: unknown tool nge_nge_echo");
    expect(seen.map((c) => c.tool)).toEqual(["echo", "echo", "nge_nope", "nge_nge_echo"]);
    // the limits of a role, like the log, are asked about the tool by the name it has
    expect(limited).toEqual(["echo", "echo"]);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["echo", "refuse", "crash"]);
    expect(toolName([{ name: "nge_echo" }, { name: "echo" }], "nge_echo")).toBe("nge_echo");
  });

  it("answers a renamed tool by its old name, as the tool of today (canon is lore, #331)", () => {
    expect(RENAMED_TOOLS).toEqual({ canon: "lore" });
    expect(toolName([{ name: "lore" }], "canon")).toBe("lore");
    expect(toolName([{ name: "lore" }], "lore")).toBe("lore");
    // a view without the tool of today does not get it by its old name
    expect(toolName([{ name: "echo" }], "canon")).toBe("canon");
  });

  it("names the caller by its User-Agent when the connection does not say who it is", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const http = await serveHttp({ ...OPTIONS, onCall: (c) => seen.push(c) }, { port: 0, host: "127.0.0.1", token: TOKEN });
    closers.push(() => new Promise((r) => http.close(r)));
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const headers = { authorization: `Bearer ${TOKEN}`, "user-agent": "swg-gamemaster-studio/1.2.3 (test)" };
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers } }));
    closers.push(() => client.close());
    await client.callTool({ name: "echo", arguments: { text: "hello" } });
    expect(seen[0]?.client).toBe("swg-gamemaster-studio");
    expect([callerOf(undefined), callerOf(""), callerOf("node"), callerOf(["python-httpx/0.28.1"]), callerOf("  Mozilla/5.0 (X11)"), callerOf("<script>")]).toEqual(["", "", "node", "python-httpx", "Mozilla", ""]);
  });

  it("a hook that throws does not fail the call", async () => {
    const http = await serveHttp({ ...OPTIONS, onCall: () => { throw new Error("log is down"); } }, { port: 0, host: "127.0.0.1", token: TOKEN });
    closers.push(() => new Promise((r) => http.close(r)));
    const client = await connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`);
    expect(text(await client.callTool({ name: "echo", arguments: { text: "still" } }))).toBe("still");
  });
});
