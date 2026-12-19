// The check of a content entry that saves nothing (#433): POST /api/content/check answers what a save would
// refuse and which of the game's names nobody could confirm, and writes nothing. On a store in memory.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { openStore, type Store } from "../core/store.ts";
import { draftRefs } from "../core/content-check.ts";
import { createWeb, type WebOptions } from "./api.ts";

const TOKEN = "t".repeat(32);
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

type Json = Record<string, unknown>;
interface Checked {
  ok: boolean;
  saved: boolean;
  problems: string[];
  unconfirmed: Array<{ kind: string; name: string; why: string }>;
}

async function serve(more: Partial<WebOptions> = {}): Promise<{ store: Store; check: (body: Json) => Promise<Checked>; save: (body: Json) => Promise<{ status: number; body: Json }>; base: string }> {
  const store = await openStore({});
  const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }), groundPlanets: ["tatooine", "naboo"], now: () => Date.parse("2026-12-16T13:00:00.000Z"), ...more });
  const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
  closers.push(() => new Promise((r) => http.close(r)));
  closers.push(() => store.close());
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const post = (path: string, body: Json) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return {
    store,
    base,
    check: async (body) => {
      const r = await post("/api/content/check", body);
      expect(r.status).toBe(200);
      return (await r.json()) as Checked;
    },
    save: async (body) => {
      const r = await post("/api/content", body);
      return { status: r.status, body: (await r.json()) as Json };
    },
  };
}

const theme = { kind: "theme", title: "The long drought", summary: "Water is short on Tatooine.", text: "Every well is guarded." };
const npc = { kind: "npc", mobile: "tusken_raider", planet: "tatooine", x: 60, z: -5100 };
const arc = (patch: Json = {}, phase: Json = {}): Json => ({ kind: "arc", title: "The raids", summary: "Raiders press on Anchorhead.", text: "Tusken raiders come down.", data: { phases: [{ title: "The raids", text: "Raiders gather.", ...phase }] }, ...patch });

/** Nothing is in the lore, and nothing ever was. */
async function nothingStored(store: Store): Promise<void> {
  expect(await store.listContent({})).toEqual([]);
}

describe("POST /api/content/check: would this entry be saved?", () => {
  it("takes what a save takes, and stores nothing", async () => {
    const { store, check, save } = await serve();
    expect(await check(theme)).toEqual({ ok: true, saved: false, problems: [], unconfirmed: [] });
    expect(await check(arc())).toMatchObject({ ok: true, saved: false, problems: [] });
    await nothingStored(store);
    // and the same entry is then saved by the save
    expect((await save(theme)).status).toBe(200);
    expect((await store.listContent({})).map((c) => c.title)).toEqual(["The long drought"]);
  });

  // one wrong thing each: the check and the save must say the same words, and neither may store it
  const wrong: Array<[what: string, body: Json]> = [
    ["no title", { ...theme, title: "" }],
    ["a title too long", { ...theme, title: "x".repeat(81) }],
    ["a summary of two lines", { ...theme, summary: "one\ntwo" }],
    ["no text", { ...theme, text: " " }],
    ["no kind", { ...theme, kind: "saga" }],
    ["an event with no start", { ...theme, kind: "event" }],
    ["ends before starts", { ...theme, kind: "event", starts: "2027-03-10T00:00:00Z", ends: "2027-03-01T00:00:00Z" }],
    ["a planet this game does not have", { ...theme, scope: ["hoth"] }],
    ["a place off the map", { kind: "place", title: "The well", summary: "A dry well.", text: "Nobody draws water.", data: { planet: "tatooine", x: 9000, z: 0 } }],
    ["an arc with no phases", arc({ data: {} })],
    ["a phase that counts nothing named", arc({}, { count: 30 })],
    ["a reward of no kind", arc({}, { rewards: [{ kind: "skill", name: "x" }] })],
    ["characters off the map", arc({}, { world: [{ ...npc, z: 8001 }] })],
    ["a world change outside where the arc applies", arc({ scope: ["naboo"] }, { world: [npc] })],
    ["a schedule that follows itself", arc({ id: "the-raids-0001", data: { phases: [{ title: "The raids", text: "Raiders gather." }], schedule: { follows: [{ arc: ["the-raids-0001"] }] } } })],
    ["a story with no steps", { kind: "story", title: "The well", summary: "A dry well.", text: "Find the water.", data: { quests: [] } }],
    // a field its kind does not have (#494)
    ["a theme with a field in data", { ...theme, data: { faction: "hutt" } }],
    ["a cast entry with data.creature", { kind: "cast", title: "Vess Tarkin", summary: "A moisture farmer.", text: "Nervous. Talks fast.", data: { creature: "commoner" } }],
    ["an arc with a field an arc does not have", arc({ data: { phases: [{ title: "The raids", text: "Raiders gather." }], mood: "grim" } })],
  ];

  it.each(wrong)("refuses %s in the words of the save, and stores nothing", async (_what, body) => {
    const { store, check, save } = await serve();
    const checked = await check(body);
    expect(checked.ok).toBe(false);
    expect(checked.saved).toBe(false);
    expect(checked.problems.length).toBeGreaterThan(0);
    const saved = await save(body);
    expect(saved.status).toBe(400);
    // every problem the check lists is in the sentence the save answers with
    for (const problem of checked.problems) expect(String(saved.body.error)).toContain(problem);
    await nothingStored(store);
  });

  it("a field the kind does not have: the check and the save say one sentence, which names the field and the fields the kind has (#494)", async () => {
    const { store, check, save } = await serve();
    const said = "data.creature is not a field of a cast entry. The data of a cast entry has mobile, mood and knows: take it out, and put what it says in one of those or in the entry's text";
    const cast = { kind: "cast", title: "Vess Tarkin", summary: "A moisture farmer.", text: "Nervous. Talks fast.", data: { creature: "commoner" } };
    expect(await check(cast)).toMatchObject({ ok: false, saved: false, problems: [said], unconfirmed: [] });
    expect(await save(cast)).toMatchObject({ status: 400, body: { error: said } });
    await nothingStored(store);
    // with the kind's own field it is taken
    expect((await check({ ...cast, data: { mobile: "commoner" } })).ok).toBe(true);
    expect((await save({ ...cast, data: { mobile: "commoner" } })).status).toBe(200);
  });

  it("such a field hides nothing else: the check goes on without it and lists what the game refuses too, and the save says both (#494)", async () => {
    const place = 'world change 1 of phase 1 "The raids" is at tatooine 60, -5100, which is inside a building.';
    const { store, check, save } = await serve({ verifyArc: async (phases) => (phases.some((p) => p.world?.length) ? [place] : []) });
    const stray = "data.mood is not a field of an arc. The data of an arc has phases, outcomes, audience, schedule and pattern: take it out, and put what it says in one of those or in the entry's text";
    const body = arc({ data: { phases: [{ title: "The raids", text: "Raiders gather.", world: [npc] }], mood: "grim" } });
    expect(await check(body)).toMatchObject({ ok: false, saved: false, problems: [stray, place], unconfirmed: [] });
    expect((await save(body)).body.error).toBe(`${stray}. The arc names something this game does not have, or puts something where no player can stand. 1. ${place}`);
    // what is wrong with the entry's own shape is still said alone, and first
    expect((await check(arc({ data: { phases: [], mood: "grim" } }))).problems).toEqual([expect.stringMatching(/^an arc needs data\.phases/)]);
    await nothingStored(store);
  });

  it("an entry kept from before with such a field is read and listed as it is, moves between states, and is refused at its next save until the field is taken out (#494)", async () => {
    const { store, check, save, base } = await serve();
    // as an earlier version saved it: the save took any field then
    const held = { mobile: "commoner", owes: "a smuggler", debt: 5000 };
    await store.saveContent({ id: "vess-tarkin-0001", kind: "cast", title: "Vess Tarkin", summary: "A moisture farmer.", text: "Nervous. Talks fast.", data: JSON.stringify(held), author: "human" }, "operator", "2026-12-10T10:00:00.000Z");
    // it opens: every field it holds is there
    const opened = (await (await fetch(`${base}/api/content/vess-tarkin-0001`)).json()) as { content: { data: string } };
    expect(JSON.parse(opened.content.data)).toEqual(held);
    const listed = (await (await fetch(`${base}/api/content?kind=cast`)).json()) as Array<{ id: string; data: string }>;
    expect(listed.map((c) => [c.id, JSON.parse(c.data)])).toEqual([["vess-tarkin-0001", held]]);
    // a person approves it, sends it back and archives it: no state asks the check
    const move = (state: string) => fetch(`${base}/api/content/vess-tarkin-0001/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state }) });
    for (const state of ["approved", "draft", "archived", "draft"]) expect((await move(state)).status, state).toBe(200);
    // its next save says what to take out, and stores nothing
    const body = { id: "vess-tarkin-0001", kind: "cast", title: "Vess Tarkin", summary: "A moisture farmer east of Mos Eisley.", text: "Nervous. Talks fast." };
    const said = "data.owes and data.debt are not fields of a cast entry. The data of a cast entry has mobile, mood and knows: take them out, and put what they say in one of those or in the entry's text";
    expect((await check({ ...body, data: held })).problems).toEqual([said]);
    expect(await save({ ...body, data: held })).toMatchObject({ status: 400, body: { error: said } });
    expect((await store.getContent("vess-tarkin-0001"))?.version).toBe(1);
    expect(JSON.parse((await store.getContent("vess-tarkin-0001"))?.data ?? "{}")).toEqual(held);
    // taken out, with what they said moved to what the character knows: saved as a new version
    const saved = await save({ ...body, data: { mobile: "commoner", knows: ["Owes a smuggler 5000 credits."] } });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ version: 2, data: JSON.stringify({ mobile: "commoner", knows: ["Owes a smuggler 5000 credits."] }) });
    // the version it was is kept in its history
    expect((await store.contentHistory("vess-tarkin-0001")).map((h) => h.what)).toContain("created");
  });

  it("asks the game what a save asks: a place where nobody can stand is refused by both", async () => {
    const said = 'world change 1 of phase 1 "The raids" is at tatooine 60, -5100, which is inside a building.';
    const { store, check, save } = await serve({ verifyArc: async (phases) => (phases.some((p) => p.world?.length) ? [said] : []) });
    const body = arc({}, { world: [npc] });
    expect(await check(body)).toMatchObject({ ok: false, saved: false, problems: [said], unconfirmed: [] });
    expect((await save(body)).body.error).toBe(`The arc names something this game does not have, or puts something where no player can stand. 1. ${said}`);
    expect((await check(arc())).ok).toBe(true);
    await nothingStored(store);
  });

  const named = arc({}, { rewards: [{ kind: "static_item", name: "item_stimpack_a_02_01" }], world: [npc, { kind: "lair", lair: "bantha_herd", level: 10, planet: "tatooine", x: 1, z: 2 }] });

  it("names every name of the game's it could not confirm: all of them on a server with no game", async () => {
    const { check } = await serve();
    const checked = await check(named);
    expect(checked.ok).toBe(true);
    expect(checked.unconfirmed).toEqual([
      { kind: "creature", name: "tusken_raider", why: "this server has no game to ask" },
      { kind: "lair", name: "bantha_herd", why: "this server has no game to ask" },
      { kind: "item", name: "item_stimpack_a_02_01", why: "this server has no game to ask" },
    ]);
  });

  it("names only what the game could not answer for, and nothing the game has", async () => {
    const asked: string[] = [];
    const { check } = await serve({
      confirmNames: async (refs) =>
        refs.map((ref) => {
          asked.push(`${ref.kind} ${ref.name}`);
          return ref.kind === "lair" ? { state: "unchecked" as const, why: "the game's tables could not be read" } : { state: "known" as const };
        }),
    });
    expect((await check(named)).unconfirmed).toEqual([{ kind: "lair", name: "bantha_herd", why: "the game's tables could not be read" }]);
    expect(asked).toEqual(["creature tusken_raider", "lair bantha_herd", "item item_stimpack_a_02_01"]);
    // an entry that names nothing of the game's asks nothing
    asked.length = 0;
    expect((await check(theme)).unconfirmed).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("refuses a character that appears as something the game does not have, as a save does", async () => {
    const { store, check, save } = await serve({ confirmNames: async (refs) => refs.map((ref) => (ref.name === "tusken_raidr" ? { state: "unknown" as const, word: "tusken", close: ["tusken_raider"] } : { state: "known" as const })) });
    const cast = (mobile: string) => ({ kind: "cast", title: "Vess Tarkin", summary: "A trader.", text: "She sells water.", data: { mobile } });
    expect(await check(cast("tusken_raidr"))).toMatchObject({ ok: false, saved: false, problems: ['the game has no creature "tusken_raidr" (close: tusken_raider)'], unconfirmed: [] });
    expect((await save(cast("tusken_raidr"))).body.error).toBe('The character appears as something this game does not have. 1. the game has no creature "tusken_raidr" (close: tusken_raider)');
    await nothingStored(store);
    expect(await check(cast("tusken_raider"))).toEqual({ ok: true, saved: false, problems: [], unconfirmed: [] });
  });

  it("checks an entry that exists as the version it would become, and leaves it as it was", async () => {
    const { store, check, save } = await serve();
    const made = (await save({ ...theme, scope: ["tatooine"] })).body as { id: string; version: number };
    const before = await store.getContent(made.id);
    expect((await check({ ...theme, id: made.id, title: "The longer drought" })).ok).toBe(true);
    // its kind is the stored one, as in a save: a place's rules do not apply to a theme sent as a place
    expect((await check({ ...theme, id: made.id, kind: "place" })).ok).toBe(true);
    expect((await check({ ...theme, id: made.id, title: "" })).ok).toBe(false);
    expect(await store.getContent(made.id)).toEqual(before);
    expect((await store.contentHistory(made.id)).length).toBe(1);
  });

  it("a scene that names a cast entry for another planet is refused on save and on approval, with both planets (#498)", async () => {
    const { store, check, save, base } = await serve();
    await store.saveContent({ id: "vess-tarkin-k3f9", kind: "cast", title: "Vess Tarkin", summary: "A farmer.", text: "Proud.", data: JSON.stringify({ mobile: "noble" }), author: "operator", scope: { planets: ["tatooine"] } }, "operator", "2026-12-16T12:00:00.000Z");
    await store.setContentState("vess-tarkin-k3f9", "approved", "operator", "2026-12-16T12:00:00.000Z");
    const story = (planet: string) => ({
      kind: "story",
      title: `Hear Vess on ${planet}`,
      summary: "A word at the well.",
      text: "She waits.",
      data: { quests: [{ title: "Hear her", text: "Go to her.", steps: [{ kind: "scene", title: "At the well", text: "Listen.", planet, x: 1, z: 2, place: "The well", cast: [{ id: "vess", cast: "vess-tarkin-k3f9" }], beats: [] }] }] },
    });
    const wrong = await check(story("naboo"));
    expect(wrong.ok).toBe(false);
    expect(wrong.problems.join(" ")).toContain("tatooine");
    expect(wrong.problems.join(" ")).toContain("naboo");
    expect((await save(story("naboo"))).status).toBe(400);
    const made = (await save(story("tatooine"))).body as { id: string };
    const held = await store.getContent("vess-tarkin-k3f9");
    if (!held) throw new Error("no cast entry");
    await store.saveContent({ id: held.id, kind: held.kind, title: held.title, summary: held.summary, text: held.text, data: held.data, author: "operator", scope: { planets: ["naboo"] } }, "operator", "2026-12-16T12:10:00.000Z");
    const refused = await fetch(`${base}/api/content/${made.id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    expect(refused.status).toBe(400);
    const error = ((await refused.json()) as { error: string }).error;
    expect(error).toContain("tatooine");
    expect(error).toContain("naboo");
    expect((await store.getContent(made.id))?.state).toBe("draft");
  });

  it("is the operator's, like the save: nothing without signing in", async () => {
    const store = await openStore({});
    const web = createWeb({ password: "correct horse battery", store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const r = await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/api/content/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(theme) });
    expect(r.status).toBe(401);
  });
});

describe("the names an entry holds", () => {
  it("are read by its kind: a story's creatures and rewards, an event's herald and token, a cast member's creature", () => {
    const story = { quests: [{ title: "The well", text: "Find water.", steps: [{ kind: "hunt", title: "Raiders", text: "Drive them off.", planet: "tatooine", x: 1, z: 2, place: "the well", creature: "tusken_raider", count: 3 }], rewards: [{ kind: "xp", name: "quest_combat", count: 100 }] }] };
    expect(draftRefs({ kind: "story", data: JSON.stringify(story) })).toEqual([
      { kind: "creature", name: "tusken_raider" },
      { kind: "xp", name: "quest_combat" },
    ]);
    expect(draftRefs({ kind: "event", data: JSON.stringify({ attendance: { herald: { mobile: "commoner" }, reward: { kind: "badge", name: "bdg_community_live_event" } } }) })).toEqual([
      { kind: "creature", name: "commoner" },
      { kind: "badge", name: "bdg_community_live_event" },
    ]);
    expect(draftRefs({ kind: "cast", data: '{"mobile":"commoner"}' })).toEqual([{ kind: "creature", name: "commoner" }]);
    expect(draftRefs({ kind: "theme", data: "{}" })).toEqual([]);
    expect(draftRefs({ kind: "story", data: "not json" })).toEqual([]);
  });
});

describe("POST /api/news/check: would this headline be published?", () => {
  const ask = async (base: string, path: string, body: Json) => {
    const r = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Json };
  };

  it("takes what the save takes, as it would be kept, and publishes nothing", async () => {
    const { store, base } = await serve();
    const checked = await ask(base, "/api/news/check", { text: "  The harvest fair\nopens in Theed. ", planet: "Naboo", days: 3 });
    expect(checked).toEqual({ status: 200, body: { ok: true, saved: false, problems: [], headline: { text: "The harvest fair opens in Theed.", planet: "naboo", days: 3 } } });
    expect(await store.listNews()).toEqual([]);
    // the save takes the same, and keeps it
    const saved = await ask(base, "/api/news", { text: "The harvest fair opens in Theed.", planet: "Naboo", days: 3 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ text: "The harvest fair opens in Theed.", planet: "naboo" });
  });

  it("refuses what the save refuses, in the save's own words", async () => {
    const { store, base } = await serve();
    for (const body of [{ text: "x".repeat(201) }, { text: "" }, { text: "Fine.", days: 61 }, { text: "Fine.", planet: "space_tatooine" }, {}]) {
      const checked = await ask(base, "/api/news/check", body);
      const saved = await ask(base, "/api/news", body);
      expect(checked.status).toBe(200);
      expect(saved.status).toBe(400);
      expect(checked.body).toEqual({ ok: false, saved: false, problems: [saved.body.error] });
    }
    expect(await store.listNews()).toEqual([]);
  });
});
