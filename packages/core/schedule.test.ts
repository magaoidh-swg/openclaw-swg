// When an arc may run (conditions.ts and schedule.ts): every kind of requirement against facts,
// unknown facts, min and max, the schedule's fields, the names it holds, and loops.
import { describe, expect, it } from "vitest";
import { ArcProblem } from "./arc.ts";
import { check, followMatch, sentence, type Facts, type RunFact } from "./conditions.ts";
import { checkSchedule, holdNow, loopThrough, mayStart, mustEnd, nextSince, scheduleProblems, scheduleWords, type Other, type Schedule } from "./schedule.ts";

const T0 = Date.parse("2027-03-01T00:00:00.000Z");
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const at = (ms: number) => new Date(ms).toISOString();
const facts = (more: Partial<Facts> = {}): Facts => ({ now: T0, runs: new Map(), eventsInForce: new Set(), ...more });
const ended = (outcome?: string, when = T0 - DAY, endCause = "last_phase"): RunFact => ({ state: "ended", started: at(when - 10 * DAY), ended: at(when), endCause, ...(outcome ? { outcome } : {}) });
const titles = new Map([
  ["smugglers-winter", "Smugglers' Winter"],
  ["winter-fete", "Winter fete"],
]);

describe("each kind of requirement", () => {
  it("a window: not before, and start by", () => {
    expect(check({ kind: "not_before", at: at(T0 + DAY) }, facts())).toEqual({ met: false, why: "not before 2027-03-02 00:00 UTC" });
    expect(check({ kind: "not_before", at: at(T0) }, facts()).met).toBe(true);
    expect(check({ kind: "start_by", at: at(T0 - MIN) }, facts())).toEqual({ met: false, why: "its start by date (2027-02-28 23:59 UTC) has passed" });
    expect(check({ kind: "start_by", at: at(T0) }, facts()).met).toBe(true);
  });

  it("players online: at least, at most, both, for so many minutes; unknown is never taken for true", () => {
    const c = { kind: "players", min: 3, minutes: 10 } as const;
    expect(check(c, facts())).toEqual({ met: "unknown", why: "it is not known who is online" });
    expect(check(c, facts({ online: 2 }))).toEqual({ met: false, why: "2 characters online, and it needs at least 3 characters" });
    expect(check(c, facts({ online: 3 }))).toEqual({ met: false, why: "at least 3 characters online for 10 minutes: so far for 0 minutes" });
    expect(check(c, facts({ online: 3, since: { players: T0 - 4 * MIN } })).met).toBe(false);
    expect(check(c, facts({ online: 5, since: { players: T0 - 10 * MIN } })).met).toBe(true);
    const quiet = { kind: "players", max: 20, minutes: 0 } as const;
    expect(check(quiet, facts({ online: 21 }))).toEqual({ met: false, why: "21 characters online, and it needs at most 20 characters" });
    expect(check(quiet, facts({ online: 0, since: { players: T0 } })).met).toBe(true);
    expect(check({ kind: "players", min: 3, max: 20, minutes: 0 }, facts({ online: 1 }))).toEqual({ met: false, why: "1 character online, and it needs 3 to 20 characters" });
    expect(sentence({ kind: "players", min: 1, minutes: 1 })).toBe("at least 1 character online, for 1 minute");
  });

  it("follows: an arc ended, with an outcome it names, after some days; any one of several", () => {
    const runs = new Map<string, RunFact>([["smugglers-winter", ended("driven-out", T0 - 2 * DAY)]]);
    expect(check({ kind: "follows", arcs: ["smugglers-winter"] }, facts({ runs, titles })).met).toBe(true);
    expect(check({ kind: "follows", arcs: ["smugglers-winter"], outcomes: ["driven-out"] }, facts({ runs })).met).toBe(true);
    expect(check({ kind: "follows", arcs: ["smugglers-winter"], outcomes: ["entrenched"] }, facts({ runs, titles }))).toEqual({ met: false, why: "Smugglers' Winter ended with driven-out" });
    expect(check({ kind: "follows", arcs: ["smugglers-winter"], afterDays: 3 }, facts({ runs, titles }))).toEqual({ met: false, why: "3 days after Smugglers' Winter ended: from 2027-03-02 00:00 UTC" });
    expect(check({ kind: "follows", arcs: ["smugglers-winter"], afterDays: 2 }, facts({ runs })).met).toBe(true);
    expect(check({ kind: "follows", arcs: ["the-reprisal"] }, facts({ titles }))).toEqual({ met: false, why: "the-reprisal has not ended" });
    // a join: either one
    const join = { kind: "follows", arcs: ["the-reprisal", "the-port"] } as const;
    expect(check(join, facts({ runs: new Map([["the-port", ended()]]) })).met).toBe(true);
    expect(check(join, facts({ runs: new Map([["the-reprisal", { state: "running", started: at(T0) }]]) }))).toEqual({ met: false, why: "the-reprisal or the-port has not ended" });
    expect(sentence({ kind: "follows", arcs: ["smugglers-winter"], outcomes: ["driven-out"], afterDays: 3 }, { titles })).toBe("after Smugglers' Winter ended with driven-out, and 3 days more");
  });

  it("follows: a cancelled or expired arc counts only when the follower names it", () => {
    const cancelled: RunFact = { state: "cancelled", started: at(T0 - DAY), ended: at(T0), endCause: "cancelled" };
    const expired = ended(undefined, T0, "expired");
    expect(followMatch(cancelled, undefined)).toBe(false);
    expect(followMatch(cancelled, ["cancelled"])).toBe(true);
    expect(followMatch(expired, ["held"])).toBe(false);
    expect(followMatch(expired, ["expired"])).toBe(true);
    expect(followMatch({ state: "ended", started: at(T0), ended: at(T0) }, undefined)).toBe(true);
    expect(followMatch({ state: "ended", started: at(T0), ended: at(T0) }, ["held"])).toBe(false);
    expect(followMatch({ state: "running", started: at(T0) }, undefined)).toBeUndefined();
    expect(followMatch(undefined, undefined)).toBeUndefined();
  });

  it("not with another arc, during an event, and the ends", () => {
    const running = new Map<string, RunFact>([["the-long-dark", { state: "suspended", started: at(T0 - DAY) }]]);
    expect(check({ kind: "not_with", arcs: ["the-long-dark"] }, facts({ runs: running }))).toEqual({ met: false, why: "the-long-dark is running" });
    expect(check({ kind: "not_with", arcs: ["the-long-dark"] }, facts()).met).toBe(true);
    expect(check({ kind: "during", event: "winter-fete" }, facts({ titles }))).toEqual({ met: false, why: "the event Winter fete is not in force" });
    expect(check({ kind: "during", event: "winter-fete" }, facts({ eventsInForce: new Set(["winter-fete"]) })).met).toBe(true);
    expect(check({ kind: "end_by", at: at(T0) }, facts()).met).toBe(false);
    expect(check({ kind: "max_days", days: 30 }, facts({ self: { state: "running", started: at(T0 - 30 * DAY) } }))).toEqual({ met: false, why: "it has run its 30 days at most" });
    expect(check({ kind: "max_days", days: 30 }, facts({ self: { state: "suspended", started: at(T0 - 29 * DAY) } })).met).toBe(true);
    expect(check({ kind: "hold", playersBelow: 2, minutes: 15 }, facts())).toEqual({ met: "unknown", why: "it is not known who is online" });
    expect(check({ kind: "hold", playersBelow: 2, minutes: 15 }, facts({ online: 1, since: { hold: T0 - 15 * MIN } })).met).toBe(false);
    expect(check({ kind: "hold", playersBelow: 2, minutes: 15 }, facts({ online: 1, since: { hold: T0 - 5 * MIN } })).met).toBe(true);
  });
});

describe("the schedule's fields", () => {
  const schedule = (raw: Record<string, unknown>, starts?: string, ends?: string) => checkSchedule({ schedule: raw }, starts, ends);
  const refused = (raw: Record<string, unknown>, starts?: string, ends?: string) => {
    try {
      schedule(raw, starts, ends);
      return "";
    } catch (e) {
      return e instanceof ArcProblem ? e.message : String(e);
    }
  };

  it("reads every field, with numbers given as text, and the content's dates as not before and end by", () => {
    const s = schedule(
      { startBy: "2027-03-10T00:00:00Z", maxDays: "30", players: { min: 3 }, follows: [{ arc: "smugglers-winter", outcomes: ["driven-out"], afterDays: 3 }, { arc: ["a-one", "a-two"] }], notWith: ["the-long-dark"], during: "winter-fete", endsWithEvent: true, hold: { playersBelow: 2 }, repeat: "yearly" },
      "2027-03-01T00:00:00.000Z",
      "2027-04-15T00:00:00.000Z",
    );
    expect(s).toEqual({
      notBefore: "2027-03-01T00:00:00.000Z",
      endBy: "2027-04-15T00:00:00.000Z",
      startBy: "2027-03-10T00:00:00.000Z",
      maxDays: 30,
      players: { min: 3, minutes: 10 },
      follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"], afterDays: 3 }, { arc: ["a-one", "a-two"] }],
      notWith: ["the-long-dark"],
      during: "winter-fete",
      endsWithEvent: true,
      hold: { playersBelow: 2, minutes: 10 },
      repeat: "yearly",
    });
    expect(checkSchedule({}, undefined, undefined)).toEqual({});
    expect(scheduleWords(s, { titles })).toEqual([
      "starts not before 2027-03-01 00:00 UTC",
      "starts started by 2027-03-10 00:00 UTC, or it is missed",
      "starts after Smugglers' Winter ended with driven-out, and 3 days more",
      "starts after a-one or a-two ended",
      "starts not while the-long-dark runs",
      "starts while the event Winter fete is in force",
      "starts at least 3 characters online, for 10 minutes",
      "it expires at 2027-04-15 00:00 UTC",
      "it expires 30 days after it started",
      "it expires when the event Winter fete ends",
      "it stands still while fewer than 2 characters are online for 10 minutes",
      "when it is over, next year's draft is written",
    ]);
  });

  it("refuses dates out of order, numbers out of range, and what a schedule does not say", () => {
    expect(refused({ startBy: "2027-02-01T00:00:00Z" }, "2027-03-01T00:00:00.000Z")).toBe("schedule.startBy (start by) is before not before: the window would never open");
    expect(refused({ startBy: "2027-03-10T00:00:00Z" }, undefined, "2027-03-05T00:00:00.000Z")).toBe("ends (end by) is before start by: it could expire before it may start");
    expect(refused({ startBy: "soon" })).toContain("a date and time");
    expect(refused({ maxDays: 0 })).toBe("schedule.maxDays (at most days): a whole number from 1 to 365");
    expect(refused({ players: { min: 5, max: 2 } })).toBe("schedule.players: min is above max");
    expect(refused({ players: {} })).toBe("schedule.players: give min, max or both");
    expect(refused({ follows: [{ arc: "Not An Id" }] })).toContain("is not an arc's id");
    expect(refused({ follows: [{ arc: "a-one", outcomes: ["Held!"] }] })).toContain("is not an outcome's id");
    expect(refused({ endsWithEvent: true })).toBe("schedule.endsWithEvent: name the event (during)");
    expect(refused({ repeat: "weekly" })).toBe('schedule.repeat: "yearly", or nothing');
    expect(refused({ startsAt: "x" })).toBe("schedule: startsAt is not something a schedule says");
    expect(() => checkSchedule({ schedule: {} }, undefined, undefined, [{ title: "A", text: "x", days: 3, atLeastDays: 5 }])).toThrow("phase 1 atLeastDays: more than its 3 day(s)");
  });
});

describe("the names a schedule holds", () => {
  const OTHERS: Other[] = [
    { id: "smugglers-winter", kind: "arc", state: "approved", title: "Smugglers' Winter", outcomes: ["driven-out", "entrenched"] },
    { id: "the-reprisal", kind: "arc", state: "approved", title: "The Reprisal", follows: ["smugglers-winter"] },
    { id: "the-reckoning", kind: "arc", state: "draft", title: "The Reckoning", follows: ["the-reprisal"] },
    { id: "old-tale", kind: "arc", state: "archived", title: "An Old Tale", follows: ["smugglers-winter"] },
    { id: "winter-fete", kind: "event", state: "approved", title: "Winter fete" },
    { id: "kira-cast", kind: "cast", state: "approved", title: "Kira" },
  ];
  const s = (raw: Record<string, unknown>): Schedule => checkSchedule({ schedule: raw }, undefined, undefined);

  it("accepts arcs and outcomes that exist, and the special outcomes expired and cancelled", () => {
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "smugglers-winter", outcomes: ["entrenched", "expired"], afterDays: 7 }], during: "winter-fete" }), OTHERS, { existing: true })).toEqual([]);
  });

  it("refuses an outcome the followed arc does not name, an event that is not one, and on approval a missing arc", () => {
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "smugglers-winter", outcomes: ["won"] }] }), OTHERS, { existing: false })).toEqual(["it follows smugglers-winter (\"Smugglers' Winter\") with won, which is not one of its outcomes (driven-out, entrenched)"]);
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "the-reprisal", outcomes: ["held"] }] }), OTHERS, { existing: false })).toEqual(['it follows the-reprisal ("The Reprisal") with held, which names no outcomes']);
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "no-such-arc" }] }), OTHERS, { existing: false })).toEqual([]);
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "no-such-arc" }] }), OTHERS, { existing: true })).toEqual(["it follows no-such-arc, and the canon has no arc no-such-arc"]);
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "kira-cast" }] }), OTHERS, { existing: false })).toEqual(["it follows kira-cast, which is a cast, not an arc"]);
    expect(scheduleProblems("the-port", s({ during: "kira-cast" }), OTHERS, { existing: false })).toEqual(["during names kira-cast, which is a cast, not an event"]);
    expect(scheduleProblems("the-port", s({ notWith: ["no-such-arc"] }), OTHERS, { existing: true })).toEqual(["notWith names no-such-arc, and the canon has no arc no-such-arc"]);
    expect(scheduleProblems("the-port", s({ follows: [{ arc: "old-tale" }] }), OTHERS, { existing: true })).toEqual(['it follows old-tale ("An Old Tale"), which is archived: it would never start']);
  });

  it("refuses a chain that comes back to the arc, naming the loop", () => {
    // smugglers-winter is made to follow the reckoning, which follows the reprisal, which follows smugglers-winter
    expect(scheduleProblems("smugglers-winter", s({ follows: [{ arc: "the-reckoning" }] }), OTHERS, { existing: true })).toEqual([
      "the arcs it follows come back to it: smugglers-winter → the-reckoning → the-reprisal → smugglers-winter. A chain that loops would wait forever",
    ]);
    expect(scheduleProblems("a-self", s({ follows: [{ arc: "a-self" }] }), OTHERS, { existing: false })[0]).toBe("it follows itself (a-self)");
    // an archived arc is no part of a chain
    expect(loopThrough("smugglers-winter", ["old-tale"], OTHERS)).toBeUndefined();
    expect(loopThrough("the-reckoning", ["the-reprisal"], OTHERS)).toBeUndefined();
  });
});

describe("the clock's decisions, from the facts", () => {
  const sched: Schedule = { notBefore: at(T0), startBy: at(T0 + 10 * DAY), endBy: at(T0 + 40 * DAY), maxDays: 30, players: { min: 3, minutes: 10 }, follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"], afterDays: 3 }], notWith: ["the-long-dark"] };

  it("waits, with every reason, while the window has not opened or a requirement is not met", () => {
    expect(mayStart(sched, facts({ now: T0 - DAY }))).toMatchObject({ what: "wait", open: false });
    const waiting = mayStart(sched, facts({ titles }));
    expect(waiting).toEqual({ what: "wait", open: true, why: ["Smugglers' Winter has not ended", "it is not known who is online"] });
    const ready = facts({ now: T0 + 5 * DAY, online: 4, since: { players: T0 + 5 * DAY - 11 * MIN }, runs: new Map([["smugglers-winter", ended("driven-out", T0 + DAY)]]) });
    expect(mayStart(sched, ready)).toEqual({ what: "start" });
    expect(mayStart(sched, { ...ready, runs: new Map([...ready.runs, ["the-long-dark", { state: "running", started: at(T0) }]]) })).toEqual({ what: "wait", open: true, why: ["the-long-dark is running"] });
  });

  it("is missed when its window closed, or the arc it follows ended another way", () => {
    expect(mayStart(sched, facts({ now: T0 + 11 * DAY }))).toEqual({ what: "missed", why: "its window closed at " + at(T0 + 10 * DAY).slice(0, 16).replace("T", " ") + " UTC before it started" });
    expect(mayStart(sched, facts({ titles, runs: new Map([["smugglers-winter", ended("entrenched")]]) }))).toEqual({ what: "missed", why: "Smugglers' Winter ended with entrenched" });
    expect(mayStart({ endBy: at(T0) }, facts())).toEqual({ what: "missed", why: "its end by date passed before it started" });
    expect(mayStart({}, facts())).toEqual({ what: "start" });
  });

  it("ends by its date, its most days, or its event; holds and releases only on a known count", () => {
    const self: RunFact = { state: "running", started: at(T0) };
    expect(mustEnd(sched, facts({ now: T0 + 30 * DAY, self }))).toEqual({ cause: "expired", why: "it has run its 30 days at most" });
    expect(mustEnd(sched, facts({ now: T0 + 40 * DAY, self }))?.cause).toBe("expired");
    expect(mustEnd(sched, facts({ now: T0 + DAY, self }))).toBeUndefined();
    expect(mustEnd({ during: "winter-fete", endsWithEvent: true }, facts({ self, titles }))).toEqual({ cause: "event", why: "the event Winter fete is not in force" });
    const hold: Schedule = { hold: { playersBelow: 2, minutes: 15 } };
    expect(holdNow(hold, facts({ self }), false)).toBeUndefined();
    expect(holdNow(hold, facts({ online: 0, since: { hold: T0 - 15 * MIN } }), false)).toBe("hold");
    expect(holdNow(hold, facts({ online: 0, since: { hold: T0 - 5 * MIN } }), false)).toBeUndefined();
    expect(holdNow(hold, facts({ online: 3, since: { back: T0 - 15 * MIN } }), true)).toBe("release");
    expect(holdNow(hold, facts({ online: 3, since: { back: T0 - 1 * MIN } }), true)).toBeUndefined();
    expect(holdNow(hold, facts(), true)).toBeUndefined();
  });

  it("keeps since when a timed requirement holds, from the first look it does, and forgets it when it stops; unknown changes nothing", () => {
    const s: Schedule = { players: { min: 3, minutes: 10 }, hold: { playersBelow: 2, minutes: 5 } };
    expect(nextSince(s, facts({ online: 4 }))).toEqual({ players: T0, back: T0 });
    expect(nextSince(s, facts({ online: 4, since: { players: T0 - 7 * MIN, back: T0 - DAY } }))).toEqual({ players: T0 - 7 * MIN, back: T0 - DAY });
    expect(nextSince(s, facts({ online: 1, since: { players: T0 - 7 * MIN } }))).toEqual({ hold: T0 });
    expect(nextSince(s, facts({ since: { players: T0 - 7 * MIN } }))).toEqual({ players: T0 - 7 * MIN });
  });
});
