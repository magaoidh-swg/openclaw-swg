// An arc's phase names its playable stories, and counts by the ones finished (#497), on both stores.
import { describe, expect, it } from "vitest";
import { openArcTestDatabase } from "./arc-db.fixture.ts";
import { ArcProblem, checkPhases, tickArcs } from "./arc.ts";
import { finishedText, namedStories, phaseStories, storiesGone, storyFinished, storyProblemsIn } from "./arc-stories.ts";
import { checkContent } from "./content.ts";
import type { Scope, WhoVerdict } from "./scope.ts";
import { openStore, type Content, type Store } from "./store.ts";

const T0 = Date.parse("2026-12-18T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const IN: WhoVerdict = { is: "in" };
const anyone = async (): Promise<WhoVerdict> => IN;

describe("a phase's stories, as written", () => {
  const phase = (more: Record<string, unknown>) => checkPhases({ phases: [{ title: "The road", text: "x", ...more }] })[0];

  it("are up to five ids of the lore, each once; countBy story needs a count and stories", () => {
    expect(phase({ stories: [" the-lost-shipment ", "the-long-road"] })?.stories).toEqual(["the-lost-shipment", "the-long-road"]);
    expect(phase({ stories: [] })?.stories).toBeUndefined();
    expect(phase({ count: 2, counts: "finished it", stories: ["the-lost-shipment"], countBy: "story" })).toMatchObject({ count: 2, countBy: "story" });
    expect(() => phase({ stories: ["a-one", "a-two", "a-three", "a-four", "a-five", "a-six"] })).toThrow(/up to 5 ids/);
    expect(() => phase({ stories: ["The Lost Shipment"] })).toThrow(/story 1: the id of a playable story/);
    expect(() => phase({ stories: ["the-lost-shipment", "the-lost-shipment"] })).toThrow(/names the-lost-shipment twice/);
    expect(() => phase({ stories: ["the-lost-shipment"], countBy: "story" })).toThrow(/counts nothing/);
    expect(() => phase({ count: 2, counts: "finished it", countBy: "story" })).toThrow(/names no stories/);
    expect(() => phase({ count: 2, counts: "finished it", stories: ["the-lost-shipment"], countBy: "kills" })).toThrow(ArcProblem);
  });
});

/** A playable story of one quest with one step on a planet, saved straight into the store. */
async function story(store: Store, id: string, planet: string, state: "approved" | "draft" | "archived" = "approved"): Promise<Content> {
  const plan = { quests: [{ title: "The crate", text: "Find the crate.", steps: [{ kind: "go", title: "To the crate", text: "Go there.", planet, x: 10, z: 20, place: "The dunes" }], rewards: [] }] };
  await store.saveContent({ id, kind: "story", title: `Story ${id.slice(0, 10)}`, summary: "S", text: "X", data: JSON.stringify(plan), author: "human" }, "operator", iso(T0));
  if (state !== "draft") await store.setContentState(id, state, "operator", iso(T0));
  return (await store.getContent(id))!;
}

/** An approved arc of the phases given, for who and where the scope says. */
async function arc(store: Store, id: string, phases: unknown[], scope?: Scope): Promise<Content> {
  const input = checkContent({ kind: "arc", title: `Arc ${id.slice(0, 10)}`, summary: "S", text: "X", data: { phases }, ...(scope ? { scope } : {}) }, id, ["naboo", "tatooine"]);
  await store.saveContent({ ...input, author: "human" }, "operator", iso(T0));
  await store.setContentState(id, "approved", "operator", iso(T0));
  return (await store.getContent(id))!;
}

function behaves(name: string, open: () => Promise<Store>) {
  describe(name, () => {
    const id = (what: string) => `${what}-${run}`.slice(0, 60);

    it("are checked on save and approval: in the lore, a story, approved, inside where the arc applies", async () => {
      const store = await open();
      const good = await story(store, id("sp-good"), "tatooine");
      const draft = await story(store, id("sp-draft"), "tatooine", "draft");
      const far = await story(store, id("sp-far"), "naboo");
      const place = id("sp-place");
      await store.saveContent({ id: place, kind: "place", title: "A well", summary: "S", text: "X", data: JSON.stringify({ planet: "tatooine", x: 1, z: 2 }), author: "human" }, "operator", iso(T0));
      const entry = (stories: string[], scope?: Scope) => ({ id: id("sp-arc"), kind: "arc" as const, data: JSON.stringify({ phases: [{ title: "The road", text: "x", stories }] }), ...(scope ? { scope } : {}) });
      expect(await storyProblemsIn(store, entry([good.id]))).toEqual([]);
      expect(await storyProblemsIn(store, entry([good.id], { planets: ["tatooine"] }))).toEqual([]);
      const problems = await storyProblemsIn(store, entry([id("sp-missing"), place, draft.id, far.id], { planets: ["tatooine"] }));
      expect(problems, problems.join("\n")).toHaveLength(4);
      expect(problems[0]).toMatch(/phase 1 "The road" names the story .*, which is not in the lore/);
      expect(problems[1]).toMatch(/which is not a playable story but a place/);
      expect(problems[2]).toMatch(/which is draft: a person approves it on the Server lore page first/);
      expect(problems[3]).toMatch(/which is played on naboo, outside where the arc applies \(tatooine\)/);
      // an arc for everywhere takes a story on any planet; another kind is not asked
      expect(await storyProblemsIn(store, entry([far.id]))).toEqual([]);
      expect(await storyProblemsIn(store, { ...entry([id("sp-missing")]), kind: "theme" })).toEqual([]);
    });

    it("a phase that counts by its story ends when two characters finished it, both in the ledger and both paid; the same one twice counts once", async () => {
      const store = await open();
      const s = await story(store, id("sc-story"), "tatooine");
      const a = await arc(store, id("sc-arc"), [
        { title: "The crates", text: "Find the crates.", count: 2, counts: "characters who found a crate", countBy: "story", stories: [s.id], rewards: [{ kind: "credits", count: 300 }] },
        { title: "After", text: "Quiet.", days: 3 },
      ]);
      await store.startArcRun(a.id, iso(T0));
      const done = (player: string, at: number) => storyFinished(store, { player, content: s.id, title: s.title }, iso(at), anyone);

      const first = await done("Kira", T0 + 1000);
      expect(first).toEqual([{ arc: a.id, title: a.title, phase: 0, ledger: true, before: 0, after: 1 }]);
      // the same character again: once for a character and story
      const again = await done("Kira", T0 + 2000);
      expect(again[0]).toMatchObject({ ledger: false, before: 1, after: 1 });
      expect(again[0]?.why).toMatch(/counts once/);
      expect((await store.getArcRun(a.id))?.count).toBe(1);
      expect(await tickArcs(store, T0 + 3000)).toEqual([]);

      await done("Tobin", T0 + 4000);
      expect((await store.getArcRun(a.id))?.count).toBe(2);
      // nobody called arc action=count: the clock sees the count and ends the phase
      const moved = await tickArcs(store, T0 + 5000);
      expect(moved.map((m) => m.what)).toEqual(["phase"]);
      const runNow = await store.getArcRun(a.id);
      expect(runNow).toMatchObject({ phase: 1, count: 0 });
      const ledger = await store.participation({ arc: a.id, phase: 0 });
      expect(ledger.map((r) => [r.player, r.what, r.text]).sort()).toEqual([
        ["Kira", "quest", finishedText(s.title, s.id)],
        ["Tobin", "quest", finishedText(s.title, s.id)],
      ]);
      const payouts = await store.payouts({ arc: a.id });
      expect(payouts.map((p) => p.player).sort()).toEqual(["Kira", "Tobin"]);
      expect(payouts.every((p) => JSON.parse(p.rewards)[0].count === 300)).toBe(true);
      const log = (await store.arcLog(a.id, 20)).map((l) => l.text).join("\n");
      expect(log).toContain(`Kira finished the story "${s.title}" (${s.id}) of phase 1 "The crates": in its ledger, +1 characters who found a crate (1 of 2)`);
      // a phase that has moved on names it no more: a third finish writes nothing
      expect(await done("Wren", T0 + 6000)).toEqual([]);
    });

    it("a phase that names its stories without counting by them puts each finisher in the ledger and counts nothing", async () => {
      const store = await open();
      const one = await story(store, id("sl-one"), "tatooine");
      const two = await story(store, id("sl-two"), "tatooine");
      const a = await arc(store, id("sl-arc"), [{ title: "The crates", text: "x", count: 5, counts: "raiders defeated", stories: [one.id, two.id] }]);
      await store.startArcRun(a.id, iso(T0));
      await storyFinished(store, { player: "Kira", content: one.id, title: one.title }, iso(T0 + 1000), anyone);
      const second = await storyFinished(store, { player: "Kira", content: two.id, title: two.title }, iso(T0 + 2000), anyone);
      expect(second[0]).toMatchObject({ ledger: true, before: 0, after: 0 });
      expect((await store.getArcRun(a.id))?.count).toBe(0);
      expect((await store.participation({ arc: a.id, phase: 0 })).map((r) => r.text).sort()).toEqual([finishedText(one.title, one.id), finishedText(two.title, two.id)].sort());
    });

    it("counts a character's first story of a phase that counts by them, and not their second", async () => {
      const store = await open();
      const one = await story(store, id("sf-one"), "tatooine");
      const two = await story(store, id("sf-two"), "tatooine");
      const a = await arc(store, id("sf-arc"), [{ title: "The crates", text: "x", count: 5, counts: "finishers", countBy: "story", stories: [one.id, two.id] }]);
      await store.startArcRun(a.id, iso(T0));
      await storyFinished(store, { player: "Kira", content: one.id, title: one.title }, iso(T0 + 1000), anyone);
      const second = await storyFinished(store, { player: "Kira", content: two.id, title: two.title }, iso(T0 + 2000), anyone);
      expect(second[0]).toMatchObject({ ledger: true, before: 1, after: 1 });
      expect((await store.getArcRun(a.id))?.count).toBe(1);
    });

    it("holds the ledger to who the arc is for: a character outside it, or one the game cannot say, takes no line", async () => {
      const store = await open();
      const s = await story(store, id("sw-story"), "tatooine");
      const a = await arc(store, id("sw-arc"), [{ title: "The crates", text: "x", count: 2, counts: "finishers", countBy: "story", stories: [s.id] }], { planets: [], sides: ["rebel"] });
      await store.startArcRun(a.id, iso(T0));
      const asked: string[] = [];
      const out = await storyFinished(store, { player: "Vek", content: s.id, title: s.title }, iso(T0 + 1000), async (arcAsked) => (asked.push(arcAsked.id), { is: "out", why: "is imperial, not side rebel" }));
      expect(asked).toEqual([a.id]);
      expect(out[0]).toMatchObject({ ledger: false, after: 0 });
      expect(out[0]?.why).toBe("Vek is imperial, not side rebel: the arc is for side rebel");
      const unknown = await storyFinished(store, { player: "Lio", content: s.id, title: s.title }, iso(T0 + 2000), async () => ({ is: "unknown", missing: "side" }));
      expect(unknown[0]?.why).toMatch(/the game could not say Lio's side.*arc action=credit/);
      expect(await store.participation({ arc: a.id, phase: 0 })).toEqual([]);
      expect((await store.getArcRun(a.id))?.count).toBe(0);
      expect((await store.arcLog(a.id, 10)).map((l) => l.text).join("\n")).toContain("Vek finished the story");
      // an arc for everyone asks nothing
      const open2 = await arc(store, id("sw-open"), [{ title: "Open", text: "x", stories: [s.id] }]);
      await store.startArcRun(open2.id, iso(T0));
      const never = async (asked: Content): Promise<WhoVerdict> => {
        if (asked.id === open2.id) throw new Error("an arc for everyone was asked who the character is");
        return IN;
      };
      expect((await storyFinished(store, { player: "Vek", content: s.id, title: s.title }, iso(T0 + 3000), never)).find((c) => c.arc === open2.id)).toMatchObject({ ledger: true });
    });

    it("a suspended or ended arc takes nothing; a story archived while its arc runs is said, and its runs in play still count", async () => {
      const store = await open();
      const s = await story(store, id("sa-story"), "tatooine");
      const a = await arc(store, id("sa-arc"), [{ title: "The crates", text: "x", count: 3, counts: "finishers", countBy: "story", stories: [s.id] }]);
      await store.startArcRun(a.id, iso(T0));
      await store.updateArcRun(a.id, { state: "suspended", suspendedAt: iso(T0), suspendedBy: "person" }, iso(T0));
      expect(await storyFinished(store, { player: "Kira", content: s.id, title: s.title }, iso(T0 + 1000), anyone)).toEqual([]);
      await store.updateArcRun(a.id, { state: "running" }, iso(T0));
      expect(await phaseStories(store, { title: "The crates", text: "x", stories: [s.id] })).toEqual([{ id: s.id, title: s.title }]);
      expect(await storiesGone(store, a)).toEqual([]);

      await store.setContentState(s.id, "archived", "operator", iso(T0 + 2000));
      expect(await phaseStories(store, { title: "The crates", text: "x", stories: [s.id] })).toEqual([]);
      expect(await storiesGone(store, a)).toEqual([{ phase: 0, phaseTitle: "The crates", story: s.id, title: s.title, gone: "archived, not in the lore" }]);
      expect((await namedStories(store, a)).length).toBe(1);
      // a run that was in play when it was archived finishes and still counts
      expect((await storyFinished(store, { player: "Kira", content: s.id, title: s.title }, iso(T0 + 3000), anyone))[0]).toMatchObject({ ledger: true, after: 1 });
      // and approving the arc again is refused while it names it
      expect(await storyProblemsIn(store, a)).toEqual([expect.stringMatching(/which is archived: a person approves it/)]);
    });
  });
}

behaves("a phase's stories on SQLite", () => openStore({}));
const url = process.env.TEST_DATABASE_URL;
if (url) behaves("a phase's stories on PostgreSQL", () => openArcTestDatabase(url));
else describe.skip("a phase's stories on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
