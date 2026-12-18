// Another web site's request in the owner's browser (#415): every request that changes something is
// refused before any route runs, in every access state, unless it comes from the web application's
// own page as JSON. The routes are read from api.ts itself, so a route added later is in this test.
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, MCP_PATH, type McpOptions } from "../core/mcp.ts";
import { openStore } from "../core/store.ts";
import { CROSS_SITE_REFUSAL, crossSite, keyedPath } from "../core/same-origin.ts";
import { createWeb } from "./api.ts";

const TOKEN = "t".repeat(32);
const PASSWORD = "correct horse battery";
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

/**
 * Every path of the data API, read from its source: each `/^\/api\/…$/` a route matches, expanded into
 * one path for each of its alternatives, and each "/api/…" it names. Paths that end in a slash are
 * prefixes: one path under each.
 */
function routesOfApi(): { patterns: string[]; paths: string[] } {
  const source = readFileSync(new URL("./api.ts", import.meta.url), "utf8");
  const patterns = [...new Set(source.match(/\/\^\\\/api\\\/.*?\$\/(?=\.exec|\s|;|,|\))/g) ?? [])].map((r) => r.slice(1, -1));
  const literals = [...new Set([...source.matchAll(/"(\/api\/[^"]*)"/g)].map((m) => m[1] as string))].map((p) => (p.endsWith("/") ? `${p}x-1` : p));
  return { patterns, paths: [...new Set([...patterns.flatMap(examples), ...literals])].sort() };
}

/** Paths a route's pattern matches: one for each alternative and each optional part (the patterns of api.ts only). */
function examples(pattern: string): string[] {
  const body = pattern.replace(/^\^/, "").replace(/\$$/, "");
  const out = alternatives(body);
  for (const p of out) if (!new RegExp(pattern).test(p)) throw new Error(`teach examples() the pattern ${pattern}: it made ${p}`);
  return out;
}
function alternatives(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "[") i = s.indexOf("]", i);
    else if (s[i] === "(") depth++;
    else if (s[i] === ")") depth--;
    else if (s[i] === "|" && depth === 0) (parts.push(s.slice(from, i)), (from = i + 1));
  }
  parts.push(s.slice(from));
  return parts.flatMap(sequence);
}
function sequence(s: string): string[] {
  let outs = [""];
  for (let i = 0; i < s.length; ) {
    let atom: string[];
    const c = s[i] as string;
    if (c === "\\") {
      const e = s[i + 1] as string;
      atom = [e === "d" ? "1" : e === "w" ? "a" : e];
      i += 2;
    } else if (c === "[") {
      const end = s.indexOf("]", i);
      atom = [/[A-Za-z0-9]/.exec(s.slice(i + 1, end))?.[0] ?? "a"];
      i = end + 1;
    } else if (c === "(") {
      let depth = 0;
      let end = i;
      for (; end < s.length; end++) {
        if (s[end] === "\\") end++;
        else if (s[end] === "[") end = s.indexOf("]", end);
        else if (s[end] === "(") depth++;
        else if (s[end] === ")" && --depth === 0) break;
      }
      atom = alternatives(s.slice(i + 1, end).replace(/^\?:/, ""));
      i = end + 1;
    } else {
      atom = [c === "." ? "a" : c];
      i += 1;
    }
    const count = /^\{(\d+)(?:,\d*)?\}/.exec(s.slice(i));
    if (count) {
      const n = Math.max(Number(count[1]), 1);
      atom = atom.map((a) => a.repeat(n));
      i += count[0].length;
    } else if (s[i] === "?" || s[i] === "*") {
      atom = [...atom, ""];
      i += 1;
    } else if (s[i] === "+") i += 1;
    outs = outs.flatMap((o) => atom.map((a) => o + a));
  }
  return outs;
}

/** The requests a page on another web site can make the owner's browser send, and a program that does not say it sends JSON. */
const FOREIGN = "https://elsewhere.example";
const ACROSS: Array<{ what: string; methods: string[]; headers: Record<string, string>; body?: string }> = [
  { what: "text/plain from another site", methods: ["POST", "PUT", "PATCH", "DELETE"], headers: { "content-type": "text/plain;charset=UTF-8", origin: FOREIGN, "sec-fetch-site": "cross-site" }, body: "{}" },
  { what: "a form from another site", methods: ["POST"], headers: { "content-type": "application/x-www-form-urlencoded", origin: FOREIGN, "sec-fetch-site": "cross-site" }, body: "a=1" },
  { what: "a multipart form from another site", methods: ["POST"], headers: { "content-type": "multipart/form-data; boundary=x", origin: FOREIGN, "sec-fetch-site": "cross-site" }, body: "--x--" },
  { what: "no content type from another site", methods: ["POST"], headers: { origin: FOREIGN, "sec-fetch-site": "cross-site" }, body: "{}" },
  { what: "text/plain from an older browser (Origin only)", methods: ["POST"], headers: { "content-type": "text/plain", origin: FOREIGN }, body: "{}" },
  { what: "text/plain with no Origin at all", methods: ["POST"], headers: { "content-type": "text/plain" }, body: "{}" },
  { what: "JSON the browser marks cross-site", methods: ["POST", "PUT", "PATCH", "DELETE"], headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: "{}" },
  { what: "JSON from a sibling site", methods: ["POST"], headers: { "content-type": "application/json", "sec-fetch-site": "same-site", origin: "https://other.local.example" }, body: "{}" },
  { what: "JSON with a foreign Origin (no Sec-Fetch-Site)", methods: ["POST"], headers: { "content-type": "application/json", origin: FOREIGN }, body: "{}" },
  { what: "JSON with the Origin null", methods: ["POST"], headers: { "content-type": "application/json", origin: "null" }, body: "{}" },
];

async function serve(access: "open" | "private" | "password"): Promise<{ base: string; reached: () => number; cookie: string }> {
  const store = await openStore({});
  closers.push(() => store.close());
  const web = createWeb({
    ...(access === "password" ? { password: PASSWORD } : {}),
    ...(access === "private" ? { declaredPrivate: true } : {}),
    store: async () => store,
    info: async () => ({ version: "9.9.9" }),
    runTool: async () => ({ text: "ran", isError: false }),
  });
  let reached = 0;
  const http = await serveHttp(OPTIONS, {
    port: 0,
    host: "127.0.0.1",
    token: TOKEN,
    keyed: ["/runner"],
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
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  let cookie = "";
  if (access === "password") {
    const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
    cookie = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    reached = 0;
  }
  return { base, reached: () => reached, cookie };
}

describe("another web site's request (#415)", () => {
  const { patterns, paths } = routesOfApi();

  it("reads every route of the data API from its source", () => {
    // a floor, not the count: a route that is added comes in by itself
    expect(patterns.length).toBeGreaterThanOrEqual(20);
    expect(paths).toEqual(expect.arrayContaining(["/api/tools/a", "/api/prompts/job/aa/live", "/api/approvals/1/approve", "/api/audit", "/api/ruleset", "/api/again", "/api/content", "/api/news/login"]));
  });

  for (const access of ["open", "private", "password"] as const)
    it(`${access}: every request that changes something, to every route and to none, is refused before any route runs`, async () => {
      const { base, reached, cookie } = await serve(access);
      const targets = [...paths, "/api/no-such-route", "/not-the-api", "/"];
      const wrong: string[] = [];
      for (const path of targets)
        await Promise.all(
          ACROSS.flatMap((a) =>
            a.methods.map(async (method) => {
              const r = await fetch(base + path, { method, headers: { ...a.headers, ...(cookie ? { cookie } : {}) }, ...(a.body !== undefined ? { body: a.body } : {}) });
              const body = (await r.json().catch(() => ({}))) as { error?: string; crossSite?: boolean };
              if (r.status !== 403 || body.error !== CROSS_SITE_REFUSAL || body.crossSite !== true) wrong.push(`${method} ${path} (${a.what}): ${r.status} ${body.error ?? ""}`);
            }),
          ),
        );
      expect(wrong).toEqual([]);
      expect(reached()).toBe(0);
      // the page's own request reaches the routes, as JSON from the same origin (or from a program, with no Origin)
      const own = await fetch(`${base}/api/setup`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: base, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ done: true }) });
      expect(own.status).toBe(200);
      const program = await fetch(`${base}/api/setup`, { method: "POST", headers: { "content-type": "application/json; charset=utf-8", ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ done: false }) });
      expect(program.status).toBe(200);
      // reads are never refused here: another site cannot read their answer (no CORS header is sent)
      const read = await fetch(`${base}/api/me`, { headers: { origin: FOREIGN, "sec-fetch-site": "cross-site" } });
      expect(read.status).toBe(200);
      expect(read.headers.get("access-control-allow-origin")).toBeNull();
      expect(reached()).toBe(3);
    });

  it("the paths with keys of their own are the only exceptions: /mcp and the runner's", async () => {
    const { base, reached } = await serve("open");
    // /mcp asks for its key, not for a page
    const mcp = await fetch(base + MCP_PATH, { method: "POST", headers: { "content-type": "text/plain", origin: FOREIGN, "sec-fetch-site": "cross-site" }, body: "{}" });
    expect(mcp.status).toBe(401);
    // the runner's routes are reached (they check their own key on every request: desk.ts)
    expect((await fetch(`${base}/runner/sessions/blob?key=x`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: "bytes" })).status).toBe(204);
    expect(reached()).toBe(1);
    // a path that only starts like one is not one of them
    expect((await fetch(`${base}/runnerx`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })).status).toBe(403);
    expect(keyedPath("/runner", ["/runner"])).toBe(true);
    expect(keyedPath("/runner/claim", ["/runner"])).toBe(true);
    expect(keyedPath("/runnerx", ["/runner"])).toBe(false);
  });
});

describe("the rule (same-origin.ts)", () => {
  const json = { "content-type": "application/json" };
  it("lets reads, the page's JSON and a program's JSON go on", () => {
    expect(crossSite({ method: "GET", "sec-fetch-site": "cross-site" })).toBeUndefined();
    expect(crossSite({ method: "HEAD" })).toBeUndefined();
    expect(crossSite({ method: "POST", ...json, "sec-fetch-site": "same-origin", origin: "http://gm.example:8080", host: "gm.example:8080" })).toBeUndefined();
    expect(crossSite({ method: "POST", "content-type": "Application/JSON; charset=utf-8", "sec-fetch-site": "none" })).toBeUndefined();
    expect(crossSite({ method: "POST", ...json, origin: "http://gm.example:8080", host: "GM.example:8080" })).toBeUndefined();
    expect(crossSite({ method: "DELETE", ...json })).toBeUndefined();
  });
  it("refuses everything else that changes something", () => {
    expect(crossSite({ method: "POST" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "OPTIONS", origin: FOREIGN })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", "content-type": "application/jsonx" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", "content-type": "text/plain; application/json" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", ...json, origin: "http://gm.example:8081", host: "gm.example:8080" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", ...json, origin: "http://gm.example:8080" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", ...json, origin: "file:///x", host: "x" })).toBe(CROSS_SITE_REFUSAL);
    expect(crossSite({ method: "POST", ...json, "sec-fetch-site": "same-site" })).toBe(CROSS_SITE_REFUSAL);
  });
});
