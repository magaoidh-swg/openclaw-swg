// The schedule at work: armed arcs start, expire and are missed by the clock, on both stores.
import { afterAll, describe, expect, it } from "vitest";
import { advanceArc, phasesOf } from "./arc.ts";
import { ARCS_AT_ONCE_KEY, PHASE_BAR_KEY, armArc, armProblem, clockArcs, disarmArc, heldValue, lateWords, roadmapState, SCHEDULE_HELD_KEY, SCHEDULE_ON_KEY, scheduleSettings, startProblem, type ClockDeps } from "./arc-clock.ts";
import { checkContent } from "./content.ts";
import { openStore, type Store } from "./store.ts";

const T0 = Date.parse("2026-12-16T12:00:00.000Z");
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

const OUTCOMES = [
  { id: "driven-out", label: "Driven out" },
  { id: "entrenched", label: "Entrenched" },
];

async function approved(store: Store, id: string, o: { starts?: number; ends?: number; data?: Record<string, unknown> } = {}) {
  const input = checkContent(
    { kind: "arc", title: `Arc ${id.slice(0, 12)}`, summary: "S", text: "X", ...(o.starts ? { starts: iso(o.starts) } : {}), ...(o.ends ? { ends: iso(o.ends) } : {}), data: { phases: [{ title: "Rumours", text: "x", days: 3 }], ...o.data } },
    id,
  );
  await store.saveContent({ ...input, author: "human" }, "operator", iso(T0));
  await store.setContentState(id, "approved", "operator", iso(T0));
  return (await store.getContent(id))!;
}

describe("the schedule's words and settings", () => {
  it("reads its settings: on unless switched off, two at once unless set, held by Stop everything", () => {
    expect(scheduleSettings({})).toEqual({ on: true, atOnce: 2, bar: false });
    expect(scheduleSettings({ [PHASE_BAR_KEY]: { value: "on", by: "operator", updated: iso(T0) } }).bar).toBe(true);
    const s = scheduleSettings({
      [SCHEDULE_ON_KEY]: { value: "off", by: "operator", updated: iso(T0) },
      [ARCS_AT_ONCE_KEY]: { value: "3", by: "operator", updated: iso(T0) },
      [SCHEDULE_HELD_KEY]: { value: heldValue("Stop everything: a bad night"), by: "operator", updated: iso(T0) },
    });
    expect(s).toEqual({ on: false, atOnce: 3, bar: false, onBy: "operator", onSince: iso(T0), held: { why: "Stop everything: a bad night", by: "operator", since: iso(T0) } });
    expect(scheduleSettings({ [ARCS_AT_ONCE_KEY]: { value: "0", by: "x", updated: "" } }).atOnce).toBe(2);
  });

  it("says how late, in words", () => {
    expect(lateWords(30_000)).toBe("1 min");
    expect(lateWords(12 * MIN)).toBe("12 min");
    expect(lateWords(3 * 60 * MIN + 12 * MIN)).toBe("3 h 12 min");
    expect(lateWords(52 * 60 * MIN)).toBe("2 d 4 h");
  });

  it("names a place on the roadmap: scheduled before its window, waiting in it", () => {
    expect(roadmapState(undefined, {}, T0)).toBeUndefined();
    expect(roadmapState({ state: "disarmed" }, {}, T0)).toBeUndefined();
    expect(roadmapState({ state: "armed" }, { starts: iso(T0 + DAY) }, T0)).toBe("scheduled");
    expect(roadmapState({ state: "armed" }, { starts: iso(T0 - DAY) }, T0)).toBe("waiting");
    expect(roadmapState({ state: "armed" }, {}, T0)).toBe("waiting");
    expect(roadmapState({ state: "missed" }, {}, T0)).toBe("missed");
    expect(roadmapState({ state: "started" }, {}, T0)).toBe("started");
  });
});

function behaves(name: string, open: () => Promise<Store>) {
  describe(name, () => {
    let store: Store | undefined;
    const get = async () => (store ??= await open());
    afterAll(async () => store?.close());
    let up = true;
    // who is online, as the game says it; undefined: it cannot be said
    let online: number | undefined = 0;
    const started: string[] = [];
    const deps: ClockDeps = { budgetArc: 50_000, gameUp: async () => up, started: (arc) => started.push(arc), online: async () => online };
    const clock = async (at: number) => clockArcs(await get(), at, deps);
    const id = (what: string) => `${what}-${run}`;
    const placeOf = async (arc: string) => (await (await get()).getArcSchedule(arc))?.state;
    const statusOf = async (arc: string) => (await (await get()).getArcSchedule(arc))?.status;
    const logOf = async (arc: string) => (await (await get()).arcLog(arc, 50)).map((l) => `[${l.kind}] ${l.text}`).join("\n");

    it("arms only an approved arc that has not run, once, and takes it off again", async () => {
      const s = await get();
      const arc = await approved(s, id("arm"), { starts: T0 + DAY });
      await s.setContentState(arc.id, "draft", "operator", iso(T0));
      expect(await armProblem(s, (await s.getContent(arc.id))!)).toMatch(/is draft: a person approves it on the Server lore page before it can go on the roadmap/);
      await s.setContentState(arc.id, "approved", "operator", iso(T0));
      const back = (await s.getContent(arc.id))!;
      expect(await armArc(s, back, "operator", iso(T0))).toMatchObject({ state: "armed", armedBy: "operator", armedVersion: back.version });
      await expect(armArc(s, back, "operator", iso(T0))).rejects.toThrow(/already on the roadmap \(armed by operator/);
      expect(await logOf(arc.id)).toContain("[schedule] put on the roadmap by operator");
      await disarmArc(s, back, "a person", iso(T0 + MIN));
      expect(await placeOf(arc.id)).toBe("disarmed");
      await expect(disarmArc(s, back, "a person", iso(T0))).rejects.toThrow(/is not on the roadmap \(disarmed: taken off the roadmap by a person\)/);
      // armed again after it was taken off
      await armArc(s, back, "operator", iso(T0 + 2 * MIN));
      expect(await placeOf(arc.id)).toBe("armed");
      await disarmArc(s, back, "operator", iso(T0 + 3 * MIN));
    });

    it("starts an armed arc by itself when its window opens, and says how late after a gap", async () => {
      const s = await get();
      const soon = await approved(s, id("soon"), { starts: T0 + 2 * MIN });
      await armArc(s, soon, "operator", iso(T0));
      await clock(T0);
      expect(await placeOf(soon.id)).toBe("armed");
      expect(await statusOf(soon.id)).toBe("not before 2026-12-16 12:02 UTC");
      expect(await s.getArcRun(soon.id)).toBeUndefined();
      const done = await clock(T0 + 2 * MIN);
      expect(done.schedule.filter((m) => m.arc === soon.id)).toEqual([{ arc: soon.id, title: soon.title, what: "started", text: `"${soon.title}" started by its schedule` }]);
      expect(await s.getArcRun(soon.id)).toMatchObject({ state: "running", phase: 0 });
      expect((await s.getContent(soon.id))?.state).toBe("active");
      expect(await placeOf(soon.id)).toBe("started");
      expect(started).toContain(soon.id);
      expect(await logOf(soon.id)).toContain('[started] the arc began by its schedule with phase 1 of 1 "Rumours"');
      expect((await s.listNews()).map((n) => n.text)).toContain(`${soon.title} has begun: Rumours.`);
      // the service was down from 12:02 to 15:14: an arc due at 12:10 starts late, and says so
      const late = await approved(s, id("late"), { starts: T0 + 10 * MIN });
      await armArc(s, late, "operator", iso(T0 + 2 * MIN));
      await clock(T0 + 3 * 60 * MIN + 14 * MIN);
      expect(await logOf(late.id)).toContain("began by its schedule with phase 1 of 1 \"Rumours\", 3 h 4 min after its date (the service was not running, or the schedule was held or switched off)");
      for (const a of [soon, late]) await s.updateArcRun(a.id, { state: "ended", ended: iso(T0 + 4 * 60 * MIN), endCause: "last_phase" }, iso(T0 + 4 * 60 * MIN));
    });

    it("expires a run at its end by date or after its most days, pays the phase in progress, and says it in the news", async () => {
      const s = await get();
      const t = T0 + 5 * 60 * MIN;
      const byDate = await approved(s, id("byend"), { ends: t + 5 * MIN, data: { phases: [{ title: "Rumours", text: "x", days: 3, rewards: [{ kind: "credits", count: 100 }] }] } });
      const byDays = await approved(s, id("bydays"), { data: { schedule: { maxDays: 2 } } });
      for (const a of [byDate, byDays]) {
        await s.startArcRun(a.id, iso(t));
        await s.addParticipation({ ts: iso(t), player: "kira", arc: a.id, phase: 0, what: "credit", amount: 0, text: "" });
      }
      await s.updateArcRun(byDays.id, { state: "suspended", suspendedAt: iso(t + MIN), suspendedBy: "person" }, iso(t + MIN));
      await clock(t + 4 * MIN);
      expect((await s.getArcRun(byDate.id))?.state).toBe("running");
      const done = await clock(t + 5 * MIN);
      expect(done.schedule.find((m) => m.arc === byDate.id)?.what).toBe("expired");
      expect(await s.getArcRun(byDate.id)).toMatchObject({ state: "ended", endCause: "expired" });
      expect((await s.getContent(byDate.id))?.state).toBe("ended");
      expect(await logOf(byDate.id)).toContain('[expired] the arc expired in phase 1 "Rumours": its end by date (2026-12-16 17:05 UTC) has passed');
      expect((await s.payouts({ arc: byDate.id })).map((p) => p.player)).toEqual(["kira"]);
      expect((await s.listNews()).map((n) => n.text)).toContain(`${byDate.title} is over: its time has run out.`);
      // a paused arc passes its most days like a running one: it is about the calendar
      expect((await s.getArcRun(byDays.id))?.state).toBe("suspended");
      await clock(t + 2 * DAY);
      expect(await s.getArcRun(byDays.id)).toMatchObject({ state: "ended", endCause: "expired" });
      expect(await logOf(byDays.id)).toContain("it has run its 2 days at most");
    });

    it("starts the follower whose outcome came, and misses the branch not taken", async () => {
      const s = await get();
      const t = T0 + 10 * DAY;
      const first = await approved(s, id("winter"), { data: { outcomes: OUTCOMES, phases: [{ title: "Winter", text: "x" }] } });
      const reprisal = await approved(s, id("reprisal"), { data: { schedule: { follows: [{ arc: first.id, outcomes: ["driven-out"] }] } } });
      const port = await approved(s, id("port"), { data: { schedule: { follows: [{ arc: first.id, outcomes: ["entrenched"] }] } } });
      for (const a of [reprisal, port]) await armArc(s, a, "operator", iso(t));
      await s.startArcRun(first.id, iso(t));
      await clock(t + MIN);
      expect(await statusOf(reprisal.id)).toBe(`${first.title} has not ended`);
      const runNow = (await s.getArcRun(first.id))!;
      await advanceArc(s, first, runNow, phasesOf(first), "The smugglers fled.", iso(t + 2 * MIN), { outcome: "driven-out" });
      await clock(t + 3 * MIN);
      expect(await placeOf(reprisal.id)).toBe("started");
      expect((await s.getArcRun(reprisal.id))?.state).toBe("running");
      expect(await placeOf(port.id)).toBe("missed");
      expect(await statusOf(port.id)).toBe(`${first.title} ended with driven-out`);
      expect(await logOf(port.id)).toContain(`[missed] missed: ${first.title} ended with driven-out. An arc runs once`);
      expect(await armProblem(s, port)).toMatch(/was missed .* An arc runs once/);
      await s.updateArcRun(reprisal.id, { state: "ended", ended: iso(t + 4 * MIN), endCause: "last_phase" }, iso(t + 4 * MIN));
    });

    it("writes next year's draft of a yearly arc that was missed or ended, once: its dates a year on, not armed, a follower following the copy (#191, slice 7)", async () => {
      const s = await get();
      const t = T0 + 40 * DAY;
      const winter = await approved(s, id("yr-winter"), { starts: t - 2 * DAY, data: { schedule: { startBy: iso(t - DAY), repeat: "yearly" } } });
      const spring = await approved(s, id("yr-spring"), { starts: t - 2 * DAY, data: { schedule: { startBy: iso(t - DAY), follows: [{ arc: [winter.id] }], repeat: "yearly" } } });
      const once = await approved(s, id("yr-once"), { starts: t - 2 * DAY, data: { schedule: { startBy: iso(t - DAY) } } });
      for (const a of [winter, spring, once]) await armArc(s, a, "operator", iso(t - 3 * DAY));
      const moves = (await clock(t)).schedule;
      expect(await placeOf(winter.id)).toBe("missed");
      const copyOf = async (arc: string) => (await s.kvGet(`arc.yearly.${arc}`)) ?? "";
      const winterCopy = await s.getContent(await copyOf(winter.id));
      const springCopy = await s.getContent(await copyOf(spring.id));
      expect(winterCopy).toMatchObject({ id: `${winter.id}-y2028`, kind: "arc", state: "draft", title: winter.title, starts: "2028-01-23T12:00:00.000Z" });
      expect(JSON.parse(winterCopy!.data).schedule).toEqual({ startBy: "2028-01-24T12:00:00.000Z", repeat: "yearly" });
      // the follower follows the copy of what it followed
      expect(JSON.parse(springCopy!.data).schedule.follows).toEqual([{ arc: [winterCopy!.id] }]);
      // not armed: a person approves and arms it
      expect(await placeOf(winterCopy!.id)).toBeUndefined();
      expect(moves.filter((m) => m.what === "drafted").map((m) => m.arc)).toEqual(expect.arrayContaining([winter.id, spring.id]));
      expect(await logOf(winter.id)).toContain(`[schedule] it repeats yearly: next year's draft ${winterCopy!.id} was written, its dates a year on. It is not armed: a person approves and arms it`);
      // an arc that does not repeat gets none, and the next minute writes nothing twice
      expect(await s.kvGet(`arc.yearly.${once.id}`)).toBeUndefined();
      expect((await clock(t + MIN)).schedule.filter((m) => m.what === "drafted" && [winter.id, spring.id].includes(m.arc))).toEqual([]);
    });

    it("archiving next year's draft is a person's no: no further copy is written, ever, and the arc it came from says so once; an arc that ran and was archived still gets its one (#305)", async () => {
      const s = await get();
      const t = T0 + 50 * DAY;
      const fair = await approved(s, id("yr-fair"), { starts: t - 2 * DAY, data: { schedule: { startBy: iso(t - DAY), repeat: "yearly" } } });
      await armArc(s, fair, "operator", iso(t - 3 * DAY));
      await clock(t);
      const copy = (await s.kvGet(`arc.yearly.${fair.id}`)) ?? "";
      expect(copy).toBe(`${fair.id}-y2028`);
      // a person archives the draft, never approved, never armed, never run
      await s.setContentState(copy, "archived", "operator", iso(t + MIN));
      for (let i = 2; i < 6; i++) expect((await clock(t + i * MIN)).schedule.filter((m) => m.what === "drafted")).toEqual([]);
      expect(await s.kvGet(`arc.yearly.${copy}`)).toBeUndefined();
      expect(await s.getContent(`${fair.id}-y2029`)).toBeUndefined();
      const log = await logOf(fair.id);
      expect(log).toContain(`[schedule] next year's draft ${copy} was archived before it ran: a person declined it for 2028. No other copy is written for that year`);
      expect(log.match(/declined it/g)).toHaveLength(1);
      // an arc that ran and was then archived is over: its one copy is written
      const ran = await approved(s, id("yr-ran"), { starts: t - 2 * DAY, data: { schedule: { repeat: "yearly" } } });
      await s.startArcRun(ran.id, iso(t));
      await s.updateArcRun(ran.id, { state: "ended", ended: iso(t + MIN), endCause: "last_phase" }, iso(t + MIN));
      await s.setContentState(ran.id, "archived", "operator", iso(t + MIN));
      expect((await clock(t + 7 * MIN)).schedule.filter((m) => m.what === "drafted").map((m) => m.arc)).toEqual([ran.id]);
      expect(await s.kvGet(`arc.yearly.${ran.id}`)).toBe(`${ran.id}-y2028`);
    });

    it("misses an arc whose window closed, and says so when it closed while the clock was not running", async () => {
      const s = await get();
      const t = T0 + 20 * DAY;
      const closed = await approved(s, id("closed"), { starts: t - 2 * DAY, data: { schedule: { startBy: iso(t - DAY) } } });
      await armArc(s, closed, "operator", iso(t));
      await clock(t);
      expect(await placeOf(closed.id)).toBe("missed");
      expect(await statusOf(closed.id)).toBe("its window closed at 2027-01-04 12:00 UTC before it started");
      // a window that closes while the service is down
      const brief = await approved(s, id("brief"), { starts: t + DAY, data: { schedule: { startBy: iso(t + DAY + 60 * MIN), players: { min: 1 } } } });
      await armArc(s, brief, "operator", iso(t));
      await clock(t + MIN);
      await clock(t + 2 * DAY);
      expect(await statusOf(brief.id)).toBe("its window closed at 2027-01-06 13:00 UTC before it started, while the service was not running or the schedule was held");
    });

    it("runs no more arcs at once than the setting, counting those a person started", async () => {
      const s = await get();
      const t = T0 + 30 * DAY;
      const live = (await s.listArcRuns(["running", "suspended"])).length;
      await s.setSetting(ARCS_AT_ONCE_KEY, String(live + 1), "operator", iso(t));
      const byHand = await approved(s, id("byhand"));
      await s.startArcRun(byHand.id, iso(t));
      const due = await approved(s, id("due"));
      await armArc(s, due, "operator", iso(t));
      await clock(t + MIN);
      expect(await statusOf(due.id)).toMatch(/^(1 arc is|\d+ arcs are) running, the most this server runs at once \(arcs at once, on the Settings page\)$/);
      await s.updateArcRun(byHand.id, { state: "cancelled", ended: iso(t + 2 * MIN), endCause: "cancelled" }, iso(t + 2 * MIN));
      await clock(t + 3 * MIN);
      expect(await placeOf(due.id)).toBe("started");
      await s.updateArcRun(due.id, { state: "ended", ended: iso(t + 4 * MIN), endCause: "last_phase" }, iso(t + 4 * MIN));
      await s.setSetting(ARCS_AT_ONCE_KEY, undefined, "operator", iso(t));
    });

    it("starts nothing while the game does not answer, switched off or held; expires only while it runs; starts late after release", async () => {
      const s = await get();
      const t = T0 + 40 * DAY;
      const due = await approved(s, id("waits"), { starts: t + MIN });
      await armArc(s, due, "operator", iso(t));
      up = false;
      await clock(t + 2 * MIN);
      expect(await statusOf(due.id)).toBe("the game is not answering");
      up = true;
      // switched off: nothing starts or expires; the phases still run
      const ending = await approved(s, id("ending"), { ends: t + 5 * MIN });
      await s.startArcRun(ending.id, iso(t));
      await s.setSetting(SCHEDULE_ON_KEY, "off", "operator", iso(t + 3 * MIN));
      await clock(t + 6 * MIN);
      expect((await s.getArcRun(ending.id))?.state).toBe("running");
      expect(await s.getArcRun(due.id)).toBeUndefined();
      // held by Stop everything: the same
      await s.setSetting(SCHEDULE_ON_KEY, "on", "operator", iso(t + 7 * MIN));
      await s.setSetting(SCHEDULE_HELD_KEY, heldValue("Stop everything: a bad night"), "operator", iso(t + 7 * MIN));
      await clock(t + 8 * MIN);
      expect(await s.getArcRun(due.id)).toBeUndefined();
      expect((await s.getArcRun(ending.id))?.state).toBe("running");
      // released: what was due is done at the next tick, late
      await s.setSetting(SCHEDULE_HELD_KEY, undefined, "operator", iso(t + 60 * MIN));
      await clock(t + 61 * MIN);
      expect((await s.getArcRun(ending.id))?.state).toBe("ended");
      expect(await logOf(ending.id)).toMatch(/expired in phase 1 "Rumours": its end by date .* has passed, 56 min after its date/);
      // it waited for the game before the hold, so it is not late: it started at the first minute it could
      expect(await placeOf(due.id)).toBe("started");
      expect(await logOf(due.id)).toMatch(/began by its schedule with phase 1 of 1 "Rumours"$/m);
      await s.updateArcRun(due.id, { state: "ended", ended: iso(t + 62 * MIN), endCause: "last_phase" }, iso(t + 62 * MIN));
    });

    it("starts an arc that needs players only after they have been online for its minutes, and waits while nobody knows (slice 4)", async () => {
      const s = await get();
      const t = T0 + 60 * DAY;
      const crowd = await approved(s, id("crowd"), { data: { schedule: { players: { min: 2, minutes: 10 } } } });
      await armArc(s, crowd, "operator", iso(t));
      online = undefined;
      await clock(t + MIN);
      expect(await statusOf(crowd.id)).toContain("it is not known who is online");
      online = 1;
      await clock(t + 2 * MIN);
      expect(await statusOf(crowd.id)).toMatch(/^1 character online, and it needs/);
      online = 2;
      await clock(t + 3 * MIN);
      expect(await statusOf(crowd.id)).toMatch(/online for 10 minutes: so far for 0 minutes$/);
      // the count since they came is kept in the store: nine minutes on, still waiting; ten, it starts
      await clock(t + 12 * MIN);
      expect(await placeOf(crowd.id)).toBe("armed");
      expect(await statusOf(crowd.id)).toMatch(/so far for 9 minutes$/);
      await clock(t + 13 * MIN);
      expect(await placeOf(crowd.id)).toBe("started");
      expect((await s.getArcRun(crowd.id))?.started).toBe(iso(t + 13 * MIN));
      await s.updateArcRun(crowd.id, { state: "ended", ended: iso(t + 14 * MIN), endCause: "last_phase" }, iso(t + 14 * MIN));
      online = 0;
    });

    it("holds a running arc by its rule while too few are online, releases it when they are back, and never releases a person's pause (slice 4)", async () => {
      const s = await get();
      const t = T0 + 70 * DAY;
      const quiet = await approved(s, id("hold"), { data: { phases: [{ title: "Raids", text: "x", days: 3 }], schedule: { hold: { playersBelow: 1, minutes: 10 } } } });
      await s.startArcRun(quiet.id, iso(t));
      const state = async () => (await s.getArcRun(quiet.id))?.state;
      online = 1;
      await clock(t + MIN);
      online = 0;
      await clock(t + 2 * MIN);
      expect(await state()).toBe("running");
      const held = await clock(t + 12 * MIN);
      expect(held.schedule.filter((m) => m.arc === quiet.id).map((m) => m.what)).toEqual(["held"]);
      expect(await s.getArcRun(quiet.id)).toMatchObject({ state: "suspended", suspendedBy: "rule", suspendedAt: iso(t + 12 * MIN) });
      expect(await logOf(quiet.id)).toContain("held by its rule: fewer than 1 online for 10 minutes");
      // not known who is online: nothing changes either way
      online = undefined;
      await clock(t + 20 * MIN);
      expect(await state()).toBe("suspended");
      online = 1;
      await clock(t + 21 * MIN);
      expect(await state()).toBe("suspended");
      await clock(t + 31 * MIN);
      // released, and its phase's clock moved on by the 19 minutes it stood still
      expect(await s.getArcRun(quiet.id)).toMatchObject({ state: "running", phaseStarted: iso(t + 19 * MIN) });
      expect(await logOf(quiet.id)).toContain("released by its rule: 1 online for 10 minutes, after 19 min held");
      // a person's pause is the person's: the rule never releases it, however many are online
      await s.updateArcRun(quiet.id, { state: "suspended", suspendedAt: iso(t + 32 * MIN), suspendedBy: "person" }, iso(t + 32 * MIN));
      online = 5;
      await clock(t + 60 * MIN);
      expect(await s.getArcRun(quiet.id)).toMatchObject({ state: "suspended", suspendedBy: "person" });
      await s.updateArcRun(quiet.id, { state: "cancelled", ended: iso(t + 61 * MIN), endCause: "cancelled" }, iso(t + 61 * MIN));
      online = 0;
    });

    it("waits, and says once why, when the arc cannot start: over its budget, or out of the lore", async () => {
      const s = await get();
      const t = T0 + 50 * DAY;
      const rich = await approved(s, id("rich"), { data: { phases: [{ title: "Gold", text: "x", days: 2, rewards: [{ kind: "credits", count: 60_000 }] }] } });
      expect(await startProblem(s, rich, 50_000)).toMatch(/cannot start: its phases pay 60,000 credits' worth/);
      await armArc(s, rich, "operator", iso(t));
      await clock(t + MIN);
      await clock(t + 2 * MIN);
      expect(await statusOf(rich.id)).toMatch(/^its phases pay 60,000 credits' worth to one character/);
      expect((await logOf(rich.id)).match(/\[schedule\] waits:/g)).toHaveLength(1);
      await s.setContentState(rich.id, "draft", "operator", iso(t + 3 * MIN));
      await clock(t + 4 * MIN);
      expect(await placeOf(rich.id)).toBe("disarmed");
      expect(await logOf(rich.id)).toContain("[schedule] taken off the roadmap by the clock: it is draft now, no longer approved");
    });

    it("does not start an armed arc the rules in force refuse, writes the reason once, and starts it when they allow", async () => {
      const s = await get();
      const held = await approved(s, id("heldloot"));
      await armArc(s, held, "operator", iso(T0));
      const why = `the arc "${held.title}" places creatures that drop their own loot, and Official gives only what was earned`;
      let refuse = true;
      const blocked: ClockDeps = { ...deps, cannotStart: async () => (refuse ? why : undefined) };
      const tick = async (at: number) => clockArcs(s, at, blocked);
      expect((await tick(T0)).schedule).toEqual([]);
      expect(await s.getArcRun(held.id)).toBeUndefined();
      expect(await placeOf(held.id)).toBe("armed");
      expect(await statusOf(held.id)).toBe(why);
      expect((await logOf(held.id)).match(/\[schedule\] waits:/g)).toHaveLength(1);
      expect((await tick(T0 + MIN)).schedule).toEqual([]);
      expect(await statusOf(held.id)).toBe(why);
      expect((await logOf(held.id)).match(/\[schedule\] waits:/g)).toHaveLength(1);
      expect((await s.listNews()).filter((n) => n.sourceId === held.id)).toEqual([]);
      refuse = false;
      expect((await tick(T0 + 2 * MIN)).schedule.map((m) => m.what)).toEqual(["started"]);
      expect(await s.getArcRun(held.id)).toMatchObject({ state: "running" });
    });
  });
}

behaves("the schedule on SQLite", () => openStore({}));
const url = process.env.TEST_DATABASE_URL;
if (url) {
  // A schema of its own: the limit of arcs at once counts every run in the store.
  behaves("the schedule on PostgreSQL", async () => {
    const { default: pg } = await import("pg");
    const schema = `clock_${run.replace(/[^a-z0-9]/g, "")}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create schema if not exists ${schema}`);
    await admin.end();
    const there = new URL(url);
    there.searchParams.set("options", `-c search_path=${schema}`);
    return openStore({ databaseUrl: there.toString() });
  });
} else describe.skip("the schedule on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
