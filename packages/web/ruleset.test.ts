// The ruleset in the data API (#322): shown to a signed-in person, tightened with one click, loosened
// only with the password asked again, never loosened on an open deployment, and recorded.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { sharedStore } from "../core/store.ts";
import { rulesetPlan, rulesetView, saveRuleset, webRuleset, type RulesetSettings } from "../core/ruleset-now.ts";
import { AS_BEFORE, rulesetFrom, SWITCH_IDS } from "../core/ruleset.ts";
import { loosens, rulesSource, wouldChange, type RulesView } from "../../apps/web/src/lib/rules.ts";
import { createWeb } from "./api.ts";
import { saveMode, testCharactersNow, testListChange } from "../core/modes.ts";
import { MODES } from "../../drivers/swg-source/roles.ts";

const TOKEN = "t".repeat(32);
const PASSWORD = "correct horse battery";
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
// what the API answers, read as the page reads it
const json = (r: Response): Promise<any> => r.json();
const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function start(o: { password?: string; settings?: RulesetSettings; upgraded?: boolean; actions?: boolean } = {}) {
  const settings: RulesetSettings = o.settings ?? {};
  const store = await sharedStore({}, settings);
  if (o.upgraded) {
    await store.setSetting("ruleset", "custom", "upgrade", "2026-12-17T09:00:00.000Z");
    for (const id of SWITCH_IDS) await store.setSetting(`ruleset.${id}`, AS_BEFORE[id], "upgrade", "2026-12-17T09:00:00.000Z");
  }
  let at = 0;
  const web = createWeb({
    ...(o.password ? { password: o.password } : {}),
    store: async () => store,
    info: async () => ({}),
    ruleset: {
      view: () => rulesetView(settings),
      plan: (change) => rulesetPlan(settings, change),
      ...(o.actions === false ? {} : { save: (change) => saveRuleset(settings, change, "operator", `2026-12-17T10:0${at++}:00.000Z`) }),
    },
  });
  const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
  closers.push(() => new Promise((r) => http.close(r)));
  closers.push(() => store.close());
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  let cookie = "";
  if (o.password) {
    const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: o.password }) });
    cookie = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  }
  const get = async () => json(await fetch(`${base}/api/ruleset`, { headers: { cookie } }));
  const post = (body: unknown) => fetch(`${base}/api/ruleset`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { store, get, post, base };
}

describe("the ruleset in the data API", () => {
  it("shows a running server's upgrade as Custom with every switch as it behaved, each with its words", async () => {
    const { get } = await start({ password: PASSWORD, upgraded: true });
    const view = await get();
    expect(view).toMatchObject({ actions: true, open: false, ruleset: "custom", from: "saved", by: "upgrade" });
    expect(view.rulesets.map((r: { id: string }) => r.id)).toEqual(["official", "relaxed", "custom"]);
    expect(Object.fromEntries(view.switches.map((s: { id: string; value: string }) => [s.id, s.value]))).toEqual(AS_BEFORE);
    for (const s of view.switches) expect(s).toMatchObject({ title: expect.any(String), what: expect.any(String), refuses: expect.any(String), official: s.values[0].value });
  });

  it("reads a fresh store as Official, and the configuration's until a person saves one", async () => {
    expect(await (await start({ password: PASSWORD })).get()).toMatchObject({ ruleset: "official", from: "unset" });
    expect(await (await start({ password: PASSWORD, settings: { ruleset: "relaxed" } })).get()).toMatchObject({ ruleset: "relaxed", from: "configuration", configured: "relaxed" });
  });

  it("tightens with no password asked, and records who and when in the activity log", async () => {
    const { post, store } = await start({ password: PASSWORD, upgraded: true });
    const r = await post({ switches: { sandbox: "nobody" } });
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body).toMatchObject({ ruleset: "custom", by: "upgrade", line: "the ruleset stays Custom; Who may use the Sandbox: Nobody" });
    expect(body.switches.find((s: { id: string }) => s.id === "sandbox").value).toBe("nobody");
    expect((await store.settings())["ruleset.sandbox"]).toMatchObject({ value: "nobody", by: "operator" });
    const [call] = await store.calls({ tool: "ruleset" });
    expect(call).toMatchObject({ role: "operator", client: "web", tool: "ruleset", result: "the ruleset stays Custom; Who may use the Sandbox: Nobody" });
    expect(call?.args).not.toContain("password");
    // Official: tighter still
    expect((await post({ ruleset: "official" })).status).toBe(200);
    expect((await store.settings()).ruleset?.value).toBe("official");
  });

  it("loosens only with the password given again", async () => {
    const { post, store } = await start({ password: PASSWORD, upgraded: true });
    const asked = await post({ ruleset: "relaxed" });
    expect(asked.status).toBe(403);
    expect(await json(asked)).toEqual({ error: "Type the web application's password again to loosen this server's ruleset (Who may use the Sandbox; Rehearsing a draft in game).", again: true });
    expect((await post({ ruleset: "relaxed", password: "wrong horse battery" })).status).toBe(403);
    expect((await store.settings()).ruleset?.value).toBe("custom");
    const done = await post({ ruleset: "relaxed", password: PASSWORD });
    expect(done.status).toBe(200);
    expect((await store.settings()).ruleset).toMatchObject({ value: "relaxed", by: "operator" });
    // Custom's rows go with it: Relaxed sets every switch
    expect((await store.settings())["ruleset.sandbox"]).toBeUndefined();
    // a switch of Custom toward Relaxed's value asks too
    expect((await post({ ruleset: "official" })).status).toBe(200);
    expect((await post({ ruleset: "custom", switches: { code: "on" } })).status).toBe(403);
    expect((await post({ ruleset: "custom", switches: { code: "on" }, password: PASSWORD })).status).toBe(200);
  });

  it("on an open deployment refuses to loosen, says what to set, and goes back to the configuration with no password", async () => {
    const { post, store } = await start({ upgraded: true, settings: { ruleset: "relaxed" } });
    const r = await post({ switches: { sandbox: "everyone" } });
    expect(r.status).toBe(403);
    const body = await json(r);
    expect(body.open).toBe(true);
    expect(body.error).toContain("SWG_MCP_RULESET");
    expect(body.error).toContain("Use the configuration");
    // tightening works on an open deployment
    expect((await post({ switches: { askedGifts: "never" } })).status).toBe(200);
    // and taking back what was saved lets the configuration's stand, as a mode's policy taken back does (#277)
    const back = await post({ ruleset: null });
    expect(back.status).toBe(200);
    expect(await json(back)).toMatchObject({ ruleset: "relaxed", from: "configuration" });
    expect(Object.keys(await store.settings()).filter((k) => k.startsWith("ruleset"))).toEqual([]);
  });

  it("refuses a change that is not one, and a change when the operator's actions are off", async () => {
    const { post } = await start({ password: PASSWORD, upgraded: true });
    const bad = await post({ switches: { sandbox: "friends" } });
    expect([bad.status, (await json(bad)).error]).toEqual([400, "Who may use the Sandbox is one of nobody, team, everyone."]);
    const off = await start({ password: PASSWORD, upgraded: true, actions: false });
    expect(await off.get()).toMatchObject({ actions: false });
    expect((await off.post({ ruleset: "official" })).status).toBe(403);
  });

  it("answers nothing without signing in", async () => {
    const { base } = await start({ password: PASSWORD });
    expect((await fetch(`${base}/api/ruleset`)).status).toBe(401);
    expect((await fetch(`${base}/api/ruleset`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
  });
});

describe("the Rules page's rules", () => {
  const view = (o: Partial<RulesView> = {}): RulesView => ({
    actions: true,
    open: false,
    ruleset: "custom",
    from: "saved",
    by: "upgrade",
    at: "2026-12-17T09:00:00.000Z",
    rulesets: [
      { id: "official", label: "Official", means: "" },
      { id: "relaxed", label: "Relaxed", means: "" },
      { id: "custom", label: "Custom", means: "" },
    ],
    switches: webRuleset(rulesetFrom({ ruleset: { value: "custom", by: "upgrade", updated: "t" }, ...Object.fromEntries(SWITCH_IDS.map((id) => [`ruleset.${id}`, { value: AS_BEFORE[id], by: "upgrade", updated: "t" }])) })).switches,
    ...o,
  });
  const when = (iso: string) => iso.slice(0, 10);

  it("says where the ruleset came from", () => {
    expect(rulesSource(view(), when)).toMatch(/^Set by the update that brought rulesets on 2026-12-17: Custom, with every switch as this server behaved before/);
    expect(rulesSource(view({ from: "unset", by: undefined }), when)).toMatch(/held to Official, the strictest/);
    expect(rulesSource(view({ by: "operator", configured: "relaxed" }), when)).toBe('Saved here by operator on 2026-12-17. The configuration says Relaxed: "Use the configuration" lets it stand.');
  });

  it("lists what choosing Official or Relaxed would change, and which values loosen", () => {
    expect(wouldChange(view(), "relaxed")).toEqual([
      { title: "Who may use the Sandbox", from: "The team", to: "Everyone" },
      { title: "Rehearsing a draft in game", from: "Off", to: "On" },
    ]);
    expect(wouldChange(view(), "official").map((c) => c.title)).toHaveLength(7);
    const sandbox = view().switches[0];
    if (!sandbox) throw new Error("no switch");
    expect([loosens(sandbox, "everyone"), loosens(sandbox, "nobody"), loosens(sandbox, "team")]).toEqual([true, false, false]);
  });
});

describe("what the ruleset holds in the data API (#323)", () => {
  async function startModes(ruleset: "official" | "relaxed", password?: string) {
    const settings = { approvalPolicy: {}, testCharacters: [] as string[], protectedCharacters: ["Owner"], ruleset } as const;
    const s = { ...settings, testCharacters: [...settings.testCharacters], protectedCharacters: [...settings.protectedCharacters] };
    const store = await sharedStore({}, s);
    const web = createWeb({
      ...(password ? { password } : {}),
      store: async () => store,
      info: async () => ({}),
      modes: { list: async () => [], save: (role, change) => saveMode({ modes: MODES }, s, role, change, "operator", "2026-12-17T10:00:00.000Z"), testChange: (next) => testListChange(s, next) },
      approvals: { approve: async (id) => (await store.getApproval(id))!, refuse: async (id) => (await store.getApproval(id))! },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    let cookie = "";
    if (password) cookie = ((await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) })).headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const post = (path: string, body: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { store, post, s };
  }

  it("under Official adding a test character asks for the password again, removing one does not, and every change is in the activity log", async () => {
    const { post, store, s } = await startModes("official", PASSWORD);
    const asked = await post("modes/qa", { testCharacters: ["Testa"] });
    expect(asked.status).toBe(403);
    expect((await json(asked)).error).toBe("Type the web application's password again to put Testa on the test list.");
    expect(await testCharactersNow(s)).toEqual([]);
    expect((await post("modes/qa", { testCharacters: ["Testa"], password: PASSWORD })).status).toBe(200);
    expect(await testCharactersNow(s)).toEqual(["Testa"]);
    expect((await post("modes/qa", { testCharacters: [] })).status).toBe(200);
    const calls = await store.calls({ tool: "test_list" });
    expect(calls.map((c) => c.result)).toEqual(["the test list: removed Testa (held by the ruleset)", "the test list: added Testa (held by the ruleset)"]);
    // with no password, it is refused and says what to set
    const open = await startModes("official");
    const refused = await open.post("modes/qa", { testCharacters: ["Testa"] });
    expect(refused.status).toBe(403);
    expect((await json(refused)).error).toContain("sets testCharacters in the settings file");
  });

  it("under Relaxed the test list is any setting, and still recorded", async () => {
    const { post, store } = await startModes("relaxed", PASSWORD);
    expect((await post("modes/qa", { testCharacters: ["Testa"] })).status).toBe(200);
    expect((await store.calls({ tool: "test_list" }))[0]?.result).toBe("the test list: added Testa");
  });

  it("approving a grant by hand the ruleset held asks for the password again; an agent's approval does not", async () => {
    const { post, store } = await startModes("official", PASSWORD);
    const expires = "2027-01-01T00:00:00.000Z";
    const byHand = await store.addApproval({ role: "operator", client: "web", tool: "grant", args: '{"player":"kira"}', reason: "held", expires }, "2026-12-17T10:00:00.000Z");
    const agents = await store.addApproval({ role: "gamemaster", client: "runner", tool: "grant", args: '{"player":"kira"}', reason: "over", expires }, "2026-12-17T10:00:00.000Z");
    const asked = await post(`approvals/${byHand.id}/approve`, {});
    expect([asked.status, (await json(asked)).error]).toEqual([403, `Type the web application's password again to approve a grant by hand (approval ${byHand.id}).`]);
    expect((await post(`approvals/${byHand.id}/approve`, { password: PASSWORD })).status).toBe(200);
    expect((await post(`approvals/${agents.id}/approve`, {})).status).toBe(200);
  });
});
