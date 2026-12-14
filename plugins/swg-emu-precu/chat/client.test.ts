import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  chunkReply,
  createSwgClient,
  normalizeSwgTarget,
  REPLY_CHUNK_CHARS,
  sendChunkedReply,
  SwgApiError,
} from "./client.ts";

type Seen = { method?: string; url?: string; auth?: string; body?: unknown };

const servers: http.Server[] = [];
afterEach(async () => {
  while (servers.length) {
    const server = servers.pop()!;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function fakeCore3(
  handler: (seen: Seen) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>,
) {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const entry: Seen = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: text ? JSON.parse(text) : undefined,
      };
      seen.push(entry);
      const reply = await handler(entry);
      res.writeHead(reply.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { seen, baseUrl: `http://127.0.0.1:${port}` };
}

describe("fetchInbox", () => {
  it("sends after, wait and the bearer token, and parses messages in id order", async () => {
    const core = await fakeCore3(() => ({
      body: {
        status: "OK",
        agent: "Holocron",
        last_id: 13,
        messages: [
          { id: 13, from: "Chewie", text: "second", time: 1765540001 },
          { id: 12, from: "Han", oid: 281474976710657, account: 7, admin_level: 15, text: "spawn a krayt", time: 1765540000 },
          { id: "bad", from: "x", text: "dropped" },
        ],
      },
    }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    const inbox = await client.fetchInbox({ after: 11, waitSeconds: 20 });
    expect(core.seen[0]).toMatchObject({
      method: "GET",
      url: "/v1/chat/agent/inbox/?after=11&wait=20",
      auth: "Bearer tok",
    });
    expect(inbox.agent).toBe("Holocron");
    expect(inbox.lastId).toBe(13);
    expect(inbox.messages.map((m) => m.id)).toEqual([12, 13]);
    expect(inbox.messages[0]).toEqual({
      id: 12,
      from: "Han",
      oid: 281474976710657,
      account: 7,
      admin_level: 15,
      text: "spawn a krayt",
      time: 1765540000,
    });
  });

  it("throws the server's error_message", async () => {
    const core = await fakeCore3(() => ({ body: { status: "ERROR", error_message: "agent chat disabled" } }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    await expect(client.fetchInbox({ after: 0, waitSeconds: 0 })).rejects.toThrow(/agent chat disabled/);
  });

  it("flags 401 as an auth failure", async () => {
    const core = await fakeCore3(() => ({ status: 401, body: { status: "ERROR", error_message: "bad token" } }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "wrong" });
    const error = await client.fetchInbox({ after: 0, waitSeconds: 0 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SwgApiError);
    expect((error as SwgApiError).isAuthFailure).toBe(true);
    expect((error as SwgApiError).message).toMatch(/HTTP 401.*bad token/);
  });

  it("aborts a long poll when the signal fires", async () => {
    const core = await fakeCore3(() => new Promise(() => {}));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    const controller = new AbortController();
    const pending = client.fetchInbox({ after: 0, waitSeconds: 20, signal: controller.signal });
    setTimeout(() => controller.abort(new Error("stopping")), 20);
    await expect(pending).rejects.toThrow(/stopping/);
  });
});

describe("reply", () => {
  it("posts {to, body} and reads delivered/parts", async () => {
    const core = await fakeCore3(() => ({ body: { status: "OK", delivered: true, parts: 2 } }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    const result = await client.sendReply({ to: "Han", body: "Krayt spawned." });
    expect(core.seen[0]).toMatchObject({
      method: "POST",
      url: "/v1/chat/agent/reply/",
      auth: "Bearer tok",
      body: { to: "Han", body: "Krayt spawned." },
    });
    expect(result).toEqual({ delivered: true, parts: 2, reason: undefined });
  });

  it("reports an offline character", async () => {
    const core = await fakeCore3(() => ({ body: { status: "OK", delivered: false, reason: "offline" } }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    const result = await sendChunkedReply(client, { to: "Han", text: "hi" });
    expect(result).toMatchObject({ delivered: false, reason: "offline", calls: 1 });
  });

  it("splits long replies into several calls under the server limit", async () => {
    const core = await fakeCore3(() => ({ body: { status: "OK", delivered: true, parts: 16 } }));
    const client = createSwgClient({ baseUrl: core.baseUrl, token: "tok" });
    const text = Array.from({ length: 1500 }, (_, i) => `word${i}`).join(" ");
    const result = await sendChunkedReply(client, { to: "Han", text });
    expect(result.delivered).toBe(true);
    expect(core.seen.length).toBeGreaterThan(1);
    const bodies = core.seen.map((s) => (s.body as { body: string }).body);
    for (const body of bodies) expect(body.length).toBeLessThanOrEqual(REPLY_CHUNK_CHARS);
    expect(bodies.join(" ")).toBe(text);
  });

  it("refuses bodies over 3840 characters", async () => {
    const client = createSwgClient({ baseUrl: "http://127.0.0.1:1", token: "tok" });
    await expect(client.sendReply({ to: "Han", body: "x".repeat(3841) })).rejects.toThrow(/3840/);
  });
});

describe("helpers", () => {
  it("chunks on whitespace and hard-splits unbroken text", () => {
    expect(chunkReply("  short  ")).toEqual(["short"]);
    expect(chunkReply("aaaa bbbb cccc", 9)).toEqual(["aaaa bbbb", "cccc"]);
    expect(chunkReply("x".repeat(25), 10)).toEqual(["x".repeat(10), "x".repeat(10), "x".repeat(5)]);
  });

  it("normalizes targets", () => {
    expect(normalizeSwgTarget("swg:Han")).toBe("Han");
    expect(normalizeSwgTarget("swg-emu-precu:Han")).toBe("Han");
    expect(normalizeSwgTarget(" Han ")).toBe("Han");
    expect(normalizeSwgTarget("not a name")).toBeUndefined();
    expect(normalizeSwgTarget("")).toBeUndefined();
  });
});
