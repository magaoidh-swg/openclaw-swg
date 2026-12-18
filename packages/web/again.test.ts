// The controls that ask for the web application's password again (#277): a key as good as a shell
// on the host, a mode that acts with nobody asked, a prompt version made live, and a provider's key
// (the Studio asks /api/again). On an open deployment each is refused with what to set instead;
// behind a password each needs the password in the request, whatever the session.
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { openStore } from "../core/store.ts";
import { CROSS_SITE_REFUSAL } from "../core/same-origin.ts";
import { createAgents } from "../core/agents.ts";
import { loosens } from "../core/modes.ts";
import { hostKeyVariable } from "../core/roles.ts";
import { liveText } from "../core/prompts.ts";
import { MODES, OPERATOR_BLOCKED } from "../../drivers/swg-source/roles.ts";
import { BOOK as CORE3, MODES as CORE3_MODES } from "../../drivers/core3/roles.ts";
import { OPERATOR_BLOCKED as CORE3_BLOCKED } from "../../drivers/core3/tools.ts";
import { accessOf, againCheck, openKeyRefusal, openWebLine, PRIVATE_NOT_JSON, privateNoAllowLine, privateWebLine, webStartLines } from "./again.ts";
import { createWeb, webEnv } from "./api.ts";
import { OPERATOR_ROLE } from "../core/roles.ts";
import type { RulesetPlan } from "../core/ruleset.ts";
import type { WebRuleset } from "../core/ruleset-now.ts";
import type { WebAgentTools } from "../core/agent-tools-now.ts";

const TOKEN = "t".repeat(32);
const PASSWORD = "correct horse battery";
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
const BOOK = { modes: MODES };

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe("which controls ask again", () => {
  it("a key asks again for a mode that holds every tool or one the web application never runs, on both drivers", () => {
    const asks = (name: string) => hostKeyVariable(BOOK, OPERATOR_BLOCKED, name);
    expect(asks("developer")).toBe("SWG_MCP_TOKEN");
    expect(asks("qa")).toBe("SWG_MCP_TOKEN_QA");
    for (const mode of MODES.filter((m) => m.name !== "developer" && m.name !== "qa")) expect([mode.name, asks(mode.name)]).toEqual([mode.name, undefined]);
    expect(asks("nobody")).toBeUndefined();
    expect(CORE3_MODES.map((m) => [m.name, hostKeyVariable(CORE3, CORE3_BLOCKED, m.name) ?? null])).toEqual([
      ["developer", "SWG_MCP_TOKEN"],
      ["staff", null],
    ]);
  });

  it("a policy asks again when the mode would act with nobody asked, as it is held to it", () => {
    const l = (name: string, policy: unknown) => loosens(BOOK, name, policy);
    expect([l("developer", "none"), l("developer", "risky"), l("developer", "all")]).toEqual([true, false, false]);
    // a page's choice taken back: what the person who runs the service configured holds, and is never asked
    expect(l("developer", null)).toBe(false);
    expect([l("gamemaster", "autonomous"), l("gamemaster", "risky"), l("gamemaster", null)]).toEqual([true, false, false]);
    // "none" for the game master is read as acting alone, so it asks too
    expect(l("gamemaster", "none")).toBe(true);
    expect([l("support", "all"), l("support", undefined), l("qa", "none"), l("nobody", "none"), l("developer", "sideways")]).toEqual([false, false, true, false, false]);
  });

  it("the check: open is refused with what to set, a missing or wrong password is asked again", () => {
    const same = (a: string, b: string) => a === b;
    expect(againCheck(undefined, PASSWORD, "do it", "set it", same)).toEqual({ error: "set it", open: true });
    // declared private (#386): a JSON request goes on with no password; another is refused; a password deployment is not changed by it
    expect(againCheck(undefined, undefined, "do it", "set it", same, { private: true, json: true })).toBeUndefined();
    expect(againCheck(undefined, undefined, "do it", "set it", same, { private: true, json: false })).toEqual({ error: PRIVATE_NOT_JSON });
    expect(againCheck(undefined, undefined, "do it", "set it", same, { private: false, json: true })).toEqual({ error: "set it", open: true });
    expect(againCheck(PASSWORD, undefined, "do it", "set it", same, { private: true, json: true })).toMatchObject({ again: true });
    expect(againCheck(PASSWORD, undefined, "do it", "set it", same)).toEqual({ error: "Type the web application's password again to do it.", again: true });
    expect(againCheck(PASSWORD, "nope", "do it", "set it", same)).toMatchObject({ again: true });
    expect(againCheck(PASSWORD, PASSWORD, "do it", "set it", same)).toBeUndefined();
  });
});

describe("the data API, open and behind a password", () => {
  async function startWith(password: string | undefined) {
    const store = await openStore({});
    const agents = createAgents({ store: async () => store, role: (name) => MODES.some((m) => m.name === name) });
    const saved: Array<{ role: string; policy: unknown }> = [];
    const web = createWeb({
      ...(password ? { password } : {}),
      store: async () => store,
      info: async () => ({}),
      runTool: async () => ({ text: "", isError: false }),
      modes: {
        list: async () => [],
        save: async (role, change) => void saved.push({ role, policy: change.policy }),
        loosens: (role, policy) => loosens(BOOK, role, policy),
      },
      agents: {
        list: agents.list,
        asksAgain: (role) => hostKeyVariable(BOOK, OPERATOR_BLOCKED, role),
        connect: agents.connect,
        disconnect: agents.disconnect,
        setOn: (id, on) => agents.setOn(id, on, "operator"),
        withdraw: agents.withdraw,
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    let cookie = "";
    if (password) {
      const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      cookie = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    }
    const post = async (path: string, body: unknown = {}) => {
      const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const listed = async () => (await (await fetch(`${base}/api/agents`, { headers: { cookie } })).json()) as { password: boolean; agents: Array<{ id: string; defined?: string; keyed: boolean; asksAgain?: boolean; refused?: string }> };
    const id = async (mode: string) => (await listed()).agents.find((a) => a.defined === mode)?.id ?? "";
    await store.addPromptVersion({ slot: "job:story", text: "Write every story as a ballad.", baseHash: "0123456789abcdef", by: "operator" }, "2026-12-16T12:00:00.000Z");
    return { store, saved, post, listed, id };
  }

  it("open: no key for Developer or QA, the page is told why and what to set, and Support runs here, with no key to make", async () => {
    const { post, listed, id } = await startWith(undefined);
    const shown = await listed();
    expect(shown.password).toBe(false);
    const developer = shown.agents.find((a) => a.defined === "developer");
    expect(developer).toMatchObject({ asksAgain: true, refused: openKeyRefusal("Developer", "SWG_MCP_TOKEN") });
    expect(shown.agents.find((a) => a.defined === "support")).not.toHaveProperty("asksAgain");

    for (const [mode, variable] of [["developer", "SWG_MCP_TOKEN"], ["qa", "SWG_MCP_TOKEN_QA"]] as const) {
      // even with a password in the body: there is none to check it against
      const r = await post(`agents/${await id(mode)}/connect`, { password: PASSWORD });
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ open: true });
      expect(r.body).not.toHaveProperty("token");
      expect(String(r.body.error)).toContain(variable);
      expect(String(r.body.error)).toContain("SWG_MCP_WEB_PASSWORD");
    }
    // no key was made
    expect((await listed()).agents.filter((a) => a.keyed)).toEqual([]);
    // Support runs in this application (issue #229): it is refused, not asked again, and no key is made
    const support = await post(`agents/${await id("support")}/connect`);
    expect(support.status).toBe(409);
    expect(String(support.body.error)).toContain("runs in this application");
    expect((await listed()).agents.filter((a) => a.keyed)).toEqual([]);
    // switching Developer off and on stays a harmless action
    expect((await post(`agents/${await id("developer")}/off`)).status).toBe(200);
    expect((await post(`agents/${await id("developer")}/on`)).status).toBe(200);
  });

  it("open: no mode is set to act with nobody asked, no prompt version made live, no provider key saved; the rest goes on", async () => {
    const { store, saved, post } = await startWith(undefined);
    for (const [mode, policy] of [["developer", "none"], ["gamemaster", "autonomous"], ["qa", "none"]] as const) {
      const r = await post(`modes/${mode}`, { policy });
      expect([mode, r.status, r.body.open]).toEqual([mode, 403, true]);
      expect(String(r.body.error)).toContain(`approvalPolicy for ${mode}`);
    }
    expect(saved).toEqual([]);
    expect((await post("modes/developer", { policy: "risky" })).status).toBe(200);
    expect((await post("modes/developer", { policy: null })).status).toBe(200);
    expect((await post("modes/support", { policy: "all" })).status).toBe(200);
    expect((await post("modes/gamemaster", { paused: true })).status).toBe(200);
    expect(saved).toEqual([
      { role: "developer", policy: "risky" },
      { role: "developer", policy: null },
      { role: "support", policy: "all" },
      { role: "gamemaster", policy: undefined },
    ]);

    const live = await post("prompts/job/story/live", { version: 1 });
    expect([live.status, live.body.open]).toEqual([403, true]);
    expect(await liveText(store, "job:story")).toBeUndefined();
    // a draft is still kept, and going back to the built-in prompt still works
    expect((await post("prompts/job/story", { text: "Write every story as a sonnet.", base: "0123456789abcdef" })).status).toBe(200);
    expect((await post("prompts/job/story/live", { version: null })).status).toBe(200);

    const again = await post("again", { password: PASSWORD });
    expect([again.status, again.body.open]).toEqual([403, true]);
    expect(String(again.body.error)).toContain("STUDIO_MODEL_API_KEY");
  });

  it("behind a password: each control asks for it again, refuses a wrong one, and goes on with the right one", async () => {
    const { store, saved, post, listed, id } = await startWith(PASSWORD);
    expect((await listed()).password).toBe(true);
    expect((await listed()).agents.find((a) => a.defined === "developer")).not.toHaveProperty("refused");
    const developer = await id("developer");

    const asked = await post(`agents/${developer}/connect`);
    expect([asked.status, asked.body.again, asked.body.error]).toEqual([403, true, "Type the web application's password again to make a key for Developer."]);
    expect((await post(`agents/${developer}/connect`, { password: "not the password" })).body).toMatchObject({ again: true });
    expect((await listed()).agents.filter((a) => a.keyed)).toEqual([]);
    const made = await post(`agents/${developer}/connect`, { password: PASSWORD });
    expect(made.status).toBe(200);
    expect(String(made.body.token)).toMatch(/^swgm_/);
    // a key that replaces it asks again too
    expect((await post(`agents/${developer}/connect`)).status).toBe(403);
    // an agent that runs here is refused before any password is asked
    expect((await post(`agents/${await id("support")}/connect`)).status).toBe(409);

    expect((await post("modes/developer", { policy: "none" })).body).toMatchObject({ again: true });
    expect((await post("modes/developer", { policy: "none", password: PASSWORD })).status).toBe(200);
    expect(saved).toEqual([{ role: "developer", policy: "none" }]);

    expect((await post("prompts/job/story/live", { version: 1 })).body).toMatchObject({ again: true });
    expect(await liveText(store, "job:story")).toBeUndefined();
    expect((await post("prompts/job/story/live", { version: 7, password: PASSWORD })).status).toBe(400);
    expect((await post("prompts/job/story/live", { version: 1, password: PASSWORD })).body).toMatchObject({ live: { version: 1, by: "operator" } });
    expect(await liveText(store, "job:story")).toMatchObject({ version: 1 });

    expect((await post("again", {})).body).toMatchObject({ again: true });
    expect((await post("again", { password: "wrong" })).status).toBe(403);
    expect(await post("again", { password: PASSWORD })).toEqual({ status: 200, body: { ok: true } });
  });
});

describe("declared private (#386): only the owner can reach it, so the owner's controls work with no password", () => {
  it("is set only by SWG_MCP_WEB=private, never with a password, and says so at start", () => {
    const read = () => "";
    expect(webEnv({ SWG_MCP_WEB: "private" }, read)).toEqual({ on: true, declaredPrivate: true, actions: true, proxies: [] });
    expect(webEnv({ SWG_MCP_WEB: " Private " , SWG_MCP_WEB_ACTIONS: "off" }, read)).toEqual({ on: true, declaredPrivate: true, actions: false, proxies: [] });
    // nothing set changes nothing: open as before, a password as before
    expect(webEnv({ SWG_MCP_WEB: "open" }, read)).toEqual({ on: true, declaredPrivate: false, actions: false, proxies: [] });
    expect(webEnv({ SWG_MCP_WEB_PASSWORD: PASSWORD }, read)).toEqual({ on: true, password: PASSWORD, declaredPrivate: false, actions: true, proxies: [] });
    expect(webEnv({}, read)).toEqual({ on: false, declaredPrivate: false, actions: false, proxies: [] });
    expect(() => webEnv({ SWG_MCP_WEB: "private", SWG_MCP_WEB_PASSWORD: PASSWORD }, read)).toThrow(/both set: choose one/);
    expect(() => createWeb({ password: PASSWORD, declaredPrivate: true, store: async () => { throw new Error("unused"); }, info: async () => ({}) })).toThrow(/choose one/);
    expect(accessOf(undefined, true)).toBe("private");
    expect(accessOf(PASSWORD, true)).toBe("password");
    expect(accessOf(undefined, false)).toBe("open");
    expect(webStartLines({ on: true, password: false, declaredPrivate: true, actions: true })).toEqual([expect.stringContaining("declared PRIVATE"), privateWebLine, privateNoAllowLine]);
    expect(webStartLines({ on: true, password: false, declaredPrivate: false, actions: true })).toEqual([expect.stringContaining("OPEN: no sign-in"), openWebLine]);
    expect(webStartLines({ on: true, password: true, declaredPrivate: false, actions: true })).toHaveLength(1);
    expect(webStartLines({ on: false, password: false, declaredPrivate: false, actions: false })[0]).toContain("SWG_MCP_WEB=private");
  });

  type Access = "open" | "private" | "password";
  /** A web application with every one of the nine controls, as `access` serves it. */
  async function served(access: Access) {
    const store = await openStore({});
    const agents = createAgents({ store: async () => store, role: (name) => MODES.some((m) => m.name === name) });
    const done: string[] = [];
    const view: WebRuleset = { ruleset: "official", from: "saved", switches: [] } as unknown as WebRuleset;
    const tools: WebAgentTools = { held: true, profile: "Custom", kept: 1, groups: [], agents: [] };
    const web = createWeb({
      ...(access === "password" ? { password: PASSWORD } : {}),
      ...(access === "private" ? { declaredPrivate: true } : {}),
      store: async () => store,
      info: async () => ({}),
      runTool: async () => ({ text: "", isError: false }),
      modes: {
        list: async () => [],
        save: async (role, change) => void done.push(change.testCharacters !== undefined ? `test list ${JSON.stringify(change.testCharacters)}` : `${role} policy ${String(change.policy)}`),
        loosens: (role, policy) => loosens(BOOK, role, policy),
        // the ruleset holds the list: adding a name is one of the nine
        testChange: async (next) => (Array.isArray(next) ? { added: next.map(String), removed: [], held: true } : undefined),
      },
      ruleset: {
        view: async () => view,
        plan: async (change) => ({ writes: [], after: {}, ruleset: (change.ruleset ?? "custom") as RulesetPlan["ruleset"], loosens: change.ruleset === "relaxed" ? ["sandbox"] : [], cleared: false }) as unknown as RulesetPlan,
        save: async (change) => (done.push(`ruleset ${String(change.ruleset)}`), { view, line: "saved" }),
      },
      // one tool is off for Support: switching it back on is one of the nine (#427)
      agentTools: {
        view: async () => tools,
        plan: async (mode, change) => ({ mode, off: [], write: undefined, switchedOn: Array.isArray(change.on) ? change.on.map(String) : [], switchedOff: [] }),
        heldOff: async () => [],
        save: async (mode, change) => (done.push(`${mode} tools on ${JSON.stringify(change.on)}`), { view: tools, line: "saved" }),
      },
      approvals: {
        approve: async (id) => (done.push(`approved ${id}`), (await store.getApproval(id)) as NonNullable<Awaited<ReturnType<typeof store.getApproval>>>),
        refuse: async (id) => (await store.getApproval(id)) as NonNullable<Awaited<ReturnType<typeof store.getApproval>>>,
      },
      audit: async () => (done.push("audit shown"), { shown: true }),
      agents: {
        list: agents.list,
        asksAgain: (role) => hostKeyVariable(BOOK, OPERATOR_BLOCKED, role),
        connect: agents.connect,
        disconnect: agents.disconnect,
        setOn: (id, on) => agents.setOn(id, on, "operator"),
        withdraw: agents.withdraw,
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    let cookie = "";
    if (access === "password") {
      const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
      cookie = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    }
    /** As the page sends it (JSON), or as another web site could without asking first (text/plain). */
    const post = async (path: string, body: Record<string, unknown> = {}, as: "json" | "text" = "json") => {
      const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": as === "json" ? "application/json" : "text/plain;charset=UTF-8" }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const get = async (path: string) => (await (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json()) as Record<string, unknown>;
    await store.addPromptVersion({ slot: "job:story", text: "Write every story as a ballad.", baseHash: "0123456789abcdef", by: "operator" }, "2026-12-16T12:00:00.000Z");
    const byHand = await store.addApproval({ role: OPERATOR_ROLE, client: "web", tool: "grant", args: JSON.stringify({ player: "kira", kind: "credits", count: 50 }), reason: "held by the ruleset", expires: "2099-01-01T00:00:00.000Z" }, "2026-12-16T12:00:00.000Z");
    const agentId = async (mode: string) => ((await get("agents")).agents as Array<{ id: string; defined?: string }>).find((a) => a.defined === mode)?.id ?? "";
    /** The nine controls, each as one request: the body it needs, and what it did when it went through. */
    const controls: Array<{ what: string; path: () => Promise<string>; body: Record<string, unknown>; did: (r: { body: Record<string, unknown> }) => Promise<boolean> }> = [
      { what: "a Developer key", path: async () => `agents/${await agentId("developer")}/connect`, body: {}, did: async (r) => /^swgm_/.test(String(r.body.token)) },
      { what: "a Tester key", path: async () => `agents/${await agentId("qa")}/connect`, body: {}, did: async (r) => /^swgm_/.test(String(r.body.token)) },
      { what: "an agent that acts with nobody asked", path: async () => "modes/gamemaster", body: { policy: "autonomous" }, did: async () => done.includes("gamemaster policy autonomous") },
      { what: "a prompt version made live", path: async () => "prompts/job/story/live", body: { version: 1 }, did: async () => (await liveText(store, "job:story"))?.version === 1 },
      { what: "a looser ruleset", path: async () => "ruleset", body: { ruleset: "relaxed" }, did: async () => done.includes("ruleset relaxed") },
      { what: "a tool switched back on for an agent", path: async () => "agent-tools/support", body: { on: ["grant"] }, did: async () => done.includes('support tools on ["grant"]') },
      { what: "a test character the ruleset holds", path: async () => "modes/qa", body: { testCharacters: ["Kira"] }, did: async () => done.includes('test list ["Kira"]') },
      { what: "a grant by hand the ruleset held", path: async () => `approvals/${byHand.id}/approve`, body: {}, did: async () => done.includes(`approved ${byHand.id}`) },
      { what: "the audit report", path: async () => "audit", body: { days: 7 }, did: async () => done.includes("audit shown") },
      { what: "a provider's key or address (the Studio asks)", path: async () => "again", body: {}, did: async (r) => r.body.ok === true },
    ];
    return { post, get, controls };
  }

  it("open: each of the nine is refused, with what to set; nothing is done", async () => {
    const { post, get, controls } = await served("open");
    expect(await get("me")).toMatchObject({ auth: false, access: "open" });
    for (const c of controls) {
      const r = await post(await c.path(), c.body);
      expect({ what: c.what, status: r.status, open: r.body.open, did: await c.did(r) }).toEqual({ what: c.what, status: 403, open: true, did: false });
      expect(String(r.body.error)).toContain("SWG_MCP_WEB=private, only when nobody but the owner can reach this page");
    }
  });

  it("declared private: each of the nine goes on with no password, as JSON from the page; the same request from another web site is refused", async () => {
    const { post, get, controls } = await served("private");
    expect(await get("me")).toMatchObject({ signedIn: true, auth: false, access: "private" });
    expect(await get("ruleset")).toMatchObject({ open: false, access: "private" });
    expect(await get("setup")).toMatchObject({ open: false, access: "private" });
    expect(await get("agents")).toMatchObject({ password: false, access: "private" });
    expect(((await get("agents")).agents as Array<{ defined?: string; refused?: string }>).find((a) => a.defined === "developer")).not.toHaveProperty("refused");
    for (const c of controls) {
      const across = await post(await c.path(), c.body, "text");
      expect({ what: c.what, status: across.status, error: across.body.error, did: await c.did(across) }).toEqual({ what: c.what, status: 403, error: CROSS_SITE_REFUSAL, did: false });
      const r = await post(await c.path(), c.body);
      expect({ what: c.what, status: r.status, did: await c.did(r) }).toEqual({ what: c.what, status: 200, did: true });
    }
  });

  it("behind a password: each of the nine asks for it, and goes on with it", async () => {
    const { post, get, controls } = await served("password");
    expect(await get("me")).toMatchObject({ auth: true, access: "password" });
    for (const c of controls) {
      const asked = await post(await c.path(), c.body);
      expect({ what: c.what, status: asked.status, again: asked.body.again, did: await c.did(asked) }).toEqual({ what: c.what, status: 403, again: true, did: false });
      const r = await post(await c.path(), { ...c.body, password: PASSWORD });
      expect({ what: c.what, status: r.status, did: await c.did(r) }).toEqual({ what: c.what, status: 200, did: true });
    }
  });

  it("no request sets it: a body that names it changes nothing, and no route of the data API writes it", async () => {
    const { post, get } = await served("open");
    for (const body of [{ access: "private" }, { declaredPrivate: true }, { SWG_MCP_WEB: "private" }, { web: "private" }]) {
      for (const path of ["setup", "ruleset", "modes/developer", "again"]) await post(path, body);
      expect(await get("me")).toMatchObject({ access: "open" });
    }
    expect((await post(`agents/x/connect`, { declaredPrivate: true })).status).not.toBe(200);
    // the API reads it from createWeb's options alone: nothing in the store or a request is consulted
    const source = readFileSync(new URL("./api.ts", import.meta.url), "utf8");
    for (const line of source.split("\n").filter((l) => /declaredPrivate/.test(l) && !/^\s*(?:\*|\/\/|\/\*\*)/.test(l))) expect(line).toMatch(/env\.SWG_MCP_WEB|const declaredPrivate = web === "private"|declaredPrivate\??: boolean|o\.declaredPrivate|declaredPrivate && password|on: !!password \|\| open \|\| declaredPrivate/);
    expect(source).not.toMatch(/body\.(?:declaredPrivate|access)\b/);
    expect(source).not.toMatch(/(?:getSetting|setting)\([^)]*private/i);
  });
});
