// The ruleset in the data API (#322): shown to a signed-in person, tightened with one click, loosened
// only with the password asked again, never loosened on an open deployment, and recorded.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { sharedStore } from "../core/store.ts";
import { rulesetPlan, rulesetView, saveRuleset, webRuleset, type RulesetSettings } from "../core/ruleset-now.ts";
import { AS_BEFORE, capsHeld, DEVELOPER, OFFICIAL, PRESETS, RELAXED, RELAXED_BEFORE, rulesetFrom, SWITCH_IDS, type SwitchId } from "../core/ruleset.ts";
import { capsOf, capsOffLine, grouped, looserLine, loosens, profileLines, rulesSource, upgradeNote, type RulesView } from "../../apps/web/src/lib/rules.ts";
import { budgetLine, creditsWorth } from "../../apps/web/src/lib/payout.ts";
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
  return { store, get, post, base, cookie };
}

describe("the ruleset in the data API", () => {
  it("shows a running server's upgrade as Custom with every switch as it behaved, each with its words", async () => {
    const { get } = await start({ password: PASSWORD, upgraded: true });
    const view = await get();
    expect(view).toMatchObject({ actions: true, open: false, ruleset: "custom", from: "saved", by: "upgrade" });
    expect(view.rulesets.map((r: { id: string }) => r.id)).toEqual(["official", "relaxed", "developer", "custom"]);
    expect(Object.fromEntries(view.switches.map((s: { id: string; value: string }) => [s.id, s.value]))).toEqual(AS_BEFORE);
    for (const s of view.switches) expect(s).toMatchObject({ title: expect.any(String), group: expect.any(String), whenRefused: expect.any(String), sets: { official: OFFICIAL[s.id as SwitchId], developer: DEVELOPER[s.id as SwitchId] } });
  });

  it("reads a fresh store as Official, and the configuration's until a person saves one", async () => {
    expect(await (await start({ password: PASSWORD })).get()).toMatchObject({ ruleset: "official", from: "unset" });
    expect(await (await start({ password: PASSWORD, settings: { ruleset: "developer" } })).get()).toMatchObject({ ruleset: "developer", from: "configuration", configured: "developer" });
  });

  it("shows a server that chose Relaxed before #426 as Custom with every switch as it was, and a profile chosen after takes the note away", async () => {
    const { get, post, store } = await start({ password: PASSWORD });
    // as store migration 43 leaves the rows of a server that had chosen the old Relaxed
    await store.setSetting("ruleset", "custom", "operator", "2026-12-01T09:00:00.000Z");
    for (const id of SWITCH_IDS) await store.setSetting(`ruleset.${id}`, RELAXED_BEFORE[id], "operator", "2026-12-01T09:00:00.000Z");
    await store.setSetting("ruleset.was", "relaxed", "upgrade", "2026-12-18T09:00:00.000Z");
    const view = await get();
    expect(view).toMatchObject({ ruleset: "custom", from: "saved", by: "operator", renamedFrom: "relaxed" });
    expect(Object.fromEntries(view.switches.map((s: { id: string; value: string }) => [s.id, s.value]))).toEqual(RELAXED_BEFORE);
    // Developer from there lifts the caps and nothing else: the password is asked again, and nothing is saved
    const asked = await post({ ruleset: "developer" });
    expect([asked.status, (await json(asked)).error]).toEqual([403, "Type the web application's password again to loosen this server's ruleset (Reward caps and budgets)."]);
    expect((await get()).renamedFrom).toBe("relaxed");
    // today's Relaxed is stricter: one click, no password, and the note goes
    const r = await post({ ruleset: "relaxed" });
    expect(r.status).toBe(200);
    const after = await json(r);
    expect(after.renamedFrom).toBeUndefined();
    expect(Object.fromEntries(after.switches.map((s: { id: string; value: string }) => [s.id, s.value]))).toEqual(RELAXED);
    expect((await store.settings())["ruleset.was"]).toBeUndefined();
  });

  it("says on the page that relaxed in the configuration changed its meaning, while the configuration is the source", async () => {
    const view = await (await start({ password: PASSWORD, settings: { ruleset: "relaxed" } })).get();
    expect(view).toMatchObject({ ruleset: "relaxed", from: "configuration", configured: "relaxed" });
    expect(view.configNote).toMatch(/Up to version 0\.49 that name unlocked everything.*everything unlocked is developer\./);
    expect(Object.fromEntries(view.switches.map((s: { id: string; value: string }) => [s.id, s.value]))).toEqual(RELAXED);
    expect((await (await start({ password: PASSWORD, settings: { ruleset: "developer" } })).get()).configNote).toBeUndefined();
  });

  it("tightens with no password asked, and records who and when in the activity log", async () => {
    const { post, store } = await start({ password: PASSWORD, upgraded: true });
    const r = await post({ switches: { forSelf: "nobody" } });
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body).toMatchObject({ ruleset: "custom", by: "upgrade", line: "the ruleset stays Custom; What a player may ask for themselves: Nobody" });
    expect(body.switches.find((s: { id: string }) => s.id === "forSelf").value).toBe("nobody");
    expect((await store.settings())["ruleset.forSelf"]).toMatchObject({ value: "nobody", by: "operator" });
    const [call] = await store.calls({ tool: "ruleset" });
    expect(call).toMatchObject({ role: "operator", client: "web", tool: "ruleset", result: "the ruleset stays Custom; What a player may ask for themselves: Nobody" });
    expect(call?.args).not.toContain("password");
    // Official: tighter still
    expect((await post({ ruleset: "official" })).status).toBe(200);
    expect((await store.settings()).ruleset?.value).toBe("official");
  });

  it("loosens only with the password given again", async () => {
    const { post, store } = await start({ password: PASSWORD, upgraded: true });
    const asked = await post({ ruleset: "developer" });
    expect(asked.status).toBe(403);
    expect(await json(asked)).toEqual({ error: "Type the web application's password again to loosen this server's ruleset (What a player may ask for themselves; Reward caps and budgets; Rehearsing a draft in game).", again: true });
    expect((await post({ ruleset: "developer", password: "wrong horse battery" })).status).toBe(403);
    expect((await store.settings()).ruleset?.value).toBe("custom");
    // Relaxed loosens one switch of a server as it behaved before rulesets, so it asks too
    const relaxed = await post({ ruleset: "relaxed" });
    expect([relaxed.status, (await json(relaxed)).error]).toEqual([403, "Type the web application's password again to loosen this server's ruleset (Rehearsing a draft in game)."]);
    const done = await post({ ruleset: "developer", password: PASSWORD });
    expect(done.status).toBe(200);
    expect((await store.settings()).ruleset).toMatchObject({ value: "developer", by: "operator" });
    // Custom's rows go with it: Developer sets every switch
    expect((await store.settings())["ruleset.forSelf"]).toBeUndefined();
    // a switch of Custom toward Developer's value asks too
    expect((await post({ ruleset: "official" })).status).toBe(200);
    expect((await post({ ruleset: "custom", switches: { code: "on" } })).status).toBe(403);
    expect((await post({ ruleset: "custom", switches: { code: "on" }, password: PASSWORD })).status).toBe(200);
  });

  it("on an open deployment refuses to loosen, says what to set, and goes back to the configuration with no password", async () => {
    const { post, store } = await start({ upgraded: true, settings: { ruleset: "developer" } });
    const r = await post({ switches: { forSelf: "everyone" } });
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
    expect(await json(back)).toMatchObject({ ruleset: "developer", from: "configuration" });
    expect(Object.keys(await store.settings()).filter((k) => k.startsWith("ruleset"))).toEqual([]);
  });

  it("refuses a change that is not one, and a change when the operator's actions are off", async () => {
    const { post } = await start({ password: PASSWORD, upgraded: true });
    const bad = await post({ switches: { forSelf: "friends" } });
    expect([bad.status, (await json(bad)).error]).toEqual([400, "What a player may ask for themselves is one of nobody, team, everyone."]);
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

describe("the arc form and the reward caps (#426)", () => {
  // an arc whose one phase pays a character more than an arc's whole budget
  const rewards = [{ kind: "credits", count: 600_000 }];

  it.each([
    ["official", true],
    ["relaxed", true],
    ["developer", false],
  ] as const)("under %s the form says an arc over its budget cannot be approved exactly when the service refuses it", async (ruleset, held) => {
    const { get, base, cookie, store } = await start({ password: PASSWORD, settings: { ruleset } });
    const headers = { cookie, "content-type": "application/json" };
    // what the form reads: the ruleset's view, and the arc's budget
    const caps = capsOf(await get());
    expect(caps.held).toBe(held);
    const budget = (await json(await fetch(`${base}/api/given?days=1`, { headers: { cookie } }))).budgets.arc as number;
    const said = budgetLine(creditsWorth(rewards), budget, caps.held);
    // what the service does with the same arc
    const made = await json(await fetch(`${base}/api/content`, { method: "POST", headers, body: JSON.stringify({ kind: "arc", title: "Too Rich", summary: "S", text: "X", data: { phases: [{ title: "Gold", text: "Gold.", rewards }] } }) }));
    const approved = await fetch(`${base}/api/content/${made.id}/state`, { method: "POST", headers, body: JSON.stringify({ state: "approved" }) });
    expect(approved.status).toBe(held ? 400 : 200);
    expect(said?.over).toBe(approved.status === 400);
    // the arc's own page is told the same about its budget
    await store.startArcRun(made.id, "2026-12-17T12:00:00.000Z");
    expect((await json(await fetch(`${base}/api/arcs/${made.id}`, { headers: { cookie } }))).budget).toMatchObject({ budget, cost: 600_000, capped: held });
  });
});

describe("the Rules page's rules", () => {
  const rows = (ruleset: string, switches: Record<string, string> = {}) => ({ ruleset: { value: ruleset, by: "upgrade", updated: "t" }, ...Object.fromEntries(Object.entries(switches).map(([id, value]) => [`ruleset.${id}`, { value, by: "upgrade", updated: "t" }])) });
  // what the service answers, read as the page reads it
  const view = (o: Partial<RulesView> = {}, ruleset = "custom"): RulesView => ({
    actions: true,
    open: false,
    ...webRuleset(rulesetFrom(rows(ruleset, ruleset === "custom" ? AS_BEFORE : {}))),
    by: "upgrade",
    at: "2026-12-17T09:00:00.000Z",
    ...o,
  });
  const when = (iso: string) => iso.slice(0, 10);

  it("says where the ruleset came from, in one line", () => {
    expect(rulesSource(view(), when)).toBe("Set by the update that brought rulesets on 2026-12-17: every switch as this server behaved before.");
    expect(rulesSource(view({ from: "unset", by: undefined }), when)).toBe("Nobody has chosen yet: held to Official.");
    expect(rulesSource(view({ from: "configuration" }), when)).toBe("Set in the server's configuration (SWG_MCP_RULESET).");
    expect(rulesSource(view({ by: "operator", configured: "developer" }), when)).toBe("Saved by operator on 2026-12-17. The configuration says Developer.");
    // a server that had the old Relaxed is told so once, in the notes; any other is told nothing
    expect(upgradeNote(view({ by: "operator", renamedFrom: "relaxed" }))).toBe("This server had the old Relaxed. Its switches are unchanged and shown as Custom. Choose Developer for no caps, or Relaxed for the new milder set.");
    expect(upgradeNote(view())).toBeUndefined();
  });

  it("says in one line what a looser rule asks for", () => {
    expect(looserLine({ open: false })).toBe("A looser rule asks for the password again.");
    expect(looserLine({ open: false, access: "private" })).toBe("Declared private: a looser rule asks for nothing more.");
    expect(looserLine({ open: true, access: "open" })).toMatch(/^No password is set: a rule is made stricter here, never looser\. .*SWG_MCP_RULESET/);
  });

  it("lists on each profile's card what it allows and refuses, from the service's lines, for the switches this server shows", () => {
    const v = view();
    const card = (id: string, of = v) => profileLines(of, of.rulesets.find((r) => r.id === id)!).map((l) => `${l.allowed ? "+" : "-"}${l.switch}`);
    expect(card("official")).toEqual(["-forSelf", "-forOthers", "+forWorld", "-adminLevel", "-askedGifts", "-byHand", "-agentGives", "-caps", "-code", "-rehearsals", "-testList"]);
    expect(card("relaxed")).toEqual(["+forSelf", "-forOthers", "+forWorld", "+adminLevel", "+askedGifts", "+byHand", "+agentGives", "-caps", "-code", "+rehearsals", "+testList"]);
    expect(card("developer").filter((l) => l.startsWith("-"))).toEqual(["-forOthers"]);
    // Custom's list is this server's switches as they stand, and none while another profile is chosen
    expect(card("custom")).toEqual(["+forSelf", "-forOthers", "+forWorld", "+adminLevel", "+askedGifts", "+byHand", "+agentGives", "-caps", "+code", "-rehearsals", "+testList"]);
    expect(card("custom", view({}, "official"))).toEqual([]);
    // a server with no stories and no Tester key shows neither switch, on any card
    const fewer = { ...v, switches: v.switches.filter((s) => s.id !== "rehearsals" && s.id !== "testList") };
    for (const id of ["official", "relaxed", "developer", "custom"]) expect(card(id, fewer)).toHaveLength(9);
    // only Developer says what still holds
    expect(v.rulesets.filter((r) => r.holds?.length).map((r) => r.id)).toEqual(["developer"]);
  });

  it("tells a page whether the reward caps and budgets are held as the service's own question does, and under which profile", () => {
    for (const id of ["official", "relaxed", "developer"] as const) {
      const now = { ruleset: id, switches: PRESETS[id], from: "saved" as const };
      expect(capsOf(webRuleset(now)).held, id).toBe(capsHeld(now));
    }
    expect(capsOf(webRuleset({ ruleset: "developer", switches: DEVELOPER, from: "saved" }))).toEqual({ held: false, profile: "Developer" });
    expect(capsOf(webRuleset({ ruleset: "custom", switches: { ...OFFICIAL, caps: "off" }, from: "saved" }))).toEqual({ held: false, profile: "Custom" });
    expect(capsOf(webRuleset({ ruleset: "custom", switches: { ...DEVELOPER, caps: "held" }, from: "saved" }))).toEqual({ held: true, profile: "Custom" });
    // a ruleset that could not be read, or a server with none: held, as capsHeld(undefined)
    expect([capsOf(undefined), capsHeld(undefined)]).toEqual([{ held: true }, true]);
    expect(capsOffLine({ held: false, profile: "Developer" })).toBe("Nothing is cut on this server: its Developer profile turns the reward caps and budgets off.");
    expect(capsOffLine({ held: false })).toBe("Nothing is cut on this server: its rules turn the reward caps and budgets off.");
  });

  it("puts the switches under their headings, leaves an empty heading out, and says which values loosen", () => {
    const v = view();
    expect(grouped(v).map((g) => [g.title, g.switches.map((s) => s.id)])).toEqual([
      ["Who agents answer", ["forSelf", "forOthers", "forWorld", "adminLevel"]],
      ["Gifts", ["askedGifts", "byHand", "agentGives", "caps"]],
      ["Development and testing", ["code", "rehearsals", "testList"]],
    ]);
    expect(grouped({ ...v, switches: v.switches.filter((s) => s.group !== "testing") }).map((g) => g.id)).toEqual(["answers", "gifts"]);
    // every value has its tick or cross and its phrase
    for (const s of v.switches) for (const x of s.values) expect([typeof x.allowed, typeof x.line]).toEqual(["boolean", "string"]);
    const forSelf = v.switches[0];
    if (!forSelf) throw new Error("no switch");
    expect([loosens(forSelf, "everyone"), loosens(forSelf, "nobody"), loosens(forSelf, "team")]).toEqual([true, false, false]);
    expect(OFFICIAL.forSelf).toBe(forSelf.sets?.official);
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
