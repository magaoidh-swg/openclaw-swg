// One vocabulary of when for a theme, a server event and an arc (when.ts, issue #495): the shared check of
// a schedule, and the one function that says whether an entry is in force. The clock that ends an event is
// when-clock.test.ts; the whole path with the made-up game is drivers/swg-source/story.test.ts.
import { describe, expect, it } from "vitest";
import { ArcProblem } from "./arc.ts";
import type { RunFact } from "./conditions.ts";
import { checkContent, datesLabel, formatContentLine } from "./content.ts";
import { checkSchedule } from "./schedule.ts";
import type { Content } from "./store.ts";
import { ARC_OWN, checkWhen, EVENT_LOOKAHEAD_MS, forceWords, inForce, TIMED_KINDS, toldAs, WHEN_WORDS, whenOf, WhenProblem, whenWords, windowNow, windows, wordsOf, type Force } from "./when.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

const entry = (more: Partial<Content> & { schedule?: Record<string, unknown> } = {}): Content => {
  const { schedule, ...rest } = more;
  return { id: "the-fete", kind: "event", title: "The fete", summary: "Lanterns.", text: "Come.", data: JSON.stringify(schedule ? { schedule } : {}), state: "approved", author: "human", created: "", updated: "", version: 1, ...rest } as Content;
};
const event = (starts: string, ends: string | undefined, schedule?: Record<string, unknown>, more: Partial<Content> = {}) => entry({ starts: iso(at(starts)), ...(ends ? { ends: iso(at(ends)) } : {}), ...(schedule ? { schedule } : {}), ...more });
const stateAt = (c: Content, when: string) => inForce(c, at(when)).state;

describe("the words of when, and who takes each", () => {
  it("every word names the kinds that take it; an arc alone keeps what belongs to something that starts once", () => {
    expect([...TIMED_KINDS]).toEqual(["theme", "event", "arc"]);
    expect(wordsOf("event")).toEqual(["repeat"]);
    expect(wordsOf("theme")).toEqual(["repeat", "during", "with", "follows", "maxDays", "until"]);
    expect(wordsOf("arc")).toEqual(["repeat", "during", "follows", "maxDays", "endsWithEvent", "startBy", "players", "notWith", "hold"]);
    for (const word of ARC_OWN) expect(WHEN_WORDS[word]).toEqual(["arc"]);
  });

  it("an event takes its dates and every year, and is refused each other word in a sentence that says which kinds take it", () => {
    expect(checkWhen("event", {}, "2026-12-20T00:00:00.000Z", undefined)).toEqual({ notBefore: "2026-12-20T00:00:00.000Z" });
    expect(checkWhen("event", { schedule: { repeat: "yearly" } }, "2026-12-20T00:00:00.000Z", "2027-01-06T00:00:00.000Z")).toEqual({ notBefore: "2026-12-20T00:00:00.000Z", endBy: "2027-01-06T00:00:00.000Z", repeat: "yearly" });
    const refused = (schedule: Record<string, unknown>) => {
      try {
        checkWhen("event", { schedule }, "2026-12-20T00:00:00.000Z", "2027-01-06T00:00:00.000Z");
      } catch (e) {
        expect(e).toBeInstanceOf(WhenProblem);
        return (e as Error).message;
      }
      return "taken";
    };
    expect(refused({ hold: { playersBelow: 3 } })).toBe("schedule.hold: a server event does not take it; only an arc does. The schedule of a server event takes repeat");
    expect(refused({ during: "winter-fete" })).toBe("schedule.during: a server event does not take it; only a theme and an arc do. The schedule of a server event takes repeat");
    expect(refused({ with: "the-raids" })).toBe("schedule.with: a server event does not take it; only a theme does. The schedule of a server event takes repeat");
    for (const word of ["during", "with", "follows", "maxDays", "until", "endsWithEvent", "startBy", "players", "notWith", "hold"]) expect(refused({ [word]: 1 }), word).toMatch(new RegExp(`^schedule\\.${word}: a server event does not take it; only `));
    expect(refused({ every: "year" })).toBe("schedule: every is not something a schedule says. The schedule of a server event takes repeat");
    expect(refused({ repeat: "monthly" })).toBe('schedule.repeat: "yearly", or nothing');
    expect(() => checkWhen("event", { schedule: "yearly" }, "2026-12-20T00:00:00.000Z", undefined)).toThrow(/data.schedule: an object of when a server event is in force/);
  });

  it("what comes back by itself needs both ends of its window, and a window shorter than the year", () => {
    expect(() => checkWhen("event", { schedule: { repeat: "yearly" } }, "2026-12-20T00:00:00.000Z", undefined)).toThrow(/a server event that comes back every year needs starts and ends: the window between them is what comes back/);
    expect(() => checkWhen("event", { schedule: { repeat: "yearly" } }, "2026-12-20T00:00:00.000Z", "2027-12-20T00:00:00.000Z")).toThrow(/lasts less than a year: its window \(2026-12-20 00:00 UTC to 2027-12-20 00:00 UTC\) would run into itself/);
    expect(checkWhen("event", { schedule: { repeat: "yearly" } }, "2026-12-20T00:00:00.000Z", "2027-12-19T00:00:00.000Z").repeat).toBe("yearly");
    // an arc's every year is next year's draft: it needs no window
    expect(checkSchedule({ schedule: { repeat: "yearly" } }, undefined, undefined)).toEqual({ repeat: "yearly" });
  });

  it("a save of an event is the same check: its schedule is read strictly", () => {
    const fete = { kind: "event", title: "The fete", summary: "Lanterns.", text: "Come.", starts: "2026-12-20T00:00:00Z", ends: "2027-01-06T00:00:00Z" };
    expect(JSON.parse(checkContent({ ...fete, data: { schedule: { repeat: "yearly" } } }, "the-fete").data)).toEqual({ schedule: { repeat: "yearly" } });
    expect(() => checkContent({ ...fete, data: { schedule: { startBy: "2026-12-25T00:00:00Z" } } }, "the-fete")).toThrow(/schedule.startBy: a server event does not take it; only an arc does/);
    expect(() => checkContent({ ...fete, ends: undefined, data: { schedule: { repeat: "yearly" } } }, "the-fete")).toThrow(/needs starts and ends/);
    // a holiday and attendance repeat with it
    expect(() => checkContent({ ...fete, data: { holiday: "lifeday", schedule: { repeat: "yearly" } } }, "the-fete")).not.toThrow();
  });

  it("an arc's schedule is the shared part and its own, with the sentences it always had", () => {
    const full = { startBy: "2027-03-10T00:00:00Z", maxDays: 14, players: { min: 3 }, follows: [{ arc: "smugglers-winter", outcomes: ["driven-out"], afterDays: 2 }], notWith: ["the-port"], during: "winter-fete", endsWithEvent: true, hold: { playersBelow: 2 }, repeat: "yearly" };
    expect(checkSchedule({ schedule: full }, "2027-03-01T00:00:00.000Z", "2027-04-01T00:00:00.000Z")).toEqual({
      notBefore: "2027-03-01T00:00:00.000Z",
      endBy: "2027-04-01T00:00:00.000Z",
      startBy: "2027-03-10T00:00:00.000Z",
      maxDays: 14,
      players: { min: 3, minutes: 10 },
      follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"], afterDays: 2 }],
      notWith: ["the-port"],
      during: "winter-fete",
      endsWithEvent: true,
      hold: { playersBelow: 2, minutes: 10 },
      repeat: "yearly",
    });
    // the shared part's refusals are an arc's problems, in the same words
    expect(() => checkSchedule({ schedule: { maxDays: 999 } }, undefined, undefined)).toThrow(ArcProblem);
    expect(() => checkSchedule({ schedule: { maxDays: 999 } }, undefined, undefined)).toThrow("schedule.maxDays (at most days): a whole number from 1 to 365");
    expect(() => checkSchedule({ schedule: { follows: [{ arc: "x" }] } }, undefined, undefined)).toThrow("schedule.follows 1 arc: x is not an arc's id");
    expect(() => checkSchedule({ schedule: { tempo: "fast" } }, undefined, undefined)).toThrow("schedule: tempo is not something a schedule says");
    expect(() => checkSchedule({ schedule: [] }, undefined, undefined)).toThrow("data.schedule: an object of when the arc runs");
    // the two words that are a theme's alone
    expect(() => checkSchedule({ schedule: { with: "the-raids" } }, undefined, undefined)).toThrow(/schedule.with: an arc does not take it; only a theme does/);
    expect(() => checkSchedule({ schedule: { until: { kind: "resource", type: "Oxaxis" } } }, undefined, undefined)).toThrow(/schedule.until: an arc does not take it; only a theme does/);
  });

  it("a theme takes its six words, and none of an arc's own", () => {
    const when = checkWhen("theme", { schedule: { repeat: "yearly", during: "winter-fete", with: "the-raids", follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"] }], maxDays: 30, until: { kind: "resource", type: "Oxaxis", planet: "Naboo" } } }, "2026-12-20T00:00:00.000Z", "2027-01-06T00:00:00.000Z");
    expect(when).toEqual({ notBefore: "2026-12-20T00:00:00.000Z", endBy: "2027-01-06T00:00:00.000Z", repeat: "yearly", during: "winter-fete", with: "the-raids", follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"] }], maxDays: 30, until: { kind: "resource", type: "Oxaxis", planet: "naboo" } });
    expect(checkWhen("theme", {}, undefined, undefined)).toEqual({});
    for (const word of ARC_OWN) expect(() => checkWhen("theme", { schedule: { [word]: 1 } }, undefined, undefined), word).toThrow(new RegExp(`schedule\\.${word}: a theme does not take it; only an arc does`));
    expect(() => checkWhen("theme", { schedule: { maxDays: 30 } }, undefined, undefined)).toThrow(/for a theme, the days it stays in force after the arc it follows ended/);
    expect(() => checkWhen("theme", { schedule: { with: "x" } }, undefined, undefined)).toThrow(/schedule.with: the id of an arc of the lore/);
    expect(() => checkWhen("theme", { schedule: { until: { kind: "resource", type: "{type}" } } }, undefined, undefined)).toThrow(/a slot is for a pattern/);
    expect(() => checkWhen("theme", { schedule: { until: { kind: "weather" } } }, undefined, undefined)).toThrow(/schedule.until kind: resource/);
  });
});

describe("in force: a server event", () => {
  it("is coming, then in force, then over for good: by its dates, with nobody touching it", () => {
    const fete = event("2026-12-20T18:00:00Z", "2026-12-20T18:05:00Z");
    expect(inForce(fete, at("2026-12-20T17:59:59Z"))).toEqual({ state: "coming", from: at("2026-12-20T18:00:00Z"), to: at("2026-12-20T18:05:00Z") });
    expect(inForce(fete, at("2026-12-20T18:00:00Z"))).toEqual({ state: "in_force", from: at("2026-12-20T18:00:00Z"), to: at("2026-12-20T18:05:00Z") });
    expect(stateAt(fete, "2026-12-20T18:04:59Z")).toBe("in_force");
    expect(inForce(fete, at("2026-12-20T18:05:00Z"))).toEqual({ state: "over", since: at("2026-12-20T18:05:00Z"), why: "its time ended 2026-12-20 18:05 UTC, and it does not repeat" });
    // with no end it is in force from its start, and never over
    expect(inForce(event("2026-12-20T18:00:00Z", undefined), at("2031-01-01T00:00:00Z"))).toEqual({ state: "in_force", from: at("2026-12-20T18:00:00Z") });
  });

  it("with every year, is told, runs, is out of its time, and runs again a year later, and is never over", () => {
    const fete = event("2026-12-20T18:00:00Z", "2026-12-20T18:05:00Z", { repeat: "yearly" });
    const told = (when: string) => toldAs(inForce(fete, at(when)), at(when));
    expect(told("2026-12-01T00:00:00Z")).toBeUndefined();
    expect(told("2026-12-10T00:00:00Z")).toBe("upcoming");
    expect(told("2026-12-20T18:02:00Z")).toBe("running");
    expect(inForce(fete, at("2026-12-20T18:05:00Z"))).toEqual({ state: "out", until: at("2027-12-20T18:00:00Z"), to: at("2027-12-20T18:05:00Z"), why: "out of its time until 2027-12-20 18:00 UTC: it comes back every year" });
    expect(told("2027-06-01T00:00:00Z")).toBeUndefined();
    // two weeks before the next window it is told again, with that window's dates
    expect(told("2027-12-10T00:00:00Z")).toBe("upcoming");
    expect(windowNow(inForce(fete, at("2027-12-10T00:00:00Z")))).toEqual({ from: at("2027-12-20T18:00:00Z"), to: at("2027-12-20T18:05:00Z") });
    expect(inForce(fete, at("2027-12-20T18:02:00Z"))).toEqual({ state: "in_force", from: at("2027-12-20T18:00:00Z"), to: at("2027-12-20T18:05:00Z") });
    expect(stateAt(fete, "2027-12-20T18:05:00Z")).toBe("out");
    expect(stateAt(fete, "2046-12-20T18:02:00Z")).toBe("in_force");
    // before its first window it is coming, not out: there was no window before the one it was approved with
    expect(stateAt(fete, "2025-12-20T18:02:00Z")).toBe("coming");
  });

  it("a window over the new year is one window", () => {
    const season = event("2026-12-20T00:00:00Z", "2027-01-06T00:00:00Z", { repeat: "yearly" });
    expect(inForce(season, at("2026-12-31T23:59:59Z"))).toEqual({ state: "in_force", from: at("2026-12-20T00:00:00Z"), to: at("2027-01-06T00:00:00Z") });
    expect(inForce(season, at("2027-01-01T00:00:00Z"))).toEqual({ state: "in_force", from: at("2026-12-20T00:00:00Z"), to: at("2027-01-06T00:00:00Z") });
    expect(inForce(season, at("2027-01-06T00:00:00Z"))).toMatchObject({ state: "out", until: at("2027-12-20T00:00:00Z") });
    expect(inForce(season, at("2028-01-03T00:00:00Z"))).toEqual({ state: "in_force", from: at("2027-12-20T00:00:00Z"), to: at("2028-01-06T00:00:00Z") });
    // the windows of two years, as the Roadmap asks for them: the one that began the year before reaches into the first
    expect(windows(whenOf(season).when ?? {}, at("2027-01-01T00:00:00Z"), at("2028-12-31T23:59:59Z"))).toEqual([
      { from: at("2026-12-20T00:00:00Z"), to: at("2027-01-06T00:00:00Z") },
      { from: at("2027-12-20T00:00:00Z"), to: at("2028-01-06T00:00:00Z") },
      { from: at("2028-12-20T00:00:00Z"), to: at("2029-01-06T00:00:00Z") },
    ]);
    // one that does not repeat has its one window, in the years it touches and no other
    const once = whenOf(event("2026-12-20T00:00:00Z", "2027-01-06T00:00:00Z")).when ?? {};
    expect(windows(once, at("2027-01-01T00:00:00Z"), at("2027-12-31T23:59:59Z"))).toEqual([{ from: at("2026-12-20T00:00:00Z"), to: at("2027-01-06T00:00:00Z") }]);
    expect(windows(once, at("2028-01-01T00:00:00Z"), at("2028-12-31T23:59:59Z"))).toEqual([]);
  });

  it("29 February comes back on the 28th, and on the 29th again four years on", () => {
    const leap = event("2028-02-29T10:00:00Z", "2028-02-29T20:00:00Z", { repeat: "yearly" });
    expect(inForce(leap, at("2029-02-28T12:00:00Z"))).toEqual({ state: "in_force", from: at("2029-02-28T10:00:00Z"), to: at("2029-02-28T20:00:00Z") });
    expect(stateAt(leap, "2029-03-01T12:00:00Z")).toBe("out");
    expect(inForce(leap, at("2032-02-29T12:00:00Z"))).toEqual({ state: "in_force", from: at("2032-02-29T10:00:00Z"), to: at("2032-02-29T20:00:00Z") });
    // a window from the 28th into the 29th keeps its length in a year without a 29th, and is never turned around
    const night = event("2028-02-28T20:00:00Z", "2028-02-29T02:00:00Z", { repeat: "yearly" });
    expect(inForce(night, at("2029-02-28T21:00:00Z"))).toEqual({ state: "in_force", from: at("2029-02-28T20:00:00Z"), to: at("2029-03-01T02:00:00Z") });
  });

  it("is told to agents as it was before for an event that existed: running in its dates, upcoming two weeks ahead, not at all after", () => {
    // what `lore` and `situation` said of an event with dates before this function (appliesNow of content.ts)
    const before = (c: Content, now: number): "running" | "upcoming" | undefined => {
      const starts = Date.parse(c.starts ?? "");
      const ends = c.ends ? Date.parse(c.ends) : Number.NaN;
      if (!Number.isNaN(ends) && ends < now) return undefined;
      if (starts <= now) return "running";
      return starts - now <= EVENT_LOOKAHEAD_MS ? "upcoming" : undefined;
    };
    const T = at("2026-12-20T18:00:00Z");
    for (const state of ["approved", "active"] as const) {
      for (const ends of [undefined, "2026-12-21T18:00:00Z"]) {
        const c = event("2026-12-20T18:00:00Z", ends, undefined, { state });
        for (const now of [T - 30 * DAY, T - 14 * DAY - 1, T - 14 * DAY, T - MIN, T, T + MIN, T + DAY - 1, T + DAY + 1, T + 400 * DAY]) expect(toldAs(inForce(c, now), now), `${state} ${ends} ${iso(now)}`).toBe(before(c, now));
      }
    }
    // its line is the same line
    const c = event("2026-12-20T18:00:00Z", "2026-12-21T18:00:00Z");
    expect(formatContentLine(c, windowNow(inForce(c, T)))).toBe(formatContentLine(c));
    expect(formatContentLine(c)).toBe("the-fete  [event] The fete (2026-12-20T18:00Z to 2026-12-21T18:00Z): Lanterns.");
    // one that comes back says so, with the dates of the window it is in
    const yearly = event("2026-12-20T18:00:00Z", "2026-12-21T18:00:00Z", { repeat: "yearly" });
    expect(datesLabel(yearly, windowNow(inForce(yearly, T + 365 * DAY)))).toBe(" (2027-12-20T18:00Z to 2027-12-21T18:00Z, every year)");
  });

  it("is not in force outside the lore: a draft and an archived event are out of it, an ended one is over", () => {
    const now = at("2026-12-20T18:02:00Z");
    const during = (state: Content["state"]) => inForce(event("2026-12-20T18:00:00Z", "2026-12-20T18:05:00Z", undefined, { state }), now);
    expect(during("approved").state).toBe("in_force");
    expect(during("active").state).toBe("in_force");
    expect(during("draft")).toEqual({ state: "out", why: "it is a draft: a person approves it first" });
    expect(during("archived")).toEqual({ state: "out", why: "it is archived" });
    expect(during("ended")).toEqual({ state: "over", why: "it has ended" });
  });

  it("what cannot be read is unknown, and unknown is not in force", () => {
    const now = at("2026-12-20T18:02:00Z");
    // a schedule the check refuses: kept from before an event's data was read
    const odd = inForce(event("2026-12-20T18:00:00Z", "2026-12-20T18:05:00Z", { hold: { playersBelow: 3 } }), now);
    expect(odd).toEqual({ state: "unknown", why: "its schedule cannot be read (schedule.hold: a server event does not take it; only an arc does. The schedule of a server event takes repeat)" });
    expect(toldAs(odd, now)).toBeUndefined();
    expect(inForce(entry({ data: "not json", starts: "2026-12-20T18:00:00.000Z" }), now).state).toBe("unknown");
    expect(inForce(entry({}), now)).toEqual({ state: "unknown", why: "it has no starts: a server event says when it begins" });
    expect(inForce(entry({ starts: "soon" }), now)).toEqual({ state: "unknown", why: "its starts is not a date" });
    // and never over: the clock ends nothing it cannot read
    for (const f of [odd, inForce(entry({}), now + 400 * DAY)]) expect(f.state).not.toBe("over");
  });
});

describe("in force: the other kinds", () => {
  const now = at("2027-03-01T00:00:00Z");
  const running: RunFact = { state: "running", started: iso(now - 2 * DAY) };
  const ended = (outcome: string | undefined, when: number, endCause = "last_phase"): RunFact => ({ state: "ended", started: iso(when - 10 * DAY), ended: iso(when), endCause, ...(outcome ? { outcome } : {}) });
  const theme = (schedule: Record<string, unknown> | undefined, more: Partial<Content> = {}) => entry({ id: "the-shortage", kind: "theme", ...(schedule ? { schedule } : {}), ...more });

  it("a kind with no time is in force while it is in the lore", () => {
    for (const kind of ["setting", "cast", "place", "story"] as const) {
      expect(inForce(entry({ kind }), now)).toEqual({ state: "in_force" });
      expect(inForce(entry({ kind, state: "draft" }), now).state).toBe("out");
    }
  });

  it("an arc is in force while its run runs, and over when it has ended", () => {
    const arc = entry({ id: "the-raids", kind: "arc", state: "active" });
    expect(inForce(arc, now)).toEqual({ state: "unknown", why: "its run is not known" });
    expect(inForce(arc, now, { runs: new Map() })).toEqual({ state: "out", why: "it has not started" });
    expect(inForce(arc, now, { runs: new Map([["the-raids", running]]) })).toEqual({ state: "in_force", from: now - 2 * DAY });
    expect(inForce(arc, now, { runs: new Map<string, RunFact>([["the-raids", { ...running, state: "suspended" }]]) }).state).toBe("in_force");
    expect(inForce(arc, now, { runs: new Map([["the-raids", ended("held", now - DAY)]]) })).toEqual({ state: "over", since: now - DAY, why: "its run is over, and an arc runs once" });
  });

  it("a theme with no time is in force always; with dates, by them; with every year, each year", () => {
    expect(inForce(theme(undefined), now)).toEqual({ state: "in_force" });
    const dated = theme(undefined, { starts: "2027-03-10T00:00:00.000Z", ends: "2027-03-20T00:00:00.000Z" });
    expect(stateAt(dated, "2027-03-01T00:00:00Z")).toBe("coming");
    expect(stateAt(dated, "2027-03-15T00:00:00Z")).toBe("in_force");
    expect(stateAt(dated, "2027-03-20T00:00:00Z")).toBe("over");
    // from a date, with no end; and until a date, with no start
    expect(stateAt(theme(undefined, { starts: "2027-03-10T00:00:00.000Z" }), "2030-01-01T00:00:00Z")).toBe("in_force");
    expect(stateAt(theme(undefined, { ends: "2027-03-10T00:00:00.000Z" }), "2027-01-01T00:00:00Z")).toBe("in_force");
    const season = theme({ repeat: "yearly" }, { starts: "2026-12-20T00:00:00.000Z", ends: "2027-01-06T00:00:00.000Z" });
    expect(stateAt(season, "2027-01-02T00:00:00Z")).toBe("in_force");
    expect(inForce(season, at("2027-06-01T00:00:00Z"))).toMatchObject({ state: "out", until: at("2027-12-20T00:00:00Z") });
    expect(stateAt(season, "2028-01-02T00:00:00Z")).toBe("in_force");
  });

  it("a theme during an event is in force exactly while the event is; an event nobody looked up is unknown", () => {
    const t = theme({ during: "winter-fete" });
    expect(inForce(t, now, { eventsInForce: new Set(["winter-fete"]) })).toEqual({ state: "in_force" });
    expect(inForce(t, now, { eventsInForce: new Set(), titles: new Map([["winter-fete", "Winter fete"]]) })).toEqual({ state: "out", why: "the event Winter fete is not in force", by: "event" });
    expect(inForce(t, now)).toEqual({ state: "unknown", why: "it is not known whether the event winter-fete is in force" });
  });

  it("a theme with an arc is in force while that arc runs, and over when it has ended", () => {
    const t = theme({ with: "the-raids" });
    expect(inForce(t, now)).toEqual({ state: "unknown", why: "it is not known whether the-raids runs" });
    expect(inForce(t, now, { runs: new Map() })).toEqual({ state: "out", why: "the-raids has not started", by: "arc" });
    expect(inForce(t, now, { runs: new Map([["the-raids", running]]) })).toEqual({ state: "in_force", from: now - 2 * DAY });
    expect(inForce(t, now, { runs: new Map([["the-raids", ended("held", now - DAY)]]) })).toMatchObject({ state: "over", since: now - DAY });
  });

  it("a theme after an arc is in force from the day it ended with a named outcome, for its days, and over when it ended another way", () => {
    const t = theme({ follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"], afterDays: 2 }], maxDays: 30 });
    const runs = (r?: RunFact) => ({ runs: new Map<string, RunFact>(r ? [["smugglers-winter", r]] : []) });
    expect(inForce(t, now, runs())).toMatchObject({ state: "out", why: "smugglers-winter has not ended" });
    expect(inForce(t, now, runs(running)).state).toBe("out");
    expect(inForce(t, now, runs(ended("driven-out", now - DAY)))).toEqual({ state: "coming", from: now + DAY, to: now + 31 * DAY, by: "arc" });
    expect(inForce(t, now, runs(ended("driven-out", now - 5 * DAY)))).toEqual({ state: "in_force", from: now - 3 * DAY, to: now + 27 * DAY });
    expect(inForce(t, now, runs(ended("driven-out", now - 40 * DAY)))).toMatchObject({ state: "over", since: now - 8 * DAY, why: "its 30 days after smugglers-winter ended are over" });
    expect(inForce(t, now, runs(ended("entrenched", now - DAY)))).toMatchObject({ state: "over" });
    expect(inForce(t, now).state).toBe("unknown");
  });

  it("a theme until a fact of the game is out of force when the fact is true, and unknown with no reading", () => {
    const t = theme({ until: { kind: "resource", type: "Oxaxis" } });
    expect(inForce(t, now)).toEqual({ state: "unknown", why: "the resource report has no reading" });
    expect(inForce(t, now, { resource: () => ({ name: "Oxaxis", planets: ["naboo"], daysLeft: 6 }) })).toEqual({ state: "in_force" });
    expect(inForce(t, now, { resource: () => null })).toEqual({ state: "out", why: "Oxaxis is gone", by: "fact" });
  });

  it("every word a theme holds must hold at once: over first, then its dates, then what is not so, then what nobody could read", () => {
    const both = theme({ during: "winter-fete", with: "the-raids" }, { starts: "2027-02-01T00:00:00.000Z", ends: "2027-04-01T00:00:00.000Z" });
    const facts = { eventsInForce: new Set(["winter-fete"]), runs: new Map([["the-raids", running]]) };
    expect(inForce(both, now, facts)).toEqual({ state: "in_force", from: now - 2 * DAY, to: at("2027-04-01T00:00:00Z") });
    expect(inForce(both, now, { ...facts, eventsInForce: new Set<string>() }).state).toBe("out");
    expect(inForce(both, now, { runs: facts.runs }).state).toBe("unknown");
    expect(inForce(both, at("2027-01-01T00:00:00Z"), facts).state).toBe("coming");
    expect(inForce(both, at("2027-04-01T00:00:00Z"), facts).state).toBe("over");
    expect(inForce(both, now, { ...facts, runs: new Map([["the-raids", ended("held", now - DAY)]]) }).state).toBe("over");
  });
});

describe("the answer in words", () => {
  const all: Force[] = [
    { state: "in_force", from: at("2026-12-20T00:00:00Z"), to: at("2027-01-06T00:00:00Z") },
    { state: "in_force" },
    { state: "coming", from: at("2026-12-20T00:00:00Z") },
    { state: "out", until: at("2027-12-20T00:00:00Z"), why: "x" },
    { state: "out", why: "the event Winter fete is not in force" },
    { state: "over", why: "its time ended 2026-12-20 18:05 UTC, and it does not repeat" },
    { state: "unknown", why: "the resource report has no reading" },
  ];

  it("beside an entry: until when, from when, or why not", () => {
    expect(all.map(forceWords)).toEqual([
      "in force until 2027-01-06",
      "in force",
      "begins 2026-12-20",
      "out of its time: comes back 2027-12-20",
      "not in force: the event Winter fete is not in force",
      "over: its time ended 2026-12-20 18:05 UTC, and it does not repeat",
      "not in force: the resource report has no reading",
    ]);
  });

  it("under a form's dates: what they will do", () => {
    const dates = { notBefore: "2026-12-20T00:00:00.000Z", endBy: "2027-01-06T00:00:00.000Z" };
    expect(whenWords("event", { ...dates, repeat: "yearly" })).toBe("In force each year from 20 December to 6 January (UTC), first on 2026-12-20; it comes back by itself and never ends");
    expect(whenWords("event", dates)).toBe("In force once, from 2026-12-20 00:00 UTC to 2027-01-06 00:00 UTC; then it is ended by the clock");
    expect(whenWords("event", { notBefore: dates.notBefore })).toBe("In force from 2026-12-20 00:00 UTC, with no end");
    expect(whenWords("theme", {})).toBe("No dates");
  });
});
