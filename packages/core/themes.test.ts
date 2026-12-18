// A theme in force (themes.ts, issue #486): its time, the person's switch, how many at once, what the clock
// writes at each turn. With a made-up clock, on both stores.
import { describe, expect, it } from "vitest";
import { checkContent } from "./content.ts";
import { openStore, type Content, type Store, type ThemeTurn } from "./store.ts";
import { clockThemes, inForceOf, standings, standingState, standingWords, THEME_LOOKAHEAD_MS, THEMES_AT_ONCE_DEFAULT, THEMES_AT_ONCE_KEY, themeProblems, themesAtOnce, themesNow, themeSpans, themeTold, timeWords, toldDates } from "./themes.ts";
import type { ResourceFact } from "./conditions.ts";
import { whenOf } from "./when.ts";

const T0 = Date.parse("2026-12-20T18:00:00.000Z");
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/** An entry as the store would hand it back. */
function entry(id: string, o: { kind?: string; state?: string; starts?: number; ends?: number; data?: Record<string, unknown>; planets?: string[]; updated?: number } = {}): Content {
  return {
    id,
    kind: (o.kind ?? "theme") as Content["kind"],
    state: (o.state ?? "approved") as Content["state"],
    title: `The ${id}`,
    summary: "S",
    text: "X",
    data: JSON.stringify(o.data ?? {}),
    author: "human",
    ...(o.starts !== undefined ? { starts: iso(o.starts) } : {}),
    ...(o.ends !== undefined ? { ends: iso(o.ends) } : {}),
    ...(o.planets ? { scope: { planets: o.planets } } : {}),
    created: iso(T0 - 30 * DAY),
    updated: iso(o.updated ?? T0 - 30 * DAY),
    version: 1,
  };
}
const turn = (theme: string, o: Partial<ThemeTurn> = {}): ThemeTurn => ({ theme, on: true, force: "out", updated: iso(T0), ...o });

describe("how a theme stands", () => {
  it("a theme with no time and no record is in force, always: as before it had a time", () => {
    const [s] = standings([entry("mood")], [], {}, T0);
    expect(s).toMatchObject({ inForce: true, on: true, cause: "lore", why: "it has no time, so it is always in force", time: { state: "in_force" } });
    expect(standingWords(s!)).toBe("in force");
    expect(standingState(s!)).toBe("in_force");
    expect(themeTold(s!, T0)).toEqual({ as: "in force", window: {} });
    expect(toldDates(themeTold(s!, T0)!)).toBe("");
    expect(timeWords(entry("mood"))).toBe("always");
  });

  it("by its dates: coming, in force with until when, then over", () => {
    const dated = entry("fete", { starts: T0, ends: T0 + 5 * MIN });
    const at = (now: number) => standings([dated], [], {}, now)[0]!;
    expect(at(T0 - MIN)).toMatchObject({ inForce: false, cause: "date", why: "it begins 2026-12-20 18:00 UTC" });
    expect(standingWords(at(T0 - MIN))).toBe("begins 2026-12-20");
    expect(standingState(at(T0 - MIN))).toBe("coming");
    expect(at(T0)).toMatchObject({ inForce: true, cause: "date", why: "its date has come (2026-12-20 18:00 UTC), until 2026-12-20 18:05 UTC" });
    expect(standingWords(at(T0))).toBe("in force until 2026-12-20");
    expect(toldDates(themeTold(at(T0), T0)!)).toBe(" (until 2026-12-20 18:05 UTC)");
    expect(at(T0 + 5 * MIN)).toMatchObject({ inForce: false, cause: "date", time: { state: "over" } });
    expect(standingWords(at(T0 + 5 * MIN))).toBe("over: its time ended 2026-12-20 18:05 UTC, and it does not repeat");
  });

  it("is told as coming from seven days before its time, never earlier, and not while it is off", () => {
    const dated = entry("fete", { starts: T0, ends: T0 + DAY });
    const at = (now: number, turns: ThemeTurn[] = []) => themeTold(standings([dated], turns, {}, now)[0]!, now);
    expect(at(T0 - THEME_LOOKAHEAD_MS - MIN)).toBeUndefined();
    expect(at(T0 - THEME_LOOKAHEAD_MS)).toEqual({ as: "coming", window: { from: T0, to: T0 + DAY } });
    expect(toldDates(at(T0 - DAY)!)).toBe(" (from 2026-12-20 18:00 UTC until 2026-12-21 18:00 UTC)");
    expect(at(T0 - DAY, [turn("fete", { on: false })])).toBeUndefined();
    expect(at(T0 + DAY)).toBeUndefined();
  });

  it("every year: out of its time between two windows, with the day it comes back", () => {
    const season = entry("winter", { starts: T0, ends: T0 + 17 * DAY, data: { schedule: { repeat: "yearly" } } });
    const at = (now: number) => standings([season], [], {}, now)[0]!;
    expect(at(T0 + DAY)).toMatchObject({ inForce: true, why: "its season has come, until 2027-01-06 18:00 UTC" });
    expect(at(T0 + 60 * DAY)).toMatchObject({ inForce: false, cause: "date" });
    expect(standingWords(at(T0 + 60 * DAY))).toBe("out of its time: comes back 2027-12-20");
    expect(standingState(at(T0 + 60 * DAY))).toBe("out");
    expect(at(T0 + 366 * DAY).inForce).toBe(true);
    expect(timeWords(season)).toBe("every year from 20 December to 6 January");
  });

  it("switched off: out of force at once, whatever its time says, with its time kept; over stays over", () => {
    const mood = entry("mood");
    const off = standings([mood], [turn("mood", { on: false, switchedBy: "operator", switchedAt: iso(T0), force: "in", since: iso(T0 - DAY) })], {}, T0 + MIN)[0]!;
    expect(off).toMatchObject({ inForce: false, on: false, cause: "person", why: "it is switched off (by operator, 2026-12-20)", time: { state: "in_force" } });
    expect(standingWords(off)).toBe("off: its time has come");
    expect(standingState(off)).toBe("off");
    const season = entry("winter", { starts: T0, ends: T0 + 17 * DAY, data: { schedule: { repeat: "yearly" } } });
    expect(standingWords(standings([season], [turn("winter", { on: false })], {}, T0 + 60 * DAY)[0]!)).toBe("off: out of its time until 2027-12-20");
    expect(standingWords(standings([season], [turn("winter", { on: false })], {}, T0 + DAY)[0]!)).toBe("off: its time has come, until 2027-01-06");
    // on again: exactly what its time says
    expect(standings([mood], [turn("mood", { on: true, force: "out" })], {}, T0 + MIN)[0]).toMatchObject({ inForce: true });
    const past = entry("past", { starts: T0 - 2 * DAY, ends: T0 - DAY });
    expect(standingWords(standings([past], [turn("past", { on: false })], {}, T0)[0]!)).toMatch(/^over: /);
    // a draft and an archived theme are out of the lore, switched or not
    expect(standings([entry("idea", { state: "draft" })], [], {}, T0)[0]).toMatchObject({ inForce: false, cause: "lore", why: "it is a draft: a person approves it first" });
    expect(standings([entry("old", { state: "archived" })], [turn("old", { on: false })], {}, T0)[0]).toMatchObject({ inForce: false, cause: "lore", why: "it is archived" });
  });

  it("during an event: in force exactly while the event is, and unknown when nobody looked", () => {
    const theme = entry("lights", { data: { schedule: { during: "life-day" } } });
    const titles = new Map([["life-day", "Life Day"]]);
    expect(standings([theme], [], { eventsInForce: new Set(["life-day"]), titles }, T0)[0]).toMatchObject({ inForce: true, cause: "event", why: "the event Life Day is in force" });
    expect(standings([theme], [], { eventsInForce: new Set(), titles }, T0)[0]).toMatchObject({ inForce: false, cause: "event", why: "the event Life Day is not in force" });
    const unknown = standings([theme], [], { titles }, T0)[0]!;
    expect(unknown).toMatchObject({ inForce: false, cause: "unknown", why: "it is not known whether the event Life Day is in force" });
    expect(standingWords(unknown)).toBe("not in force: it is not known whether the event Life Day is in force");
    expect(themeTold(unknown, T0)).toBeUndefined();
    expect(timeWords(theme, titles)).toBe("while the event Life Day is in force");
  });

  it("with an arc, after an arc, and until a fact of the game: each says what keeps it out", () => {
    const titles = new Map([["the-raids", "The raids"]]);
    const withArc = entry("fear", { data: { schedule: { with: "the-raids" } } });
    expect(standings([withArc], [], { runs: new Map(), titles }, T0)[0]).toMatchObject({ inForce: false, cause: "arc", why: "The raids has not started" });
    expect(standings([withArc], [], { runs: new Map([["the-raids", { state: "running", started: iso(T0 - DAY) }]]), titles }, T0)[0]).toMatchObject({ inForce: true, cause: "arc", why: "the arc The raids runs" });
    expect(standings([withArc], [], { runs: new Map([["the-raids", { state: "ended", started: iso(T0 - DAY), ended: iso(T0 - MIN) }]]), titles }, T0)[0]).toMatchObject({ inForce: false, cause: "arc", time: { state: "over" } });
    const after = entry("ruin", { data: { schedule: { follows: [{ arc: ["the-raids"], outcomes: ["fell"] }], maxDays: 10 } } });
    const ended = (outcome: string) => ({ runs: new Map([["the-raids", { state: "ended" as const, started: iso(T0 - 9 * DAY), ended: iso(T0 - DAY), outcome }]]), titles });
    expect(standings([after], [], ended("fell"), T0)[0]).toMatchObject({ inForce: true, cause: "arc", why: "The raids ended with fell, until 2026-12-29 18:00 UTC" });
    expect(standings([after], [], ended("held"), T0)[0]).toMatchObject({ inForce: false, cause: "arc", time: { state: "over" } });
    expect(standings([after], [], ended("fell"), T0 + 9 * DAY)[0]).toMatchObject({ inForce: false, time: { state: "over" } });
    expect(timeWords(after, titles)).toBe("after The raids ended with fell, for 10 days");
    const until = entry("rush", { data: { schedule: { until: { kind: "resource", type: "Oxaxis" } } } });
    const fact = (f: ResourceFact | undefined) => ({ resource: () => f });
    expect(standings([until], [], fact({ name: "Oxaxis", planets: ["naboo"], daysLeft: 4 }), T0)[0]).toMatchObject({ inForce: true });
    expect(standings([until], [], fact(null), T0)[0]).toMatchObject({ inForce: false, cause: "fact", why: "Oxaxis is gone" });
    expect(standings([until], [], {}, T0)[0]).toMatchObject({ inForce: false, cause: "unknown", why: "the resource report has no reading" });
    expect(timeWords(until)).toBe("until Oxaxis is gone");
  });

  it("at most so many at once on one planet: the ones that began first stay, and the one that waits says who holds its place", () => {
    const a = entry("a", { planets: ["tatooine"], updated: T0 - 3 * DAY });
    const b = entry("b", { planets: ["tatooine"], updated: T0 - 2 * DAY });
    const c = entry("c", { planets: ["tatooine"], updated: T0 - DAY });
    const n = entry("n", { planets: ["naboo"], updated: T0 - DAY });
    const two = standings([c, b, a, n], [], {}, T0, 2);
    expect(inForceOf(two).map((t) => t.id).sort()).toEqual(["a", "b", "n"]);
    const waits = two.find((s) => s.theme.id === "c")!;
    expect(waits).toMatchObject({ inForce: false, cause: "limit" });
    expect(waits.waits).toBe('it waits: 2 themes are in force on tatooine already ("The a" and "The b"), and this server tells 2 at once (the setting themesAtOnce)');
    expect(standingState(waits)).toBe("waiting");
    expect(standingWords(waits)).toBe(waits.waits);
    expect(themeTold(waits, T0)).toBeUndefined();
    // the one the clock already saw in force stays, though another's time came earlier
    const seen = standings([c, b, a], [turn("c", { force: "in", since: iso(T0 - MIN) })], {}, T0, 2);
    expect(inForceOf(seen).map((t) => t.id).sort()).toEqual(["a", "c"]);
    // a theme for everywhere counts on every planet, and waits while any planet is full
    const all = entry("all", { updated: T0 });
    const withAll = standings([a, b, n, all], [], {}, T0, 2);
    expect(withAll.find((s) => s.theme.id === "all")?.waits).toMatch(/^it waits: 2 themes are in force on tatooine already/);
    expect(inForceOf(standings([a, n, all], [], {}, T0, 2)).map((t) => t.id).sort()).toEqual(["a", "all", "n"]);
    // one at once, everywhere
    expect(standings([entry("x", { updated: T0 - DAY }), entry("y", { updated: T0 })], [], {}, T0, 1).find((s) => s.theme.id === "y")?.waits).toBe('it waits: one theme is in force everywhere already ("The x"), and this server tells 1 at once (the setting themesAtOnce)');
    // a theme that is off or out of its time takes no place
    expect(inForceOf(standings([a, b, c], [turn("a", { on: false })], {}, T0, 2)).map((t) => t.id).sort()).toEqual(["b", "c"]);
  });

  it("the number at once is a setting: 3 unless a whole number in its range was saved", () => {
    const saved = (value: string) => ({ [THEMES_AT_ONCE_KEY]: { value, by: "operator", updated: iso(T0) } });
    expect(themesAtOnce({})).toBe(THEMES_AT_ONCE_DEFAULT);
    expect(THEMES_AT_ONCE_DEFAULT).toBe(3);
    expect(themesAtOnce(saved("7"))).toBe(7);
    for (const bad of ["0", "51", "2.5", "many"]) expect(themesAtOnce(saved(bad)), bad).toBe(3);
  });

  it("a theme's spans on the Roadmap: its dates, each year's, cut to its event's; none for one that only goes with an arc", () => {
    const year = (y: number) => [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1) - 1] as const;
    const none = new Map<string, Content>();
    expect(themeSpans(entry("mood"), none, ...year(2027))).toEqual({ spans: [{}], open: false });
    const season = entry("winter", { starts: T0, ends: T0 + 17 * DAY, data: { schedule: { repeat: "yearly" } } });
    // a window over the new year is one window: 2027 holds the end of the first and the start of the second
    expect(themeSpans(season, none, ...year(2027)).spans).toEqual([
      { from: T0, to: T0 + 17 * DAY },
      { from: Date.parse("2027-12-20T18:00:00.000Z"), to: Date.parse("2028-01-06T18:00:00.000Z") },
    ]);
    const event = entry("life-day", { kind: "event", starts: T0 + DAY, ends: T0 + 3 * DAY });
    const during = entry("lights", { starts: T0, ends: T0 + 2 * DAY, data: { schedule: { during: "life-day" } } });
    expect(themeSpans(during, new Map([["life-day", event]]), ...year(2026))).toEqual({ spans: [{ from: T0 + DAY, to: T0 + 2 * DAY }], open: false });
    expect(themeSpans(during, none, ...year(2026))).toEqual({ spans: [], open: true });
    expect(themeSpans(entry("fear", { data: { schedule: { with: "the-raids" } } }), none, ...year(2026))).toEqual({ spans: [], open: true });
    expect(themeSpans(entry("bad", { data: { schedule: { hold: 1 } } }), none, ...year(2026)).problem).toMatch(/a theme does not take it/);
  });

  it("the names a theme's time holds are checked against the lore", () => {
    const others = [
      { id: "life-day", kind: "event", state: "approved", title: "Life Day" },
      { id: "the-raids", kind: "arc", state: "approved", title: "The raids", outcomes: ["fell", "held"] },
      { id: "old-arc", kind: "arc", state: "archived", title: "Old" },
    ];
    const when = (schedule: Record<string, unknown>) => whenOf(entry("t", { data: { schedule } })).when!;
    expect(themeProblems(when({ during: "life-day", with: "the-raids", follows: [{ arc: ["the-raids"], outcomes: ["fell", "expired"] }], maxDays: 3 }), others, { existing: true })).toEqual([]);
    expect(themeProblems(when({ during: "the-raids" }), others, { existing: false })).toEqual(["during names the-raids, which is a arc, not an event"]);
    expect(themeProblems(when({ with: "life-day" }), others, { existing: false })).toEqual(["with names life-day, which is a event, not an arc"]);
    // what is not written yet may be written later; on approval it must be there
    expect(themeProblems(when({ during: "not-yet", with: "nor-this" }), others, { existing: false })).toEqual([]);
    expect(themeProblems(when({ during: "not-yet", with: "nor-this" }), others, { existing: true })).toEqual(["during names not-yet, and the lore has no event not-yet", "with names nor-this, and the lore has no arc nor-this"]);
    expect(themeProblems(when({ with: "old-arc" }), others, { existing: true })).toEqual(['with names old-arc ("Old"), which is archived: the theme would never be in force']);
    expect(themeProblems(when({ follows: [{ arc: ["the-raids"], outcomes: ["won"] }], maxDays: 3 }), others, { existing: false })).toEqual(['it follows the-raids ("The raids") with won, which is not one of its outcomes (fell, held)']);
  });
});

function behaves(name: string, open: (n: number) => Promise<Store>) {
  describe(name, () => {
    let n = 0;
    /** A store of its own for each test: the clock looks at every theme in the store. */
    const fresh = async (work: (s: Store) => Promise<void>) => {
      const s = await open(++n);
      try {
        await work(s);
      } finally {
        await s.close();
      }
    };
    async function saved(s: Store, id: string, o: { kind?: string; starts?: number; ends?: number; data?: Record<string, unknown>; planets?: string[]; at?: number; state?: "draft" | "approved" } = {}) {
      const input = checkContent(
        { kind: o.kind ?? "theme", title: `The ${id}`, summary: "S", text: "X", ...(o.starts !== undefined ? { starts: iso(o.starts) } : {}), ...(o.ends !== undefined ? { ends: iso(o.ends) } : {}), ...(o.data ? { data: o.data } : {}), ...(o.planets ? { scope: { planets: o.planets } } : {}) },
        id,
        ["tatooine", "naboo"],
      );
      await s.saveContent({ ...input, author: "human" }, "operator", iso(o.at ?? T0 - DAY));
      if (o.state !== "draft") await s.setContentState(id, "approved", "operator", iso(o.at ?? T0 - DAY));
      return id;
    }
    const lines = async (s: Store, id: string) =>
      (await s.calls({ tool: "lore", limit: 200 }))
        .filter((c) => (JSON.parse(c.args) as { id?: string }).id === id)
        .sort((a, b) => a.ts.localeCompare(b.ts) || (a.n ?? 0) - (b.n ?? 0))
        .map((c) => `${c.ts.slice(11, 16)} ${c.client}: ${c.result}`);
    const news = async (s: Store, id: string) => (await s.listNews()).filter((h) => h.sourceId === id).sort((a, b) => a.created.localeCompare(b.created)).map((h) => `${h.sourceKind} ${h.planet || "everywhere"}: ${h.text}`);
    const told = async (s: Store, at: number) => inForceOf(await themesNow(s, at)).map((t) => t.id);

    it("a theme with a window of five minutes comes into force and goes out of it with nobody touching it: both lines, both headlines, then ended", () =>
      fresh(async (s) => {
        const id = await saved(s, "fete", { starts: T0, ends: T0 + 5 * MIN, planets: ["naboo"], data: { headlines: { begins: "The lanterns are lit in Theed.", ends: "The lanterns are taken down." } } });
        expect(await clockThemes(s, T0 - MIN)).toEqual([]);
        expect(await told(s, T0 - MIN)).toEqual([]);
        expect(await clockThemes(s, T0)).toEqual([{ id, title: "The fete", what: "in", cause: "date", text: `the theme "The fete" (${id}) is in force: its date has come (2026-12-20 18:00 UTC), until 2026-12-20 18:05 UTC` }]);
        expect(await told(s, T0)).toEqual([id]);
        // the minutes between: nothing is written twice
        for (const at of [T0 + MIN, T0 + 4 * MIN]) expect(await clockThemes(s, at)).toEqual([]);
        const out = await clockThemes(s, T0 + 5 * MIN);
        expect(out.map((m) => `${m.what} ${m.cause}`)).toEqual(["out date", "ended date"]);
        expect(await told(s, T0 + 5 * MIN)).toEqual([]);
        expect(await s.getContent(id)).toMatchObject({ state: "ended", version: 1 });
        expect((await s.contentHistory(id))[0]).toMatchObject({ who: "clock", what: "approved -> ended" });
        expect(await lines(s, id)).toEqual([
          `18:00 clock: the theme "The fete" (${id}) is in force: its date has come (2026-12-20 18:00 UTC), until 2026-12-20 18:05 UTC`,
          `18:05 clock: the theme "The fete" (${id}) is out of force: its time ended 2026-12-20 18:05 UTC, and it does not repeat`,
          `18:05 clock: the theme "The fete" (${id}) is ended: its time ended 2026-12-20 18:05 UTC, and it does not repeat`,
        ]);
        expect(await news(s, id)).toEqual(["theme naboo: The lanterns are lit in Theed.", "theme naboo: The lanterns are taken down."]);
        // later, and a year on: nothing more
        expect(await clockThemes(s, T0 + 6 * MIN)).toEqual([]);
        expect(await clockThemes(s, T0 + 400 * DAY)).toEqual([]);
        expect((await s.themeTurns()).find((t) => t.theme === id)).toMatchObject({ on: true, force: "out", since: iso(T0 + 5 * MIN), cause: "date" });
      }));

    it("what turned while the service was down is written at the first tick, and two clocks in one minute write one turn", () =>
      fresh(async (s) => {
        const id = await saved(s, "late", { starts: T0, ends: T0 + DAY, data: { headlines: { begins: "It began." } } });
        const both = await Promise.all([clockThemes(s, T0 + 3 * 60 * MIN), clockThemes(s, T0 + 3 * 60 * MIN)]);
        expect(both.flat().map((m) => m.what)).toEqual(["in"]);
        expect(await lines(s, id)).toHaveLength(1);
        expect(await news(s, id)).toEqual(["theme everywhere: It began."]);
      }));

    it("a theme for every year comes back the year after by itself and is never ended", () =>
      fresh(async (s) => {
        const id = await saved(s, "winter", { starts: T0, ends: T0 + 17 * DAY, data: { schedule: { repeat: "yearly" }, headlines: { begins: "Winter is here." } } });
        expect((await clockThemes(s, T0)).map((m) => m.what)).toEqual(["in"]);
        expect((await clockThemes(s, T0 + 17 * DAY)).map((m) => `${m.what}: ${m.text}`)).toEqual([`out: the theme "The winter" (${id}) is out of force: out of its time until 2027-12-20 18:00 UTC: it comes back every year`]);
        expect(await clockThemes(s, T0 + 200 * DAY)).toEqual([]);
        expect(await s.getContent(id)).toMatchObject({ state: "approved" });
        const back = Date.parse("2027-12-20T18:00:00.000Z");
        expect(await told(s, back - MIN)).toEqual([]);
        expect((await clockThemes(s, back)).map((m) => `${m.what}: ${m.text}`)).toEqual([`in: the theme "The winter" (${id}) is in force: its season has come, until 2028-01-06 18:00 UTC`]);
        expect(await told(s, back)).toEqual([id]);
        // its headline again, once for each year
        expect(await news(s, id)).toEqual(["theme everywhere: Winter is here.", "theme everywhere: Winter is here."]);
        expect(await s.getContent(id)).toMatchObject({ state: "approved" });
      }));

    it("a theme during an event is in force exactly while the event is", () =>
      fresh(async (s) => {
        const event = await saved(s, "life-day", { kind: "event", starts: T0, ends: T0 + 2 * DAY });
        const id = await saved(s, "lights", { data: { schedule: { during: event } } });
        expect(await told(s, T0 - 1)).toEqual([]);
        expect(await clockThemes(s, T0 - MIN)).toEqual([]);
        expect((await clockThemes(s, T0)).map((m) => `${m.what} ${m.cause}: ${m.text}`)).toEqual([`in event: the theme "The lights" (${id}) is in force: the event The life-day is in force`]);
        expect(await told(s, T0 + 2 * DAY - 1)).toEqual([id]);
        expect(await told(s, T0 + 2 * DAY)).toEqual([]);
        expect((await clockThemes(s, T0 + 2 * DAY)).map((m) => `${m.what} ${m.cause}`)).toEqual(["out event"]);
        // the event may be run again: the theme is not ended
        expect(await s.getContent(id)).toMatchObject({ state: "approved" });
      }));

    it("Off takes a theme out of the next read, On brings it back with its time unchanged; the activity says a person turned it", () =>
      fresh(async (s) => {
        const id = await saved(s, "mood", { data: { headlines: { begins: "A mood settles.", ends: "The mood lifts." } } });
        expect((await clockThemes(s, T0)).map((m) => `${m.what} ${m.cause}: ${m.text}`)).toEqual([`in lore: the theme "The mood" (${id}) is in force: it has no time, so it is always in force`]);
        const before = await s.getContent(id);
        expect(await s.switchTheme(id, false, "operator", iso(T0 + MIN))).toMatchObject({ theme: id, on: false, switchedBy: "operator", switchedAt: iso(T0 + MIN), force: "in" });
        // at once: before the clock has run again
        expect(await told(s, T0 + MIN)).toEqual([]);
        expect((await clockThemes(s, T0 + 2 * MIN)).map((m) => `${m.what} ${m.cause}: ${m.text}`)).toEqual([`out person: the theme "The mood" (${id}) is out of force: it is switched off (by operator, 2026-12-20)`]);
        expect(await clockThemes(s, T0 + 3 * MIN)).toEqual([]);
        await s.switchTheme(id, true, "operator", iso(T0 + 4 * MIN));
        expect(await told(s, T0 + 4 * MIN)).toEqual([id]);
        expect((await clockThemes(s, T0 + 5 * MIN)).map((m) => `${m.what} ${m.cause}`)).toEqual(["in lore"]);
        // the entry itself was never touched: no new version, no change of state
        expect(await s.getContent(id)).toEqual(before);
        expect(await news(s, id)).toEqual(["theme everywhere: A mood settles.", "theme everywhere: The mood lifts.", "theme everywhere: A mood settles."]);
      }));

    it("switched on out of season: no turn and no line, and next season's turn is the season's, not the person's", () =>
      fresh(async (s) => {
        const id = await saved(s, "winter", { starts: T0, ends: T0 + 17 * DAY, data: { schedule: { repeat: "yearly" } } });
        await clockThemes(s, T0);
        await s.switchTheme(id, false, "operator", iso(T0 + DAY));
        expect((await clockThemes(s, T0 + DAY)).map((m) => `${m.what} ${m.cause}`)).toEqual(["out person"]);
        await s.switchTheme(id, true, "operator", iso(T0 + 60 * DAY));
        expect(await clockThemes(s, T0 + 60 * DAY)).toEqual([]);
        expect((await s.themeTurns()).find((t) => t.theme === id)).toMatchObject({ on: true, force: "out", cause: "date", since: iso(T0 + DAY) });
        expect((await clockThemes(s, Date.parse("2027-12-20T18:00:00.000Z"))).map((m) => `${m.what} ${m.cause}`)).toEqual(["in date"]);
        expect(await lines(s, id)).toHaveLength(3);
      }));

    it("with more themes due than the number allows, the ones that began first stay; the one that waits comes in when there is room", () =>
      fresh(async (s) => {
        await s.setSetting(THEMES_AT_ONCE_KEY, "2", "operator", iso(T0 - DAY));
        const a = await saved(s, "aaa", { planets: ["tatooine"], ends: T0 + DAY, at: T0 - 3 * DAY });
        const b = await saved(s, "bbb", { planets: ["tatooine"], at: T0 - 2 * DAY });
        const c = await saved(s, "ccc", { planets: ["tatooine"], at: T0 - DAY });
        expect((await clockThemes(s, T0)).map((m) => `${m.id} ${m.what}`).sort()).toEqual([`${a} in`, `${b} in`]);
        const waits = (await themesNow(s, T0)).find((t) => t.theme.id === c);
        expect(waits?.waits).toBe('it waits: 2 themes are in force on tatooine already ("The aaa" and "The bbb"), and this server tells 2 at once (the setting themesAtOnce)');
        expect(await lines(s, c)).toEqual([]);
        // a's time ends: c takes its place in the same minute
        expect((await clockThemes(s, T0 + DAY)).map((m) => `${m.id} ${m.what} ${m.cause}`).sort()).toEqual([`${a} ended date`, `${a} out date`, `${c} in lore`]);
        expect((await told(s, T0 + DAY)).sort()).toEqual([b, c]);
        // the number raised: nothing waits
        await s.setSetting(THEMES_AT_ONCE_KEY, "1", "operator", iso(T0 + DAY));
        expect((await clockThemes(s, T0 + DAY + MIN)).map((m) => `${m.id} ${m.what} ${m.cause}`)).toEqual([`${c} out limit`]);
      }));

    it("a condition that cannot be read is never taken for true: not in force, a line, no headline, and never ended", () =>
      fresh(async (s) => {
        const id = await saved(s, "rush", { data: { schedule: { until: { kind: "resource", type: "Oxaxis" } }, headlines: { begins: "The rush is on.", ends: "The rush is over." } } });
        const live = { resource: () => ({ name: "Oxaxis", planets: ["naboo"], daysLeft: 4 }), resourceRead: iso(T0) };
        expect((await clockThemes(s, T0, live)).map((m) => `${m.what} ${m.cause}`)).toEqual(["in lore"]);
        // the report has no reading: it is not told, and the page is told why
        expect(await told(s, T0 + MIN)).toEqual([]);
        expect((await themesNow(s, T0 + MIN))[0]).toMatchObject({ inForce: false, cause: "unknown", why: "the resource report has no reading" });
        expect((await clockThemes(s, T0 + MIN)).map((m) => `${m.what} ${m.cause}`)).toEqual(["out unknown"]);
        expect((await clockThemes(s, T0 + 2 * MIN, live)).map((m) => `${m.what} ${m.cause}`)).toEqual(["in lore"]);
        // one headline: the world did not change while the reading was missing
        expect(await news(s, id)).toEqual(["theme everywhere: The rush is on."]);
        // the fact is true: out, and its end is news; the type may come back, so it is not ended
        expect((await clockThemes(s, T0 + 3 * MIN, { resource: () => null })).map((m) => `${m.what} ${m.cause}: ${m.text}`)).toEqual([`out fact: the theme "The rush" (${id}) is out of force: Oxaxis is gone`]);
        expect(await news(s, id)).toEqual(["theme everywhere: The rush is on.", "theme everywhere: The rush is over."]);
        expect(await s.getContent(id)).toMatchObject({ state: "approved" });
      }));

    it("with an arc, and after an arc's outcome for its days: the world reads differently because of how players ended something", () =>
      fresh(async (s) => {
        const arc = await saved(s, "the-raids", { kind: "arc", data: { phases: [{ title: "One", text: "T", days: 1 }], outcomes: [{ id: "fell", label: "The town fell" }, { id: "held", label: "The town held" }] } });
        const fear = await saved(s, "fear", { data: { schedule: { with: arc } } });
        const ruin = await saved(s, "ruin", { data: { schedule: { follows: [{ arc: [arc], outcomes: ["fell"] }], maxDays: 2 } } });
        const relief = await saved(s, "relief", { data: { schedule: { follows: [{ arc: [arc], outcomes: ["held"] }], maxDays: 2 } } });
        expect(await clockThemes(s, T0)).toEqual([]);
        await s.startArcRun(arc, iso(T0 + MIN));
        expect((await clockThemes(s, T0 + MIN)).map((m) => `${m.id} ${m.what} ${m.cause}`)).toEqual([`${fear} in arc`]);
        await s.updateArcRun(arc, { state: "ended", ended: iso(T0 + DAY), outcome: "fell" }, iso(T0 + DAY));
        // the arc is over: its theme ends with it, the one that follows its outcome begins, the other way is ended
        expect((await clockThemes(s, T0 + DAY)).map((m) => `${m.id} ${m.what} ${m.cause}`).sort()).toEqual([`${fear} ended arc`, `${fear} out arc`, `${relief} ended arc`, `${ruin} in arc`].sort());
        expect(await told(s, T0 + 2 * DAY)).toEqual([ruin]);
        expect((await clockThemes(s, T0 + 3 * DAY)).map((m) => `${m.id} ${m.what}`).sort()).toEqual([`${ruin} ended`, `${ruin} out`]);
        expect(await s.getContent(relief)).toMatchObject({ state: "ended" });
      }));

    it("a theme taken out of the lore goes out of force with a line and no headline; a draft never comes in", () =>
      fresh(async (s) => {
        const id = await saved(s, "mood", { data: { headlines: { begins: "It begins.", ends: "It ends." } } });
        const idea = await saved(s, "idea", { state: "draft" });
        await clockThemes(s, T0);
        await s.setContentState(id, "archived", "operator", iso(T0 + MIN));
        expect(await told(s, T0 + MIN)).toEqual([]);
        expect((await clockThemes(s, T0 + 2 * MIN)).map((m) => `${m.what} ${m.cause}: ${m.text}`)).toEqual([`out lore: the theme "The mood" (${id}) is out of force: it is archived`]);
        expect(await news(s, id)).toEqual(["theme everywhere: It begins."]);
        expect(await lines(s, idea)).toEqual([]);
        expect(await clockThemes(s, T0 + 3 * MIN)).toEqual([]);
      }));
  });
}

behaves("the themes' clock on SQLite", () => openStore({}));

const url = process.env.TEST_DATABASE_URL;
if (url) {
  // A schema of its own for each test: the clock looks at every theme in the store, whoever wrote it.
  behaves("the themes' clock on PostgreSQL", async (n) => {
    const { default: pg } = await import("pg");
    const schema = `themes_${run.replace(/[^a-z0-9]/g, "")}_${n}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create schema if not exists ${schema}`);
    await admin.end();
    const there = new URL(url);
    there.searchParams.set("options", `-c search_path=${schema}`);
    return openStore({ databaseUrl: there.toString() });
  });
} else describe.skip("the themes' clock on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
