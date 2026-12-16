// Arcs: phases checked with the content, a run that moves by the clock and by count, on both stores.
import { afterAll, describe, expect, it } from "vitest";
import { advanceArc, checkPhases, phaseOver, phasesOf, standing, tickArcs } from "./arc.ts";
import { checkContent, ContentProblem } from "./content.ts";
import { openStore, type Store } from "./store.ts";

const T0 = Date.parse("2026-12-16T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

const PHASES = [
  { title: "Rumours", text: "Smugglers whisper that raiders are being paid.", days: 3 },
  { title: "The raids", text: "Raider camps appear around Anchorhead.", days: 7, count: 30, counts: "raiders defeated by anyone" },
  { title: "Aftermath", text: "The paymaster is named. Prices fall." },
];

async function approvedArc(store: Store, id: string, phases: unknown = PHASES) {
  const input = checkContent({ kind: "arc", title: "The Smuggler War", summary: "Someone is paying raiders.", text: "A rival smuggler bleeds the farms.", data: { phases } }, id);
  await store.saveContent({ ...input, author: "human" }, "operator", iso(T0));
  await store.setContentState(id, "approved", "operator", iso(T0));
  return (await store.getContent(id))!;
}

describe("an arc's phases", () => {
  it("are checked when the arc is written", () => {
    expect(checkPhases({ phases: PHASES })).toHaveLength(3);
    const bad = (phases: unknown) => () => checkContent({ kind: "arc", title: "T", summary: "S", text: "X", data: { phases } }, "an-arc-0000");
    expect(bad(undefined)).toThrow(ContentProblem);
    expect(bad([])).toThrow(/1 to 12 phases/);
    expect(bad([{ title: "A" }])).toThrow(/phase 1 text/);
    expect(bad([{ title: "A", text: "x", days: 0 }])).toThrow(/phase 1 days/);
    expect(bad([{ title: "A", text: "x", count: 5 }])).toThrow(/phase 1 counts/);
    expect(bad([{ title: "A", text: "x", count: 1.5, counts: "things" }])).toThrow(/phase 1 count/);
    // a number sent as text is taken as the number
    expect(checkPhases({ phases: [{ title: "A", text: "x", days: "2", count: "40", counts: "crates" }] })).toEqual([{ title: "A", text: "x", days: 2, count: 40, counts: "crates" }]);
    // other kinds are not asked for phases
    expect(checkContent({ kind: "theme", title: "T", summary: "S", text: "X" }, "a-theme-0000").data).toBe("{}");
  });
});

function behaves(name: string, open: () => Promise<Store>) {
  describe(name, () => {
    let store: Store | undefined;
    const get = async () => (store ??= await open());
    afterAll(async () => store?.close());
    const id = `smuggler-war-${run}`;

    it("runs a phase until its days are over, then the next until its count is reached, then ends", async () => {
      const s = await get();
      const arc = await approvedArc(s, id);
      const phases = phasesOf(arc);
      const started = await s.startArcRun(id, iso(T0));
      expect(started).toMatchObject({ arc: id, state: "running", phase: 0, count: 0, phaseStarted: iso(T0) });
      await expect(s.startArcRun(id, iso(T0))).rejects.toThrow();
      expect(standing(started, phases, T0)).toBe('phase 1 of 3 "Rumours": 3 d left');
      expect(phaseOver(started, phases, T0 + 2 * DAY)).toBeUndefined();

      expect((await tickArcs(s, T0 + 2 * DAY)).filter((m) => m.arc === id)).toEqual([]);
      const first = (await tickArcs(s, T0 + 3 * DAY + 1000)).filter((m) => m.arc === id);
      expect(first).toMatchObject([{ what: "phase" }]);
      expect(first[0]?.text).toContain('phase 2 of 3 "The raids" began (its 3 day(s) were over)');
      let now = (await s.getArcRun(id))!;
      expect(now).toMatchObject({ phase: 1, count: 0, phaseStarted: iso(T0 + 3 * DAY + 1000) });

      await s.updateArcRun(id, { count: 29 }, iso(T0 + 4 * DAY));
      expect((await tickArcs(s, T0 + 4 * DAY)).filter((m) => m.arc === id)).toEqual([]);
      expect(standing((await s.getArcRun(id))!, phases, T0 + 4 * DAY)).toContain("29 of 30 raiders defeated by anyone, 6 d left");
      await s.updateArcRun(id, { count: 31 }, iso(T0 + 4 * DAY));
      expect((await tickArcs(s, T0 + 4 * DAY + 5)).filter((m) => m.arc === id)[0]?.text).toContain('"Aftermath" began (31 of 30 raiders defeated by anyone)');

      // the last phase has no days and no count: only an outcome ends it
      now = (await s.getArcRun(id))!;
      expect(standing(now, phases, T0 + 5 * DAY)).toBe('phase 3 of 3 "Aftermath": ends when it is advanced');
      expect((await tickArcs(s, T0 + 90 * DAY)).filter((m) => m.arc === id)).toEqual([]);
      const end = await advanceArc(s, (await s.getContent(id))!, now, phases, "the paymaster fled", iso(T0 + 6 * DAY));
      expect(end).toMatchObject({ what: "ended" });
      expect(await s.getArcRun(id)).toMatchObject({ state: "ended", ended: iso(T0 + 6 * DAY) });
      expect((await s.getContent(id))?.state).toBe("ended");
      expect((await s.arcLog(id, 10)).map((l) => l.kind)).toEqual(["phase", "phase", "ended"]);
      expect((await s.listArcRuns(["running"])).map((r) => r.arc)).not.toContain(id);
      expect((await s.listArcRuns()).map((r) => r.arc)).toContain(id);
      expect((await s.heads()).arc).not.toBe("");
    });

    it("after a long gap, passes every phase whose time is over, and stops at one that is not", async () => {
      const s = await get();
      const other = `long-gap-${run}`;
      await approvedArc(s, other, [
        { title: "One", text: "x", days: 1 },
        { title: "Two", text: "x", days: 1 },
        { title: "Three", text: "x", days: 1 },
      ]);
      await s.startArcRun(other, iso(T0));
      // down for ten days: phase one is over; phase two starts at the tick, so it is not over yet
      const moves = (await tickArcs(s, T0 + 10 * DAY)).filter((m) => m.arc === other);
      expect(moves.map((m) => m.what)).toEqual(["phase"]);
      expect(await s.getArcRun(other)).toMatchObject({ phase: 1, phaseStarted: iso(T0 + 10 * DAY) });
    });

    it("ends a run whose arc a person took out of the canon", async () => {
      const s = await get();
      const gone = `taken-out-${run}`;
      await approvedArc(s, gone);
      await s.startArcRun(gone, iso(T0));
      await s.setContentState(gone, "archived", "operator", iso(T0 + 1000));
      const moves = (await tickArcs(s, T0 + 2000)).filter((m) => m.arc === gone);
      expect(moves).toMatchObject([{ what: "ended" }]);
      expect((await s.getArcRun(gone))?.state).toBe("ended");
    });

    it("does not move a suspended run", async () => {
      const s = await get();
      const held = `held-${run}`;
      await approvedArc(s, held);
      await s.startArcRun(held, iso(T0));
      await s.updateArcRun(held, { state: "suspended", suspendedAt: iso(T0 + DAY) }, iso(T0 + DAY));
      expect((await tickArcs(s, T0 + 30 * DAY)).filter((m) => m.arc === held)).toEqual([]);
      expect(await s.getArcRun(held)).toMatchObject({ state: "suspended", phase: 0, suspendedAt: iso(T0 + DAY) });
      await s.updateArcRun(held, { state: "running", suspendedAt: null }, iso(T0 + 2 * DAY));
      expect((await s.getArcRun(held))?.suspendedAt).toBeUndefined();
    });
  });
}

behaves("arcs on SQLite", () => openStore({}));
const url = process.env.TEST_DATABASE_URL;
if (url) behaves("arcs on PostgreSQL", () => openStore({ databaseUrl: url }));
else describe.skip("arcs on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
