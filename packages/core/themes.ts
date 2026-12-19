/**
 * A theme in force (issue #486; decision D3 of docs/design/domain.md): a setting is what is always true, a
 * theme is what is true now.
 *
 *   a theme is in force when   it is in the lore (approved)
 *                              and a person has not switched it off        (theme_turn.switched)
 *                              and its time has come                       (inForce, when.ts: the one answer)
 *                              and there is room for it on its planets     (themesAtOnce: those that began first stay)
 *
 *   standings()  → every reader: `lore`, `situation`, a character that answers by itself, the Server lore list, the Roadmap
 *   clockThemes() → every minute: each turn is one line in the activity (what turned it: its date, the event, the
 *                   arc, a fact of the game, a person) and, when the theme has one, a headline; a theme whose time
 *                   cannot come again is set to `ended`
 *
 * Nothing here decides a theme's time: `inForce` does, from the words `checkWhen` took. This adds the two things
 * that are not time (the person's switch and how many at once) and writes what the clock saw. In force is
 * computed on each read and stored nowhere: the record (`theme_turn`) is the switch, and the turn the clock last
 * wrote, kept so that each turn is written once.
 *
 * **Unknown is never taken for true**: a theme whose condition cannot be read is not in force, and its standing
 * says why. A theme is words told to agents and nothing else: nothing is placed, so nothing remains in the game.
 */
import type { GameFacts } from "./arc.js";
import { dateWords, sentence } from "./conditions.js";
import { checkTurnHeadlines } from "./content.js";
import { expiresFrom, newsId } from "./news.js";
import { othersOf, runFacts } from "./schedule.js";
import { entryPlanets } from "./scope.js";
import type { Content, Store, StoredSetting, ThemeTurn } from "./store.js";
import { inForce, toldAs, whenOf, windowNow, windows, type Force, type When, type WhenFacts, type Window } from "./when.js";

const DAY = 24 * 60 * 60 * 1000;

/** The setting of how many themes are in force on one planet at once. */
export const THEMES_AT_ONCE_KEY = "themesAtOnce";
export const THEMES_AT_ONCE_DEFAULT = 3;
export const THEMES_AT_ONCE_MAX = 50;
/** How far ahead a theme is told as coming, so that a story can lead into it: as an arc on the roadmap is (#191). */
export const THEME_LOOKAHEAD_MS = 7 * DAY;

/** Who the activity names for what the clock did to a theme. */
const CLOCK = "clock";

/** How many themes are in force on one planet at once, from the store's settings. */
export function themesAtOnce(saved: Readonly<Record<string, StoredSetting>>): number {
  const many = Number(saved[THEMES_AT_ONCE_KEY]?.value);
  return Number.isInteger(many) && many >= 1 && many <= THEMES_AT_ONCE_MAX ? many : THEMES_AT_ONCE_DEFAULT;
}

/**
 * What turned a theme, in a word: its date, an event, an arc, a fact of the game, a person's switch, the number
 * of themes at once, the lore (it was approved, sent back, archived or ended), or something nobody could read.
 */
export const THEME_CAUSES = ["date", "event", "arc", "fact", "person", "limit", "lore", "unknown"] as const;
export type ThemeCause = (typeof THEME_CAUSES)[number];

/** How one theme stands at a moment. */
export interface ThemeStanding {
  theme: Content;
  /** What its time alone says (`inForce`): the lore's state, its dates and every word of its schedule. */
  time: Force;
  /** Switched on (a theme never switched is on). */
  on: boolean;
  switchedBy?: string;
  switchedAt?: string;
  /** Its time has come and it is on, and more themes are due on one of its planets than are told at once: why it waits. */
  waits?: string;
  /** In force: told to agents. True only when it is in the lore, on, its time has come, and there is room. */
  inForce: boolean;
  /** Why it is in force or why not, in a word and in a sentence. */
  cause: ThemeCause;
  why: string;
}

const listed = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const day = (iso: string) => iso.slice(0, 10);
const moment = (ms: number) => dateWords(new Date(ms).toISOString());

/** The words of a theme's time that hold now, as a turn into force names them, and the first of them as its cause. */
function holds(w: When | undefined, time: Force, facts: WhenFacts): { cause: ThemeCause; why: string } {
  const title = (id: string) => facts.titles?.get(id) ?? id;
  const parts: Array<{ cause: ThemeCause; why: string }> = [];
  if (w?.during) parts.push({ cause: "event", why: `the event ${title(w.during)} is in force` });
  if (w?.with) parts.push({ cause: "arc", why: `the arc ${title(w.with)} runs` });
  for (const f of w?.follows ?? []) parts.push({ cause: "arc", why: `${listed(f.arc.map(title))} ended${f.outcomes?.length ? ` with ${f.outcomes.join(" or ")}` : ""}` });
  if (w?.notBefore || w?.endBy) parts.push({ cause: "date", why: w.repeat === "yearly" ? "its season has come" : w.notBefore ? `its date has come (${dateWords(w.notBefore)})` : "it is inside its dates" });
  if (!parts.length) return { cause: "lore", why: "it has no time, so it is always in force" };
  const until = time.state === "in_force" && time.to !== undefined ? `, until ${moment(time.to)}` : "";
  return { cause: (parts[0] as { cause: ThemeCause }).cause, why: `${parts.map((p) => p.why).join(", and ")}${until}` };
}

/** Why a theme's time says it is not in force, in a word: the lore's state, or the word of its time that keeps it out (`by`, when.ts). */
function outCause(canon: boolean, time: Force): ThemeCause {
  if (!canon) return "lore";
  if (time.state === "unknown") return "unknown";
  return ("by" in time ? time.by : undefined) ?? "date";
}

/**
 * How every theme stands at `now`: its time (`inForce`), the person's switch, and how many are in force at once.
 *
 * `atOnce`: at most so many themes in force on one planet. A theme for everywhere counts on every planet. Over
 * it, the ones that began first stay: those the clock already saw in force, by when it saw them turn; then the
 * rest by when their time came, then by id. A theme that waits is not in force, and says which ones hold its
 * place. A theme is in force as a whole or not at all: one for everywhere waits while any planet is full.
 */
export function standings(themes: readonly Content[], turns: readonly ThemeTurn[], facts: WhenFacts, now: number, atOnce: number = THEMES_AT_ONCE_DEFAULT): ThemeStanding[] {
  const turn = new Map(turns.map((t) => [t.theme, t]));
  const out = new Map<string, ThemeStanding>();
  const due: Array<{ theme: Content; time: Force; when?: When; began: number; seen: boolean }> = [];
  for (const theme of themes) {
    if (theme.kind !== "theme") continue;
    const record = turn.get(theme.id);
    const time = inForce(theme, now, facts);
    const when = whenOf(theme).when;
    const on = record?.on !== false;
    const canon = theme.state === "approved" || theme.state === "active";
    const base = { theme, time, on, ...(record?.switchedBy ? { switchedBy: record.switchedBy } : {}), ...(record?.switchedAt ? { switchedAt: record.switchedAt } : {}) };
    // switched off: said first, while the theme is in the lore and its time can still come
    if (!on && canon && time.state !== "over") {
      out.set(theme.id, { ...base, inForce: false, cause: "person", why: offWords(record) });
      continue;
    }
    if (time.state !== "in_force") {
      // what its time says: the lore's state, its dates, its words
      out.set(theme.id, { ...base, inForce: false, cause: outCause(canon, time), why: time.state === "coming" ? `it begins ${moment(time.from)}` : time.why });
      continue;
    }
    const seen = record?.force === "in" && record.since !== undefined;
    due.push({ theme, time, ...(when ? { when } : {}), seen, began: seen ? Date.parse(record?.since ?? "") : (time.from ?? Date.parse(theme.updated)) });
    out.set(theme.id, { ...base, inForce: true, ...holds(when, time, facts) });
  }
  // room: those the clock saw in force first, in the order it saw them; then by when their time came
  due.sort((a, b) => Number(b.seen) - Number(a.seen) || (Number.isNaN(a.began) ? 0 : a.began) - (Number.isNaN(b.began) ? 0 : b.began) || a.theme.id.localeCompare(b.theme.id));
  const everywhere: Content[] = [];
  const on = new Map<string, Content[]>();
  for (const d of due) {
    const planets = entryPlanets(d.theme);
    // the planets that would be over the number with this one: for a theme for everywhere, any planet that is full
    const full = (planets.length ? planets : [...on.keys(), ""]).filter((p) => everywhere.length + (on.get(p)?.length ?? 0) >= atOnce);
    if (!full.length) {
      if (planets.length) for (const p of planets) on.set(p, [...(on.get(p) ?? []), d.theme]);
      else everywhere.push(d.theme);
      continue;
    }
    const where = full[0] as string;
    const ahead = [...everywhere, ...(on.get(where) ?? [])].map((c) => `"${c.title}"`);
    const waits = `it waits: ${atOnce === 1 ? "one theme is" : `${atOnce} themes are`} in force ${where ? `on ${where}` : "everywhere"} already (${listed(ahead)}), and this server tells ${atOnce} at once (the setting ${THEMES_AT_ONCE_KEY})`;
    const was = out.get(d.theme.id) as ThemeStanding;
    out.set(d.theme.id, { ...was, inForce: false, waits, cause: "limit", why: waits });
  }
  return themes.flatMap((t) => out.get(t.id) ?? []);
}

const offWords = (record: ThemeTurn | undefined) => `it is switched off${record?.switchedBy ? ` (by ${record.switchedBy}${record.switchedAt ? `, ${day(record.switchedAt)}` : ""})` : ""}`;

/** A theme's standing in a few words a person reads beside it: "in force until 2027-01-06", "off", "out of its time: comes back 2027-12-20". */
export function standingWords(s: ThemeStanding): string {
  const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  if (s.inForce) return s.time.state === "in_force" && s.time.to !== undefined ? `in force until ${d(s.time.to)}` : "in force";
  const canon = s.theme.state === "approved" || s.theme.state === "active";
  if (!s.on && canon && s.time.state !== "over") {
    // what its time says while it is off: On would bring exactly that back
    const time = s.time.state === "in_force" ? (s.time.to !== undefined ? `its time has come, until ${d(s.time.to)}` : "its time has come") : s.time.state === "coming" ? `its time begins ${d(s.time.from)}` : s.time.state === "out" && s.time.until !== undefined ? `out of its time until ${d(s.time.until)}` : s.time.why;
    return `off: ${time}`;
  }
  if (s.waits) return s.waits;
  switch (s.time.state) {
    case "coming":
      return `begins ${d(s.time.from)}`;
    case "out":
      return s.time.until !== undefined ? `out of its time: comes back ${d(s.time.until)}` : `not in force: ${s.time.why}`;
    case "over":
      return `over: ${s.time.why}`;
    case "unknown":
      return `not in force: ${s.time.why}`;
    default:
      return "in force";
  }
}

/** The state of a theme's standing in one word, for a badge and a filter. */
export type StandingState = "in_force" | "off" | "waiting" | "coming" | "out" | "over" | "unknown";
export function standingState(s: ThemeStanding): StandingState {
  if (s.inForce) return "in_force";
  if (!s.on && s.time.state !== "over" && (s.theme.state === "approved" || s.theme.state === "active")) return "off";
  if (s.waits) return "waiting";
  return s.time.state === "in_force" ? "out" : s.time.state;
}

/**
 * How agents are told of a theme: "in force" (with until when, where its time says), or "coming" from seven
 * days before its time begins, so that a story can lead into it. Undefined: it is not told now. A theme that is
 * switched off, waits for room, or cannot be read is not told.
 */
export function themeTold(s: ThemeStanding, now: number): { as: "in force" | "coming"; window?: Window } | undefined {
  if (s.inForce) return { as: "in force", ...(windowNow(s.time) ? { window: windowNow(s.time) as Window } : {}) };
  if (!s.on || s.waits) return undefined;
  return toldAs(s.time, now, THEME_LOOKAHEAD_MS) === "upcoming" ? { as: "coming", ...(windowNow(s.time) ? { window: windowNow(s.time) as Window } : {}) } : undefined;
}

/** " (until 2027-01-06 18:00 UTC)" for a theme in force with an end, " (from … until …)" for one that is coming; nothing for one with no time. */
export function toldDates(told: { as: "in force" | "coming"; window?: Window }): string {
  const from = told.window?.from;
  const to = told.window?.to;
  if (told.as === "coming") return from === undefined ? "" : ` (from ${moment(from)}${to !== undefined ? ` until ${moment(to)}` : ""})`;
  return to === undefined ? "" : ` (until ${moment(to)})`;
}

/** One span of a theme's time on the Roadmap. */
export interface ThemeSpan {
  from?: number;
  to?: number;
}

/**
 * When a theme's time falls inside a span of time (ms), as far as its own fields say: the windows of its dates
 * (one, or one a year), cut to the windows of the event it is in force during. `open`: it also depends on
 * something no date says (an arc that runs or ended, a fact of the game, an event with no end): the spans are
 * then the most it can be, and the Roadmap says what it waits for. A theme with no time has one span with no ends.
 */
export function themeSpans(theme: Pick<Content, "kind" | "data" | "starts" | "ends">, events: ReadonlyMap<string, Pick<Content, "kind" | "data" | "starts" | "ends">>, from: number, to: number): { spans: ThemeSpan[]; open: boolean; problem?: string } {
  const read = whenOf({ ...theme, kind: "theme" });
  if (!read.when) return { spans: [], open: false, problem: read.problem ?? "its schedule cannot be read" };
  const w = read.when;
  let spans: ThemeSpan[] = windows(w, from, to);
  let open = Boolean(w.with || w.follows || w.until);
  if (w.during) {
    const event = events.get(w.during);
    const ew = event ? whenOf({ ...event, kind: "event" }).when : undefined;
    if (!ew?.notBefore) return { spans: [], open: true };
    const during = windows(ew, from, to);
    spans = spans.flatMap((x) =>
      during.flatMap((e) => {
        const a = Math.max(x.from ?? Number.NEGATIVE_INFINITY, e.from ?? Number.NEGATIVE_INFINITY);
        const b = Math.min(x.to ?? Number.POSITIVE_INFINITY, e.to ?? Number.POSITIVE_INFINITY);
        return a < b ? [{ ...(Number.isFinite(a) ? { from: a } : {}), ...(Number.isFinite(b) ? { to: b } : {}) }] : [];
      }),
    );
  }
  // an arc that ran or runs is not a date the entry holds: nothing is drawn for it, the words say it
  if ((w.with || w.follows) && !w.notBefore && !w.endBy && !w.during) spans = [];
  if (w.with || w.follows || w.until) open = true;
  return { spans, open };
}

/** A theme's time in one sentence, as its words say it: "every year from 20 December to 6 January, while the event Life Day is in force". "always" for none. */
export function timeWords(theme: Pick<Content, "kind" | "data" | "starts" | "ends">, titles?: ReadonlyMap<string, string>): string {
  const read = whenOf({ ...theme, kind: "theme" });
  if (!read.when) return `its time cannot be read (${read.problem ?? "unknown"})`;
  const w = read.when;
  const title = (id: string) => titles?.get(id) ?? id;
  const md = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const parts: string[] = [];
  if (w.repeat === "yearly" && w.notBefore && w.endBy) parts.push(`every year from ${md(w.notBefore)} to ${md(w.endBy)}`);
  else if (w.notBefore && w.endBy) parts.push(`from ${dateWords(w.notBefore)} until ${dateWords(w.endBy)}`);
  else if (w.notBefore) parts.push(`from ${dateWords(w.notBefore)}`);
  else if (w.endBy) parts.push(`until ${dateWords(w.endBy)}`);
  if (w.during) parts.push(`while the event ${title(w.during)} is in force`);
  if (w.with) parts.push(`while the arc ${title(w.with)} runs`);
  for (const f of w.follows ?? []) parts.push(`after ${f.arc.map(title).join(" or ")} ended${f.outcomes?.length ? ` with ${f.outcomes.join(" or ")}` : ""}${f.afterDays ? `, ${f.afterDays} day${f.afterDays === 1 ? "" : "s"} later` : ""}${w.maxDays ? `, for ${w.maxDays} day${w.maxDays === 1 ? "" : "s"}` : ""}`);
  if (w.until) parts.push(`until ${sentence(w.until)}`);
  return parts.length ? parts.join(", ") : "always";
}

/** The facts of a moment a theme's time reads: every arc's run, the events in force, their titles, and the resource report's newest reading when there is one. */
export async function themeFacts(store: Pick<Store, "listContent" | "listArcRuns">, nowMs: number, resource?: GameFacts): Promise<WhenFacts> {
  const named = [...(await store.listContent({ kind: "arc" })), ...(await store.listContent({ kind: "event" }))];
  return {
    runs: runFacts(await store.listArcRuns()),
    eventsInForce: new Set(named.filter((c) => c.kind === "event" && inForce(c, nowMs).state === "in_force").map((c) => c.id)),
    titles: new Map(named.map((c) => [c.id, c.title])),
    ...(resource?.resource ? { resource: resource.resource } : {}),
    ...(resource?.resourceRead ? { resourceRead: resource.resourceRead } : {}),
    ...(resource?.war ? { war: resource.war } : {}),
  };
}

/** How every theme of the store stands now. `resource`: the resource report's newest reading, for a theme that is out when a fact of the game is true. */
export async function themesNow(store: Pick<Store, "listContent" | "listArcRuns" | "themeTurns" | "settings">, nowMs: number, resource?: GameFacts): Promise<ThemeStanding[]> {
  const themes = await store.listContent({ kind: "theme" });
  if (!themes.length) return [];
  return standings(themes, await store.themeTurns(), await themeFacts(store, nowMs, resource), nowMs, themesAtOnce(await store.settings()));
}

/** The themes in force now: what `lore`, `situation` and a character that answers by itself are told. */
export const inForceOf = (stands: readonly ThemeStanding[]): Content[] => stands.filter((s) => s.inForce).map((s) => s.theme);

/** The problems of a theme's time against the lore: the event and the arcs it names. `existing`: on approval they must be there; a draft may name what is written later. */
export function themeProblems(w: When, others: ReadonlyArray<{ id: string; kind: string; state: string; title: string; outcomes?: readonly string[] }>, o: { existing: boolean }): string[] {
  const out: string[] = [];
  const byId = new Map(others.map((x) => [x.id, x]));
  const arc = (a: string, word: string): (typeof others)[number] | undefined => {
    const other = byId.get(a);
    if (!other) {
      if (o.existing) out.push(`${word} names ${a}, and the lore has no arc ${a}`);
      return undefined;
    }
    if (other.kind !== "arc") {
      out.push(`${word} names ${a}, which is a ${other.kind}, not an arc`);
      return undefined;
    }
    if (o.existing && other.state === "archived") out.push(`${word} names ${a} ("${other.title}"), which is archived: the theme would never be in force`);
    return other;
  };
  if (w.during) {
    const ev = byId.get(w.during);
    if (ev && ev.kind !== "event") out.push(`during names ${w.during}, which is a ${ev.kind}, not an event`);
    else if (!ev && o.existing) out.push(`during names ${w.during}, and the lore has no event ${w.during}`);
    else if (ev && o.existing && ev.state === "archived") out.push(`during names ${w.during} ("${ev.title}"), which is archived: the theme would never be in force`);
  }
  if (w.with) arc(w.with, "with");
  for (const f of w.follows ?? []) {
    for (const a of f.arc) {
      const other = arc(a, "follows");
      if (!other) continue;
      const theirs = other.outcomes ?? [];
      const unknown = (f.outcomes ?? []).filter((x) => x !== "expired" && x !== "cancelled" && !theirs.includes(x));
      if (unknown.length) out.push(`it follows ${a} ("${other.title}") with ${unknown.join(", ")}, which ${theirs.length ? `is not one of its outcomes (${theirs.join(", ")})` : "names no outcomes"}`);
    }
  }
  return out;
}

/**
 * The problems of a stored or a checked theme's time against the lore as the store holds it now. `existing`: on
 * approval the event and the arcs it names must be there; on a save of a draft they may be written later.
 */
export async function themeProblemsIn(store: Pick<Store, "listContent">, theme: Pick<Content, "kind" | "data" | "starts" | "ends">, existing: boolean): Promise<string[]> {
  const when = whenOf({ ...theme, kind: "theme" }).when;
  if (!when || (!when.during && !when.with && !when.follows)) return [];
  const others = othersOf([...(await store.listContent({ kind: "arc" })), ...(await store.listContent({ kind: "event" }))]);
  // an entry of another kind under that id is named too: "which is a cast, not an arc"
  const named = [when.during, when.with, ...(when.follows ?? []).flatMap((f) => f.arc)].filter((id): id is string => !!id && !others.some((o) => o.id === id));
  const rest = named.length ? (await store.listContent({})).filter((c) => named.includes(c.id)).map((c) => ({ id: c.id, kind: c.kind, state: c.state, title: c.title })) : [];
  return themeProblems(when, [...others, ...rest], { existing });
}

/** The refusal of a theme's time, as one sentence a person or an agent can act on. */
export const themeRefusal = (title: string, problems: readonly string[]) => `the time of "${title}" cannot be kept: ${problems.map((p, i) => `${i + 1}. ${p}`).join(" ")}`;

/** One thing the clock did to a theme this minute. */
export interface ThemeMove {
  id: string;
  title: string;
  what: "in" | "out" | "ended";
  cause: ThemeCause;
  text: string;
}

/** Where a theme's headline is news: its one planet, or everywhere. */
const newsPlanet = (theme: Content) => (entryPlanets(theme).length === 1 ? (entryPlanets(theme)[0] as string) : "");

/**
 * The themes' part of the clock, every minute. For each theme, what `standings` says against what the record
 * says the clock last saw:
 *
 * - it turned: the record is moved (only from what it was read as, so two clocks write one turn), a line is
 *   written in the activity with what turned it, and the theme's headline for that turn, when it has one, is
 *   news. A turn into or out of "nobody could read it" gets its line and no headline: the world did not change,
 *   the reading did. So does a theme taken out of the lore: a person took it back.
 * - it did not turn, and it is out for another reason than before (a person switched it on out of season): the
 *   record's reason is brought up to date, with no line.
 * - its time cannot come again (its `ends` has passed and it does not repeat, the days after its arc are over,
 *   the arc it runs with is over): the entry is set to `ended`, as an event is (when-clock.ts).
 *
 * Nothing in the game is asked or changed. It runs whether or not the arcs' schedule is switched off or held: a
 * theme places nothing, and one that is over is over. Every state is in the store: what turned while the
 * service was down is written at the first tick.
 */
export async function clockThemes(store: Pick<Store, "listContent" | "listArcRuns" | "themeTurns" | "settings" | "turnTheme" | "noteTheme" | "moveContentState" | "recordCall" | "addNews">, nowMs: number, resource?: GameFacts): Promise<ThemeMove[]> {
  const now = new Date(nowMs).toISOString();
  const moves: ThemeMove[] = [];
  const stands = await themesNow(store, nowMs, resource);
  if (!stands.length) return moves;
  const turns = new Map((await store.themeTurns()).map((t) => [t.theme, t]));
  const line = async (id: string, args: Record<string, unknown>, text: string) => store.recordCall({ ts: now, role: "service", client: CLOCK, tool: "lore", args: JSON.stringify({ id, ...args }), result: text, isError: false, ms: 0 });
  for (const s of stands) {
    const c = s.theme;
    const record = turns.get(c.id);
    const was = record?.force ?? "out";
    const is = s.inForce ? "in" : "out";
    const canon = c.state === "approved" || c.state === "active";
    if (was !== is) {
      // a theme that was never in force and is not in the lore has nothing to say
      if (await store.turnTheme(c.id, was, is, s.cause, s.why, now)) {
        const text = is === "in" ? `the theme "${c.title}" (${c.id}) is in force: ${s.why}` : `the theme "${c.title}" (${c.id}) is out of force: ${s.why}`;
        await line(c.id, { force: is, cause: s.cause }, text);
        moves.push({ id: c.id, title: c.title, what: is, cause: s.cause, text });
        // its headline: not when only the reading changed, and not for a theme a person took out of the lore
        const quiet = s.cause === "unknown" || record?.cause === "unknown" || (is === "out" && !canon);
        if (!quiet) await headline(store, c, is === "in" ? "begins" : "ends", now);
      }
    } else if (is === "out" && record && record.cause !== s.cause && canon) {
      await store.noteTheme(c.id, s.cause, s.why, now);
    }
    // over for good: the one state the clock writes
    if (canon && s.time.state === "over" && (await store.moveContentState(c.id, c.state, "ended", CLOCK, now))) {
      const text = `the theme "${c.title}" (${c.id}) is ended: ${s.time.why}`;
      await line(c.id, { state: "ended" }, text);
      moves.push({ id: c.id, title: c.title, what: "ended", cause: s.cause, text });
    }
  }
  return moves;
}

/** A theme's headline for a turn, as the news: written once for each turn. Never throws: a headline is not worth a turn. */
async function headline(store: Pick<Store, "addNews">, theme: Content, which: "begins" | "ends", now: string): Promise<void> {
  try {
    const text = checkTurnHeadlines(JSON.parse(theme.data || "{}"))[which];
    if (!text) return;
    await store.addNews({ id: newsId(), text, planet: newsPlanet(theme), sourceKind: "theme", sourceId: theme.id, key: `theme:${theme.id}:${which}:${now.slice(0, 16)}`, expires: expiresFrom(now) }, now);
  } catch (e) {
    console.error(`[swg-gamemaster] the news of theme ${theme.id} could not be written: ${e instanceof Error ? e.message : String(e)}`);
  }
}
