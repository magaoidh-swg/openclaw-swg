// The first-run setup (#329): when the service offers it (packages/core/setup.ts), the data API's
// /api/setup, the first choice of a ruleset on a fresh store, and what each step of the page says
// (apps/web/src/lib/setup.ts).
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { sharedStore } from "../core/store.ts";
import { rulesetPlan, rulesetView, saveRuleset, type RulesetSettings } from "../core/ruleset-now.ts";
import { firstChoiceFree, setupOffered } from "../core/setup.ts";
import { limitsOf } from "../core/turns.ts";
import { gameStep, nextStep, setupSteps, SUGGESTED_NAMES } from "../../apps/web/src/lib/setup.ts";
import { choiceButton, type RulesView } from "../../apps/web/src/lib/rules.ts";
import { createWeb } from "./api.ts";

const TOKEN = "t".repeat(32);
const PASSWORD = "correct horse battery";
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
const json = (r: Response): Promise<any> => r.json();
const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function start(o: { password?: string } = {}) {
  const settings: RulesetSettings = {};
  const store = await sharedStore({}, settings);
  const web = createWeb({
    ...(o.password ? { password: o.password } : {}),
    store: async () => store,
    info: async () => ({}),
    ruleset: { view: () => rulesetView(settings), plan: (change) => rulesetPlan(settings, change), save: (change) => saveRuleset(settings, change, "operator", "2026-12-17T10:00:00.000Z") },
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
  const get = async (path: string) => json(await fetch(`${base}${path}`, { headers: { cookie } }));
  const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { store, get, post };
}

describe("when the first-run setup is offered", () => {
  it("is offered on a fresh store only, never to a server that has names or turns, and not once it is done", () => {
    expect(setupOffered({ names: 0, turns: 0, done: false })).toBe(true);
    expect(setupOffered({ names: 4, turns: 0, done: false })).toBe(false);
    expect(setupOffered({ names: 0, turns: 12, done: false })).toBe(false);
    expect(setupOffered({ names: 0, turns: 0, done: true })).toBe(false);
  });

  it("lets the first choice of a ruleset on a fresh store go without the password again, never on an open deployment", () => {
    const fresh = { names: 0, turns: 0, done: false, rulesetFrom: "unset", password: true };
    expect(firstChoiceFree(fresh)).toBe(true);
    expect(firstChoiceFree({ ...fresh, password: false })).toBe(false);
    expect(firstChoiceFree({ ...fresh, rulesetFrom: "saved" })).toBe(false);
    expect(firstChoiceFree({ ...fresh, rulesetFrom: "configuration" })).toBe(false);
    expect(firstChoiceFree({ ...fresh, names: 1 })).toBe(false);
  });
});

describe("the first-run setup in the data API", () => {
  it("offers it on a fresh store, takes the first ruleset with no password again, and stops offering it once a name is saved or it is done", async () => {
    const { store, get, post } = await start({ password: PASSWORD });
    expect(await get("/api/setup")).toMatchObject({ offered: true, names: 0, turns: 0, done: false, open: false });
    // the first choice: Relaxed loosens nothing that was set, so it asks nothing
    const first = await post("/api/ruleset", { ruleset: "relaxed" });
    expect(first.status).toBe(200);
    expect((await store.settings()).ruleset?.value).toBe("relaxed");
    // a second loosening asks, as on any server
    expect((await post("/api/ruleset", { ruleset: "official" })).status).toBe(200);
    expect((await post("/api/ruleset", { ruleset: "relaxed" })).status).toBe(403);
    // a name: no longer offered by itself
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined) }, "operator", "2026-12-17T10:00:00.000Z");
    expect(await get("/api/setup")).toMatchObject({ offered: false, names: 1 });
    // done, and offered again from Settings
    const done = await post("/api/setup", { done: true });
    expect(await json(done)).toMatchObject({ done: true, offered: false });
    expect((await store.settings())["setup.done"]?.value).toBe("done");
    expect((await post("/api/setup", { done: "yes" })).status).toBe(400);
    expect(await json(await post("/api/setup", { done: false }))).toMatchObject({ done: false });
  });

  it("on an open deployment a fresh store's first choice is held as everywhere: Relaxed is refused with what to set", async () => {
    const { get, post } = await start();
    expect(await get("/api/setup")).toMatchObject({ offered: true, open: true });
    const r = await post("/api/ruleset", { ruleset: "relaxed" });
    expect(r.status).toBe(403);
    expect((await json(r)).error).toContain("SWG_MCP_RULESET");
    // Official is tighter than nothing chosen: it asks nothing, and the ruleset is then chosen (#364)
    expect((await post("/api/ruleset", { ruleset: "official" })).status).toBe(200);
    expect(await get("/api/ruleset")).toMatchObject({ ruleset: "official", from: "saved" });
  });
});

describe("the setup page's steps", () => {
  const providers = [
    { id: "anthropic", label: "Anthropic (Claude)", has_key: false, needs_key: true, needs_url: false, base_url: null },
    { id: "ollama", label: "Ollama", has_key: false, needs_key: false, needs_url: true, base_url: null },
  ];
  it("says what is true for each step, and opens the first that is not done", () => {
    const fresh = setupSteps({ game: { ok: false, text: "This application cannot reach the game: no such container" }, rulesetFrom: "unset", providers, names: [], chatNames: [], turns: [] });
    expect(fresh.map((s) => [s.id, s.done])).toEqual([
      ["game", false],
      ["rules", false],
      ["key", false],
      ["names", false],
      ["tell", false],
    ]);
    expect(fresh[1]?.now).toContain("held to Official");
    expect(nextStep(fresh)).toBe("game");
    const ready = setupSteps({
      game: { ok: true, text: "The game answers." },
      rulesetFrom: "saved",
      ruleset: "Official",
      providers: [{ ...providers[0]!, has_key: true }, providers[1]!],
      chatNames: ["gm"],
      names: [
        { name: "GM", mode: "gamemaster", on: true, answers: true },
        { name: "Holocron", mode: "gamemaster", on: true, answers: true },
      ],
      turns: [{ name: "GM", state: "done" }],
    });
    expect(ready.every((s) => s.done)).toBe(true);
    expect(ready.map((s) => s.now)).toEqual(["The game answers.", "This server's ruleset is Official.", "A model can be reached through Anthropic (Claude).", "Players can write to GM.", "GM answered a tell."]);
    expect(nextStep(ready)).toBeUndefined();
  });

  it("does not count a name switched off, or a turn that failed, and says when the Studio does not answer", () => {
    const steps = setupSteps({ chatNames: ["GM"], names: [{ name: "GM", mode: "gamemaster", on: false, answers: true }], turns: [{ name: "GM", state: "failed" }] });
    expect(steps.find((s) => s.id === "names")?.done).toBe(false);
    expect(steps.find((s) => s.id === "tell")?.done).toBe(false);
    expect(steps.find((s) => s.id === "key")?.now).toContain("not answering");
    // a local model needs its address, not a key
    expect(setupSteps({ providers: [{ ...providers[1]!, base_url: "http://ollama:11434" }], names: [], chatNames: [], turns: [] }).find((s) => s.id === "key")?.done).toBe(true);
  });

  it("marks the game connected only when the game answered, and otherwise says why it cannot be reached (#364)", () => {
    const bridge = { text: "bridge 8, protocol 2", bridge: 8, hello: true, protocol: 2, verbs: [], lacks: [] };
    // the error of the whole overview
    expect(gameStep({ error: "connect ECONNREFUSED" })).toEqual({ ok: false, text: "This application cannot reach the game: connect ECONNREFUSED." });
    // a fresh stack whose game container does not exist: the overview has no error, its online says why
    const missing = gameStep({ driver: "swg-source", tools: 53, online: "unavailable: docker inspect failed: connect ENOENT /var/run/docker.sock", bridge: null });
    expect(missing.ok).toBe(false);
    expect(missing.text).toBe("This application cannot reach the game: docker inspect failed: connect ENOENT /var/run/docker.sock.");
    expect(missing.text).not.toContain("answers");
    // the game runs, and its GM bridge said nothing
    expect(gameStep({ driver: "swg-source", tools: 53, online: "2 online", bridge: null })).toMatchObject({ ok: false, text: expect.stringContaining("its GM bridge does not answer") });
    // no game set at all
    expect(gameStep({ driver: "swg-source", tools: 53, bridge: null })).toMatchObject({ ok: false, text: expect.stringContaining("no game to ask") });
    expect(gameStep({ driver: "core3", tools: 40 })).toMatchObject({ ok: false, text: expect.stringContaining("no game to ask") });
    // the bridge said hello
    expect(gameStep({ driver: "swg-source", tools: 53, online: "2 online", bridge }, "bridge 8")).toEqual({ ok: true, text: "The game answers. bridge 8." });
    // a driver with no bridge: its own check passed
    expect(gameStep({ driver: "core3", tools: 40, online: "Kira  account=7 admin=0  tatooine  ip=10.0.0.9" })).toEqual({ ok: true, text: "The game answers: this application reads who is online." });
    expect(setupSteps({ game: missing, names: [], chatNames: [], turns: [] })[0]).toMatchObject({ done: false, now: missing.text });
  });

  it("lets a store with no ruleset keep Official, and offers every other one as before (#364)", () => {
    const view = (ruleset: RulesView["ruleset"], from: RulesView["from"], actions = true) => ({ actions, ruleset, from }) as Pick<RulesView, "actions" | "ruleset" | "from">;
    expect(choiceButton(view("official", "unset"), { id: "official", label: "Official" })).toBe("Keep Official");
    expect(choiceButton(view("official", "unset"), { id: "relaxed", label: "Relaxed" })).toBe("Choose Relaxed");
    expect(choiceButton(view("official", "unset"), { id: "custom", label: "Custom" })).toBe("Choose Custom");
    // chosen already: no button for the one this server has
    expect(choiceButton(view("official", "saved"), { id: "official", label: "Official" })).toBeUndefined();
    expect(choiceButton(view("custom", "configuration"), { id: "custom", label: "Custom" })).toBeUndefined();
    // running tools from the pages is off: no button at all
    expect(choiceButton(view("official", "unset", false), { id: "official", label: "Official" })).toBeUndefined();
  });

  it("offers gm for the Game Master and support for Support (decision 13.1, #510): /tell gm and /tell support", () => {
    expect(SUGGESTED_NAMES.gamemaster).toBe("gm");
    expect(SUGGESTED_NAMES.support).toBe("support");
    // Core3's Game Master has the mode id staff
    expect(SUGGESTED_NAMES.staff).toBe("gm");
  });
});
