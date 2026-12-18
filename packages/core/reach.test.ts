// Who may reach the web application (#419): the allow list, the stack's own proxies, a forged forwarded address.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createReach, NOT_A_PROXY, NOT_SERVED, parseAllow, parseProxies, plainAddress } from "./reach.ts";
import { serveHttp, MCP_PATH, HEALTH_PATH, type McpOptions } from "./mcp.ts";
import { openStore } from "./store.ts";
import { createWeb, webEnv } from "../web/api.ts";
import { allowLine, privateNoAllowLine, webStartLines } from "../web/again.ts";

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe("the allow list (SWG_MCP_WEB_ALLOW)", () => {
  it("takes addresses and ranges, IPv4 and IPv6, by comma or space", () => {
    const list = parseAllow("192.168.1.0/24, 100.64.0.0/10 192.0.2.7,fd00::/8")!;
    expect(list.entries).toEqual(["192.168.1.0/24", "100.64.0.0/10", "192.0.2.7", "fd00::/8"]);
    expect(list.has("192.168.1.20")).toBe(true);
    expect(list.has("::ffff:192.168.1.20")).toBe(true);
    expect(list.has("100.100.1.1")).toBe(true);
    expect(list.has("192.0.2.7")).toBe(true);
    expect(list.has("192.0.2.8")).toBe(false);
    expect(list.has("fd12::1")).toBe(true);
    expect(list.has("172.18.0.1")).toBe(false);
    expect(list.has("not an address")).toBe(false);
    expect(list.has("")).toBe(false);
  });
  it("is nothing when empty, and refuses to start on an entry that is not an address or a range", () => {
    expect(parseAllow(undefined)).toBeUndefined();
    expect(parseAllow(" , ")).toBeUndefined();
    for (const bad of ["192.168.1.0/33", "lan", "192.168.1/24", "10.0.0.0/8/1", "fd00::/129", "*"]) expect(() => parseAllow(bad), bad).toThrow(/SWG_MCP_WEB_ALLOW: .* is not an address or a range/);
  });
  it("names the stack's proxies, or none", () => {
    expect(parseProxies(undefined)).toBeUndefined();
    expect(parseProxies("none")).toEqual([]);
    expect(parseProxies("web, studio")).toEqual(["web", "studio"]);
    expect(parseProxies("172.18.0.5")).toEqual(["172.18.0.5"]);
    expect(() => parseProxies("web;rm")).toThrow(/SWG_MCP_WEB_PROXIES/);
    expect(plainAddress("::ffff:10.0.0.1")).toBe("10.0.0.1");
  });
});

describe("the rule", () => {
  const names: Record<string, string[]> = { web: ["172.18.0.3"], studio: ["172.18.0.4"] };
  const resolve = async (n: string) => names[n] ?? [];
  const reach = createReach({ allow: parseAllow("192.168.1.0/24"), proxies: ["web", "studio"], resolve });

  it("judges the peer's own address when it is not one of the stack's proxies, and never reads its forwarded header", async () => {
    expect(await reach("192.168.1.20", undefined)).toEqual({ ok: true, client: "192.168.1.20", viaProxy: false });
    expect(await reach("::ffff:203.0.113.9", undefined)).toEqual({ ok: false, client: "203.0.113.9", viaProxy: false });
    // a forged header from an arbitrary client does not help
    expect(await reach("203.0.113.9", "192.168.1.20")).toEqual({ ok: false, client: "203.0.113.9", viaProxy: false, forged: true });
    // nor from the bridge's gateway, which is what a published port looks like from inside
    expect(await reach("172.18.0.1", "192.168.1.20")).toMatchObject({ ok: false, client: "172.18.0.1" });
    // a peer on the list that sends one is refused too: a proxy that is not named fails closed
    expect(await reach("192.168.1.30", "192.168.1.20")).toMatchObject({ ok: false, client: "192.168.1.30", forged: true });
  });

  it("through the stack's proxy, judges the address it forwarded: the rightmost, the one the proxy wrote", async () => {
    expect(await reach("172.18.0.3", "192.168.1.20")).toEqual({ ok: true, client: "192.168.1.20", viaProxy: true });
    expect(await reach("172.18.0.3", "203.0.113.9")).toEqual({ ok: false, client: "203.0.113.9", viaProxy: true });
    // what a client put to the left is not what is judged
    expect(await reach("172.18.0.3", "192.168.1.20, 203.0.113.9")).toMatchObject({ ok: false, client: "203.0.113.9" });
    // the Studio's own call (it asks /api/me and /api/again for a person the web container let through) forwards nothing
    expect(await reach("172.18.0.4", undefined)).toEqual({ ok: true, client: "172.18.0.4", viaProxy: true });
  });

  it("with no list, lets everyone through and still says which address it saw", async () => {
    const open = createReach({ allow: undefined, proxies: ["web"], resolve });
    expect(await open("172.18.0.3", "198.51.100.4")).toEqual({ ok: true, client: "198.51.100.4", viaProxy: true });
    expect(await open("203.0.113.9", "198.51.100.4")).toEqual({ ok: true, client: "203.0.113.9", viaProxy: false, unnamedProxy: true });
  });

  it("a proxy's name that does not resolve is trusted for nothing, said once, and asked again after a while", async () => {
    let at = 0;
    const lines: string[] = [];
    const later: Record<string, string[]> = {};
    const r = createReach({ allow: parseAllow("192.168.1.0/24"), proxies: ["web"], resolve: async (n) => later[n] ?? [], now: () => at, ttlMs: 1000, warn: (l) => lines.push(l) });
    expect(await r("172.18.0.3", "192.168.1.20")).toMatchObject({ ok: false, viaProxy: false });
    expect(await r("172.18.0.3", "192.168.1.20")).toMatchObject({ ok: false });
    expect(lines).toEqual(["SWG_MCP_WEB_PROXIES: web does not resolve: a request through it is refused while it does not"]);
    later.web = ["172.18.0.3"];
    at = 2000;
    expect(await r("172.18.0.3", "192.168.1.20")).toMatchObject({ ok: true, viaProxy: true });
  });
});

describe("the router asks before any route (#419)", () => {
  const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
  async function serve(allow: string, proxies: string[], extra: Record<string, string> = {}) {
    const store = await openStore({});
    closers.push(() => store.close());
    const env = webEnv({ SWG_MCP_WEB: "private", SWG_MCP_WEB_ALLOW: allow, SWG_MCP_WEB_PROXIES: proxies.join(",") || "none", ...extra }, () => "");
    const web = createWeb({ declaredPrivate: true, ...(env.allow ? { allow: env.allow.entries } : {}), store: async () => store, info: async () => ({ version: "9.9.9" }) });
    let reached = 0;
    const http = await serveHttp(OPTIONS, {
      port: 0,
      host: "127.0.0.1",
      token: "t".repeat(32),
      keyed: ["/runner"],
      reach: createReach({ allow: env.allow, proxies: env.proxies, resolve: async () => [] }),
      web: async (req, res, path) => {
        reached++;
        if (path.startsWith("/runner")) {
          res.writeHead(204).end();
          return true;
        }
        return web(req, res, path);
      },
    });
    closers.push(() => new Promise((r) => http.close(r)));
    return { base: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, reached: () => reached };
  }

  it("refuses an address outside the list with a plain 403, a forged header too, and leaves /mcp, /healthz and /runner alone", async () => {
    const { base, reached } = await serve("192.0.2.0/24", []);
    for (const [path, init] of [
      ["/api/me", {}],
      ["/api/reach", {}],
      ["/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }],
    ] as const) {
      const r = await fetch(base + path, init);
      expect({ path, status: r.status, text: await r.text() }).toEqual({ path, status: 403, text: NOT_SERVED("127.0.0.1") });
    }
    // a forged forwarded address is refused as one
    const forged = await fetch(`${base}/api/me`, { headers: { "x-forwarded-for": "192.0.2.7" } });
    expect({ status: forged.status, text: await forged.text() }).toEqual({ status: 403, text: NOT_A_PROXY("127.0.0.1") });
    expect(reached()).toBe(0);
    expect((await fetch(base + HEALTH_PATH)).status).toBe(200);
    expect((await fetch(base + MCP_PATH, { method: "POST" })).status).toBe(401);
    expect((await fetch(`${base}/runner/claim`, { method: "POST" })).status).toBe(204);
  });

  it("serves an address on the list, says the list and the address seen, and answers the web container's question", async () => {
    const { base } = await serve("127.0.0.0/8, 192.0.2.0/24", []);
    expect(await (await fetch(`${base}/api/me`)).json()).toMatchObject({ access: "private", reach: { allow: ["127.0.0.0/8", "192.0.2.0/24"], from: "127.0.0.1" } });
    expect((await fetch(`${base}/api/reach`)).status).toBe(204);
    // on the list, but carrying a forwarded address it is no proxy to send: refused
    expect((await fetch(`${base}/api/me`, { headers: { "x-forwarded-for": "192.0.2.7" } })).status).toBe(403);
  });

  it("through a proxy that is the peer, judges what it forwarded", async () => {
    const { base } = await serve("192.0.2.0/24", ["127.0.0.1"]);
    expect((await fetch(`${base}/api/reach`, { headers: { "x-forwarded-for": "192.0.2.7" } })).status).toBe(204);
    expect((await fetch(`${base}/api/reach`, { headers: { "x-forwarded-for": "192.0.2.7, 203.0.113.9" } })).status).toBe(403);
    expect(await (await fetch(`${base}/api/me`, { headers: { "x-forwarded-for": "192.0.2.7" } })).json()).toMatchObject({ reach: { from: "192.0.2.7" } });
  });
});

describe("the settings and the start lines", () => {
  it("refuses to start with a list and no proxies named, or a bad entry", () => {
    expect(() => webEnv({ SWG_MCP_WEB: "private", SWG_MCP_WEB_ALLOW: "192.0.2.0/24" }, () => "")).toThrow(/SWG_MCP_WEB_ALLOW is set without SWG_MCP_WEB_PROXIES/);
    expect(() => webEnv({ SWG_MCP_WEB: "private", SWG_MCP_WEB_ALLOW: "lan", SWG_MCP_WEB_PROXIES: "none" }, () => "")).toThrow(/is not an address or a range/);
    expect(webEnv({ SWG_MCP_WEB: "private", SWG_MCP_WEB_ALLOW: "192.0.2.0/24", SWG_MCP_WEB_PROXIES: "web,studio" }, () => "")).toMatchObject({ declaredPrivate: true, proxies: ["web", "studio"] });
    // private with no list still starts: it warns (the pull request says why it is not required)
    expect(webEnv({ SWG_MCP_WEB: "private" }, () => "")).toMatchObject({ declaredPrivate: true, proxies: [] });
  });

  it("warns once at start when private has no list, and says the list when there is one", () => {
    const base = { on: true, password: false, declaredPrivate: true, actions: true };
    expect(webStartLines(base).filter((l) => l === privateNoAllowLine)).toHaveLength(1);
    expect(privateNoAllowLine).toMatch(/every machine and container that can connect to its port is treated as the owner/);
    const listed = webStartLines({ ...base, allow: ["192.0.2.0/24"], proxies: ["web", "studio"] });
    expect(listed).not.toContain(privateNoAllowLine);
    expect(listed).toContain(allowLine(["192.0.2.0/24"], ["web", "studio"]));
    expect(webStartLines({ ...base, declaredPrivate: false, password: true })).not.toContain(privateNoAllowLine);
    expect(webStartLines({ ...base, declaredPrivate: false })).not.toContain(privateNoAllowLine);
  });
});

describe("the pages are told (#419)", () => {
  it("/api/me and /api/setup say the list (null: none) and the address seen", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const web = createWeb({ declaredPrivate: true, store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const http = await serveHttp({ name: "test", version: "0.0.0", instructions: "", tools: [] }, { port: 0, host: "127.0.0.1", token: "t".repeat(32), web, reach: createReach({ allow: undefined, proxies: [], resolve: async () => [] }) });
    closers.push(() => new Promise((r) => http.close(r)));
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    for (const path of ["/api/me", "/api/setup"]) expect(await (await fetch(base + path)).json()).toMatchObject({ access: "private", reach: { allow: null, from: "127.0.0.1" } });
  });
});

describe("a proxy that is not named, with no list (#419)", () => {
  it("goes on, and the verdict and /api/me say the address is a proxy's", async () => {
    const r = createReach({ allow: undefined, proxies: [], resolve: async () => [] });
    expect(await r("172.19.0.5", "192.0.2.7")).toEqual({ ok: true, client: "172.19.0.5", viaProxy: false, unnamedProxy: true });
    expect(await r("192.0.2.7", undefined)).toEqual({ ok: true, client: "192.0.2.7", viaProxy: false });
    const store = await openStore({});
    closers.push(() => store.close());
    const web = createWeb({ declaredPrivate: true, store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const http = await serveHttp({ name: "test", version: "0.0.0", instructions: "", tools: [] }, { port: 0, host: "127.0.0.1", token: "t".repeat(32), web, reach: r });
    closers.push(() => new Promise((done) => http.close(done)));
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    expect(await (await fetch(`${base}/api/me`, { headers: { "x-forwarded-for": "192.0.2.7" } })).json()).toMatchObject({ reach: { allow: null, from: "127.0.0.1", unnamedProxy: true } });
    expect((await (await fetch(`${base}/api/me`)).json()) as { reach: object }).toMatchObject({ reach: { from: "127.0.0.1" } });
    expect(((await (await fetch(`${base}/api/me`)).json()) as { reach: Record<string, unknown> }).reach).not.toHaveProperty("unnamedProxy");
  });
});
