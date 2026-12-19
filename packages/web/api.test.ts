// The web application's API: nothing without signing in, read-only when signed in, and the
// same store the tools write.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { runTool, serveHttp, type McpOptions } from "../core/mcp.ts";
import { ERROR_PREFIX, textResult } from "../core/tool.ts";
import { openStore, type Store } from "../core/store.ts";
import { TURN_LIMITS_DEFAULT, UNKEPT_FILTER, UNKEPT_WHY } from "../core/turns.ts";
import { createApprovals, needsApproval, type Approvals } from "../core/approvals.ts";
import { CORE_HELD, waitsView } from "../core/held.ts";
import { createWeb, ModeProblem, type WebMode } from "./api.ts";
import { createAgents, tokenHash } from "../core/agents.ts";
import { createZones, parseOff, ZONES_OFF_KEY } from "../core/zones.ts";
import { advanceArc, phasesOf } from "../core/arc.ts";
import { armArc, scheduleSettings } from "../core/arc-clock.ts";
import { liveKey, liveText, promptHash } from "../core/prompts.ts";
import { checkContent } from "../core/content.ts";

const TOKEN = "t".repeat(32);
const PASSWORD = "correct horse battery";
const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function start(): Promise<{ base: string; store: Store }> {
  const store = await openStore({});
  await store.openStory({ id: "the-well-0000", player: "kira", title: "The Well", brief: "A farmer <b>needs</b> help." }, "2026-12-16T12:00:00.000Z");
  await store.addNote("the-well-0000", "note", "She spared the raider.", "2026-12-16T12:05:00.000Z");
  await store.recordCall({ ts: "2026-12-16T12:06:00.000Z", role: "stage", client: "c", tool: "actor", args: '{"do":"say"}', result: "said", isError: false, ms: 20, story: "the-well-0000", player: "kira" });
  await store.recordCall({ ts: "2026-12-16T12:07:00.000Z", role: "companion", client: "", tool: "grant", args: "{}", result: "error: unknown tool grant", isError: true, ms: 1 });
  await store.addEvents([
    { ts: "2026-12-16T12:06:30.000Z", type: "scene", player: "kira", scene: "gate", actor: "501", kind: "heard", raw: '{"type":"scene","scene":"gate","kind":"heard","who":"Kira","text":"who sent you?"}' },
    { ts: "2026-12-16T12:08:00.000Z", type: "login", player: "tobin", raw: '{"type":"login","player":"tobin"}' },
  ]);
  const web = createWeb({ password: PASSWORD, store: async () => store, info: async () => ({ version: "9.9.9", driver: "test", tools: 3, roles: ["stage"] }), now: () => Date.parse("2026-12-16T13:00:00.000Z") });
  const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
  closers.push(() => new Promise((r) => http.close(r)));
  closers.push(() => store.close());
  return { base: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, store };
}

async function signIn(base: string): Promise<string> {
  const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
  expect(r.status).toBe(200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

describe("web application", () => {
  it("is the API only: no pages", async () => {
    const { base } = await start();
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/app.js`)).status).toBe(404);
  });

  it("serves the planets' maps for a place picker, and says so when there are none", async () => {
    const store = await openStore({});
    let asked = 0;
    const web = createWeb({
      store: async () => store,
      info: async () => ({ version: "9.9.9" }),
      groundPlanets: ["tatooine", "naboo", "dantooine"],
      maps: async (refresh) => {
        asked += refresh ? 10 : 1;
        return [{ planet: "tatooine", read: "2026-12-16T12:00:00.000Z", places: [{ name: "Mos Eisley", category: "trainer", sub: "trainer_medic", x: 3340, z: -4700 }, { name: "Lucky Despot", category: "cantina", x: 3363, z: -4586 }] }];
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const places = (await (await fetch(`${base}/api/places`)).json()) as { planets: Array<{ planet: string; places: Array<{ name: string; label: string }> }>; categories: Array<{ id: string; label: string; count: number }> };
    expect(places.planets[0]?.places.map((p) => `${p.label}: ${p.name}`)).toEqual(["Trainer medic: Mos Eisley", "Cantina: Lucky Despot"]);
    expect(places.categories).toEqual([
      { id: "cantina", label: "Cantina", count: 1 },
      { id: "trainer", label: "Trainer", count: 1 },
    ]);
    await fetch(`${base}/api/places?refresh=1`);
    expect(asked).toBe(11);
    // the planets of the game that have no map: not started yet, so there was no game server to read one from
    expect((places as { notStarted?: string[] }).notStarted).toEqual(["dantooine", "naboo"]);

    // a server with no game to ask
    const bare = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const other = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web: bare });
    closers.push(() => new Promise((r) => other.close(r)));
    expect(await (await fetch(`http://127.0.0.1:${(other.address() as AddressInfo).port}/api/places`)).json()).toEqual({ planets: [], categories: [], problem: "this server has no map to read" });
  });

  it("says whether a player can stand at a point, and refuses an arc that puts something where nobody can", async () => {
    const store = await openStore({});
    const points: string[] = [];
    const web = createWeb({
      store: async () => store,
      info: async () => ({ version: "9.9.9" }),
      checkPlace: async (planet, x, z) => {
        points.push(`${planet} ${x} ${z}`);
        if (planet === "dantooine") return { state: "unchecked", x, z, why: "no game server runs dantooine now" };
        return x === -5200 ? { state: "bad", x, z, reasons: ["inside a building (naboo/cantina_naboo; an estimate)"], near: { x: -5212, z: 4158, metres: 14, direction: "north-west" }, searched: true } : { state: "ok", x, z, height: 12, unknown: [] };
      },
      // the game's part: a world change at x -5200 is inside a building
      verifyArc: async (phases) => phases.flatMap((ph) => (ph.world ?? []).filter((w) => w.x === -5200).map(() => `world change 1 of phase 1 "${ph.title}" is at naboo -5200, 4150, which is inside a building. Use x -5212, z 4158 instead.`)),
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const check = async (query: string) => (await fetch(`${base}/api/places/check?${query}`)).json();
    expect(await check("planet=naboo&x=-4895&z=4106.4")).toEqual({ planet: "naboo", state: "ok", x: -4895, z: 4106, height: 12, unknown: [], text: "a player can stand here" });
    expect(await check("planet=Naboo&x=-5200&z=4150")).toMatchObject({ state: "bad", near: { x: -5212, z: 4158 }, text: "inside a building (naboo/cantina_naboo; an estimate); nearest good point 14 m north-west: x -5212, z 4158" });
    expect(await check("planet=dantooine&x=1&z=2")).toMatchObject({ state: "unchecked", text: "not checked: no game server runs dantooine now" });
    expect(points).toEqual(["naboo -4895 4106", "naboo -5200 4150", "dantooine 1 2"]);
    expect((await fetch(`${base}/api/places/check?planet=naboo&x=&z=4`)).status).toBe(400);
    expect((await fetch(`${base}/api/places/check?planet=naboo&x=90000&z=4`)).status).toBe(400);

    const arc = (x: number) => ({ kind: "arc", title: "The Quiet Siege", summary: "Theed is watched.", text: "Someone has set up in the city.", data: JSON.stringify({ phases: [{ title: "The watchers", text: "A tent appears.", world: [{ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", planet: "naboo", x, z: 4150 }] }] }) });
    const save = (body: unknown) => fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const refused = await save(arc(-5200));
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toMatch(/^The arc names something this game does not have, or puts something where no player can stand\. 1\. world change 1 of phase 1 "The watchers" is at naboo -5200, 4150, which is inside a building\. Use x -5212, z 4158 instead\.$/);
    expect(await store.listContent({ kind: "arc" })).toEqual([]);
    const saved = (await (await save(arc(-5212))).json()) as { id: string };
    // a draft written before the building stood there is asked about again when it is approved
    await store.saveContent({ id: "old-arc-0000", ...arc(-5200), kind: "arc", author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    const approve = (id: string) => fetch(`${base}/api/content/${id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    const held = await approve("old-arc-0000");
    expect(held.status).toBe(400);
    expect(((await held.json()) as { error: string }).error).toContain("so it was not approved");
    expect((await store.getContent("old-arc-0000"))?.state).toBe("draft");
    expect((await approve(saved.id)).status).toBe(200);

    // a server with no game to ask says so, and saves as before
    const bare = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const other = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web: bare });
    closers.push(() => new Promise((r) => other.close(r)));
    expect(await (await fetch(`http://127.0.0.1:${(other.address() as AddressInfo).port}/api/places/check?planet=naboo&x=1&z=2`)).json()).toMatchObject({ state: "unchecked", text: "not checked: this server cannot ask the game" });
  });

  it("keeps where a lore entry applies (#197): checked on save and on approval, filtered by planet, and the planets of each row", async () => {
    const store = await openStore({});
    let ground = ["tatooine", "naboo", "rori"];
    const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }), get groundPlanets() { return ground; } });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const save = (body: unknown) => fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const theme = { kind: "theme", title: "Spice shortage", summary: "Spice is short.", text: "Prices are up." };
    const scoped = (await (await save({ ...theme, id: "spice-0000", scope: { planets: ["tatooine", "rori"] } })).json()) as { id: string; scope: unknown };
    expect(scoped.scope).toEqual({ planets: ["rori", "tatooine"] });
    // written before the update: everywhere
    await store.saveContent({ id: "old-theme-0000", kind: "theme", title: "Old", summary: "Old.", text: "Old.", data: "{}", author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.saveContent({ id: "theed-0000", kind: "place", title: "Theed", summary: "A plaza.", text: "Here.", data: JSON.stringify({ planet: "naboo", x: 1, z: 2 }), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    // a planet that is not the game's is refused, with the list
    const wrong = await save({ ...theme, title: "Hoth", scope: { planets: ["hoth"] } });
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).toBe("where it applies: hoth is not a planet of this game. Its planets: tatooine, naboo, rori");
    // a place takes none of its own
    expect((await save({ kind: "place", title: "P", summary: "S", text: "T", data: { planet: "naboo", x: 1, z: 2 }, scope: ["naboo"] })).status).toBe(400);
    // an edit that does not name it keeps it
    const edited = (await (await save({ ...theme, id: scoped.id, text: "Prices are way up." })).json()) as { scope: unknown; version: number };
    expect(edited).toMatchObject({ scope: { planets: ["rori", "tatooine"] }, version: 2 });

    const list = async (q: string) => ((await (await fetch(`${base}/api/content${q}`)).json()) as Array<{ id: string; planets: string[] }>).map((c) => `${c.id} ${c.planets.join(",") || "-"}`).sort();
    expect(await list("")).toEqual(["old-theme-0000 -", "spice-0000 rori,tatooine", "theed-0000 naboo"]);
    expect(await list("?planet=rori")).toEqual(["old-theme-0000 -", "spice-0000 rori,tatooine"]);
    expect(await list("?planet=naboo")).toEqual(["old-theme-0000 -", "theed-0000 naboo"]);
    expect(await list("?planet=everywhere")).toEqual(["old-theme-0000 -"]);
    expect((await fetch(`${base}/api/content?planet=Not%20a%20planet`)).status).toBe(400);
    // who (#496): sides and levels are saved beside the planets, kept by an edit that names no scope, and the list filters by side
    const rebels = (await (await save({ ...theme, id: "cell-0000", title: "The cell", scope: { planets: ["tatooine"], sides: ["rebel"], levels: { min: 20, max: 40 } } })).json()) as { scope: unknown };
    expect(rebels.scope).toEqual({ planets: ["tatooine"], sides: ["rebel"], levels: { min: 20, max: 40 } });
    expect(((await (await save({ ...theme, id: "cell-0000", title: "The cell", text: "More." })).json()) as { scope: unknown }).scope).toEqual({ planets: ["tatooine"], sides: ["rebel"], levels: { min: 20, max: 40 } });
    const badSide = await save({ ...theme, title: "Hutts", scope: { sides: ["hutt"] } });
    expect(badSide.status).toBe(400);
    expect(((await badSide.json()) as { error: string }).error).toBe("sides: hutt is not a side. The sides: rebel, imperial, neutral (a character on leave counts as neutral)");
    expect(((await (await save({ kind: "setting", title: "S", summary: "S", text: "T", scope: { levels: { min: 5 } } })).json()) as { error: string }).error).toBe("a setting takes no levels: only a theme, a server event and an arc are for some characters");
    expect(await list("?side=rebel")).toEqual(["cell-0000 tatooine", "old-theme-0000 -", "spice-0000 rori,tatooine", "theed-0000 naboo"]);
    expect(await list("?side=imperial")).toEqual(["old-theme-0000 -", "spice-0000 rori,tatooine", "theed-0000 naboo"]);
    expect(await list("?side=everyone&planet=tatooine")).toEqual(["old-theme-0000 -", "spice-0000 rori,tatooine"]);
    expect(await list("?side=rebel&planet=naboo")).toEqual(["old-theme-0000 -", "theed-0000 naboo"]);
    expect((await fetch(`${base}/api/content?side=hutt`)).status).toBe(400);
    await store.setContentState("cell-0000", "archived", "operator", "2026-12-16T12:00:00.000Z");
    expect(((await (await fetch(`${base}/api/content/${scoped.id}`)).json()) as { content: { planets: string[] } }).content.planets).toEqual(["rori", "tatooine"]);

    // checked again on approval: the driver's list may have changed since it was saved
    ground = ["tatooine", "naboo"];
    const held = await fetch(`${base}/api/content/${scoped.id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    expect(held.status).toBe(400);
    expect(((await held.json()) as { error: string }).error).toMatch(/^It was not approved: where it applies: rori is not a planet of this game/);
    ground = ["tatooine", "naboo", "rori"];
    expect((await fetch(`${base}/api/content/${scoped.id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) })).status).toBe(200);
    // a copy keeps it
    const copy = (await (await fetch(`${base}/api/content/${scoped.id}/copy`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { scope: unknown };
    expect(copy.scope).toEqual({ planets: ["rori", "tatooine"] });
  });

  it("keeps an arc's world changes and a character of the cast inside their planets (#197, slice 3)", async () => {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }), groundPlanets: ["tatooine", "naboo", "rori"] });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const save = (body: unknown) => fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const approve = (id: string) => fetch(`${base}/api/content/${id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    const error = async (r: Response) => ((await r.json()) as { error: string }).error;
    const arc = (world: unknown[]) => ({ kind: "arc", title: "Dust", summary: "Storms.", text: "Dust everywhere.", data: { phases: [{ title: "Storm", text: "It blows.", world }] }, scope: { planets: ["tatooine"] } });

    // a weather change on Naboo in an arc for Tatooine is refused, naming it; on Tatooine it saves
    const outside = await save({ ...arc([{ kind: "weather", planet: "naboo", weather: "heavy" }]), id: "dust-0000" });
    expect(outside.status).toBe(400);
    expect(await error(outside)).toBe('It is placed outside where it applies, so nothing was saved. 1. phase 1 "Storm", world change 1 (weather) is on naboo, outside where the arc applies (tatooine)');
    expect((await save({ ...arc([{ kind: "weather", planet: "tatooine", weather: "heavy" }]), id: "dust-0000" })).status).toBe(200);

    // a character written for Naboo is not placed on Tatooine by an arc
    await store.saveContent({ id: "vess-0000", kind: "cast", title: "Vess", summary: "A farmer.", text: "Proud.", data: JSON.stringify({ mobile: "commoner" }), scope: { planets: ["naboo"] }, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.setContentState("vess-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    const placed = await save({ ...arc([{ kind: "npc", cast: "vess-0000", planet: "tatooine", x: 1, z: 2 }]), id: "vess-arc-0000", scope: undefined });
    expect(placed.status).toBe(400);
    expect(await error(placed)).toContain("places the character vess-0000 on tatooine; that character is for naboo");
    // an arc saved before, checked again on approval
    await store.saveContent({ id: "old-arc-0000", kind: "arc", title: "Old", summary: "Old.", text: "Old.", data: JSON.stringify({ phases: [{ title: "P", text: "x", world: [{ kind: "npc", cast: "vess-0000", planet: "tatooine", x: 1, z: 2 }] }] }), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    const held = await approve("old-arc-0000");
    expect(held.status).toBe(400);
    expect(await error(held)).toMatch(/^It is placed outside where it applies, so it was not approved\. 1\. phase 1 "P", world change 1 places the character vess-0000 on tatooine/);

    // the character's planets do not shrink under an approved arc that places them elsewhere
    await store.saveContent({ id: "vess-1000", kind: "cast", title: "Vess Two", summary: "A farmer.", text: "Proud.", data: JSON.stringify({ mobile: "commoner" }), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.saveContent({ id: "rori-arc-0000", kind: "arc", title: "Rori fair", summary: "A fair.", text: "Stalls.", data: JSON.stringify({ phases: [{ title: "P", text: "x", world: [{ kind: "npc", cast: "vess-1000", planet: "rori", x: 1, z: 2 }] }] }), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.setContentState("rori-arc-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    const shrink = await save({ id: "vess-1000", kind: "cast", title: "Vess Two", summary: "A farmer.", text: "Proud.", data: { mobile: "commoner" }, scope: { planets: ["naboo"] } });
    expect(shrink.status).toBe(400);
    expect(await error(shrink)).toContain('the approved arc "Rori fair" (rori-arc-0000): phase 1 "P", world change 1 places the character vess-1000 on rori; that character is for naboo');
    expect((await save({ id: "vess-1000", kind: "cast", title: "Vess Two", summary: "A farmer.", text: "Proud.", data: { mobile: "commoner" }, scope: { planets: ["naboo", "rori"] } })).status).toBe(200);
  });

  it("refuses an arc whose phase names a story that is not an approved playable story inside it, on save and on approval, and its page says which left the lore (#497)", async () => {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }), groundPlanets: ["tatooine", "naboo"] });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const save = (body: unknown) => fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const approve = (id: string) => fetch(`${base}/api/content/${id}/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    const error = async (r: Response) => ((await r.json()) as { error: string }).error;
    const plan = { quests: [{ title: "The crate", text: "Find it.", steps: [{ kind: "go", title: "To the crate", text: "Go.", planet: "tatooine", x: 1, z: 2, place: "The dunes" }], rewards: [] }] };
    await store.saveContent({ id: "crate-0000", kind: "story", title: "The Lost Crate", summary: "S", text: "X", data: JSON.stringify(plan), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    const arc = (more: Record<string, unknown> = {}) => ({ id: "crates-0000", kind: "arc", title: "Crates", summary: "Crates go missing.", text: "Somebody takes them.", data: { phases: [{ title: "The crates", text: "Gone.", count: 2, counts: "finishers", countBy: "story", stories: ["crate-0000"] }] }, ...more });

    // on save: a draft story is refused, naming it; approved, it saves; outside where the arc applies, refused
    const draft = await save(arc());
    expect(draft.status).toBe(400);
    expect(await error(draft)).toBe('A phase names a story that is not an approved playable story of the lore inside where the arc applies, so nothing was saved. 1. phase 1 "The crates" names the story crate-0000 ("The Lost Crate"), which is draft: a person approves it on the Server lore page first');
    await store.setContentState("crate-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    expect(await error(await save(arc({ scope: { planets: ["naboo"] } })))).toContain("which is played on tatooine, outside where the arc applies (naboo)");
    expect((await save(arc())).status).toBe(200);
    // on approval: the story was archived since
    await store.setContentState("crate-0000", "archived", "operator", "2026-12-16T12:00:00.000Z");
    const held = await approve("crates-0000");
    expect(held.status).toBe(400);
    expect(await error(held)).toMatch(/names the story crate-0000 \("The Lost Crate"\), which is archived: a person approves it on the Server lore page first$/);
    expect(await error(await approve("crates-0000"))).toMatch(/^A phase names a story .*, so it was not approved\. 1\. /);
    // the arc's page: which phase names a story that is not in the lore
    const page = (await (await fetch(`${base}/api/arcs/crates-0000`)).json()) as { stories: unknown[] };
    expect(page.stories).toEqual([{ phase: 0, phaseTitle: "The crates", story: "crate-0000", title: "The Lost Crate", gone: "archived, not in the lore" }]);
    const list = (await (await fetch(`${base}/api/arcs`)).json()) as Array<{ arc: { id: string }; stories?: unknown[] }>;
    expect(list.find((a) => a.arc.id === "crates-0000")?.stories).toEqual(page.stories);
    await store.setContentState("crate-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    expect((await approve("crates-0000")).status).toBe(200);
  });

  it("with no password, everyone who can reach it is the operator", async () => {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }) });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    expect(await (await fetch(`${base}/api/me`)).json()).toEqual({ signedIn: true, auth: false, access: "open", reach: { allow: null } });
    expect((await fetch(`${base}/api/overview`)).status).toBe(200);
    expect((await fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "theme", title: "T", summary: "S", text: "X" }) })).status).toBe(200);
    // the MCP endpoint still needs its token
    expect((await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
  });

  it("answers nothing from the store without signing in, and refuses a wrong password", async () => {
    const { base } = await start();
    for (const path of ["overview", "stories", "story-starts", "stories/the-well-0000", "calls", "events", "characters", "stream"]) expect((await fetch(`${base}/api/${path}`)).status, path).toBe(401);
    expect(await (await fetch(`${base}/api/me`)).json()).toEqual({ signedIn: false, auth: true, access: "password", reach: { allow: null } });
    expect((await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "wrong horse battery" }) })).status).toBe(401);
    expect((await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "not json" })).status).toBe(401);
    expect((await fetch(`${base}/api/overview`, { headers: { cookie: "gm_session=forged" } })).status).toBe(401);
  });

  it("shows a signed-in operator the stories, the calls, the events and the characters", async () => {
    const { base } = await start();
    const cookie = await signIn(base);
    expect(cookie).toMatch(/^gm_session=[0-9a-f]{64}$/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    expect(await get("me")).toEqual({ signedIn: true, auth: true, access: "password", reach: { allow: null } });
    const overview = await get("overview");
    expect(overview).toMatchObject({ version: "9.9.9", tools: 3, store: { kind: "memory" }, last24h: { openStories: 1, calls: 2, failedCalls: 1, events: 2 } });
    expect((await get("stories?status=open")).map((s: { id: string }) => s.id)).toEqual(["the-well-0000"]);
    expect(await get("stories?status=closed")).toEqual([]);
    const story = await get("stories/the-well-0000");
    expect(story.story.brief).toBe("A farmer <b>needs</b> help.");
    expect(story.notes).toHaveLength(1);
    expect(story.calls.map((c: { tool: string }) => c.tool)).toEqual(["actor"]);
    expect(story.events.map((e: { kind: string }) => e.kind)).toEqual(["heard"]);
    expect((await get("calls?errors=1")).map((c: { tool: string }) => c.tool)).toEqual(["grant"]);
    expect(await get("calls?role=stage&player=Kira&tool=actor")).toHaveLength(1);
    expect((await get("events?type=login")).map((e: { player: string }) => e.player)).toEqual(["tobin"]);
    expect(await get("events?scene=gate")).toHaveLength(1);
    const characters = await get("characters");
    expect(characters.map((c: { player: string }) => c.player).sort()).toEqual(["kira", "tobin"]);
    expect(characters.find((c: { player: string }) => c.player === "kira")).toMatchObject({ stories: 1, openStories: 1, calls: 1, events: 1 });
    expect((await get("characters/Kira")).stories).toHaveLength(1);
  });

  it("lists current queued story starts with their expiry", async () => {
    const { base, store } = await start();
    const cookie = await signIn(base);
    const queued = { player: "kira", plan: "the-well", version: 1, role: "gamemaster", client: "test", caller: "{}", value: 500 };
    await store.reserveStoryStart({ ...queued, ts: "2026-12-16T12:00:00.000Z" });
    await store.reserveStoryStart({ ...queued, plan: "old-story", ts: "2026-12-09T13:00:00.000Z" });
    await store.reserveStoryStart({ ...queued, plan: "in-play", ts: "2026-12-16T12:30:00.000Z" });
    await store.saveStoryRun({ story: "in-play-run", player: queued.player, content: "in-play", state: "running" }, "{}");
    const res = await fetch(`${base}/api/story-starts`, { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ plan: "the-well", player: "kira", expires: "2026-12-23T12:00:00.000Z" }]);
  });

  it("is read-only, says so for unknown paths, and forgets a session on sign-out", async () => {
    const { base } = await start();
    const cookie = await signIn(base);
    expect((await fetch(`${base}/api/stories`, { method: "POST", headers: { cookie, "content-type": "application/json" } })).status).toBe(405);
    expect((await fetch(`${base}/api/nothing`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${base}/api/stories/missing-0000`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${base}/api/logout`, { method: "POST", headers: { cookie, "content-type": "application/json" } })).status).toBe(200);
    expect((await fetch(`${base}/api/overview`, { headers: { cookie } })).status).toBe(401);
  });

  it("streams a change as it happens", async () => {
    const { base, store } = await start();
    const cookie = await signIn(base);
    const controller = new AbortController();
    const r = await fetch(`${base}/api/stream`, { headers: { cookie }, signal: controller.signal });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const reader = (r.body as ReadableStream<Uint8Array>).getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toMatch(/^event: heads\ndata: \{"call":2,"event":2,/);
    await store.recordCall({ ts: "2026-12-16T12:59:00.000Z", role: "gm", client: "", tool: "status", args: "{}", result: "ok", isError: false, ms: 5 });
    const second = new TextDecoder().decode((await reader.read()).value);
    expect(second).toContain('"call":3');
    controller.abort();
  }, 15_000);

  it("refuses a short password", () => {
    expect(() => createWeb({ password: "short", store: async () => openStore({}), info: async () => ({}) })).toThrow(/at least 12/);
  });
});

describe("the operator's actions", () => {
  const calls: Array<{ tool: string; role: string; client: string; isError: boolean }> = [];
  const view: McpOptions = {
    name: "test",
    version: "0.0.0",
    instructions: "",
    tools: [
      { name: "echo", description: "Says it back.", parameters: { type: "object", properties: { text: { type: "string" } } }, execute: (_id, p) => textResult(p.text === "no" ? `${ERROR_PREFIX}refused` : `you said ${String(p.text)}`) },
      { name: "danger", description: "Stops the game.", parameters: { type: "object", properties: {} }, execute: () => textResult("stopped") },
    ],
    onCall: (c) => calls.push({ tool: c.tool, role: c.role, client: c.client, isError: c.isError }),
  };

  async function startWith(actions: boolean) {
    calls.length = 0;
    const store = await openStore({});
    const web = createWeb({
      store: async () => store,
      info: async () => ({}),
      tools: () => view.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters, roles: t.name === "echo" ? ["stage"] : [], blocked: t.name === "danger" ? "it stops the game" : undefined })),
      runTool: actions ? (name, args, signal) => runTool(view, name, args, { id: "web-1", client: "web", role: "operator", signal }) : undefined,
      changes: () => [
        { t: "2026-12-16T12:00:00.000Z", id: "a1", tool: "scene", player: "kira", detail: "scene gate: 2 x thug", ok: true, undoable: true, objects: ["501", "502"] },
        { t: "2026-12-16T12:01:00.000Z", id: "a2", tool: "narrate", player: "kira", detail: "message to kira", ok: true, undoable: false },
        { t: "2026-12-16T12:02:00.000Z", id: "a3", tool: "undo", player: "kira", detail: "destroy 501,502", ok: true, undoable: false, undoes: "a1" },
      ],
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const run = (name: string, args: unknown) => fetch(`${base}/api/tools/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) });
    return { base, run, store };
  }

  it("lists the tools with their roles, and says which the operator cannot run", async () => {
    const { base } = await startWith(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed: any = await (await fetch(`${base}/api/tools`)).json();
    expect(listed.actions).toBe(true);
    expect(listed.tools).toMatchObject([{ name: "echo", roles: ["stage"] }, { name: "danger", blocked: "it stops the game" }]);
    // what this server has: nothing of these tools makes a page, and the journal was given without an undo tool
    expect(listed.features).toEqual([]);
    expect(listed.driver).toBeUndefined();
  });

  it("says what this server has: the driver, and the features its tools and its parts make", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const tool = (name: string) => ({ name, description: "", parameters: {}, roles: [] });
    const web = createWeb({
      driver: "test-driver",
      store: async () => store,
      info: async () => ({}),
      tools: () => ["status", "lore", "draft", "story", "undo"].map(tool),
      changes: () => [],
      modes: { list: async () => [] },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const said: any = await (await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/api/tools`)).json();
    expect(said.driver).toBe("test-driver");
    expect(said.features).toEqual(["studio", "lore", "stories", "characters", "changes", "modes", "usage"]);
    expect(said.actions).toBe(false);
  });

  it("lists the game's resource classes and war regions for the arc form, and says why when it has none", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const serve = async (o: Partial<Parameters<typeof createWeb>[0]>) => {
      const web = createWeb({ store: async () => store, info: async () => ({}), tools: () => [], ...o });
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    };
    const get = async (base: string, path: string) => (await fetch(`${base}${path}`)).json();
    const classes = [{ name: "iron_kammris", label: "Kammris Iron", planets: ["naboo", "tatooine"] }];
    const regions = [
      { name: "gcw_region_tatooine_9", planet: "tatooine", region: true, label: "Tatooine Bestine" },
      { name: "gcw_region_tatooine_12", planet: "tatooine", region: true },
    ];
    const base = await serve({ resources: { on: async () => true, view: async () => ({}), classes: async () => classes }, warRegions: async () => regions });
    expect(await get(base, "/api/resources/classes")).toEqual({ classes });
    expect(await get(base, "/api/war-regions")).toEqual({ regions });
    // the game's tables cannot be read now: an empty list with the reason, never a made-up one
    const unread = await serve({ resources: { on: async () => true, view: async () => ({}), classes: async () => [] }, warRegions: async () => Promise.reject(new Error("no container")) });
    expect(await get(unread, "/api/resources/classes")).toEqual({ classes: [], problem: "the game's resource tables could not be read" });
    expect(await get(unread, "/api/war-regions")).toEqual({ regions: [], problem: "the game's war score table could not be read" });
    const none = await serve({});
    expect(await get(none, "/api/resources/classes")).toEqual({ classes: [], problem: "this server has no game whose resource classes it can read" });
    expect(await get(none, "/api/war-regions")).toEqual({ regions: [], problem: "this server has no game whose war regions it can read" });
    // a push on the war score in the list of world changes names its region as the game does, where the server knows the name
    for (const [n, region] of ["gcw_region_tatooine_9", "gcw_region_tatooine_12"].entries()) {
      await store.addWorldChange({ id: `w-bbbb000${n}`, key: `w-bbbb000${n}`, kind: "gcw", spec: JSON.stringify({ kind: "gcw", side: "rebel", points: 5000, region }) }, `2026-12-16T12:4${n}:00.000Z`);
    }
    const texts = async (from: string) => ((await get(from, "/api/world")) as Array<{ text: string }>).map((c) => c.text);
    expect(await texts(base)).toEqual(["5000 war points for the Rebellion in Tatooine Bestine (gcw_region_tatooine_9)", "5000 war points for the Rebellion in gcw_region_tatooine_12"]);
    // names that cannot be read, or a server with no game: the id, as it is saved
    const byId = ["5000 war points for the Rebellion in gcw_region_tatooine_9", "5000 war points for the Rebellion in gcw_region_tatooine_12"];
    expect(await texts(unread)).toEqual(byId);
    expect(await texts(none)).toEqual(byId);
  });

  it("serves the game's names by kind for a form's select, checks every query value, and says plainly when the game is not answering", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const serve = async (o: Partial<Parameters<typeof createWeb>[0]>) => {
      const web = createWeb({ store: async () => store, info: async () => ({}), tools: () => [], ...o });
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    };
    const get = async (base: string, path: string) => {
      const r = await fetch(`${base}${path}`);
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const asked: Array<[string, string, number]> = [];
    const raider = { id: "tusken_raider", label: "Tusken raider", detail: "level 22 · tatooine · tusken" };
    const base = await serve({
      catalog: {
        search: async (kind, text, limit) => {
          asked.push([kind, text, limit]);
          return kind === "lair" ? { rows: [], more: false, problem: "The game is not answering, so its lair types cannot be listed now." } : { rows: [raider], more: true };
        },
        one: async (kind, id) => (id === "tusken_raider" ? { state: "known", row: raider } : id === "tusken_raidr" ? { state: "unknown", close: ["tusken_raider"] } : { state: "unchecked", why: `the ${kind} table could not be read` }),
      },
    });
    // rows of { id, label, detail }: the id is what a form saves
    expect(await get(base, "/api/catalog?kind=creature&q=tusken%20raider&limit=5")).toEqual({ status: 200, body: { kind: "creature", rows: [raider], more: true } });
    expect(asked).toEqual([["creature", "tusken raider", 5]]);
    // no text lists the first rows; the limit has a default and a most; a fixed list is asked for whole
    await get(base, "/api/catalog?kind=item");
    await get(base, "/api/catalog?kind=item&limit=100000");
    await get(base, "/api/catalog?kind=item&limit=-3");
    await get(base, "/api/catalog?kind=xp");
    expect(asked.slice(1)).toEqual([["item", "", 20], ["item", "", 200], ["item", "", 20], ["xp", "", 200]]);
    // the game is not answering: no rows, and the sentence the field shows
    expect(await get(base, "/api/catalog?kind=lair&q=bantha")).toEqual({ status: 200, body: { kind: "lair", rows: [], more: false, problem: "The game is not answering, so its lair types cannot be listed now." } });
    // every query value is checked by pattern before anything is asked
    const before = asked.length;
    for (const bad of ["/api/catalog", "/api/catalog?kind=ship", "/api/catalog?kind=__proto__", "/api/catalog?kind=creature;rm", "/api/catalog?kind=place"]) {
      const said = await get(base, bad);
      expect(said.status, bad).toBe(400);
      expect(said.body.error, bad).toBe("kind: one of creature, item, buff, skill, relic, xp, template, prop, lair, quest, mood, loot");
    }
    for (const bad of ["q=a%5Cb", "q=a*b", "q=%24(reboot)", "q=a%0Ab", `q=${"x".repeat(61)}`]) {
      const said = await get(base, `/api/catalog?kind=creature&${bad}`);
      expect(said.status, bad).toBe(400);
      expect(String(said.body.error), bad).toMatch(/^q: the text to look for/);
    }
    for (const bad of ["id=", "id=a%20b", "id=a%3Bb", `id=${"x".repeat(201)}`]) {
      const said = await get(base, `/api/catalog?kind=creature&${bad}`);
      expect(said.status, bad).toBe(400);
      expect(String(said.body.error), bad).toMatch(/^id: one name of the game's/);
    }
    expect(asked).toHaveLength(before);
    // one name, with nothing saved: known with its row, unknown with close names, or not checked with the reason
    expect((await get(base, "/api/catalog?kind=creature&id=tusken_raider")).body).toEqual({ kind: "creature", id: "tusken_raider", state: "known", rows: [raider] });
    expect((await get(base, "/api/catalog?kind=creature&id=tusken_raidr")).body).toEqual({ kind: "creature", id: "tusken_raidr", state: "unknown", rows: [], close: ["tusken_raider"] });
    expect((await get(base, "/api/catalog?kind=creature&id=bantha")).body).toEqual({ kind: "creature", id: "bantha", state: "unchecked", rows: [], problem: "Not checked: the creature table could not be read." });
    expect(await store.listContent({})).toEqual([]);

    // a lookup that throws is a sentence, never a 500
    const broken = await serve({ catalog: { search: () => Promise.reject(new Error("no container")), one: () => Promise.reject(new Error("no container")) } });
    expect((await get(broken, "/api/catalog?kind=creature&q=tusken")).body).toEqual({ kind: "creature", rows: [], more: false, problem: "The game is not answering, so its creatures cannot be listed now (no container). A name typed here is saved as it is and checked when the game is back." });
    expect((await get(broken, "/api/catalog?kind=creature&id=bantha")).body).toMatchObject({ state: "unchecked", problem: "Not checked: no container." });

    // a server with no game: nothing to list, said so; the lists the service ships are still offered
    const none = await serve({});
    expect((await get(none, "/api/catalog?kind=creature&q=tusken")).body).toEqual({ kind: "creature", rows: [], more: false, problem: "This server has no game to read, so its creatures cannot be listed. A name typed here is saved as it is and not checked." });
    const xp = (await get(none, "/api/catalog?kind=xp&q=quest")).body as { rows: Array<{ id: string }>; shipped?: boolean; problem?: string };
    expect(xp.shipped).toBe(true);
    expect(xp.problem).toBeUndefined();
    expect(xp.rows.map((r) => r.id)).toContain("quest_combat");
    expect(((await get(none, "/api/catalog?kind=mood")).body.rows as Array<{ id: string }>).map((r) => r.id)).toContain("npc_sitting_chair");
    expect((await get(none, "/api/catalog?kind=creature&id=bantha")).body).toMatchObject({ state: "unchecked", problem: "Not checked: this server has no game to ask." });
  });

  it("serves the resource report, and has the feature only while there is a report to show", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const tool = (name: string) => ({ name, description: "", parameters: {}, roles: [] });
    let on = true;
    const view = { on: true, minutes: 15, read: "2026-12-16T12:00:00.000Z", classes: true, planets: [{ planet: "naboo", types: [{ name: "Oxaxis", label: "Kammris Iron", daysLeft: 6.5, harvesters: { naboo: 14, tatooine: "a few" } }] }], trends: {}, changes: [] };
    const serve = async (resources: boolean) => {
      const web = createWeb({ store: async () => store, info: async () => ({}), tools: () => ["resources", "news"].map(tool), ...(resources ? { resources: { on: async () => on, view: async () => view } } : {}) });
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    };
    const features = async (base: string) => ((await (await fetch(`${base}/api/tools`)).json()) as { features: string[] }).features;
    const base = await serve(true);
    expect(await features(base)).toEqual(["news", "resources"]);
    expect(await (await fetch(`${base}/api/resources`)).json()).toEqual(view);
    // the database was never readable: the page is hidden
    on = false;
    expect(await features(base)).toEqual(["news"]);
    // a service that was given no report: the tool alone makes no page, and the address answers why
    const none = await serve(false);
    expect(await features(none)).toEqual(["news"]);
    expect(await (await fetch(`${none}/api/resources`)).json()).toMatchObject({ on: false, why: "this server has no resource report", planets: [] });
  });

  it("runs a tool through the same path as an agent's call, recorded as the operator's", async () => {
    const { run } = await startWith(true);
    expect(await (await run("echo", { text: "hello" })).json()).toEqual({ text: "you said hello", isError: false });
    expect(await (await run("echo", { text: "no" })).json()).toEqual({ text: "error: refused", isError: true });
    expect(calls).toEqual([
      { tool: "echo", role: "operator", client: "web", isError: false },
      { tool: "echo", role: "operator", client: "web", isError: true },
    ]);
  });

  it("refuses a blocked tool, an unknown one, and every tool when actions are off", async () => {
    const on = await startWith(true);
    expect((await on.run("danger", {})).status).toBe(403);
    expect((await on.run("missing", {})).status).toBe(404);
    expect(calls).toEqual([]);
    const off = await startWith(false);
    const refused = await off.run("echo", { text: "hello" });
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: string }).error).toContain("SWG_MCP_WEB_ACTIONS");
    expect(calls).toEqual([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await (await fetch(`${off.base}/api/tools`)).json()) as any).actions).toBe(false);
  });

  it("shows the audit report (#333) only with the password given again, and never on an open deployment", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const asked: Array<number | undefined> = [];
    const serve = async (password?: string) => {
      const web = createWeb({ ...(password ? { password } : {}), store: async () => store, info: async () => ({ version: "9.9.9" }), audit: async (days) => (asked.push(days), { days: days ?? 30, notCovered: [] }) });
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    };
    const base = await serve(PASSWORD);
    const cookie = await signIn(base);
    const post = (body: unknown, at = base, headers: Record<string, string> = { cookie }) => fetch(`${at}/api/audit`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    // signed in is not enough: the password is asked for again, and a wrong one is refused
    const first = await post({ days: 7 });
    expect(first.status).toBe(403);
    expect(await first.json()).toEqual({ error: "Type the web application's password again to see the audit report.", again: true });
    expect(((await (await post({ days: 7, password: "wrong" })).json()) as { error: string }).error).toBe("That is not the web application's password.");
    expect(await (await post({ days: 7, password: PASSWORD })).json()).toEqual({ days: 7, notCovered: [] });
    expect((await post({ password: PASSWORD }, base, {})).status).toBe(401);
    // an open deployment never shows it, and says what to use instead
    const open = await serve();
    const refused = await post({ password: PASSWORD }, open, {});
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ open: true, error: expect.stringContaining("never shows the audit report") });
    expect(asked).toEqual([7]);
  });

  it("shows an event's attendance by character (#325), and closes it early only while actions are on", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const input = checkContent({ kind: "event", title: "The gathering", summary: "S", text: "X", starts: "2026-12-16T12:00:00Z", ends: "2026-12-16T14:00:00Z", data: { attendance: { herald: { planet: "tatooine", x: 1, z: 2, mobile: "commoner" }, reward: { kind: "badge", name: "bdg_community_live_event" } } } }, "the-gathering");
    await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    const closed: string[] = [];
    const serve = async (close: boolean) => {
      const web = createWeb({
        store: async () => store,
        info: async () => ({ version: "9.9.9" }),
        attendance: { view: async (id) => (id === "the-gathering" ? { event: id, state: "open", attendees: [{ character: "kira", minutes: 4 }] } : undefined), ...(close ? { close: async (id) => (closed.push(id), `${id} closed`) } : {}) },
      });
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    };
    const on = await serve(true);
    expect(await (await fetch(`${on}/api/events/the-gathering/attendance`)).json()).toEqual({ attendance: { event: "the-gathering", state: "open", attendees: [{ character: "kira", minutes: 4 }] }, canClose: true });
    expect(await (await fetch(`${on}/api/events/no-such/attendance`)).json()).toEqual({ attendance: null, canClose: true });
    expect(await (await fetch(`${on}/api/events/the-gathering/close`, { method: "POST", headers: { "content-type": "application/json" } })).json()).toEqual({ text: "the-gathering closed" });
    expect((await fetch(`${on}/api/events/no-such/close`, { method: "POST", headers: { "content-type": "application/json" } })).status).toBe(404);
    const off = await serve(false);
    expect(((await (await fetch(`${off}/api/events/the-gathering/attendance`)).json()) as { canClose: boolean }).canClose).toBe(false);
    expect((await fetch(`${off}/api/events/the-gathering/close`, { method: "POST", headers: { "content-type": "application/json" } })).status).toBe(403);
    expect(closed).toEqual(["the-gathering"]);
  });

  it("shows an arc's outcomes and the one it ended with, and lets a person correct it while actions are on", async () => {
    const { base, store } = await startWith(true);
    const input = checkContent({ kind: "arc", title: "The Raids", summary: "S", text: "X", data: { outcomes: [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }], phases: [{ title: "The gate", text: "x" }] } }, "the-raids-0000");
    await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.startArcRun("the-raids-0000", "2026-12-16T12:00:00.000Z");
    const arc = (await store.getContent("the-raids-0000"))!;
    await advanceArc(store, arc, (await store.getArcRun(arc.id))!, phasesOf(arc), "the gate broke", "2026-12-16T12:10:00.000Z", { outcome: "fell" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (): Promise<any> => (await fetch(`${base}/api/arcs/the-raids-0000`)).json();
    expect(await get()).toMatchObject({ outcomes: [{ id: "held" }, { id: "fell" }], outcomeFixed: false, run: { state: "ended", endCause: "last_phase", outcome: "fell" } });
    const correct = (outcome: unknown, at = base) => fetch(`${at}/api/arcs/the-raids-0000/outcome`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcome }) });
    expect((await correct("won")).status).toBe(400);
    expect(((await (await correct(5)).json()) as { error: string }).error).toContain("outcome: the id");
    expect(await (await correct("held")).json()).toMatchObject({ outcome: "held" });
    expect((await get()).log.at(-1)).toMatchObject({ kind: "outcome", text: "the outcome was corrected by operator: Anchorhead fell became Anchorhead held" });
    expect((await fetch(`${base}/api/arcs/no-such-0000/outcome`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(404);
    const off = await startWith(false);
    expect((await correct("held", off.base)).status).toBe(403);
  });

  it("draws the roadmap of a year (#191, slice 5): the bars, a follower after what it follows, the chain to arm, the conflicts, and no pattern", async () => {
    const { base, store } = await startWith(true);
    const put = async (id: string, title: string, o: { starts?: string; data?: Record<string, unknown>; state?: "approved" | "draft" } = {}) => {
      const input = checkContent({ kind: "arc", title, summary: "S", text: "X", ...(o.starts ? { starts: o.starts } : {}), data: { phases: [{ title: "One", text: "x", days: 7, world: [{ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", planet: "naboo", x: 1, z: 2 }] }], ...o.data } }, id);
      await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
      if (o.state !== "draft") await store.setContentState(id, "approved", "operator", "2026-12-16T12:00:00.000Z");
      return (await store.getContent(id))!;
    };
    const spring = await put("spring-fair-0000", "Spring Fair", { starts: "2097-04-01T00:00:00Z" });
    await put("spring-after-0000", "After the Fair", { data: { schedule: { follows: [{ arc: "spring-fair-0000", afterDays: 2 }] } } });
    await put("spring-rival-0000", "Rival Fair", { starts: "2097-04-03T00:00:00Z" });
    await put("spring-draft-0000", "Night Fair", { starts: "2097-06-01T00:00:00Z", state: "draft" });
    await armArc(store, spring, "operator", "2026-12-16T12:01:00.000Z");
    await armArc(store, (await store.getContent("spring-rival-0000"))!, "operator", "2026-12-16T12:01:00.000Z");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const view = (await (await fetch(`${base}/api/roadmap?year=2097`)).json()) as any;
    expect(view).toMatchObject({ actions: true, year: 2097, schedule: { on: true, atOnce: 2 }, counts: { scheduled: 2 } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bar = (id: string) => view.bars.find((b: any) => b.id === id);
    expect(bar("spring-fair-0000")).toMatchObject({ kind: "scheduled", from: Date.parse("2097-04-01T00:00:00Z"), to: Date.parse("2097-04-08T00:00:00Z"), planets: ["naboo"] });
    // not on the roadmap yet, so not estimated: placed where it could start, after the fair and its two days
    expect(bar("spring-after-0000")).toMatchObject({ kind: "unplanned", from: Date.parse("2097-04-10T00:00:00Z"), follows: [{ titles: ["Spring Fair"], afterDays: 2 }] });
    expect(bar("spring-draft-0000")).toMatchObject({ kind: "draft" });
    expect(view.chains).toMatchObject({ "spring-fair-0000": ["spring-after-0000"] });
    expect(view.conflicts).toContain("Spring Fair and Rival Fair overlap and both place world changes on naboo.");
    // another year shows none of them
    expect(((await (await fetch(`${base}/api/roadmap?year=2096`)).json()) as { bars: unknown[] }).bars).toEqual([]);
  });

  it("gives a server event's windows of the year shown and of the next, and says on the Server lore page whether it is in force (#495)", async () => {
    const { base, store } = await startWith(true);
    const put = async (id: string, title: string, o: { starts: string; ends?: string; yearly?: boolean; state?: "approved" | "draft" | "ended" }) => {
      const input = checkContent({ kind: "event", title, summary: "S", text: "X", starts: o.starts, ...(o.ends ? { ends: o.ends } : {}), ...(o.yearly ? { data: { schedule: { repeat: "yearly" } } } : {}) }, id);
      await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
      if (o.state !== "draft") await store.setContentState(id, o.state ?? "approved", "operator", "2026-12-16T12:00:00.000Z");
    };
    const at = (iso: string) => Date.parse(iso);
    await put("the-fete-0000", "The Fete", { starts: "2097-12-20T00:00:00Z", ends: "2098-01-06T00:00:00Z", yearly: true });
    await put("the-race-0000", "The Race", { starts: "2097-03-01T00:00:00Z", ends: "2097-03-03T00:00:00Z" });
    await put("the-fair-0000", "The Fair", { starts: "2097-06-01T00:00:00Z" });
    await put("the-wake-0000", "The Wake", { starts: "2097-02-01T00:00:00Z", ends: "2097-02-02T00:00:00Z", state: "ended" });
    await put("the-draft-0000", "The Draft", { starts: "2097-04-01T00:00:00Z", state: "draft" });
    const roadmap = async (year: number) => (await (await fetch(`${base}/api/roadmap?year=${year}`)).json()) as { events: unknown[]; eventsNext: unknown[] };
    const fete = (year: number) => ({ id: "the-fete-0000", title: "The Fete", from: at(`${year}-12-20T00:00:00Z`), to: at(`${year + 1}-01-06T00:00:00Z`), repeat: true });
    // the year it is written for: each event once, by its start; a draft is not on it, an ended one says so
    expect(await roadmap(2097)).toMatchObject({
      events: [
        { id: "the-wake-0000", title: "The Wake", from: at("2097-02-01T00:00:00Z"), to: at("2097-02-02T00:00:00Z"), ended: true },
        { id: "the-race-0000", title: "The Race", from: at("2097-03-01T00:00:00Z"), to: at("2097-03-03T00:00:00Z") },
        { id: "the-fair-0000", title: "The Fair", from: at("2097-06-01T00:00:00Z") },
        fete(2097),
      ],
      // what comes back the year after: the window over the new year is this year's, and is not said twice
      eventsNext: [fete(2098)],
    });
    expect((await roadmap(2097)).events).toHaveLength(4);
    // the next year: the window that reaches into it from the year before, and its own; nothing that does not repeat
    expect(await roadmap(2098)).toEqual(expect.objectContaining({ events: [fete(2097), fete(2098)], eventsNext: [fete(2099)] }));
    expect((await roadmap(2150)).events).toEqual([fete(2149), fete(2150)]);
    // the year before its first window: none, and the first as what comes
    const before = await roadmap(2096);
    expect(before.events).toEqual([]);
    expect(before.eventsNext.map((e) => (e as { id: string }).id)).toEqual(["the-wake-0000", "the-race-0000", "the-fair-0000", "the-fete-0000"]);

    // the Server lore page: an event in the lore says whether it is in force now; a draft and an ended one say it with their state
    await put("the-past-0000", "The Past", { starts: "2020-01-01T00:00:00Z", ends: "2020-01-02T00:00:00Z" });
    await put("the-always-0000", "The Always", { starts: "2020-01-01T00:00:00Z" });
    await put("the-yule-0000", "The Yule", { starts: "2020-12-20T00:00:00Z", ends: "2021-01-06T00:00:00Z", yearly: true });
    const list = (await (await fetch(`${base}/api/content?kind=event`)).json()) as Array<{ id: string; when?: string }>;
    const when = (id: string) => list.find((c) => c.id === id)?.when;
    expect(when("the-fete-0000")).toBe("begins 2097-12-20");
    expect(when("the-always-0000")).toBe("in force");
    expect(when("the-past-0000")).toBe("over: its time ended 2020-01-02 00:00 UTC, and it does not repeat");
    expect(when("the-yule-0000")).toMatch(/^(in force until \d{4}-01-06|out of its time: comes back \d{4}-12-20)$/);
    expect(when("the-wake-0000")).toBeUndefined();
    expect(when("the-draft-0000")).toBeUndefined();
    expect(((await (await fetch(`${base}/api/content/the-fete-0000`)).json()) as { content: { when?: string } }).content.when).toBe("begins 2097-12-20");
    // a theme says how it stands (#486): with no time, always in force
    await store.saveContent({ ...checkContent({ kind: "theme", title: "A Theme", summary: "S", text: "X" }, "a-theme-0000"), author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.setContentState("a-theme-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    expect(((await (await fetch(`${base}/api/content/a-theme-0000`)).json()) as { content: { when?: string } }).content.when).toBe("in force");
  });

  it("switches a theme off and on without archiving it, draws the themes on the Roadmap, sets how many at once, and approves no theme whose time names what is not there (#486)", async () => {
    const { base, store } = await startWith(true);
    const at = "2026-12-16T12:00:00.000Z";
    const put = async (id: string, raw: Record<string, unknown>, approve = true) => {
      await store.saveContent({ ...checkContent({ title: id, summary: "S", text: "X", ...raw }, id), author: "human" }, "operator", at);
      if (approve) await store.setContentState(id, "approved", "operator", at);
    };
    await put("the-always-0000", { kind: "theme" });
    await put("the-feast-0000", { kind: "theme", starts: "2097-03-01T00:00:00Z", ends: "2097-03-10T00:00:00Z", data: { headlines: { begins: "The feast begins." } } });
    await put("a-setting-0000", { kind: "setting" });
    const flip = async (id: string, body: unknown) => fetch(`${base}/api/content/${id}/switch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    // only a theme has a switch; it takes true or false
    const setting = await flip("a-setting-0000", { on: false });
    expect(setting.status).toBe(400);
    expect(((await setting.json()) as { error: string }).error).toMatch(/^Only a theme is switched on and off\. a-setting-0000 is /);
    expect((await flip("the-always-0000", {})).status).toBe(400);
    expect((await flip("no-such-0000", { on: false })).status).toBe(404);
    // Off: out of force at once, its state, its time and its text kept, and a line in the activity with who did it
    const off = (await (await flip("the-always-0000", { on: false })).json()) as { state: string; version: number; when?: string; theme?: { state: string; on: boolean; switchedBy?: string; time: string } };
    expect(off).toMatchObject({ state: "approved", version: 1, when: "off: its time has come", theme: { state: "off", on: false, switchedBy: "operator", time: "always" } });
    const lines = async () => (await store.calls({ tool: "lore", limit: 20 })).filter((c) => (JSON.parse(c.args) as { switch?: string }).switch).map((c) => `${c.role} ${c.client}: ${c.result}`);
    expect(await lines()).toEqual(['operator web: the theme "the-always-0000" (the-always-0000) is switched off: off: its time has come']);
    const listed = async () => (await (await fetch(`${base}/api/content?kind=theme`)).json()) as Array<{ id: string; when?: string; theme?: { state: string } }>;
    expect((await listed()).find((c) => c.id === "the-always-0000")).toMatchObject({ when: "off: its time has come", theme: { state: "off" } });
    expect((await listed()).find((c) => c.id === "the-feast-0000")).toMatchObject({ when: "begins 2097-03-01", theme: { state: "coming" } });
    // On: back with its time unchanged
    expect(((await (await flip("the-always-0000", { on: true })).json()) as { when?: string }).when).toBe("in force");
    expect((await lines())[0]).toBe('operator web: the theme "the-always-0000" (the-always-0000) is switched on: in force');
    expect((await store.getContent("the-always-0000"))?.version).toBe(1);

    // the Roadmap: each theme with its spans in the year and how it stands; how many at once on one planet
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const view = (await (await fetch(`${base}/api/roadmap?year=2097`)).json()) as any;
    expect(view.themesAtOnce).toBe(3);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lane = (id: string) => view.themes.find((t: any) => t.id === id);
    expect(lane("the-feast-0000")).toMatchObject({ title: "the-feast-0000", entry: "approved", state: "coming", on: true, words: "begins 2097-03-01", spans: [{ from: Date.parse("2097-03-01T00:00:00Z"), to: Date.parse("2097-03-10T00:00:00Z") }], next: [], open: false });
    expect(lane("the-always-0000")).toMatchObject({ state: "in_force", words: "in force", time: "always", spans: [{}] });
    expect(view.themes.map((t: { id: string }) => t.id)).not.toContain("a-setting-0000");

    // how many at once: a person's setting, only where the web application may change settings
    const schedule = (body: unknown) => fetch(`${base}/api/schedule`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(await (await schedule({ themesAtOnce: 5 })).json()).toMatchObject({ themesAtOnce: 5, themesAtOnceMax: 50 });
    expect((await store.settings()).themesAtOnce).toMatchObject({ value: "5", by: "operator" });
    for (const bad of [0, 51, 2.5, "4"]) expect((await schedule({ themesAtOnce: bad })).status, String(bad)).toBe(400);
    expect(((await (await fetch(`${base}/api/roadmap?year=2097`)).json()) as { themesAtOnce: number }).themesAtOnce).toBe(5);

    // approval: the event and the arcs a theme's time names must be in the lore; a draft may name what is written later
    await put("the-wait-0000", { kind: "theme", data: { schedule: { during: "no-such-event-0000" } } }, false);
    const refused = await fetch(`${base}/api/content/the-wait-0000/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe('It was not approved: the time of "the-wait-0000" cannot be kept: 1. during names no-such-event-0000, and the lore has no event no-such-event-0000');
    expect((await store.getContent("the-wait-0000"))?.state).toBe("draft");
  });

  it("refuses to change how many themes are in force at once where the web application may not change settings (#486)", async () => {
    const { base } = await startWith(false);
    const answer = await fetch(`${base}/api/schedule`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ themesAtOnce: 5 }) });
    expect(answer.status).toBe(403);
  });

  it("shows a draft arc whose dates overlap an armed one with a warning on the Server lore and Roadmap pages, never a refusal (#318)", async () => {
    const { base, store } = await startWith(true);
    const put = async (id: string, title: string, starts: string, state: "approved" | "draft") => {
      const input = checkContent({ kind: "arc", title, summary: "S", text: "X", starts, data: { phases: [{ title: "One", text: "x", days: 20 }] } }, id);
      await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
      if (state === "approved") {
        await store.setContentState(id, "approved", "operator", "2026-12-16T12:00:00.000Z");
        await armArc(store, (await store.getContent(id))!, "operator", "2026-12-16T12:01:00.000Z");
      }
    };
    await put("may-watch-0000", "The May Watch", "2097-05-01T00:00:00Z", "approved");
    await put("may-signal-0000", "The May Signal", "2097-05-10T00:00:00Z", "draft");
    await put("june-fair-0000", "The June Fair", "2097-06-01T00:00:00Z", "draft");
    const overlap = "Its dates (2097-05-10 to 2097-05-30) overlap The May Watch (on the roadmap from 2097-05-01 to 2097-05-21).  (may-watch-0000)";
    // the Roadmap page: on the draft's own bar; the armed arc and the draft that overlaps nothing carry none
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const view = (await (await fetch(`${base}/api/roadmap?year=2097`)).json()) as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bar = (id: string) => view.bars.find((b: any) => b.id === id);
    expect(bar("may-signal-0000").warnings).toEqual([overlap, "This server runs 2 at once (Settings), so it could run beside them; a person decides whether it should."]);
    expect(bar("may-watch-0000").warnings).toBeUndefined();
    expect(bar("june-fair-0000").warnings).toBeUndefined();
    // the Server lore page: in the list and on the draft's page
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list = (await (await fetch(`${base}/api/content?kind=arc`)).json()) as any[];
    expect(list.find((c) => c.id === "may-signal-0000").warnings).toContain(overlap);
    expect(list.find((c) => c.id === "june-fair-0000").warnings).toBeUndefined();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const one = (await (await fetch(`${base}/api/content/may-signal-0000`)).json()) as any;
    expect(one.content.warnings).toContain(overlap);
    // with one arc at once, the draft would wait; the warning is read again, never kept stale
    expect((await fetch(`${base}/api/schedule`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ atOnce: 1 }) })).status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await (await fetch(`${base}/api/content/may-signal-0000`)).json()) as any).content.warnings.at(-1)).toMatch(/^With it, 2 arcs would run at once; this server runs 1 at once \(Settings\): it would wait/);
    // a person may still approve it: a warning, not a refusal
    expect((await fetch(`${base}/api/content/may-signal-0000/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "approved" }) })).status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await (await fetch(`${base}/api/content/may-signal-0000`)).json()) as any).content.warnings).toBeUndefined();
  });

  it("says where an arc stands on the roadmap, keeps the schedule's settings, and takes an arc sent back to draft off the roadmap", async () => {
    const { base, store } = await startWith(true);
    const input = checkContent({ kind: "arc", title: "Spring Market", summary: "S", text: "X", starts: "2027-04-01T00:00:00Z", data: { phases: [{ title: "Stalls", text: "x", days: 3 }] } }, "spring-market-0000");
    await store.saveContent({ ...input, author: "human" }, "operator", "2026-12-16T12:00:00.000Z");
    await store.setContentState("spring-market-0000", "approved", "operator", "2026-12-16T12:00:00.000Z");
    await armArc(store, (await store.getContent("spring-market-0000"))!, "operator", "2026-12-16T12:01:00.000Z");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const one = async (): Promise<any> => (await fetch(`${base}/api/arcs/spring-market-0000`)).json();
    expect(await one()).toMatchObject({ place: "scheduled", armed: { state: "armed", armedBy: "operator" } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await (await fetch(`${base}/api/arcs`)).json()) as any[]).find((a) => a.arc.id === "spring-market-0000")).toMatchObject({ place: "scheduled" });
    // the settings: on and two at once unless changed; a person changes them while actions are on
    expect(await (await fetch(`${base}/api/schedule`)).json()).toMatchObject({ on: true, atOnce: 2, armed: 1, running: 0, actions: true });
    const save = (body: unknown, at = base) => fetch(`${at}/api/schedule`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await save({ atOnce: 0 })).status).toBe(400);
    expect((await save({ on: "no" })).status).toBe(400);
    expect((await save({})).status).toBe(400);
    expect(await (await save({ on: false, atOnce: 3 })).json()).toMatchObject({ on: false, atOnce: 3, onBy: "operator" });
    expect(scheduleSettings(await store.settings())).toMatchObject({ on: false, atOnce: 3 });
    const off = await startWith(false);
    expect((await save({ on: true }, off.base)).status).toBe(403);
    // sent back to draft: it leaves the roadmap with the lore, and its log says who
    expect((await fetch(`${base}/api/content/spring-market-0000/state`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state: "draft" }) })).status).toBe(200);
    expect(await one()).toMatchObject({ armed: { state: "disarmed", status: "taken off the roadmap by operator (it is draft now)" } });
    expect((await one()).place).toBeUndefined();
  });

  it("keeps a person's feedback with a copy of what it is about, and 'should have asked' pauses the mode that ran without asking", async () => {
    const { base, store } = await startWith(true);
    const send = async (body: unknown) => fetch(`${base}/api/feedback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    const ticket = await store.addTicket({ player: "kira", words: "I lost the datapad.", role: "support", client: "test" }, "2026-12-16T12:00:00.000Z");
    const t = await got(await send({ kind: "ticket", subject: ticket.id, verdict: "not_good", text: "It asked her three times." }));
    expect(t.feedback).toMatchObject({ kind: "ticket", subject: String(ticket.id), mode: "support", verdict: "not_good", state: "open", by: "operator" });
    expect(t.feedback.context).toContain("THE PLAYER'S WORDS\nI lost the datapad.");
    expect((await send({ kind: "ticket", subject: 999, verdict: "good" })).status).toBe(404);
    await store.openStory({ id: "the-well-0000", player: "kira", title: "The Well", brief: "Find the well." }, "2026-12-16T12:00:00.000Z");
    expect((await got(await send({ kind: "story", subject: "the-well-0000", verdict: "good" }))).feedback.context).toContain("BRIEF\nFind the well.");
    // a call that ran without asking: "should have asked" pauses its mode, saying why
    const base1 = { role: "gamemaster", client: "test", tool: "world", args: JSON.stringify({ action: "place", planet: "tatooine" }), reason: "a world change", expires: "2026-12-17T12:00:00.000Z" };
    const unasked = await store.addApproval(base1, "2026-12-16T12:00:00.000Z", { state: "done", by: "the gamemaster mode's autonomy", result: "placed", how: "autonomy" });
    const decided = await store.addApproval(base1, "2026-12-16T12:01:00.000Z", { state: "done", by: "operator", result: "placed" });
    const waiting = await store.addApproval(base1, "2026-12-16T12:02:00.000Z");
    expect(((await got(await send({ kind: "approval", subject: decided.id, verdict: "should_have_asked", text: "x" }))) as { error: string }).error).toContain("did not run without asking");
    expect((await send({ kind: "approval", subject: waiting.id, verdict: "good" })).status).toBe(400);
    const sha = await got(await send({ kind: "approval", subject: unasked.id, verdict: "should_have_asked", text: "A camp on the road to the starport." }));
    expect(sha).toMatchObject({ paused: "gamemaster", feedback: { mode: "gamemaster", verdict: "should_have_asked" } });
    expect(sha.feedback.context).toContain("ran without asking");
    expect(JSON.parse((await store.settings())["autonomy.paused.gamemaster"]?.value ?? "{}")).toEqual({ why: `should have asked: feedback ${sha.feedback.n} on call ${unasked.id} (world): A camp on the road to the starport` });
    // a Studio reply: the page gives what was asked and answered
    expect((await send({ kind: "studio_turn", subject: `${"a".repeat(32)}:4`, verdict: "good" })).status).toBe(400);
    expect((await got(await send({ kind: "studio_turn", subject: `${"a".repeat(32)}:4`, verdict: "not_good", text: "It invented a creature.", asked: "A story.", answered: "Saved." }))).feedback).toMatchObject({ mode: "author", context: "WHAT WAS ASKED\nA story.\n\nWHAT THE STUDIO ANSWERED\nSaved." });
    // listed, dismissed, reopened, deleted
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list = async (q = ""): Promise<any[]> => (await fetch(`${base}/api/feedback${q}`)).json() as Promise<any[]>;
    expect((await list()).map((f) => f.kind)).toEqual(["studio_turn", "approval", "story", "ticket"]);
    expect((await list(`?kind=approval&subject=${unasked.id}`)).map((f) => f.verdict)).toEqual(["should_have_asked"]);
    const act = (n: number, what: string) => fetch(`${base}/api/feedback/${n}/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect((await got(await act(t.feedback.n, "dismiss"))).feedback.state).toBe("dismissed");
    expect((await list()).map((f) => f.kind)).not.toContain("ticket");
    expect((await list("?state=dismissed")).map((f) => f.kind)).toEqual(["ticket"]);
    expect((await got(await act(t.feedback.n, "reopen"))).feedback.state).toBe("open");
    expect(await got(await act(t.feedback.n, "delete"))).toEqual({ deleted: true });
    expect((await act(t.feedback.n, "delete")).status).toBe(404);
  });

  it("decides the review job's drafts (#144, slice 7): a lesson becomes active, a prompt a version not live, an issue opens on GitHub with no name; each once", async () => {
    const { base, store } = await startWith(true);
    const at = "2026-12-16T12:00:00.000Z";
    await store.openStory({ id: "the-well-0000", player: "kira", title: "The Well", brief: "x" }, at);
    const f1 = await store.saveFeedback({ kind: "ticket", subject: "1", name: "Support", mode: "support", verdict: "not_good", text: "Into a wall.", context: "c", by: "operator" }, at);
    const lesson = await store.addProposal({ kind: "lesson", scope: "names", text: "Warp to known places only.", why: "Walls.", feedback: [f1.n], by: "Reviewer" }, at);
    const prompt = await store.addProposal({ kind: "prompt", scope: "name:support", text: "You are Support.", base: 0, why: "Walls.", feedback: [f1.n], by: "Reviewer" }, at);
    const issue = await store.addProposal({ kind: "issue", scope: "product", title: "Warps for Kira", text: "kira was warped into a wall.", why: "Walls.", feedback: [f1.n], by: "Reviewer" }, at);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    const act = (n: number, what: string, body: unknown = {}) => fetch(`${base}/api/proposals/${n}/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const listed = await got(await fetch(`${base}/api/proposals`));
    expect(listed).toMatchObject({ actions: true, review: false, weekly: false, runs: [] });
    // shown with every name replaced again, and the address of GitHub's new-issue page
    const shown = listed.proposals.find((p: { kind: string }) => p.kind === "issue");
    expect(shown).toMatchObject({ title: "Warps for <character>", text: "<character> was warped into a wall." });
    expect(shown.open).toBe("https://github.com/magaoidh-swg/swg-gamemaster/issues/new?title=Warps+for+%3Ccharacter%3E&body=%3Ccharacter%3E+was+warped+into+a+wall.");

    // a lesson: active from now on, and its feedback used
    expect(await got(await act(lesson.n, "approve"))).toMatchObject({ state: "approved", decidedBy: "operator", result: "lesson 1" });
    expect(await store.listLessons({ states: ["active"] })).toMatchObject([{ n: 1, text: "Warp to known places only.", scope: "names", source: "proposal", proposal: lesson.n, feedback: [f1.n] }]);
    expect((await store.getFeedback(f1.n))?.state).toBe("used");
    expect((await act(lesson.n, "approve")).status).toBe(409);
    // a prompt version: a new version, not live; the built-in's hash comes from the page
    expect((await got(await act(prompt.n, "approve"))).error).toContain("base");
    expect(await got(await act(prompt.n, "approve", { base: "0123456789abcdef" }))).toMatchObject({ state: "approved", result: "version 1 of name:support" });
    expect((await store.settings())["prompt.live.name:support"]).toBeUndefined();
    // a second one written from the built-in, after version 1 was made live, is stale
    const late = await store.addProposal({ kind: "prompt", scope: "name:support", text: "Other.", base: 0, why: "x", feedback: [f1.n], by: "Reviewer" }, at);
    await store.setSetting("prompt.live.name:support", "1", "operator", at);
    expect((await act(late.n, "approve", { base: "0123456789abcdef" })).status).toBe(409);
    expect((await store.getProposal(late.n))?.state).toBe("stale");
    // an issue: approved, nothing sent; the address a person filed it at is kept
    const filed = await got(await act(issue.n, "approve"));
    expect(filed).toMatchObject({ state: "approved", title: "Warps for <character>" });
    expect(filed.open).toContain("https://github.com/magaoidh-swg/swg-gamemaster/issues/new?");
    expect((await act(issue.n, "filed", { url: "javascript:alert(1)" })).status).toBe(400);
    expect(await got(await act(issue.n, "filed", { url: "https://github.com/magaoidh-swg/swg-gamemaster/issues/300" }))).toMatchObject({ result: "https://github.com/magaoidh-swg/swg-gamemaster/issues/300" });
    // a dismissal says why
    const other = await store.addProposal({ kind: "lesson", scope: "all", text: "Be brief.", why: "x", feedback: [f1.n], by: "Reviewer" }, at);
    expect((await act(other.n, "dismiss")).status).toBe(400);
    expect(await got(await act(other.n, "dismiss", { why: "We like long answers." }))).toMatchObject({ state: "dismissed", decidedWhy: "We like long answers." });
    // the weekly review is a setting, off until a person switches it on
    expect(await got(await fetch(`${base}/api/reviews/weekly`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: true }) }))).toEqual({ weekly: true });
    expect((await got(await fetch(`${base}/api/proposals`))).weekly).toBe(true);
    expect((await fetch(`${base}/api/reviews`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(404);
  });

  it("keeps the server's lessons: a person writes, retires and restores one, inside the limits, and none names a character", async () => {
    const { base, store } = await startWith(true);
    await store.openStory({ id: "the-well-0000", player: "kira", title: "The Well", brief: "x" }, "2026-12-16T12:00:00.000Z");
    const add = (body: unknown, at = base) => fetch(`${at}/api/lessons`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    expect(await got(await fetch(`${base}/api/lessons`))).toEqual({ actions: true, lessons: [] });
    const one = await got(await add({ text: "Keep scenes short.", scope: "job:story" }));
    expect(one).toMatchObject({ n: 1, text: "Keep scenes short.", scope: "job:story", state: "active", source: "person", by: "operator" });
    expect((await got(await add({ text: "Never give Kira more than she lost.", scope: "all" }))).error).toContain("it names kira, a character this server knows");
    expect((await add({ text: "x", scope: "job:voice" })).status).toBe(400);
    // ten for every job, then no more until one is retired
    for (let i = 0; i < 10; i++) expect((await add({ text: `Lesson ${i}.`, scope: "all" })).status).toBe(200);
    expect((await got(await add({ text: "One more.", scope: "all" }))).error).toBe("every job has 10 active lessons, the most it may have: retire one to make room");
    const act = (n: number, what: string) => fetch(`${base}/api/lessons/${n}/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(await got(await act(2, "retire"))).toMatchObject({ n: 2, state: "retired", retiredBy: "operator" });
    expect((await add({ text: "One more.", scope: "all" })).status).toBe(200);
    // full again: the retired one cannot come back until there is room
    expect((await got(await act(2, "restore"))).error).toMatch(/has 10 active lessons/);
    expect((await act(99, "retire")).status).toBe(404);
    expect((await got(await fetch(`${base}/api/lessons`))).lessons).toHaveLength(12);
    const off = await startWith(false);
    expect((await add({ text: "x.", scope: "all" }, off.base)).status).toBe(403);
  });

  it("lists a player's kept conversations (#217), reads one as lines without its prompt, and forgets one, a character's or a name's", async () => {
    const { base, store } = await startWith(true);
    const snap = JSON.stringify({ scope: "agent", schema_version: "1.0", created_at: "2026-12-17T01:00:00+00:00", data: { system_prompt: [{ text: "the prompt" }], messages: [{ role: "user", content: [{ text: "Hello." }] }, { role: "assistant", content: [{ text: "Hello, Captain." }] }] }, app_data: {} });
    const put = (name: string, player: string) => store.putSessionBlob({ key: `session/${name}.${player}/scopes/agent/support/snapshots/snapshot_latest.json`, session: `${name}.${player}`, name, player, agent: "support", data: snap }, "2026-12-17T01:00:00.000Z");
    await put("support", "kira");
    await put("support", "tobin");
    await put("gm", "kira");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    const mine = await got(await fetch(`${base}/api/sessions?player=Kira`));
    expect(mine.actions).toBe(true);
    expect(mine.sessions.map((s: { id: string }) => s.id).sort()).toEqual(["gm.kira", "support.kira"]);
    const one = mine.sessions.find((s: { id: string }) => s.id === "support.kira");
    const read = await got(await fetch(`${base}/api/sessions/read?key=${encodeURIComponent(one.key)}`));
    expect(read.lines).toEqual([
      { role: "user", kind: "said", text: "Hello." },
      { role: "assistant", kind: "said", text: "Hello, Captain." },
    ]);
    expect(JSON.stringify(read)).not.toContain("the prompt");
    const forget = (body: unknown, at = base) => fetch(`${at}/api/sessions/forget`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await forget({})).status).toBe(400);
    expect((await forget({ session: "not a session" })).status).toBe(400);
    expect(await got(await forget({ session: "support.kira" }))).toEqual({ forgotten: 1 });
    expect((await fetch(`${base}/api/sessions/read?key=${encodeURIComponent(one.key)}`)).status).toBe(404);
    expect(await got(await forget({ name: "Support" }))).toEqual({ forgotten: 1 });
    expect(await got(await forget({ player: "kira" }))).toEqual({ forgotten: 1 });
    expect((await got(await fetch(`${base}/api/sessions`))).sessions).toEqual([]);
    const off = await startWith(false);
    expect((await forget({ player: "kira" }, off.base)).status).toBe(403);
  });

  it("keeps notes about players (#217): a person adds one for a name answered here, changes it and deletes it, inside the limits", async () => {
    const { base, store } = await startWith(true);
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: TURN_LIMITS_DEFAULT }, "operator", "2026-12-16T12:00:00.000Z");
    const add = (body: unknown, at = base) => fetch(`${at}/api/notes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    expect(await got(await fetch(`${base}/api/notes`))).toEqual({ actions: true, names: ["Support"], notes: [] });
    const one = await got(await add({ player: " Kira ", name: "Support", text: "Prefers to be called Captain." }));
    expect(one).toMatchObject({ player: "kira", name: "support", text: "Prefers to be called Captain.", source: "person", by: "operator" });
    expect((await got(await add({ player: "kira", name: "Writer", text: "x" }))).error).toMatch(/^name: no name writer is answered here/);
    expect((await got(await add({ player: "kira", name: "Support", text: "a\nb" }))).error).toBe("text: one line: a note is one thing about the player");
    expect((await got(await add({ player: "k1ra", name: "Support", text: "x" }))).error).toMatch(/^player:/);
    for (let i = 2; i <= 20; i++) expect((await add({ player: "kira", name: "support", text: `note ${i}` })).status).toBe(200);
    expect((await got(await add({ player: "kira", name: "support", text: "One more." }))).error).toMatch(/^kira already has 20 notes for support/);
    await store.addPlayerNote({ player: "tobin", name: "support", text: "His own.", source: "agent", by: "Support" }, "2026-12-16T12:00:00.000Z");
    expect((await got(await fetch(`${base}/api/notes?player=Kira`))).notes).toHaveLength(20);
    expect((await got(await fetch(`${base}/api/notes`))).notes).toHaveLength(21);
    expect(await got(await fetch(`${base}/api/notes/${one.n}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Call her Captain." }) }))).toMatchObject({ n: one.n, text: "Call her Captain.", by: "operator", source: "person" });
    expect(await got(await fetch(`${base}/api/notes/${one.n}/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }))).toEqual({ deleted: true });
    expect((await fetch(`${base}/api/notes/${one.n}/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(404);
    const off = await startWith(false);
    expect((await add({ player: "kira", name: "support", text: "x." }, off.base)).status).toBe(403);
  });

  it("keeps the versions of a job's prompt, makes one live, and goes back to the built-in one, while actions are on", async () => {
    const { base, store } = await startWith(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list = async (at = base): Promise<any> => (await fetch(`${at}/api/prompts`)).json();
    expect(await list()).toMatchObject({ actions: true, slots: [{ slot: "job:chat", versions: [] }, { slot: "job:story", versions: [] }, { slot: "job:arc", versions: [] }, { slot: "job:review", versions: [] }] });
    const save = (path: string, body: unknown, at = base) => fetch(`${at}/api/prompts/job/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const made = { text: "Write every story as a ballad.", base: "0123456789abcdef", why: "the owner likes songs" };
    expect((await save("voice", made)).status).toBe(404);
    expect(((await (await save("story", { ...made, text: " " })).json()) as { error: string }).error).toContain("cannot be empty");
    expect((await save("story", { ...made, base: "x" })).status).toBe(400);
    expect(await (await save("story", made)).json()).toMatchObject({ slot: "job:story", versions: [{ version: 1, text: "Write every story as a ballad.", by: "operator", why: "the owner likes songs" }] });
    await save("story", { ...made, text: "Write every story as a sonnet.", why: undefined });
    // written is not live: a second click makes it live, and an earlier one again is the undo
    expect((await list()).slots[1].live).toBeUndefined();
    // with no password a version is never made live from a page (#277); the person who runs it sets a password
    const refused = await save("story/live", { version: 2 });
    expect([refused.status, ((await refused.json()) as { open?: boolean }).open]).toEqual([403, true]);
    expect(await liveText(store, "job:story")).toBeUndefined();
    await store.setSetting(liveKey("job:story"), "1", "operator", "2026-12-16T12:00:00.000Z");
    expect(await liveText(store, "job:story")).toMatchObject({ version: 1 });
    // back to the built-in one is never refused: nothing is deleted
    expect(((await (await save("story/live", { version: null })).json()) as { live?: unknown }).live).toBeUndefined();
    expect(await liveText(store, "job:story")).toBeUndefined();
    expect((await list()).slots[1].versions).toHaveLength(2);
    const off = await startWith(false);
    expect((await list(off.base)).actions).toBe(false);
    expect((await save("story", made, off.base)).status).toBe(403);
  });

  it("shows the change journal newest first, with what has been undone", async () => {
    const { base } = await startWith(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const changes = (await (await fetch(`${base}/api/changes`)).json()) as any[];
    expect(changes.map((c) => [c.id, c.undoable, c.undone])).toEqual([
      ["a3", false, false],
      ["a2", false, false],
      ["a1", true, true],
    ]);
  });
});

describe("arcs in the web API", () => {
  it("keeps when an arc runs: every kind of requirement saves and reads back, a loop is refused naming it, a missing arc is refused on approval, and the page says what it would wait for", async () => {
    const { base } = await start();
    const cookie = await signIn(base);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const post = async (path: string, data: unknown): Promise<{ status: number; body: any }> => {
      const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
      return { status: r.status, body: await r.json() };
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    const arc = (id: string, title: string, data: Record<string, unknown>, more: Record<string, unknown> = {}) => post("content", { id, kind: "arc", title, summary: "S", text: "X", data: { phases: [{ title: "One", text: "x", days: 7, count: 30, counts: "raiders", atLeastDays: 3 }], ...data }, ...more });
    expect((await post("content", { id: "winter-fete-0000", kind: "event", title: "Winter fete", summary: "S", text: "X", starts: "2026-12-15T00:00:00Z", ends: "2026-12-31T00:00:00Z" })).status).toBe(200);
    await post("content/winter-fete-0000/state", { state: "approved" });
    expect((await arc("smugglers-winter-0000", "Smugglers' Winter", { outcomes: [{ id: "driven-out", label: "Driven out" }, { id: "entrenched", label: "Entrenched" }] })).status).toBe(200);
    const schedule = {
      startBy: "2027-03-10T00:00:00Z",
      maxDays: 30,
      players: { min: 3, max: 20, minutes: 10 },
      follows: [{ arc: "smugglers-winter-0000", outcomes: ["driven-out"], afterDays: 3 }],
      notWith: ["the-long-dark-0000"],
      during: "winter-fete-0000",
      endsWithEvent: true,
      hold: { playersBelow: 2, minutes: 15 },
      repeat: "yearly",
    };
    const saved = await arc("the-reprisal-0000", "The Reprisal", { schedule }, { starts: "2026-12-01T00:00:00Z", ends: "2027-04-15T00:00:00Z" });
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.body.data)).toMatchObject({ schedule, phases: [{ atLeastDays: 3 }] });
    const one = await get("arcs/the-reprisal-0000");
    expect(one.schedule.words).toEqual([
      "starts not before 2026-12-01 00:00 UTC",
      "must start by 2027-03-10 00:00 UTC, or it is missed",
      "starts after Smugglers' Winter ended with driven-out, and 3 days more",
      "starts not while the-long-dark-0000 runs",
      "starts while the event Winter fete is in force",
      "starts 3 to 20 characters online, for 10 minutes",
      "it expires at 2027-04-15 00:00 UTC",
      "it expires 30 days after it started",
      "it expires when the event Winter fete ends",
      "it stands still while fewer than 2 characters are online for 15 minutes",
      "when it is over, next year's draft is written",
    ]);
    // what it would wait for now: the arc it follows, and who is online (not known here)
    expect(one.schedule.would).toEqual({ what: "wait", open: true, why: ["Smugglers' Winter has not ended", "it is not known who is online"] });
    // an outcome the followed arc does not name, a loop, dates out of order: refused when saved
    expect((await arc("x-arc-0000", "X", { schedule: { follows: [{ arc: "smugglers-winter-0000", outcomes: ["won"] }] } })).body.error).toContain("with won, which is not one of its outcomes (driven-out, entrenched)");
    const loop = await arc("smugglers-winter-0000", "Smugglers' Winter", { outcomes: [{ id: "driven-out", label: "Driven out" }, { id: "entrenched", label: "Entrenched" }], schedule: { follows: [{ arc: "the-reprisal-0000" }] } });
    expect(loop.status).toBe(400);
    expect(loop.body.error).toContain("the arcs it follows come back to it: smugglers-winter-0000 → the-reprisal-0000 → smugglers-winter-0000");
    expect((await arc("y-arc-0000", "Y", { schedule: { startBy: "2026-01-01T00:00:00Z" } }, { starts: "2026-02-01T00:00:00Z" })).body.error).toContain("before not before");
    // a missing arc may be named in a draft, and is refused when it is approved
    expect((await arc("the-port-0000", "The Port", { schedule: { follows: [{ arc: "not-written-yet-0000" }] } })).status).toBe(200);
    const approve = await post("content/the-port-0000/state", { state: "approved" });
    expect(approve.status).toBe(400);
    expect(approve.body.error).toBe('It was not approved: the schedule of "The Port" cannot be kept: 1. it follows not-written-yet-0000, and the lore has no arc not-written-yet-0000');
    // the reprisal names the long dark as an arc not to run with: also refused until it exists
    expect((await post("content/the-reprisal-0000/state", { state: "approved" })).body.error).toContain("notWith names the-long-dark-0000, and the lore has no arc the-long-dark-0000");
    expect((await arc("the-long-dark-0000", "The Long Dark", {})).status).toBe(200);
    expect((await post("content/the-reprisal-0000/state", { state: "approved" })).status).toBe(200);
  });

  it("lists arcs with where each stands, and one arc with its phases and log", async () => {
    const { base, store } = await start();
    const cookie = await signIn(base);
    const post = async (path: string, data: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    const phases = [
      { title: "Rumours", text: "Whispers in the cantinas.", days: 3 },
      { title: "The raids", text: "Camps around Anchorhead.", count: 30, counts: "raiders defeated" },
    ];
    expect((await post("content", { kind: "arc", title: "The Smuggler War", summary: "S", text: "X", data: {} })).status).toBe(400);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const made: any = await (await post("content", { kind: "arc", title: "The Smuggler War", summary: "S", text: "X", data: { phases } })).json();
    expect((await get("arcs"))[0]).toMatchObject({ arc: { id: made.id, state: "draft" }, phases: [{ title: "Rumours" }, { title: "The raids" }] });
    expect((await get("arcs"))[0].run).toBeUndefined();
    await store.startArcRun(made.id, "2026-12-16T12:00:00.000Z");
    await store.addArcLog(made.id, "started", "the arc began", "2026-12-16T12:00:00.000Z");
    const one = await get(`arcs/${made.id}`);
    // the test's clock is 13:00, an hour into a three-day phase
    expect(one).toMatchObject({ run: { state: "running", phase: 0 }, standing: 'phase 1 of 2 "Rumours": 3 d left', log: [{ kind: "started" }] });
    expect((await fetch(`${base}/api/arcs/the-well-0000`, { headers: { cookie } })).status).toBe(404);
    // who took part is paged by /api/ledger (#489), not sent with the arc
    expect(one).not.toHaveProperty("ledger");
    expect(one).not.toHaveProperty("payouts");
    // what the arc has in the world
    expect(await get("world")).toEqual([]);
    await store.addWorldChange({ id: "w-aaaa0001", key: `${made.id}:0:0`, arc: made.id, phase: 0, kind: "npc", spec: JSON.stringify({ kind: "npc", mobile: "noble", name: "Vess Tarkin", planet: "naboo", x: -4895, z: 4106 }) }, "2026-12-16T12:45:00.000Z");
    await store.addWorldChange({ id: "w-aaaa0002", key: "w-aaaa0002", kind: "object", spec: JSON.stringify({ kind: "object", template: "object/static/x.iff", planet: "naboo", x: 1, z: 2 }) }, "2026-12-16T12:46:00.000Z");
    await store.updateWorldChange("w-aaaa0002", { state: "removed" }, "2026-12-16T12:47:00.000Z");
    expect(await get("world")).toMatchObject([{ id: "w-aaaa0001", state: "wanted", arc: made.id, phase: 0, text: 'noble "Vess Tarkin" on naboo at -4895 4106 (cannot be attacked, standing)' }]);
    expect((await get("world?all=1")).map((c: { id: string }) => c.id)).toEqual(["w-aaaa0001", "w-aaaa0002"]);
    // a change in the game with a place on the map carries the last look at it, and when (#298)
    await store.addWorldChange({ id: "w-aaaa0003", key: "w-aaaa0003", kind: "object", spec: JSON.stringify({ kind: "object", template: "object/static/x.iff", planet: "naboo", x: 1, z: 2, onMap: { name: "The camp", category: "camp" } }) }, "2026-12-16T12:48:00.000Z");
    await store.updateWorldChange("w-aaaa0003", { state: "applied", objects: "[\"9001\"]" }, "2026-12-16T12:49:00.000Z");
    expect((await get("world")).find((c: { id: string }) => c.id === "w-aaaa0003").map).toBeUndefined();
    await store.kvSet("world.map.w-aaaa0003", JSON.stringify({ on: true, at: "2026-12-16T12:50:00.000Z" }));
    expect((await get("world")).find((c: { id: string }) => c.id === "w-aaaa0003")).toMatchObject({ map: { on: true, at: "2026-12-16T12:50:00.000Z" } });
    expect((await get("world")).find((c: { id: string }) => c.id === "w-aaaa0001").map).toBeUndefined();
    await store.updateWorldChange("w-aaaa0003", { state: "removed" }, "2026-12-16T12:51:00.000Z");
    // what was taken out again, the last taken out first: the World page's list
    expect((await get("world?removed=1")).map((c: { id: string }) => c.id)).toEqual(["w-aaaa0003", "w-aaaa0002"]);
    expect((await get(`arcs/${made.id}`)).world).toMatchObject([{ id: "w-aaaa0001" }]);
    // told again: a new draft with the same words
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const copy: any = await (await post(`content/${made.id}/copy`, {})).json();
    expect(copy).toMatchObject({ kind: "arc", title: "The Smuggler War", state: "draft", version: 1 });
    expect(copy.id).not.toBe(made.id);
    expect(copy.data).toBe((await get(`content/${made.id}`)).content?.data ?? copy.data);
    expect((await post("content/missing-0000/copy", {})).status).toBe(404);
  });

  it("shows unpaid reservations in the character, agent and arc budgets", async () => {
    const { base, store } = await start();
    const cookie = await signIn(base);
    const arc = "the-lost-crate";
    await store.startArcRun(arc, "2026-12-16T12:00:00.000Z");
    const queued = { player: "kira", plan: "the-well", ts: "2026-12-15T12:00:00.000Z", role: "gm", client: "writer",
      caller: "{}", version: 1, arc, value: 300 };
    expect(await store.reserveStoryStart(queued)).toBe(true);
    // An expired offer makes no contribution to any budget.
    expect(await store.reserveStoryStart({ ...queued, player: "tobin", offer: "qo-old", expires: "2026-12-15T12:10:00.000Z" })).toBe(true);
    const get = async (path: string) => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    expect(await get("given")).toMatchObject({
      totals: { total: 0 },
      today: {
        characters: [{ player: "kira", spent: 300, reserved: 300, given: 0, left: 99_700 }],
        agents: [{ role: "gm", client: "writer", spent: 300, reserved: 300, given: 0, left: 299_700 }],
        arcs: [{ arc, spent: 300, reserved: 300, given: 0, left: 499_700 }],
      },
    });
    expect(await get("characters/kira")).toMatchObject({ budget: { spent: 300, reserved: 300, left: 99_700 } });
  });

  it("shows what was given by day, by agent and by character, each budget with what is left, and refuses an arc no budget could pay", async () => {
    const { base, store } = await start();
    const cookie = await signIn(base);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    const post = async (path: string, data: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
    expect((await fetch(`${base}/api/given`)).status).toBe(401);
    expect(await get("given")).toMatchObject({ days: 7, totals: { total: 0, count: 0 }, gifts: [], budgets: { characterDay: 100_000, agentDay: 300_000, arc: 500_000 }, today: { characters: [], agents: [], arcs: [] } });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const arc: any = await (await post("content", { kind: "arc", title: "The Smuggler War", summary: "S", text: "X", data: { phases: [{ title: "The raids", text: "Camps.", rewards: [{ kind: "credits", count: 500 }] }] } })).json();
    await store.startArcRun(arc.id, "2026-12-16T12:00:00.000Z");
    const gift = { role: "gm", client: "openclaw", player: "kira", kind: "credits", source: "tool" as const, state: "given" as const, text: "" };
    await store.addGift({ ...gift, ts: "2026-12-16T12:10:00.000Z", amount: 9000, value: 9000, approval: 3, person: "operator" });
    await store.addGift({ ...gift, ts: "2026-12-16T12:20:00.000Z", role: "service", client: "", player: "tobin", amount: 500, value: 500, source: "arc", arc: arc.id, phase: 0, text: "phase 1" });
    const promised = await store.addGift({ ...gift, ts: "2026-12-14T08:00:00.000Z", kind: "static_item", name: "item_x", amount: 2, value: 2000, source: "quest", story: "the-well-0000", state: "promised", text: "The Well" });
    await store.kvSet("grant:unsettled:kira:static_item:item_x:2", JSON.stringify({ id: "request-123", promise: promised }));
    await store.addGift({ ...gift, ts: "2026-12-01T08:00:00.000Z", amount: 77_000, value: 77_000 });

    const week = await get("given?days=7");
    expect(week.totals).toMatchObject({ total: 11_500, count: 3, byAgent: [{ role: "gm", client: "openclaw", value: 11_000, count: 2 }, { role: "service", value: 500 }], byCharacter: [{ player: "kira", value: 11_000 }, { player: "tobin", value: 500 }] });
    expect(week.totals.byDay).toHaveLength(7);
    expect(week.totals.byDay.at(-1)).toEqual({ day: "2026-12-16", value: 9500, count: 2 });
    expect(week.gifts.map((g: { source: string }) => g.source)).toEqual(["arc", "tool", "quest"]);
    expect(week.gifts[1]).toMatchObject({ approval: 3, person: "operator" });
    expect(week.gifts[2]).toMatchObject({ story: "the-well-0000", state: "promised", unsettledRequest: "request-123" });
    expect((await get("gifts?days=7&state=promised")).rows).toMatchObject([{ unsettledRequest: "request-123" }]);
    expect(week.today).toMatchObject({
      characters: [{ player: "kira", spent: 11_000, given: 9000, promised: 2000, reserved: 0, left: 89_000 }, { player: "tobin", spent: 500, left: 99_500 }],
      agents: [{ role: "gm", client: "openclaw", spent: 11_000, promised: 2000, left: 289_000 }, { role: "service", client: "", spent: 500, left: 299_500 }],
      arcs: [{ arc: arc.id, title: "The Smuggler War", state: "running", spent: 500, left: 499_500 }],
    });
    expect((await get("given?days=30")).totals.total).toBe(88_500);
    expect((await get("given?days=nonsense")).days).toBe(7);

    // the character's page and the arc's page carry their own budget
    expect(await get("characters/kira")).toMatchObject({ budget: { budget: 100_000, spent: 11_000, left: 89_000 }, given: [{ amount: 9000 }, { kind: "static_item" }, { amount: 77_000 }] });
    expect(await get(`arcs/${arc.id}`)).toMatchObject({ budget: { budget: 500_000, spent: 500, left: 499_500, cost: 500 }, given: [{ player: "tobin", source: "arc" }] });

    // an arc that would pay one character more than an arc's whole budget cannot be approved
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dear: any = await (await post("content", { kind: "arc", title: "Too Rich", summary: "S", text: "X", data: { phases: [{ title: "Gold", text: "Gold.", rewards: [{ kind: "credits", count: 600_000 }] }] } })).json();
    const refused = await post(`content/${dear.id}/state`, { state: "approved" });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain("pay 600,000 credits' worth to one character who takes part in all of them. That is more than the budget of an arc on this server (500,000)");
    expect((await post(`content/${arc.id}/state`, { state: "approved" })).status).toBe(200);
  });
});

describe("content in the web API", () => {
  it("lets a signed-in operator write, edit, approve and read content, and nobody else", async () => {
    const { base, store } = await start();
    const body = { kind: "theme", title: "The Spice Shortage", summary: "Prices up, tempers short.", text: "Spice is scarce." };
    expect((await fetch(`${base}/api/content`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(401);
    const cookie = await signIn(base);
    const post = async (path: string, data: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const made: any = await (await post("content", body)).json();
    expect(made).toMatchObject({ kind: "theme", state: "draft", author: "human", version: 1 });
    expect((await post("content", { ...body, kind: "event" })).status).toBe(400);
    const edited: unknown = await (await post("content", { ...body, id: made.id, text: "Spice is very scarce." })).json();
    expect(edited).toMatchObject({ id: made.id, version: 2, text: "Spice is very scarce." });
    expect((await post(`content/${made.id}/state`, { state: "published" })).status).toBe(400);
    expect((await post("content/missing-0000/state", { state: "approved" })).status).toBe(404);
    expect(await (await post(`content/${made.id}/state`, { state: "approved" })).json()).toMatchObject({ state: "approved" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    expect((await get("content?kind=theme&state=approved")).map((c: { id: string }) => c.id)).toEqual([made.id]);
    expect(await get("content?state=draft")).toEqual([]);
    const one = await get(`content/${made.id}`);
    expect(one.history.map((h: { what: string }) => h.what)).toEqual(["draft -> approved", "edited", "created"]);
    // an agent's draft edited by a person is by both
    await store.saveContent({ id: "ai-made-0000", kind: "cast", title: "Dravis", summary: "A smuggler.", text: "Pays raiders.", data: "{}", author: "ai" }, "agent", "2026-12-16T12:00:00.000Z");
    expect(await (await post("content", { id: "ai-made-0000", title: "Dravis", summary: "A smuggler.", text: "Pays raiders well." })).json()).toMatchObject({ author: "both" });
  });
});

describe("approvals in the data API", () => {
  // a server with one risky tool; the agent's call is parked, and the operator decides here
  async function startWith(actions: boolean) {
    const store = await openStore({});
    const given: number[] = [];
    let approvals: Approvals | undefined;
    const view: McpOptions = {
      name: "test",
      version: "0.0.0",
      instructions: "",
      tools: [
        {
          name: "give",
          description: "Gives credits.",
          parameters: { type: "object", properties: {} },
          execute: (_id, p) => {
            if (Number(p.count) > 100) needsApproval(`${String(p.count)} credits is above the cap of 100`);
            given.push(Number(p.count));
            return textResult(`gave ${String(p.count)}`);
          },
        },
      ],
      approvals: { policy: () => "risky", park: (call, reason) => (approvals as Approvals).park(call, reason), ranByPerson: (call, person, reasons, result) => (approvals as Approvals).ranByPerson(call, person, reasons, result) },
    };
    approvals = createApprovals({
      store: async () => store,
      policy: () => "risky",
      hours: () => 24,
      now: () => Date.parse("2026-12-16T13:00:00.000Z"),
      run: (a, by) => runTool(view, a.tool, JSON.parse(a.args) as Record<string, unknown>, { id: `approval-${a.id}`, client: a.client, role: a.role, person: by, approval: a.id }),
    });
    const decide = approvals;
    const web = createWeb({
      password: PASSWORD,
      store: async () => store,
      info: async () => ({}),
      tools: () => view.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters, roles: [] })),
      runTool: actions ? (name, args, signal) => runTool(view, name, args, { id: "web-1", client: "web", role: "operator", person: "operator", signal }) : undefined,
      approvals: actions ? { approve: (id) => decide.approve(id, "operator"), refuse: (id, why) => decide.refuse(id, "operator", why) } : undefined,
      now: () => Date.parse("2026-12-16T13:00:00.000Z"),
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const cookie = await signIn(base);
    const get = async (path: string) => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json() as Promise<{ actions: boolean; approvals: Array<Record<string, unknown>> }>;
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    // an agent's call, as it arrives over MCP
    const ask = async (count: number) => Number(/waiting for approval (\d+)/.exec((await runTool(view, "give", { count, player: "kira" }, { id: "1", client: "openclaw" })).text)?.[1]);
    return { base, cookie, get, post, ask, given, store };
  }

  it("needs a signed-in operator, to read and to decide", async () => {
    const { base, ask, given } = await startWith(true);
    const id = await ask(5000);
    expect((await fetch(`${base}/api/approvals`)).status).toBe(401);
    expect((await fetch(`${base}/api/approvals/${id}/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await fetch(`${base}/api/approvals/${id}/refuse`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect(given).toEqual([]);
  });

  it("lists what is waiting, runs an approved call once, and never runs a refused one", async () => {
    const { get, post, ask, given } = await startWith(true);
    const first = await ask(5000);
    const second = await ask(7000);
    const waiting = await get("approvals?state=waiting");
    expect(waiting.actions).toBe(true);
    expect(waiting.approvals).toMatchObject([
      { id: second, state: "waiting", role: "gm", client: "openclaw", tool: "give", args: '{"count":7000,"player":"kira"}', reason: "7000 credits is above the cap of 100" },
      { id: first, state: "waiting", args: '{"count":5000,"player":"kira"}' },
    ]);
    expect((await get("approvals?state=decided")).approvals).toEqual([]);
    expect(given).toEqual([]);

    const approved = await post(`approvals/${first}/approve`);
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ id: first, state: "done", decidedBy: "operator", result: "gave 5000" });
    expect(given).toEqual([5000]);
    const again = await post(`approvals/${first}/approve`);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toMatch(/is done, not waiting/);

    const refused = await post(`approvals/${second}/refuse`, { why: "nobody asked me" });
    expect(await refused.json()).toMatchObject({ id: second, state: "refused", decidedBy: "operator", result: "nobody asked me" });
    expect((await post(`approvals/${second}/approve`)).status).toBe(409);
    expect(given).toEqual([5000]);

    expect((await post("approvals/4242/approve")).status).toBe(404);
    expect((await post("approvals/abc/approve")).status).toBe(405);
    expect((await get("approvals?state=waiting")).approvals).toEqual([]);
    expect((await get("approvals?state=decided")).approvals.map((a) => [a.id, a.state])).toEqual([[second, "refused"], [first, "done"]]);
    expect((await get("approvals?state=done")).approvals).toHaveLength(1);
    expect((await get("approvals")).approvals).toHaveLength(2);
  });

  it("the operator's own risky call is not parked: it runs, and is listed as approved by them", async () => {
    const { get, post, given } = await startWith(true);
    const run = await post("tools/give", { args: { count: 9000 } });
    expect(await run.json()).toEqual({ text: "gave 9000", isError: false });
    expect(given).toEqual([9000]);
    expect((await get("approvals?state=decided")).approvals).toMatchObject([{ state: "done", role: "operator", decidedBy: "operator", reason: "9000 credits is above the cap of 100" }]);
  });

  it("with the operator's actions off it shows the approvals and decides none", async () => {
    const { get, post, ask, given } = await startWith(false);
    const id = await ask(5000);
    const waiting = await get("approvals?state=waiting");
    expect(waiting.actions).toBe(false);
    expect(waiting.approvals).toHaveLength(1);
    for (const what of ["approve", "refuse"]) {
      const r = await post(`approvals/${id}/${what}`);
      expect(r.status).toBe(403);
      expect(((await r.json()) as { error: string }).error).toContain("SWG_MCP_WEB_ACTIONS");
    }
    expect(given).toEqual([]);
    expect((await get("approvals?state=waiting")).approvals).toHaveLength(1);
  });

  it("says what waits for a person on this server and what does not, before any call was made (#428)", async () => {
    // a server that was given no lists shows none
    const bare = await startWith(true);
    expect(await bare.get("approvals?state=waiting")).toMatchObject({ approvals: [], waits: [], runs: [] });
    // the lists come from what the service declares beside its reasons, for the tools and numbers of this server
    const store = await openStore({});
    const lists = waitsView(CORE_HELD, [{ what: "Reading a character", tool: "inspect", args: {} }, { what: "A tell to a player", tool: "tell", args: {} }, { what: "A waypoint", tool: "player", args: {} }], {
      tools: ["grant", "inspect", "tell"],
      numbers: { creditsCap: 10_000, bulkCount: 5, characterDay: 100_000, agentDay: 300_000, arc: 500_000 },
      changes: (tool) => tool !== "inspect",
    });
    const web = createWeb({ password: PASSWORD, store: async () => store, info: async () => ({}), waits: () => lists, now: () => Date.parse("2026-12-16T13:00:00.000Z") });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    expect((await fetch(`${base}/api/approvals`)).status).toBe(401);
    const cookie = await signIn(base);
    for (const state of ["waiting", "decided", "unasked"]) {
      const answer = (await (await fetch(`${base}/api/approvals?state=${state}`, { headers: { cookie } })).json()) as { waits: Array<{ what: string; kind: string }>; runs: Array<{ what: string; reads: boolean }> };
      expect(answer.waits[0]).toEqual({ what: "A grant of more than 10,000 credits at once", kind: "held" });
      expect(answer.waits.map((w) => w.kind)).toEqual(["held", "held", "held", "held", "held", "held", "setting", "setting", "setting"]);
      // no arc tool here, so nothing about an arc; no placeholder left unfilled
      expect(answer.waits.map((w) => w.what).join("\n")).not.toMatch(/\barc\b|[{}]/);
      expect(answer.runs).toEqual([
        { what: "Reading a character", reads: true },
        { what: "A tell to a player", reads: false },
      ]);
    }
  });

  it("lists what ran without asking apart from what a person decided", async () => {
    const { get, store } = await startWith(true);
    const base = { role: "gamemaster", client: "", tool: "world", args: '{"action":"place"}', reason: "inside the phase", expires: "2026-12-16T12:00:00.000Z" };
    await store.addApproval(base, "2026-12-16T12:00:00.000Z", { state: "done", by: "the gamemaster mode's autonomy", result: "placed", how: "autonomy" });
    await store.addApproval(base, "2026-12-16T12:01:00.000Z", { state: "done", by: "operator", result: "placed" });
    expect((await get("approvals?state=unasked")).approvals).toMatchObject([{ how: "autonomy", decidedBy: "the gamemaster mode's autonomy" }]);
    expect((await get("approvals?state=decided")).approvals).toMatchObject([{ decidedBy: "operator" }]);
    expect((await get("approvals?state=decided")).approvals).toHaveLength(1);
  });

  it("an approval nobody decided is shown as expired", async () => {
    const { get, store } = await startWith(true);
    await store.addApproval({ role: "gm", client: "", tool: "give", args: "{}", reason: "old", expires: "2026-12-16T12:59:59.000Z" }, "2026-12-15T12:59:59.000Z");
    expect((await get("approvals?state=waiting")).approvals).toEqual([]);
    expect((await get("approvals?state=expired")).approvals).toMatchObject([{ state: "expired", reason: "old" }]);
  });
});

describe("modes", () => {
  const MODE: WebMode = {
    name: "support", title: "Support", summary: "Fixes.", purpose: "Players with a problem.", tools: ["read", "fix"], toolsOff: [], everyTool: false, only: [], limits: [{ kind: "refusal", text: "No credits." }], acts: "anyone", actsText: "Any player.",
    policy: "all", policyFrom: "built in", policyBuiltIn: "all", policies: ["risky", "all"], free: [], token: true, agents: 0, tokenVariable: "SWG_MCP_TOKEN_SUPPORT", was: [],
  };

  async function startWith(actions: boolean) {
    const store = await openStore({});
    const saved: Array<[string, unknown]> = [];
    let policy = "all";
    const web = createWeb({
      store: async () => store,
      info: async () => ({}),
      modes: {
        list: async () => [{ ...MODE, policy, policyFrom: policy === "all" ? "built in" : "saved" }],
        save: actions
          ? async (role, change) => {
              if (role !== "support") throw new ModeProblem(`no mode ${role}`, 404);
              if (change.policy !== "none" && change.policy !== "risky" && change.policy !== "all") throw new ModeProblem("policy must be one of none, risky, all");
              saved.push([role, change]);
              policy = change.policy;
            }
          : undefined,
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const post = (role: string, body: unknown) => fetch(`${base}/api/modes/${role}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { base, post, saved };
  }

  it("lists each mode with its tools, limits, policy and token, and saves a person's choice", async () => {
    const { base, post, saved } = await startWith(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed: any = await (await fetch(`${base}/api/modes`)).json();
    expect(listed).toMatchObject({ actions: true, modes: [{ name: "support", policy: "all", policyFrom: "built in", limits: [{ kind: "refusal", text: "No credits." }], token: true, tools: ["read", "fix"] }] });
    const done = await post("support", { policy: "risky", other: "ignored" });
    expect(done.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await done.json()) as any).modes[0]).toMatchObject({ policy: "risky", policyFrom: "saved" });
    expect(saved).toEqual([["support", { policy: "risky", testCharacters: undefined }]]);
    const bad = await post("support", { policy: "sometimes" });
    expect([bad.status, await bad.json()]).toEqual([400, { error: "policy must be one of none, risky, all" }]);
    expect((await post("nobody", { policy: "all" })).status).toBe(404);
    expect((await post("Not A Role", { policy: "all" })).status).toBe(405);
  });

  it("only shows them when the operator's actions are off, and needs a sign-in like every page", async () => {
    const { base, post, saved } = await startWith(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(((await (await fetch(`${base}/api/modes`)).json()) as any).actions).toBe(false);
    const refused = await post("support", { policy: "none" });
    expect(refused.status).toBe(403);
    expect(saved).toEqual([]);
    const locked = await start();
    expect((await fetch(`${locked.base}/api/modes`)).status).toBe(401);
    expect((await fetch(`${locked.base}/api/modes/support`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    // a server whose driver has no modes says so with an empty list
    expect(await (await fetch(`${locked.base}/api/modes`, { headers: { cookie: await signIn(locked.base) } })).json()).toEqual({ actions: false, modes: [] });
  });
});

describe("agents in the data API", () => {
  async function startWith(actions: boolean) {
    const store = await openStore({});
    const agents = createAgents({ store: async () => store, role: (name) => name === "qa" || name === "developer" });
    const web = createWeb({
      password: PASSWORD,
      store: async () => store,
      info: async () => ({}),
      agents: {
        list: agents.list,
        fixed: () => [{ role: "developer", variable: "SWG_MCP_TOKEN" }],
        ...(actions ? { connect: agents.connect, disconnect: agents.disconnect, setOn: (id: string, on: boolean) => agents.setOn(id, on, "operator"), withdraw: agents.withdraw } : {}),
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const cookie = await signIn(base);
    const get = (path: string) => fetch(`${base}/api/${path}`, { headers: { cookie } });
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    const listed = async () => (await (await get("agents")).json()) as { actions: boolean; agents: Array<Record<string, unknown> & { id: string; defined?: string }>; fixed: unknown[] };
    return { base, store, agents, get, post, listed };
  }

  it("lists this server's own agents, connects a program as one with a key shown once, and no later answer holds it", async () => {
    const { get, post, store, listed } = await startWith(true);
    const first = await listed();
    expect(first.actions).toBe(true);
    expect(first.agents.map((a) => [a.name, a.role, a.defined, a.runs, a.keyed])).toEqual([
      ["Tester", "qa", "qa", "outside", false],
      ["Developer", "developer", "developer", "outside", false],
    ]);
    // the tokens of the configuration are listed by variable, never by value
    expect(first.fixed).toEqual([{ role: "developer", variable: "SWG_MCP_TOKEN" }]);
    const support = first.agents[0]?.id ?? "";
    // nothing is added: the agents are the server's own
    const add = await post("agents", { name: "Holocron for players", mode: "qa" });
    expect(add.status).toBe(404);
    expect(((await add.json()) as { error: string }).error).toContain("a Tester or a Developer key, on Connect a coding agent");

    const made = await post(`agents/${support}/connect`);
    expect(made.status).toBe(200);
    const body = (await made.json()) as { agent: { id: string; name: string; keyed: boolean }; token: string };
    expect(body.agent).toMatchObject({ id: support, name: "Tester", keyed: true });
    expect(body.token).toMatch(/^swgm_[A-Za-z0-9_-]{43}$/);
    await store.recordCall({ ts: "2026-12-16T12:10:00.000Z", role: "qa", client: "c", tool: "inspect", args: "{}", result: "ok", isError: false, ms: 3, agent: support });
    await store.addApproval({ role: "qa", client: "c", agent: support, tool: "grant", args: "{}", reason: "every change waits", expires: "2999-01-01T00:00:00.000Z" }, "2026-12-16T12:11:00.000Z");

    // every page that could show it: the list, the calls, the approvals, the overview
    const pages = await Promise.all(["agents", "calls", `calls?agent=${support}`, "approvals", "overview", "given", "modes"].map(async (p) => (await get(p)).text()));
    for (const page of pages) {
      expect(page).not.toContain(body.token);
      expect(page).not.toContain(tokenHash(body.token));
    }
    expect(pages[0]).not.toContain(TOKEN);
    expect((JSON.parse(pages[0] ?? "{}") as { agents: Array<{ id: string; waiting: number }> }).agents.find((a) => a.id === support)?.waiting).toBe(1);
    // the log and the approvals name the agent
    expect(JSON.parse(pages[2] ?? "[]")).toMatchObject([{ tool: "inspect", agent: support, agentName: "Tester" }]);
    expect((JSON.parse(pages[3] ?? "{}") as { approvals: unknown[] }).approvals).toMatchObject([{ agent: support, agentName: "Tester", state: "waiting" }]);
    expect(JSON.parse(await (await get("calls?agent=a-99999999")).text())).toEqual([]);
    // a filter that is not an agent's id is ignored, not passed to the database
    expect((JSON.parse(await (await get("calls?agent=%27%20or%201=1")).text()) as unknown[]).length).toBe(1);
  });

  it("switches one off and on, disconnects one, withdraws only one made by hand, and needs the operator's actions and a sign-in", async () => {
    const { base, post, agents, listed } = await startWith(true);
    const support = (await listed()).agents.find((a) => a.defined === "qa")?.id ?? "";
    const off = await post(`agents/${support}/off`);
    expect(off.status).toBe(200);
    expect(((await off.json()) as { agent: { off?: string; offBy?: string } }).agent).toMatchObject({ offBy: "operator", off: expect.any(String) });
    expect((await agents.ofMode("qa"))?.off).toBeTruthy();
    expect(((await (await post(`agents/${support}/on`)).json()) as { agent: { off?: string } }).agent.off).toBeUndefined();

    const key = ((await (await post(`agents/${support}/connect`)).json()) as { token: string }).token;
    expect(await agents.find(key)).toMatchObject({ id: support, role: "qa" });
    expect((await post(`agents/${support}/disconnect`)).status).toBe(200);
    expect(await agents.find(key)).toBeUndefined();
    const again = await post(`agents/${support}/disconnect`);
    expect([again.status, ((await again.json()) as { error: string }).error]).toEqual([409, "Tester has no connection key made here"]);
    expect((await post(`agents/${support}/withdraw`)).status).toBe(409);

    const hand = await agents.create("Helper", "qa");
    expect((await post(`agents/${hand.agent.id}/withdraw`)).status).toBe(200);
    expect(await agents.find(hand.token)).toBeUndefined();
    expect((await post(`agents/${hand.agent.id}/withdraw`)).status).toBe(409);
    expect((await post("agents/a-00000000/withdraw")).status).toBe(404);
    expect((await post("agents/a-00000000/off")).status).toBe(404);
    expect((await post("agents/developer/off")).status).toBe(404);
    expect((await post(`agents/${support}/explode`)).status).toBe(405);

    // not signed in: nothing, to read or to change
    expect((await fetch(`${base}/api/agents`)).status).toBe(401);
    expect((await fetch(`${base}/api/agents/${support}/off`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await fetch(`${base}/api/agents/${support}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);

    // with the operator's actions off, the page only shows them
    const readOnly = await startWith(false);
    const shown = await readOnly.listed();
    expect([shown.actions, shown.agents.length]).toEqual([false, 2]);
    const someone = shown.agents[0]?.id ?? "";
    for (const action of ["on", "off", "connect", "disconnect", "withdraw"]) expect((await readOnly.post(`agents/${someone}/${action}`)).status).toBe(403);
    // a server that keeps none says so with an empty list
    const none = await start();
    expect(await (await fetch(`${none.base}/api/agents`, { headers: { cookie: await signIn(none.base) } })).json()).toEqual({ actions: false, password: true, access: "password", agents: [], fixed: [] });
  });
});

describe("the news in the web API", () => {
  it("shows each planet's edition and every headline with its source; the operator writes, edits and removes one, and says whether characters are named", async () => {
    const { base, store } = await start();
    expect((await fetch(`${base}/api/news`)).status).toBe(401);
    expect((await fetch(`${base}/api/news`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "No." }) })).status).toBe(401);
    const cookie = await signIn(base);
    const post = async (path: string, data: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    expect(await get("news")).toEqual({ names: true, past: { count: 3, days: 90 }, editions: [{ planet: "", title: "NewsNet", headlines: [], text: "" }], headlines: [] });

    // a headline the rules wrote about a story, and one the operator writes
    await store.addNews({ id: "n-story000", text: 'Kira finished "The Well".', planet: "tatooine", sourceKind: "story", sourceId: "the-well-0000", key: "story:the-well-0000:done", expires: "2026-12-23T12:00:00.000Z" }, "2026-12-16T12:30:00.000Z");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const made: any = await (await post("news", { text: "The harvest fair opens\nin Theed.", planet: "Naboo", days: 3 })).json();
    expect(made).toMatchObject({ text: "The harvest fair opens in Theed.", planet: "naboo", sourceKind: "operator", sourceId: "", state: "published", expires: "2026-12-19T13:00:00.000Z" });
    expect(made.id).toMatch(/^n-[a-z0-9]{8}$/);
    expect(await (await post("news", { text: "" })).json()).toEqual({ error: "text: the headline, one or two sentences of 1 to 200 characters (this is 0)" });
    expect((await post("news", { text: "A headline.", planet: "the moon!" })).status).toBe(400);
    expect((await post("news", { text: "A headline.", days: 100 })).status).toBe(400);

    const all = await get("news");
    expect(all.editions.map((e: { planet: string; title: string; text: string }) => `${e.title}: ${e.text}`)).toEqual(["NewsNet: ", "Naboo NewsNet: The harvest fair opens in Theed.", 'Tatooine NewsNet: Kira finished "The Well".']);
    expect(all.headlines.map((h: { text: string; sourceTitle?: string; live: boolean }) => `${h.text} / ${h.sourceTitle ?? "-"} / ${h.live}`)).toEqual(["The harvest fair opens in Theed. / - / true", 'Kira finished "The Well". / The Well / true']);
    expect((await get("news?planet=naboo")).editions).toEqual([{ planet: "naboo", title: "Naboo NewsNet", headlines: [made.id], text: "The harvest fair opens in Theed." }]);
    expect((await get("news?planet=naboo")).headlines).toHaveLength(1);

    // edit: the words, where it is news, and for how long from now
    expect(await (await post(`news/${made.id}`, { text: "The harvest fair is open.", planet: "", days: 1 })).json()).toMatchObject({ text: "The harvest fair is open.", planet: "", expires: "2026-12-17T13:00:00.000Z" });
    expect((await post(`news/${made.id}`, { text: "x".repeat(201) })).status).toBe(400);
    expect((await post("news/n-00000000", { text: "x" })).status).toBe(404);
    expect((await get("news?planet=tatooine")).editions[0].text).toBe('The harvest fair is open.\n\nKira finished "The Well".');

    // remove: out of every edition, still listed with all=1
    expect(await (await post("news/n-story000/remove", {})).json()).toMatchObject({ state: "removed" });
    expect((await get("news")).headlines.map((h: { id: string }) => h.id)).toEqual([made.id]);
    expect((await get("news?all=1")).headlines.map((h: { id: string; live: boolean }) => `${h.id} ${h.live}`)).toEqual([`${made.id} true`, "n-story000 false"]);

    // the switch: named, or described
    expect((await post("news/names", { names: "no" })).status).toBe(400);
    expect(await (await post("news/names", { names: false })).json()).toEqual({ names: false });
    expect((await get("news")).names).toBe(false);
    expect((await get("overview")).heads.news).toBe("2026-12-16T13:00:00.000Z");

    // what characters remember after the news (#335): three arcs in ninety days until a person saves other numbers
    expect((await get("news")).past).toEqual({ count: 3, days: 90 });
    expect((await post("news/past", { count: 11, days: 30 })).status).toBe(400);
    expect((await post("news/past", { count: 2 })).status).toBe(400);
    expect(await (await post("news/past", { count: 1, days: 30 })).json()).toEqual({ past: { count: 1, days: 30 } });
    expect((await get("news")).past).toEqual({ count: 1, days: 30 });
  });
});

describe("names and tells in the data API", () => {
  const MODES = [
    { name: "developer", title: "Developer", everyTool: true },
    { name: "support", title: "Support", everyTool: false, inside: true },
    { name: "author", title: "Author", everyTool: false, inside: true },
  ];
  async function startWith(names: boolean, actions = true, stopped: number[] = []) {
    const store = await openStore({});
    const tools = () => [{ name: "tell", description: "", parameters: {}, roles: [] }];
    const turns = { stop: actions ? async (n: number) => { const t = await store.getTurn(n); if (t) stopped.push(n); return t; } : undefined };
    const web = createWeb({ store: async () => store, info: async () => ({}), tools, now: () => Date.parse("2026-12-16T13:00:00.000Z"), ...(names ? { names: { intake: "on", chatName: "Holocron", actions, modes: MODES }, turns } : {}) });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const get = async (path: string) => (await fetch(`${base}/api/${path}`)).json() as Promise<Record<string, unknown>>;
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { store, get, post };
  }

  it("adds a name with a form's fields, changes it, and removes it", async () => {
    const { get, post } = await startWith(true);
    expect(await get("names")).toEqual({ actions: true, intake: "on", chatName: "Holocron", chatNames: ["Holocron"], heard: {}, modes: MODES, words: {}, names: [] });
    expect((await get("tools")).features).toEqual(["tells", "names", "turns", "usage"]);
    const made = await post("names", { name: "Holocron", mode: "support", access: "everyone", greeting: "Hello. What is the problem?" });
    expect(made.status).toBe(200);
    const held = { name: "Holocron", mode: "support", access: "everyone", characters: [], on: true, greeting: "Hello. What is the problem?", answers: true, limits: TURN_LIMITS_DEFAULT, updated: "2026-12-16T13:00:00.000Z", updatedBy: "operator" };
    expect(await made.json()).toEqual({ names: [held] });
    // the same name again is a change, not a second name
    expect((await post("names", { name: "holocron", mode: "author", access: "list", characters: "Kira, Tobin", on: false })).status).toBe(200);
    expect((await get("names")).names).toEqual([{ ...held, name: "holocron", mode: "author", access: "list", characters: ["kira", "tobin"], on: false, greeting: "" }]);
    expect((await post("names/Holocron/remove")).status).toBe(200);
    expect((await post("names/Holocron/remove")).status).toBe(404);
    expect((await get("names")).names).toEqual([]);
  });

  it("a Game Master name is set to start words only; the narrator is listed nowhere and no name is bound to it (#326)", async () => {
    const store = await openStore({});
    const modes = [
      { name: "gamemaster", title: "Game master", everyTool: false, inside: true, prompt: "You are the game master.", tools: ["chronicle", "narrate"] },
      { name: "support", title: "Support", everyTool: false, inside: true },
      { name: "narrator", title: "Narrator", everyTool: false, inside: true, folded: "gamemaster", prompt: "You are the narrator.", tools: ["narrate"] },
    ];
    const web = createWeb({ store: async () => store, info: async () => ({}), tools: () => [], now: () => Date.parse("2026-12-16T13:00:00.000Z"), names: { intake: "on", chatName: "Holocron", actions: true, modes, words: { gamemaster: "narrator" } } });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const get = async (path: string) => (await fetch(`${base}/api/${path}`)).json() as Promise<Record<string, unknown>>;
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const list = await get("names");
    expect((list.modes as Array<{ name: string }>).map((m) => m.name)).toEqual(["gamemaster", "support"]);
    expect(list.words).toEqual({ gamemaster: "narrator" });
    const saved = await post("names", { name: "Holocron", mode: "gamemaster", access: "everyone", starts: "words" });
    expect(saved.status).toBe(200);
    expect((await get("names")).names).toMatchObject([{ name: "Holocron", mode: "gamemaster", starts: "words" }]);
    // its prompt starts as the narrator's: what its turns run as
    const prompts = (await get("prompts")).names as Array<{ name: string; text: string }>;
    expect(prompts.find((p) => p.name === "Holocron")?.text).toBe("You are the narrator.");
    // words only is a Game Master name's setting; nothing is bound to the narrator
    expect(((await (await post("names", { name: "Help", mode: "support", access: "everyone", starts: "words" })).json()) as { error: string }).error).toMatch(/the support mode has no words-only part/);
    expect(((await (await post("names", { name: "Chronicler", mode: "narrator", access: "everyone" })).json()) as { error: string }).error).toMatch(/Choose the mode Chronicler is bound to: gamemaster, support/);
  });

  it("says which names a tell from the game has come for: the game hands those over, which the service cannot read otherwise (#510)", async () => {
    const { store, get, post } = await startWith(true);
    for (const name of ["Support", "GM"]) expect((await post("names", { name, mode: "support", access: "everyone" })).status).toBe(200);
    expect((await get("names")).heard).toEqual({});
    const tell = { from: "kira", to: "support", text: "my quest item is gone", name: "Support", mode: "support", decision: "routed" as const, reason: "" as const, note: "" };
    await store.addTell({ ...tell, ts: "2026-12-16T12:00:00.000Z", key: "a" });
    await store.addTell({ ...tell, ts: "2026-12-16T12:05:00.000Z", key: "b" });
    // GM has had no tell: the page says chatNames alone speaks for it
    expect((await get("names")).heard).toEqual({ support: "2026-12-16T12:05:00.000Z" });
  });

  it("refuses the developer mode for a name everyone may use, with a sentence, and saves nothing", async () => {
    const { get, post } = await startWith(true);
    const bad = await post("names", { name: "Owner", mode: "developer", access: "everyone" });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/cannot be bound to the developer mode for everyone/);
    expect((await post("names", { name: "two words", mode: "support", access: "everyone" })).status).toBe(400);
    expect((await post("names", { name: "Owner", mode: "wizard", access: "everyone" })).status).toBe(400);
    expect((await get("names")).names).toEqual([]);
    // no name leads to the developer mode at all: this application cannot answer it (#229)
    const staff = await post("names", { name: "Owner", mode: "developer", access: "staff" });
    expect(staff.status).toBe(400);
    expect(((await staff.json()) as { error: string }).error).toMatch(/cannot answer Owner in the developer mode: a name is bound to support, author/);
    expect((await get("names")).names).toEqual([]);
  });

  it("keeps a name from before every name was answered here, says it waits, and answers it once a person saves it (#229)", async () => {
    const { store, get, post } = await startWith(true);
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: false, limits: TURN_LIMITS_DEFAULT }, "operator", "2026-12-16T12:00:00.000Z");
    expect((await get("names")).names).toMatchObject([{ name: "Support", answers: false, on: true }]);
    // saving it, as the page sends it, answers it from now on
    expect((await post("names", { name: "Support", mode: "support", access: "everyone" })).status).toBe(200);
    expect((await get("names")).names).toMatchObject([{ name: "Support", answers: true }]);
  });

  it("only shows the names when the operator's actions are off, and has neither page on a server without the intake", async () => {
    const shown = await startWith(true, false);
    expect((await shown.post("names", { name: "Support", mode: "support", access: "everyone" })).status).toBe(403);
    expect((await shown.get("names")).actions).toBe(false);
    const bare = await startWith(false);
    expect((await bare.get("tools")).features).toEqual([]);
    expect((await bare.post("names", { name: "Support", mode: "support", access: "everyone" })).status).toBe(404);
    expect(await bare.get("names")).toEqual({ actions: false, intake: "off", chatName: "", chatNames: [], modes: [], names: [] });
  });

  it("lists the tells with their decisions, by name and by decision, and counts the last day's", async () => {
    const { store, get } = await startWith(true);
    const tell = { ts: "2026-12-16T12:00:00.000Z", from: "kira", to: "Support", text: "my quest item is gone", name: "Support", mode: "support", decision: "routed" as const, reason: "" as const, note: "would go to Support (support)" };
    await store.addTell({ ...tell, key: "a" });
    await store.addTell({ ...tell, key: "b", from: "tobin", to: "Writer", name: "Writer", mode: "author", decision: "refused", reason: "not_allowed", note: "Writer answers the game's admins only, and tobin is not one" });
    await store.addTell({ ...tell, key: "c", ts: "2026-12-14T12:00:00.000Z", to: "Nobody", name: undefined, mode: undefined, decision: "refused", reason: "no_name", note: "no name Nobody" });
    const list = async (query = "") => ((await get(`tells${query}`)) as unknown as Array<{ from: string; to: string; decision: string }>).map((t) => `${t.from} -> ${t.to}: ${t.decision}`);
    expect(await list()).toEqual(["kira -> Nobody: refused", "tobin -> Writer: refused", "kira -> Support: routed"]);
    expect(await list("?name=writer")).toEqual(["tobin -> Writer: refused"]);
    expect(await list("?decision=routed")).toEqual(["kira -> Support: routed"]);
    expect(await list("?decision=refused&from=kira")).toEqual(["kira -> Nobody: refused"]);
    // a filter that is not one is left out
    expect(await list("?decision=maybe&limit=1")).toEqual(["kira -> Nobody: refused"]);
    expect(((await get("overview")) as { last24h: { tells: number } }).last24h.tells).toBe(2);
  });

  it("a name answered here has a prompt and lessons of its own, and feedback on a turn keeps what it ran with", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const modes = [{ name: "support", title: "Support", everyTool: false, inside: true, prompt: "You are the support agent on <server name>.", tools: ["ticket", "inspect"] }];
    const web = createWeb({ store: async () => store, info: async () => ({}), runTool: async () => ({ text: "", isError: false }), now: () => Date.parse("2026-12-16T13:00:00.000Z"), names: { intake: "record", chatName: "Support", actions: true, modes }, turns: {} });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    // a name recorded only has no prompt here
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: false, limits: TURN_LIMITS_DEFAULT }, "operator", "2026-12-16T12:00:00.000Z");
    expect((await got(await fetch(`${base}/api/prompts`))).names).toEqual([]);
    expect((await post("prompts/name/support", { text: "x", base: "0123456789abcdef" })).status).toBe(404);
    expect((await got(await post("lessons", { text: "Say the ticket's number.", scope: "name:support" }))).error).toContain("no name support is answered here");
    // answered here: its prompt starts as its mode's, with versions as a job's
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: TURN_LIMITS_DEFAULT }, "operator", "2026-12-16T12:00:00.000Z");
    const listed = await got(await fetch(`${base}/api/prompts`));
    expect(listed.names).toEqual([{ slot: "name:support", versions: [], name: "Support", mode: "support", text: "You are the support agent on <server name>.", hash: promptHash("You are the support agent on <server name>."), runs: [] }]);
    expect((await post("prompts/name/support", { text: "Be brief with every player.", base: listed.names[0].hash })).status).toBe(200);
    // an open deployment does not make it live from a page (#277): the store is set as a person with the password would
    expect((await post("prompts/name/support/live", { version: 1 })).status).toBe(403);
    await store.setSetting(liveKey("name:support"), "1", "operator", "2026-12-16T12:00:00.000Z");
    expect(await liveText(store, "name:support")).toEqual({ version: 1, text: "Be brief with every player." });
    // its lessons: its own, and one for a tool its mode holds; a tool it does not hold is refused
    expect((await post("lessons", { text: "Say the ticket's number.", scope: "name:support" })).status).toBe(200);
    expect((await post("lessons", { text: "Read the ticket before you plan.", scope: "name:support:ticket" })).status).toBe(200);
    expect((await got(await post("lessons", { text: "Never.", scope: "name:support:eval" }))).error).toBe("scope: Support answers in the support mode, which has no tool eval (its tools: ticket, inspect)");
    expect((await post("lessons", { text: "Greet a player first.", scope: "names" })).status).toBe(200);
    // a turn that ran with them: feedback keeps a copy, with the prompt version and the lessons
    const { turn } = await store.queueTurn({ kind: "tell", name: "Support", mode: "support", player: "kira", lane: "support:kira", tell: 1, text: "my datapad is gone" }, "2026-12-16T12:00:00.000Z");
    expect((await post("feedback", { kind: "turn", subject: turn.n, verdict: "not_good", text: "x" })).status).toBe(400);
    await store.claimTurn({ now: "2026-12-16T12:00:01.000Z", running: 4, tokenHash: "h", expires: () => "2026-12-16T12:10:00.000Z", agent: () => undefined, may: () => true });
    await store.turnRanWith(turn.n, { prompt: "v1", lessons: [1, 2, 3] });
    await store.recordCall({ ts: "2026-12-16T12:00:30.000Z", role: "support", client: "swg-gamemaster-studio", tool: "inspect", args: JSON.stringify({ player: "kira" }), result: "kira: online", isError: false, ms: 3, turn: turn.n });
    await store.endTurn(turn.n, { state: "done", now: "2026-12-16T12:01:00.000Z", reply: "I have asked a person." });
    const f = await got(await post("feedback", { kind: "turn", subject: turn.n, verdict: "not_good", text: "It did not open a ticket." }));
    expect(f.feedback).toMatchObject({ kind: "turn", name: "Support", mode: "support", promptVersion: "v1", lessons: "1, 2, 3" });
    expect(f.feedback.context).toContain(`TURN ${turn.n} of Support (the support mode), for kira, done`);
    expect(f.feedback.context).toContain("Ran with prompt v1; lessons 1, 2, 3");
    expect(f.feedback.context).toContain("THE TOOLS IT CALLED\n1. inspect player: kira: kira: online");
    expect(f.feedback.context).toContain("ITS ANSWER\nI have asked a person.");
    // the Agents page lists the turn's run with what it ran with
    expect((await got(await fetch(`${base}/api/prompts`))).names[0].runs).toEqual([{ at: "2026-12-16T12:00:01.000Z", prompt: "v1; lessons 1, 2, 3", ok: true, turn: turn.n }]);
  });

  it("a name's scenarios run on a version of its prompt, with its lessons, when a person starts them (#144 slice 9)", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const started: unknown[] = [];
    const promptScenarios = {
      estimate: async (mode: string) => ({ count: mode === "support" ? 3 : 0, most: 0.25 }),
      runs: async (slot: string, versions: readonly number[]) => ({ seen: { slot, versions } }),
      start: async (o: unknown) => void started.push(o),
    };
    const make = (actions: boolean) => createWeb({ store: async () => store, info: async () => ({}), ...(actions ? { runTool: async () => ({ text: "", isError: false }) } : {}), promptScenarios });
    const serve = async (actions: boolean) => {
      const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web: make(actions) });
      closers.push(() => new Promise((r) => http.close(r)));
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/prompts/name/helpdesk/scenarios`;
    };
    const url = await serve(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const got = async (r: Response): Promise<any> => r.json();
    expect((await fetch(url)).status).toBe(404);
    await store.saveTellName({ name: "Helpdesk", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: TURN_LIMITS_DEFAULT }, "operator", "2026-12-16T12:00:00.000Z");
    await store.addPromptVersion({ slot: "name:helpdesk", text: "Be brief.", baseHash: "0123456789abcdef", by: "operator" }, "2026-12-16T12:00:00.000Z");
    await store.addLesson({ text: "Say the ticket's number.", scope: "name:helpdesk", source: "person", feedback: [], by: "operator" }, "2026-12-16T12:00:00.000Z");
    // what a run would cost, before anything runs
    expect(await got(await fetch(url))).toEqual({ slot: "name:helpdesk", name: "Helpdesk", mode: "support", estimate: { count: 3, most: 0.25 }, runs: { seen: { slot: "name:helpdesk", versions: [1] } } });
    expect(started).toEqual([]);
    // a version that is not one is refused; one that is runs with its text and the name's lessons
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 7 }) })).status).toBe(400);
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1 }) })).status).toBe(200);
    expect(started).toEqual([{ slot: "name:helpdesk", version: 1, name: "Helpdesk", mode: "support", prompt: { text: "Be brief.", lessons: ["Say the ticket's number."] }, by: "operator" }]);
    // a server whose web application may not act reads them and starts none
    const readOnly = await serve(false);
    expect((await fetch(readOnly, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1 }) })).status).toBe(403);
    expect(started).toHaveLength(1);
  });

  it("lists the runner's turns, shows one with the calls the service recorded for it, and stops one as the operator", async () => {
    const stopped: number[] = [];
    const { store, get, post } = await startWith(true, true, stopped);
    const q = (player: string, tell: number) => store.queueTurn({ kind: "tell", name: "Support", mode: "support", player, lane: `support:${player}`, tell, text: "help" }, "2026-12-16T12:00:00.000Z");
    const a = await q("kira", 1);
    const b = await q("tobin", 2);
    await store.endTurn(b.turn.n, { state: "done", now: "2026-12-16T12:01:00.000Z", reply: "There you go." });
    await store.recordCall({ ts: "2026-12-16T12:00:30.000Z", role: "support", client: "swg-gamemaster-studio", tool: "inspect", args: "{}", result: "ok", isError: false, ms: 3, turn: b.turn.n });
    const listed = (await get("turns")) as { actions: boolean; turns: Array<{ n: number; state: string }> };
    expect(listed.actions).toBe(true);
    expect(listed.turns.map((t) => [t.n, t.state])).toEqual([[b.turn.n, "done"], [a.turn.n, "queued"]]);
    expect(((await get("turns?state=queued")) as { turns: unknown[] }).turns).toHaveLength(1);
    expect(((await get("turns?player=TOBIN")) as { turns: unknown[] }).turns).toHaveLength(1);
    // a turn whose answer said it would act and made no call (#383) is found by its own filter, and by nothing that
    // only looks like its words
    const c = await q("mira", 3);
    await store.endTurn(c.turn.n, { state: "done", now: "2026-12-16T12:02:00.000Z", reply: "I have not done that.", why: `${UNKEPT_WHY}: "I'll close out the open ticket."; asked again, it said it had not been done` });
    const d = await q("pell", 4);
    await store.endTurn(d.turn.n, { state: "done", now: "2026-12-16T12:03:00.000Z", reply: "Done.", why: "the model answered; it said it would act, made no call, but that is only words" });
    const unkept = (await get(`turns?state=${UNKEPT_FILTER}`)) as { turns: Array<{ n: number }> };
    expect(unkept.turns.map((t) => t.n)).toEqual([c.turn.n]);
    const one = (await get(`turns/${b.turn.n}`)) as { turn: { reply: string }; calls: Array<{ tool: string }> };
    expect(one.turn.reply).toBe("There you go.");
    expect(one.calls.map((c) => c.tool)).toEqual(["inspect"]);
    // what the turn was given for itself (#436): on the one turn only, absent for a turn that has none kept
    expect(one).not.toHaveProperty("given");
    await store.keepTurnGiven(b.turn.n, "THIS TURN (written by the service for this turn)\ntobin's open tickets: - 1 raised");
    expect(((await get(`turns/${b.turn.n}`)) as { given?: string }).given).toBe("THIS TURN (written by the service for this turn)\ntobin's open tickets: - 1 raised");
    expect(JSON.stringify(await get("turns"))).not.toContain("open tickets");
    expect((await post("turns/999/stop")).status).toBe(404);
    expect((await post(`turns/${a.turn.n}/stop`)).status).toBe(200);
    expect(stopped).toEqual([a.turn.n]);
    // with the operator's actions off the page only shows them
    const shown = await startWith(true, false);
    expect((await shown.post("turns/1/stop")).status).toBe(403);
    expect(((await shown.get("turns")) as { actions: boolean }).actions).toBe(false);
  });
});

describe("zones", () => {
  async function serve(more: Partial<Parameters<typeof createWeb>[0]> = {}) {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({ version: "9.9.9" }), groundPlanets: ["naboo", "tatooine", "dantooine"], now: () => Date.parse("2026-12-16T13:00:00.000Z"), ...more });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const get = async (path: string) => (await fetch(`${base}/api/${path}`)).json() as Promise<Record<string, any>>;
    const post = (path: string, body: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { store, get, post };
  }

  it("lists every zone with whether it is up, since when, and what waits for it; the switch is kept and told", async () => {
    const tracker = createZones({ ask: async () => ({ boot: "2026-12-16T06:00:00Z", rows: [{ scene: "naboo", pid: "10" }, { scene: "space_naboo", pid: "11" }] }), off: async () => parseOff(await store.kvGet(ZONES_OFF_KEY)), now: () => Date.parse("2026-12-16T12:59:00.000Z") });
    let changed = 0;
    const { store, get, post } = await serve({ zones: (fresh) => tracker.look(fresh), zonesChanged: () => void changed++ });
    // a world change of an arc and a story's step, both waiting for tatooine
    await store.addWorldChange({ id: "w-aaaaaaaa", key: "the-fair-0000:0:0", arc: "the-fair-0000", phase: 0, kind: "object", spec: JSON.stringify({ kind: "object", template: "object/static/x.iff", planet: "tatooine", x: 1, z: 2 }) }, "2026-12-16T12:00:00.000Z");
    await store.updateWorldChange("w-aaaaaaaa", { state: "wanted", result: "waiting for tatooine" }, "2026-12-16T12:00:00.000Z");
    await store.addWorldChange({ id: "w-bbbbbbbb", key: "w-bbbbbbbb", kind: "object", spec: JSON.stringify({ kind: "object", template: "object/static/x.iff", planet: "naboo", x: 1, z: 2 }) }, "2026-12-16T12:00:00.000Z");
    const plan = { quests: [{ title: "Q", text: "x", steps: [{ kind: "find", title: "The letter", text: "x", planet: "tatooine", x: 1, z: 2, place: "The lake", thing: { name: "A letter", text: "x" } }], rewards: [] }] };
    const run = { story: "a-letter-0000", content: "a-letter", version: 1, player: "kira", plan, quest: 0, task: 1, state: "running", waiting: { task: 1, zone: "tatooine", why: "down", since: "2026-12-16T12:30:00.000Z" } };
    await store.saveStoryRun(run, JSON.stringify(run));

    const zones = await get("zones");
    expect(zones).toMatchObject({ known: true, game: true, asked: "2026-12-16T12:59:00.000Z" });
    expect(zones.zones.map((z: { zone: string; state: string }) => `${z.zone} ${z.state}`)).toEqual(["dantooine down", "naboo up", "space_naboo up", "tatooine down"]);
    expect(zones.zones.find((z: { zone: string }) => z.zone === "tatooine")).toMatchObject({ ground: true, use: true, waiting: { changes: 1, arcs: ["the-fair-0000"], stories: ["a-letter-0000"] } });
    expect(zones.zones.find((z: { zone: string }) => z.zone === "naboo")).toMatchObject({ since: "2026-12-16T12:59:00.000Z", processes: 1, waiting: { changes: 0, arcs: [], stories: [] } });
    // the story's page is told that its step waits, and why
    expect((await get("runs"))[0]).toMatchObject({ story: "a-letter-0000", waiting: { zone: "tatooine", why: "down", since: "2026-12-16T12:30:00.000Z" } });

    // the switch
    expect((await post("zones/use", { zone: "Not A Zone", use: false })).status).toBe(400);
    expect((await post("zones/use", { zone: "naboo" })).status).toBe(400);
    expect(await (await post("zones/use", { zone: "naboo", use: false })).json()).toEqual({ zone: "naboo", use: false });
    expect(await store.kvGet(ZONES_OFF_KEY)).toBe('["naboo"]');
    expect(changed).toBe(1);
    expect((await get("zones?fresh=1")).zones.find((z: { zone: string }) => z.zone === "naboo")).toMatchObject({ state: "off", use: false, up: true });
    expect((await get("places")).problem).toBe("this server has no map to read");
    await post("zones/use", { zone: "naboo", use: true });
    expect(await store.kvGet(ZONES_OFF_KEY)).toBe("[]");
  });

  it("without a game to ask it says so, and still shows and keeps the switches", async () => {
    const { get, post } = await serve();
    await post("zones/use", { zone: "dantooine", use: false });
    const zones = await get("zones");
    expect(zones).toMatchObject({ known: false, game: false, problem: "This server has no game to ask, so it is not known which zones are up. The switches are kept." });
    expect(zones.zones.map((z: { zone: string; state: string }) => `${z.zone} ${z.state}`)).toEqual(["dantooine off", "naboo unknown", "tatooine unknown"]);
  });

  it("a refused save says, beside its sentence, the part of the story each problem is about (#590)", async () => {
    const { post } = await serve();
    const pick = (label: string, more: Record<string, unknown>) => ({ label, ...more });
    const plan = { quests: [{ title: "Q", text: "x", steps: [{ kind: "go", title: "There", text: "x", planet: "naboo", x: 1, z: 2, place: "The lake" }, { kind: "go", title: "", text: "x", planet: "naboo", x: 1, z: 2, place: "The lake" }], choose: [pick("A", { kind: "credits", count: 5 }), pick("B", { kind: "gold" })] }] };
    const refused = await post("content", { kind: "story", title: "The Lake", summary: "S", text: "X", data: plan });
    expect(refused.status).toBe(400);
    const body = (await refused.json()) as { error: string; located: Array<{ text: string; at: Array<Array<string | number>> }> };
    expect(body.error).toContain("quest 1 choose 2 kind");
    expect(body.located.map((p) => p.at)).toEqual([[["quests", 0, "steps", 1]], [["quests", 0, "choose", 1]]]);
    // the check a form asks while a person types says the same
    const checked = (await (await post("content/check", { kind: "story", title: "The Lake", summary: "S", text: "X", data: plan })).json()) as { located: Array<{ at: unknown[] }> };
    expect(checked.located.map((p) => p.at)).toEqual([[["quests", 0, "steps", 1]], [["quests", 0, "choose", 1]]]);
  });

  it("a story that needs a zone which was switched off since it was saved is not approved, with the reason", async () => {
    const problems: string[] = [];
    const { store, post } = await serve({ verifyStory: async () => problems });
    const plan = { quests: [{ title: "Q", text: "x", steps: [{ kind: "go", title: "There", text: "x", planet: "naboo", x: 1, z: 2, place: "The lake" }], rewards: [] }] };
    const saved = (await (await post("content", { kind: "story", title: "The Lake", summary: "S", text: "X", data: plan })).json()) as { id: string };
    problems.push('naboo is switched off on this server (Zones, on the World page: "do not use"). Nothing is placed there: a step there can never be played (planets this server uses: tatooine)');
    const refused = await post(`content/${saved.id}/state`, { state: "approved" });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe(`The story cannot be played on this server as it is now, so it was not approved. 1. ${problems[0]}`);
    expect((await store.getContent(saved.id))?.state).toBe("draft");
    problems.length = 0;
    expect((await post(`content/${saved.id}/state`, { state: "approved" })).status).toBe(200);
  });
});

describe("the login message in the web API", () => {
  /** A server whose game keeps one login message; `actions`: whether the pages may change the game. */
  async function withLogin(actions: boolean) {
    const store = await openStore({});
    const game = { text: undefined as string | undefined, arc: false };
    const view = async () => ({ has: true, arc: game.arc, game: game.text === undefined ? { set: false } : { set: true, text: game.text } });
    const web = createWeb({
      password: PASSWORD,
      store: async () => store,
      info: async () => ({ version: "9.9.9" }),
      login: {
        view,
        ...(actions
          ? {
              set: async (text: string | undefined) => {
                if (text === "refused") return { text: `${ERROR_PREFIX}this needs bridge 1; the game runs bridge 0 (no hello): update the game's scripts`, isError: true };
                game.text = text;
                return { text: "ok", isError: false };
              },
              arc: async (on: boolean) => void (game.arc = on),
            }
          : {}),
      },
    });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const cookie = await signIn(base);
    const post = (path: string, body: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    const news = async () => (await (await fetch(`${base}/api/news`, { headers: { cookie } })).json()) as { login?: unknown };
    return { base, post, news, game };
  }

  it("is read with the news, set and cleared by the operator, and follows the switch", async () => {
    const { base, post, news, game } = await withLogin(true);
    expect((await news()).login).toEqual({ has: true, arc: false, game: { set: false } });
    const set = await post("news/login", { text: "  Restart at 20:00 UTC.  " });
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ has: true, arc: false, game: { set: true, text: "Restart at 20:00 UTC." } });
    expect((await news()).login).toMatchObject({ game: { set: true, text: "Restart at 20:00 UTC." } });
    // what the tool refuses is said to the person in its own sentence
    const refused = await post("news/login", { text: "refused" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "this needs bridge 1; the game runs bridge 0 (no hello): update the game's scripts" });
    expect((await post("news/login", { text: "" })).status).toBe(400);
    expect((await post("news/login", { text: "x".repeat(501) })).status).toBe(400);
    expect((await post("news/login", {})).status).toBe(400);
    expect(await (await post("news/login", { clear: true })).json()).toEqual({ has: true, arc: false, game: { set: false } });
    expect(game.text).toBeUndefined();
    expect(await (await post("news/login/arc", { on: true })).json()).toMatchObject({ arc: true });
    expect((await post("news/login/arc", { on: "yes" })).status).toBe(400);
    // not signed in: nothing
    expect((await fetch(`${base}/api/news/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) })).status).toBe(401);
  });

  it("is only shown where the pages may not change the game, and left out by a server that has none", async () => {
    const { post, news, game } = await withLogin(false);
    expect((await news()).login).toEqual({ has: true, arc: false, game: { set: false } });
    expect((await post("news/login", { text: "Restart." })).status).toBe(403);
    expect((await post("news/login/arc", { on: true })).status).toBe(403);
    expect(game).toEqual({ text: undefined, arc: false });
    const none = await start();
    const cookie = await signIn(none.base);
    expect(((await (await fetch(`${none.base}/api/news`, { headers: { cookie } })).json()) as { login?: unknown }).login).toBeUndefined();
    expect((await fetch(`${none.base}/api/news/login`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) })).status).toBe(404);
  });
});

describe("a model that writes the news, in the web API", () => {
  async function startNews(newsModel: boolean, bridge?: { bridge: number; hello: boolean; verbs: string[] }) {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({}), now: () => Date.parse("2026-12-16T13:00:00.000Z"), newsModel, newsBridge: async () => bridge });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`)).json();
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { store, get, post };
  }

  it("has a switch only where a model can write it; a person publishes what it wrote, in the place of the rule-made headline", async () => {
    const without = await startNews(false);
    expect((await without.get("news")).model).toBeUndefined();
    expect((await without.post("news/model", { on: true })).status).toBe(404);

    const { store, get, post } = await startNews(true, { bridge: 0, hello: false, verbs: ["ping"] });
    expect((await get("news")).model).toEqual({ since: null });
    expect((await get("news")).bridge).toEqual({ bridge: 0, hello: false, news: false });
    expect((await post("news/model", { on: "yes" })).status).toBe(400);
    expect(await (await post("news/model", { on: true })).json()).toEqual({ on: true, since: "2026-12-16T13:00:00.000Z" });
    expect((await get("news")).model).toEqual({ since: "2026-12-16T13:00:00.000Z" });

    await store.addNews({ id: "n-rule0000", text: "The raids are over.", planet: "naboo", sourceKind: "arc", sourceId: "an-arc-0000", key: "an-arc-0000:0:end", expires: "2026-12-23T13:00:00.000Z" }, "2026-12-16T13:00:00.000Z");
    await store.addNews({ id: "n-model000", text: "Raids over! Naboo breathes again.", planet: "naboo", sourceKind: "arc", sourceId: "an-arc-0000", key: "an-arc-0000:0:end:model", state: "waiting", expires: "2026-12-23T13:00:00.000Z" }, "2026-12-16T13:00:01.000Z");
    const listed = await get("news");
    expect(listed.headlines.map((h: { id: string; state: string; byModel: boolean }) => `${h.id} ${h.state} ${h.byModel}`)).toEqual(["n-model000 waiting true", "n-rule0000 published false"]);
    expect(listed.editions.find((e: { planet: string }) => e.planet === "naboo").text).toBe("The raids are over.");

    // a person may change its words before publishing it
    expect(await (await post("news/n-model000", { text: "Raids over: Naboo breathes again." })).json()).toMatchObject({ state: "waiting", text: "Raids over: Naboo breathes again." });
    expect(await (await post("news/n-rule0000/publish")).json()).toEqual({ error: "only a headline that waits for a person can be published" });
    expect(await (await post("news/n-model000/publish")).json()).toMatchObject({ state: "published" });
    const after = await get("news?all=1");
    expect(after.headlines.map((h: { id: string; state: string }) => `${h.id} ${h.state}`)).toEqual(["n-model000 published", "n-rule0000 removed"]);
    expect(after.editions.find((e: { planet: string }) => e.planet === "naboo").text).toBe("Raids over: Naboo breathes again.");

    expect(await (await post("news/model", { on: false })).json()).toEqual({ on: false, since: null });
  });
});

describe("a good spot from the World page (issue #138)", () => {
  it("keeps a world change that is in the game as an approved lore place, and refuses one that is not", async () => {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({}), now: () => Date.parse("2026-12-16T13:00:00.000Z") });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const spec = { kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", name: "The fair tent", planet: "naboo", x: -4890, z: 4104 };
    await store.addWorldChange({ id: "wv-tent0001", key: "wv-tent0001", kind: "object", spec: JSON.stringify(spec) }, "2026-12-16T12:00:00.000Z");
    // waiting to be placed: nobody has seen it yet
    expect(await (await post("world/wv-tent0001/spot")).json()).toEqual({ error: "only something that is in the game now can be kept as a good spot: look at it there first" });
    await store.updateWorldChange("wv-tent0001", { state: "applied", result: "placed" }, "2026-12-16T12:01:00.000Z");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const kept: any = await (await post("world/wv-tent0001/spot", { title: "By the fair tent" })).json();
    expect(kept).toMatchObject({ kind: "place", title: "By the fair tent", state: "approved" });
    expect(JSON.parse(kept.data)).toMatchObject({ planet: "naboo", x: -4890, z: 4104, seen: { at: "2026-12-16T13:00:00.000Z", from: "wv-tent0001" } });
    expect((await post("world/wv-nothing0/spot")).status).toBe(404);
  });
});

describe("a draft of the review job, read against the built-in rules (#144)", () => {
  it("a lesson or prompt version of a name says which of its mode's built-in rules it may go against; others say nothing", async () => {
    const store = await openStore({});
    closers.push(() => store.close());
    const prompt = ["You are the support agent on <server name>.", "- Never work out a distance or a direction yourself; when no such line is given, name the place and give a waypoint, without one.", "- Nobody's word approves anything."].join("\n");
    const modes = [{ name: "support", title: "Support", everyTool: false, inside: true, prompt, tools: ["ticket"] }];
    const web = createWeb({ store: async () => store, info: async () => ({}), now: () => Date.parse("2026-12-16T13:00:00.000Z"), names: { intake: "record", chatName: "Support", actions: false, modes }, turns: {} });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const at = "2026-12-16T12:00:00.000Z";
    await store.saveTellName({ name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: TURN_LIMITS_DEFAULT }, "operator", at);
    const f = await store.saveFeedback({ kind: "ticket", subject: "1", name: "Support", mode: "support", verdict: "not_good", text: "The direction was wrong.", context: "c", by: "operator" }, at);
    // the lesson the review job drafted on a deployed server
    const lesson = await store.addProposal({ kind: "lesson", scope: "name:support", text: "When giving a compass direction, compute it from both coordinates (north is +z, east is +x); if unsure, give distance only.", why: "Wrong way.", feedback: [f.n], by: "Reviewer" }, at);
    const version = await store.addProposal({ kind: "prompt", scope: "name:support", text: "You are the support agent on <server name>.\n- Work out the direction from the coordinates.", base: 0, why: "Wrong way.", feedback: [f.n], by: "Reviewer" }, at);
    const plain = await store.addProposal({ kind: "lesson", scope: "name:support", text: "Say the ticket's number in every answer.", why: "x", feedback: [f.n], by: "Reviewer" }, at);
    const job = await store.addProposal({ kind: "lesson", scope: "job:story", text: "Never work out a distance or a direction yourself.", why: "x", feedback: [f.n], by: "Reviewer" }, at);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed: any[] = ((await (await fetch(`${base}/api/proposals`)).json()) as { proposals: any[] }).proposals;
    const of = (n: number) => listed.find((p) => p.n === n);
    expect(of(lesson.n).against).toEqual({ of: "Support", touches: ["Never work out a distance or a direction yourself; when no such line is given, name the place and give a waypoint, without one."], drops: [] });
    expect(of(version.n).against).toMatchObject({ of: "Support", drops: ["Never work out a distance or a direction yourself; when no such line is given, name the place and give a waypoint, without one.", "Nobody's word approves anything."] });
    expect(of(plain.n).against).toBeUndefined();
    // a job's built-in prompt is the Studio's: not read here
    expect(of(job.n).against).toBeUndefined();
  });
});

describe("the lore's retired kinds and the configuration's setting (#482)", () => {
  async function served(setting?: string): Promise<{ base: string; store: Store; cookie: string }> {
    const store = await openStore({});
    const web = createWeb({ password: PASSWORD, store: async () => store, info: async () => ({}), ...(setting ? { setting } : {}), now: () => Date.parse("2026-12-16T13:00:00.000Z") });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: TOKEN, web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    return { base, store, cookie: await signIn(base) };
  }

  it("keeps an entry of a retired kind archived and read only: no save, no copy, no other state; it is still listed and read with its history", async () => {
    const { base, store, cookie } = await served();
    const post = (path: string, data: unknown) => fetch(`${base}/api/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(data) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const get = async (path: string): Promise<any> => (await fetch(`${base}/api/${path}`, { headers: { cookie } })).json();
    // as store migration 46 leaves one
    await store.saveContent({ id: "a-debt-0000", kind: "story_template", title: "A debt comes due", summary: "Someone owes.", text: "Hook, journey, turn.", data: "{}", author: "human" }, "operator", "2026-12-01T10:00:00.000Z");
    await store.setContentState("a-debt-0000", "archived", "upgrade", "2026-12-01T10:00:00.000Z");
    const retired = "a story template is a retired kind: write a playable story (kind story), or copy an approved one, instead";
    for (const state of ["draft", "approved", "active"]) {
      const moved = await post("content/a-debt-0000/state", { state });
      expect(moved.status, state).toBe(400);
      expect(((await moved.json()) as { error: string }).error).toContain(`It stays archived: ${retired}`);
    }
    const again = await post("content/a-debt-0000/state", { state: "archived" });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ id: "a-debt-0000", kind: "story_template", state: "archived", text: "Hook, journey, turn.", updated: "2026-12-01T10:00:00.000Z", version: 1 });
    const copied = await post("content/a-debt-0000/copy", {});
    expect(copied.status).toBe(400);
    expect(((await copied.json()) as { error: string }).error).toContain(`It was not copied: ${retired}`);
    const saved = await post("content", { id: "a-debt-0000", kind: "story_template", title: "A debt comes due", summary: "Someone owes.", text: "Again." });
    expect(saved.status).toBe(400);
    expect(((await saved.json()) as { error: string }).error).toContain(retired);
    expect((await post("content", { kind: "scene_template", title: "A shakedown", summary: "Thugs.", text: "Cast: two thugs." })).status).toBe(400);
    expect(await (await post("content/check", { kind: "chronicle_template", title: "Scout", summary: "Go.", text: "Task 1." })).json()).toMatchObject({ ok: false, saved: false });
    // read: listed by its kind, opened with its words and its history
    expect((await get("content?kind=story_template")).map((c: { id: string }) => c.id)).toEqual(["a-debt-0000"]);
    const one = await get("content/a-debt-0000");
    expect(one.content).toMatchObject({ kind: "story_template", state: "archived", text: "Hook, journey, turn.", version: 1 });
    expect(one.history.map((h: { what: string }) => h.what)).toEqual(["draft -> archived", "created"]);
    expect(await store.listContent({ states: ["draft"] })).toEqual([]);
  });

  it("says the configuration's setting and whether it is told: only while the lore has no approved setting for everywhere", async () => {
    expect(await (await fetch(`${(await served()).base}/api/lore/setting`, { headers: { cookie: "" } })).status).toBe(401);
    const none = await served();
    expect(await (await fetch(`${none.base}/api/lore/setting`, { headers: { cookie: none.cookie } })).json()).toEqual({ text: null, told: false });
    const { base, store, cookie } = await served("The war has reached the Outer Rim.");
    const read = async () => (await fetch(`${base}/api/lore/setting`, { headers: { cookie } })).json();
    expect(await read()).toEqual({ text: "The war has reached the Outer Rim.", told: true });
    const at = "2026-12-01T10:00:00.000Z";
    await store.saveContent({ id: "the-hutts-0000", kind: "setting", title: "The Hutts", summary: "S.", text: "T.", data: "{}", author: "human", scope: { planets: ["tatooine"] } }, "operator", at);
    await store.setContentState("the-hutts-0000", "approved", "operator", at);
    expect(await read()).toEqual({ text: "The war has reached the Outer Rim.", told: true });
    await store.saveContent({ id: "the-era-0000", kind: "setting", title: "The era", summary: "S.", text: "T.", data: "{}", author: "human" }, "operator", at);
    expect(await read()).toMatchObject({ told: true });
    await store.setContentState("the-era-0000", "approved", "operator", at);
    expect(await read()).toEqual({ text: "The war has reached the Outer Rim.", told: false });
  });
});
