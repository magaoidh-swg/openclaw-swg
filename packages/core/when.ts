/**
 * When: one vocabulary of time for the three kinds of lore that have one, a theme, a server event and an
 * arc (issue #495; decision D3 of docs/design/domain.md). The words and the field names are the ones an
 * arc's schedule has: the entry's own `starts` and `ends`, and one object, `data.schedule`.
 *
 *   word                      field                              a theme        an event    an arc
 *   from, until               starts, ends                       optional       starts      optional
 *   every year                schedule.repeat: "yearly"          by itself      by itself   next year's draft
 *   during an event           schedule.during                    exactly while  -           may start only then
 *   with an arc               schedule.with                      while it runs  -           -
 *   after an arc              schedule.follows, afterDays,       from then,     -           may start then
 *                             maxDays                            for maxDays
 *   until a fact of the game  schedule.until (kind: resource)    out when true  -           (a phase's until)
 *
 * Two things live here, and nothing else decides either:
 *
 * - `checkWhen`: the part of a schedule's check every timed kind shares. A kind is refused a word it does not
 *   take, in a sentence that says which kinds do. What belongs to something that starts once and can be
 *   missed (`startBy`, `players`, `notWith`, `hold`, `endsWithEvent`) is an arc's own: schedule.ts.
 * - `inForce`: for an entry, a time and the facts of that time, whether it is in force, coming (and when),
 *   out of its time (and until when), over for good, or unknown (and why). `lore`, `situation`, the holiday
 *   sync, the attendance sync, the arc clock's "during", the clock that ends an event and the Roadmap all
 *   ask it. **Unknown is never taken for true**: a condition that cannot be read leaves the entry out of
 *   force, and says why.
 *
 * In force is computed, never stored. The one state the clock writes is `ended`, when an entry's time
 * cannot come again (`endOver`, when-clock.ts).
 *
 * Pure: no I/O.
 */
import { ARC_OUTCOME_ID, ArcProblem, checkUntil, RESOURCE_PLANET, RESOURCE_TYPE, type UntilCondition } from "./arc.js";
import { check, dateWords, followMatch, sentence, type Facts } from "./conditions.js";
import type { Content } from "./store.js";
import { yearsOn } from "./yearly.js";

const DAY = 24 * 60 * 60 * 1000;

export const SCHEDULE_MAX_DAYS = 365;
export const SCHEDULE_AFTER_DAYS_MAX = 365;
export const SCHEDULE_FOLLOWS_MAX = 6;
/** How far ahead an approved server event is announced before it starts: before its first window, and before each one after. */
export const EVENT_LOOKAHEAD_MS = 14 * DAY;
/** An entry's id, as the lore keeps it. */
const ENTRY_ID = /^[a-z0-9-]{3,60}$/;

/** The kinds of lore that have a time. */
export const TIMED_KINDS = ["theme", "event", "arc"] as const;
export type TimedKind = (typeof TIMED_KINDS)[number];
export const isTimed = (kind: string): kind is TimedKind => (TIMED_KINDS as readonly string[]).includes(kind);

const A_KIND: Readonly<Record<TimedKind, string>> = { theme: "a theme", event: "a server event", arc: "an arc" };

/** Every word `data.schedule` may hold, and the kinds that take it. The order is the order a form shows them in. */
export const WHEN_WORDS = {
  repeat: ["theme", "event", "arc"],
  during: ["theme", "arc"],
  with: ["theme"],
  follows: ["theme", "arc"],
  maxDays: ["theme", "arc"],
  until: ["theme"],
  endsWithEvent: ["arc"],
  startBy: ["arc"],
  players: ["arc"],
  notWith: ["arc"],
  hold: ["arc"],
} as const satisfies Readonly<Record<string, readonly TimedKind[]>>;
export type WhenWord = keyof typeof WHEN_WORDS;

/** The words that belong to something that starts once and can be missed: an arc's own (schedule.ts checks them). */
export const ARC_OWN = ["endsWithEvent", "startBy", "players", "notWith", "hold"] as const satisfies readonly WhenWord[];

/** The words of `data.schedule` a kind takes. */
export const wordsOf = (kind: TimedKind): WhenWord[] => (Object.keys(WHEN_WORDS) as WhenWord[]).filter((w) => (WHEN_WORDS[w] as readonly string[]).includes(kind));

export class WhenProblem extends Error {}

/** One arc (or one of several) an entry follows: with one of these outcomes, after so many days. */
export interface Follow {
  arc: string[];
  outcomes?: string[];
  afterDays?: number;
}

/** What every timed kind may say about when: its dates and the shared words of `data.schedule`. */
export interface When {
  /** From (the content's `starts`). */
  notBefore?: string;
  /** Until (the content's `ends`). */
  endBy?: string;
  /** Every year. A theme's and an event's window comes back by itself; an arc's next year is a draft a person approves. */
  repeat?: "yearly";
  /** Only while this event of the lore is in force. */
  during?: string;
  /** A theme: in force while this arc runs. */
  with?: string;
  follows?: Follow[];
  /** A theme: in force for this many days after the arc it follows ended. An arc: it expires this many days after it started. */
  maxDays?: number;
  /** A theme: out of force when this fact of the game is true: a resource type, or who holds a war region (#499). */
  until?: UntilCondition;
}

const obj = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const asNumber = (v: unknown) => (typeof v === "string" && /^[0-9]+([.][0-9]+)?$/.test(v.trim()) ? Number(v) : v);
const none = (v: unknown) => v === undefined || v === null || v === "";
const listed = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** A whole number in a range, or nothing. Throws WhenProblem. */
export function wholeIn(v: unknown, what: string, min: number, max: number): number | undefined {
  const n = asNumber(v);
  if (n === undefined || n === null || n === "") return undefined;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new WhenProblem(`${what}: a whole number from ${min} to ${max}`);
  return n;
}

/** One arc's id or a list of them. Throws WhenProblem. */
export function arcIds(v: unknown, what: string, max: number): string[] {
  const list = typeof v === "string" ? [v] : v;
  if (!Array.isArray(list) || !list.length || list.length > max) throw new WhenProblem(`${what}: an arc's id, or a list of 1 to ${max}`);
  return list.map((x) => {
    if (typeof x !== "string" || !ENTRY_ID.test(x.trim())) throw new WhenProblem(`${what}: ${String(x)} is not an arc's id`);
    return x.trim();
  });
}

/** The words of a schedule that no kind takes, as the refusal names them. */
export const unknownWords = (schedule: Record<string, unknown>): string[] => Object.keys(schedule).filter((k) => !(k in WHEN_WORDS));

/** The refusal of words no schedule has. */
export const unknownRefusal = (words: readonly string[]) => `schedule: ${words.join(", ")} is not something a schedule says`;

/**
 * The part of a schedule's check that every timed kind shares: `data.schedule` is an object, it holds no word
 * this kind does not take, and the shared words (`repeat`, `during`, `with`, `follows`, `maxDays`, `until`)
 * are what they must be, with the entry's own `starts` and `ends` as from and until. The names it holds (an
 * event, an arc) are checked against the lore where the lore is at hand (`scheduleProblems`, schedule.ts).
 *
 * An arc's own words are left as they are for `checkSchedule` (schedule.ts), which calls this first; so is
 * its refusal of a word no schedule has. Throws WhenProblem.
 */
export function checkWhen(kind: TimedKind, data: unknown, starts: string | undefined, ends: string | undefined): When {
  const given = obj(data)?.schedule;
  const raw = obj(given);
  if (given !== undefined && given !== null && !raw) throw new WhenProblem(kind === "arc" ? "data.schedule: an object of when the arc runs" : `data.schedule: an object of when ${A_KIND[kind]} is in force, such as {"repeat": "yearly"}`);
  const r = raw ?? {};
  for (const key of Object.keys(r)) {
    const takes: readonly TimedKind[] | undefined = (WHEN_WORDS as Readonly<Record<string, readonly TimedKind[]>>)[key];
    if (takes && !takes.includes(kind)) throw new WhenProblem(`schedule.${key}: ${A_KIND[kind]} does not take it; only ${listed(takes.map((k) => A_KIND[k]))} ${takes.length === 1 ? "does" : "do"}. The schedule of ${A_KIND[kind]} takes ${listed(wordsOf(kind))}`);
  }
  if (kind !== "arc" && unknownWords(r).length) throw new WhenProblem(`${unknownRefusal(unknownWords(r))}. The schedule of ${A_KIND[kind]} takes ${listed(wordsOf(kind))}`);
  const w: When = {};
  if (starts) w.notBefore = starts;
  if (ends) w.endBy = ends;
  const maxDays = wholeIn(r.maxDays, "schedule.maxDays (at most days)", 1, SCHEDULE_MAX_DAYS);
  if (maxDays !== undefined) w.maxDays = maxDays;
  if (r.follows !== undefined && r.follows !== null) {
    if (!Array.isArray(r.follows) || r.follows.length > SCHEDULE_FOLLOWS_MAX) throw new WhenProblem(`schedule.follows: a list of up to ${SCHEDULE_FOLLOWS_MAX} arcs it follows, each {arc, outcomes?, afterDays?}`);
    const follows = r.follows.map((one, i): Follow => {
      const f = obj(one);
      const what = `schedule.follows ${i + 1}`;
      if (!f) throw new WhenProblem(`${what}: {arc, outcomes?, afterDays?}`);
      const arc = arcIds(f.arc, `${what} arc`, SCHEDULE_FOLLOWS_MAX);
      let outcomes: string[] | undefined;
      if (f.outcomes !== undefined && f.outcomes !== null && !(Array.isArray(f.outcomes) && !f.outcomes.length)) {
        if (!Array.isArray(f.outcomes) || f.outcomes.length > 8) throw new WhenProblem(`${what} outcomes: a list of the outcomes it starts on`);
        outcomes = f.outcomes.map((o) => {
          if (typeof o !== "string" || !ARC_OUTCOME_ID.test(o.trim())) throw new WhenProblem(`${what} outcomes: ${String(o)} is not an outcome's id`);
          return o.trim();
        });
      }
      const afterDays = wholeIn(f.afterDays, `${what} afterDays`, 0, SCHEDULE_AFTER_DAYS_MAX);
      return { arc, ...(outcomes ? { outcomes } : {}), ...(afterDays ? { afterDays } : {}) };
    });
    if (follows.length) w.follows = follows;
  }
  if (!none(r.during)) {
    if (typeof r.during !== "string" || !ENTRY_ID.test(r.during.trim())) throw new WhenProblem("schedule.during: the id of an event of the lore");
    w.during = r.during.trim();
  }
  if (!none(r.repeat)) {
    if (r.repeat !== "yearly") throw new WhenProblem('schedule.repeat: "yearly", or nothing');
    w.repeat = "yearly";
  }
  if (!none(r.with)) {
    if (typeof r.with !== "string" || !ENTRY_ID.test(r.with.trim())) throw new WhenProblem("schedule.with: the id of an arc of the lore: it is in force while that arc runs");
    w.with = r.with.trim();
  }
  if (!none(r.until)) {
    try {
      const until = checkUntil(r.until, "schedule.until");
      // a pattern's slots are for an arc a rule fills in: nothing fills a schedule's
      if (until.kind === "resource" && (!RESOURCE_TYPE.test(until.type) || (until.planet !== undefined && !RESOURCE_PLANET.test(until.planet)))) throw new WhenProblem("schedule.until: a resource type's own name, such as Oxaxis: a slot is for a pattern");
      w.until = until;
    } catch (e) {
      if (e instanceof ArcProblem) throw new WhenProblem(e.message);
      throw e;
    }
  }
  // What comes back by itself comes back as it was approved: a window with both ends, and shorter than the year.
  if (kind !== "arc" && w.repeat) {
    if (!w.notBefore || !w.endBy) throw new WhenProblem(`schedule.repeat: ${A_KIND[kind]} that comes back every year needs starts and ends: the window between them is what comes back`);
    if (yearsOn(Date.parse(w.notBefore), 1) <= Date.parse(w.endBy)) throw new WhenProblem(`schedule.repeat: ${A_KIND[kind]} that comes back every year lasts less than a year: its window (${dateWords(w.notBefore)} to ${dateWords(w.endBy)}) would run into itself`);
  }
  // A theme's most days are counted from the end of the arc it follows: without one there is nothing to count from.
  if (kind === "theme" && w.maxDays !== undefined && !w.follows) throw new WhenProblem("schedule.maxDays: for a theme, the days it stays in force after the arc it follows ended: name that arc (follows), or give ends");
  return w;
}

/**
 * A stored entry's time as the shared check reads it: its dates and the shared words of its schedule. An
 * arc's own words are schedule.ts's to check and are not read here. `problem`: its fields no longer pass.
 */
export function whenOf(entry: Pick<Content, "kind" | "data" | "starts" | "ends">): { when?: When; problem?: string } {
  if (!isTimed(entry.kind)) return { when: {} };
  try {
    const data: unknown = JSON.parse(entry.data || "{}");
    const schedule = obj(obj(data)?.schedule);
    const shared = entry.kind === "arc" && schedule ? { schedule: Object.fromEntries(Object.entries(schedule).filter(([k]) => !(ARC_OWN as readonly string[]).includes(k) && k in WHEN_WORDS)) } : data;
    return { when: checkWhen(entry.kind, shared, entry.starts, entry.ends) };
  } catch (e) {
    return { problem: e instanceof Error ? e.message : String(e) };
  }
}

/** One window of an entry's dates (ms): `from` left out, it was always so; `to` left out, it has no end. */
export interface Window {
  from?: number;
  to?: number;
}

/** The window an entry's dates give so many years after its first (0: as written). */
function windowOf(starts: number, ends: number, years: number): { from: number; to: number } {
  const from = yearsOn(starts, years);
  const to = yearsOn(ends, years);
  // 29 February to a later hour of 29 February, in a year without one: both fall on the 28th, the end first
  return { from, to: to > from ? to : from + (ends - starts) };
}

/**
 * The windows an entry's dates give that touch a span of time (ms, both ends included), in order: one for
 * dates that do not repeat, one a year for dates that do, from the first as written. An entry with no
 * dates has one window that never began and never ends. A window over the new year is one window.
 */
export function windows(w: Pick<When, "notBefore" | "endBy" | "repeat">, from: number, to: number): Window[] {
  const starts = w.notBefore ? Date.parse(w.notBefore) : undefined;
  const ends = w.endBy ? Date.parse(w.endBy) : undefined;
  const touches = (x: Window) => (x.from ?? Number.NEGATIVE_INFINITY) <= to && (x.to ?? Number.POSITIVE_INFINITY) >= from;
  if (w.repeat !== "yearly" || starts === undefined || ends === undefined) return [{ ...(starts !== undefined ? { from: starts } : {}), ...(ends !== undefined ? { to: ends } : {}) }].filter(touches);
  const out: Window[] = [];
  const first = Math.max(0, new Date(from).getUTCFullYear() - new Date(starts).getUTCFullYear() - 1);
  for (let years = first; ; years++) {
    const x = windowOf(starts, ends, years);
    if (x.from > to) break;
    if (touches(x)) out.push(x);
  }
  return out;
}

/**
 * Which word of a theme's time keeps it out of force (#486): an event (`during`), an arc (`with`, `follows`) or a
 * fact of the game (`until`). Left out: its dates, or the entry's own state.
 */
export type WhenBy = "event" | "arc" | "fact";

/** Whether an entry is in force at a time: the one answer every reader of an entry's time is given. */
export type Force =
  /** In force now: since when and until when, where its dates or its facts say. */
  | { state: "in_force"; from?: number; to?: number }
  /** Its time has not come yet, and will: its first window, or the day the arc it follows allows. */
  | { state: "coming"; from: number; to?: number; by?: WhenBy }
  /** Out of its time, and it may come again: until when (the start of its next window), when that is known. */
  | { state: "out"; until?: number; to?: number; why: string; by?: WhenBy }
  /** Over for good: its time cannot come again. */
  | { state: "over"; since?: number; why: string; by?: WhenBy }
  /** Something it depends on could not be read. Never taken for true: it is not in force. */
  | { state: "unknown"; why: string };

/** The facts of a moment `inForce` reads (conditions.ts), each left out when nobody could read it. */
export type WhenFacts = Partial<Omit<Facts, "now">>;

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const moment = (ms: number) => dateWords(new Date(ms).toISOString());

/** Where a time stands in an entry's dates alone. `needsStart`: a kind whose dates must say when it begins. */
function byDates(w: When, now: number, needsStart: boolean): Force {
  const starts = w.notBefore ? Date.parse(w.notBefore) : undefined;
  const ends = w.endBy ? Date.parse(w.endBy) : undefined;
  if (starts !== undefined && Number.isNaN(starts)) return { state: "unknown", why: "its starts is not a date" };
  if (ends !== undefined && Number.isNaN(ends)) return { state: "unknown", why: "its ends is not a date" };
  if (needsStart && starts === undefined) return { state: "unknown", why: "it has no starts: a server event says when it begins" };
  if (w.repeat === "yearly") {
    if (starts === undefined || ends === undefined) return { state: "unknown", why: "it comes back every year and has no starts and ends to come back with" };
    // the window the time is in, or the next one after it
    for (let years = Math.max(0, new Date(now).getUTCFullYear() - new Date(starts).getUTCFullYear() - 1); ; years++) {
      const x = windowOf(starts, ends, years);
      if (now >= x.to) continue;
      if (now >= x.from) return { state: "in_force", from: x.from, to: x.to };
      return years === 0 ? { state: "coming", from: x.from, to: x.to } : { state: "out", until: x.from, to: x.to, why: `out of its time until ${moment(x.from)}: it comes back every year` };
    }
  }
  if (starts !== undefined && now < starts) return { state: "coming", from: starts, ...(ends !== undefined ? { to: ends } : {}) };
  if (ends !== undefined && now >= ends) return { state: "over", since: ends, why: `its time ended ${moment(ends)}, and it does not repeat` };
  return { state: "in_force", ...(starts !== undefined ? { from: starts } : {}), ...(ends !== undefined ? { to: ends } : {}) };
}

/** A theme's time: its dates, and every other word it holds, all of which must hold at once. */
function themeForce(w: When, now: number, facts: WhenFacts): Force {
  const title = (id: string) => facts.titles?.get(id) ?? id;
  const dates = byDates(w, now, false);
  if (dates.state === "over" || dates.state === "unknown") return dates;
  const parts: Force[] = [];
  if (w.with) {
    const run = facts.runs?.get(w.with);
    if (!facts.runs) parts.push({ state: "unknown", why: `it is not known whether ${title(w.with)} runs` });
    else if (!run) parts.push({ state: "out", why: `${title(w.with)} has not started`, by: "arc" });
    else if (run.state === "running" || run.state === "suspended") parts.push({ state: "in_force", from: Date.parse(run.started) });
    else parts.push({ state: "over", ...(run.ended ? { since: Date.parse(run.ended) } : {}), why: `${title(w.with)} is over, and an arc runs once`, by: "arc" });
  }
  for (const f of w.follows ?? []) {
    if (!facts.runs) {
      parts.push({ state: "unknown", why: `it is not known how ${listed(f.arc.map(title))} ended` });
      continue;
    }
    const runs = f.arc.map((a) => facts.runs?.get(a));
    const matched = runs.filter((r) => followMatch(r, f.outcomes) === true);
    const verdict = check({ kind: "follows", arcs: f.arc, ...(f.outcomes ? { outcomes: f.outcomes } : {}) }, { now, runs: facts.runs, eventsInForce: new Set(), ...(facts.titles ? { titles: facts.titles } : {}) });
    if (!matched.length) {
      // every arc it names ended, and none in a way it follows: the branch not taken
      const allEnded = runs.every((r) => r && (r.state === "ended" || r.state === "cancelled"));
      const why = verdict.met === true ? "" : verdict.why;
      parts.push(allEnded ? { state: "over", why: `${why}: not a way it follows`, by: "arc" } : { state: "out", why, by: "arc" });
      continue;
    }
    const ended = matched.map((r) => Date.parse(r?.ended ?? "")).filter((t) => !Number.isNaN(t));
    if (!ended.length) {
      parts.push({ state: "unknown", why: `it is not known when ${listed(f.arc.map(title))} ended` });
      continue;
    }
    const from = Math.min(...ended) + (f.afterDays ?? 0) * DAY;
    const to = w.maxDays !== undefined ? from + w.maxDays * DAY : undefined;
    if (to !== undefined && now >= to) parts.push({ state: "over", since: to, why: `its ${w.maxDays} day${w.maxDays === 1 ? "" : "s"} after ${listed(f.arc.map(title))} ended are over`, by: "arc" });
    else if (now < from) parts.push({ state: "coming", from, ...(to !== undefined ? { to } : {}), by: "arc" });
    else parts.push({ state: "in_force", from, ...(to !== undefined ? { to } : {}) });
  }
  if (w.during) {
    if (!facts.eventsInForce) parts.push({ state: "unknown", why: `it is not known whether the event ${title(w.during)} is in force` });
    else if (!facts.eventsInForce.has(w.during)) parts.push({ state: "out", why: `the event ${title(w.during)} is not in force`, by: "event" });
  }
  if (w.until) {
    const verdict = check(w.until, { now, runs: new Map(), eventsInForce: new Set(), ...(facts.resource ? { resource: facts.resource } : {}), ...(facts.war ? { war: facts.war } : {}) });
    if (verdict.met === "unknown") parts.push({ state: "unknown", why: verdict.why });
    else if (verdict.met === true) parts.push({ state: "out", why: sentence(w.until), by: "fact" });
  }
  // Over first: nothing brings it back. Then its dates, which say when; then what is not so now; then what nobody
  // could read. In force only when every part is.
  const all = [dates, ...parts];
  const first = (state: Force["state"]) => all.find((p) => p.state === state);
  const not = first("over") ?? (dates.state !== "in_force" ? dates : undefined) ?? first("coming") ?? first("out") ?? first("unknown");
  if (not) return not;
  const froms = all.flatMap((p) => (p.state === "in_force" && p.from !== undefined ? [p.from] : []));
  const tos = all.flatMap((p) => (p.state === "in_force" && p.to !== undefined ? [p.to] : []));
  return { state: "in_force", ...(froms.length ? { from: Math.max(...froms) } : {}), ...(tos.length ? { to: Math.min(...tos) } : {}) };
}

/**
 * Is this entry in force at `now`? The one answer for every reader of an entry's time.
 *
 * - An entry that is not in the lore is not in force: a draft and an archived entry are out of it (a person
 *   may bring either back), an ended one is over.
 * - A kind with no time (a setting, a character, a place, a story) is in force while it is in the lore.
 * - A server event: by its dates. Before its first window it is coming; in a window it is in force; after
 *   one it is over, or, when it comes back every year, out of its time until the next.
 * - A theme: by its dates and every other word it holds, all at once.
 * - An arc: while its run runs (or is paused); over when the run has ended. What may start it is its
 *   schedule's to say (`mayStart`, schedule.ts).
 *
 * A schedule that cannot be read, a run nobody listed, an event nobody looked up and a resource report with
 * no reading are unknown, and unknown is not in force.
 */
export function inForce(entry: Pick<Content, "id" | "kind" | "state" | "data" | "starts" | "ends">, now: number, facts: WhenFacts = {}): Force {
  if (entry.state === "ended") return { state: "over", why: "it has ended" };
  if (entry.state !== "approved" && entry.state !== "active") return { state: "out", why: entry.state === "draft" ? "it is a draft: a person approves it first" : `it is ${entry.state}` };
  if (!isTimed(entry.kind)) return { state: "in_force" };
  if (entry.kind === "arc") {
    if (!facts.runs) return { state: "unknown", why: "its run is not known" };
    const run = facts.runs.get(entry.id);
    if (!run) return { state: "out", why: "it has not started" };
    if (run.state === "running" || run.state === "suspended") return { state: "in_force", from: Date.parse(run.started) };
    return { state: "over", ...(run.ended ? { since: Date.parse(run.ended) } : {}), why: "its run is over, and an arc runs once" };
  }
  const read = whenOf(entry);
  if (!read.when) return { state: "unknown", why: `its schedule cannot be read (${read.problem ?? "unknown"})` };
  return entry.kind === "event" ? byDates(read.when, now, true) : themeForce(read.when, now, facts);
}

/** The window an entry is in, or its next one: what a line about it should give as its dates. Undefined: none known. */
export function windowNow(f: Force): Window | undefined {
  if (f.state === "in_force" || f.state === "coming") return { ...(f.from !== undefined ? { from: f.from } : {}), ...(f.to !== undefined ? { to: f.to } : {}) };
  if (f.state === "out" && f.until !== undefined) return { from: f.until, ...(f.to !== undefined ? { to: f.to } : {}) };
  return undefined;
}

/**
 * How agents are told of a timed entry: "running" while it is in force, "upcoming" from `ahead` before its
 * next window starts (its first, or the next of every year). Undefined: it is not told now.
 */
export function toldAs(f: Force, now: number, ahead: number = EVENT_LOOKAHEAD_MS): "running" | "upcoming" | undefined {
  if (f.state === "in_force") return "running";
  const next = f.state === "coming" ? f.from : f.state === "out" ? f.until : undefined;
  return next !== undefined && next > now && next - now <= ahead ? "upcoming" : undefined;
}

/** The answer in a few words a person reads beside an entry: "in force until 2027-01-06", "comes back 2027-12-20". */
export function forceWords(f: Force): string {
  switch (f.state) {
    case "in_force":
      return f.to !== undefined ? `in force until ${day(f.to)}` : "in force";
    case "coming":
      return `begins ${day(f.from)}`;
    case "out":
      return f.until !== undefined ? `out of its time: comes back ${day(f.until)}` : `not in force: ${f.why}`;
    case "over":
      return `over: ${f.why}`;
    case "unknown":
      return `not in force: ${f.why}`;
  }
}

/** What a schedule's shared words will do, in one sentence a form shows under them: "In force each year from 20 December to 6 January". */
export function whenWords(kind: TimedKind, w: When): string {
  const md = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  if (kind !== "arc" && w.repeat === "yearly" && w.notBefore && w.endBy) return `In force each year from ${md(w.notBefore)} to ${md(w.endBy)} (UTC), first on ${day(Date.parse(w.notBefore))}; it comes back by itself and never ends`;
  if (w.notBefore && w.endBy) return `In force once, from ${dateWords(w.notBefore)} to ${dateWords(w.endBy)}; then it is ended by the clock`;
  if (w.notBefore) return `In force from ${dateWords(w.notBefore)}, with no end`;
  if (w.endBy) return `In force until ${dateWords(w.endBy)}; then it is ended by the clock`;
  return "No dates";
}
