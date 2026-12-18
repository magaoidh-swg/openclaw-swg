/**
 * An arc's schedule: when it may start, when it must end, and when it stands still, written with
 * the arc (`data.schedule`, with the content's `starts` as "not before" and `ends` as "end by") and
 * approved with it.
 *
 * Pure: the schedule's fields checked, the arcs it names checked against the others (they exist,
 * the outcomes are theirs, no chain comes back to itself), and the decisions the clock will take
 * from the facts of one moment (conditions.ts). The same answers serve the arc's page ("it would
 * wait because …"), so a page never says something the clock does not do.
 *
 * No I/O here.
 */
import { ArcProblem, checkPhases, outcomesOf, type ArcPhase } from "./arc.js";
import type { ArcRun, Content, Store } from "./store.js";
import { check, dateWords, playersInRange, sentence, SPECIAL_OUTCOMES, type Condition, type Facts } from "./conditions.js";
import { arcIds, checkWhen, inForce, unknownRefusal, unknownWords, WhenProblem, wholeIn, type Follow, type When } from "./when.js";

// The limits of the words every timed kind shares are when.ts's; they are named here as they always were.
export { SCHEDULE_AFTER_DAYS_MAX, SCHEDULE_FOLLOWS_MAX, SCHEDULE_MAX_DAYS, type Follow } from "./when.js";
export const SCHEDULE_PLAYERS_MAX = 10_000;
export const SCHEDULE_MINUTES_MAX = 24 * 60;
export const SCHEDULE_NOT_WITH_MAX = 12;

/**
 * What an arc says about when it runs: the words every timed kind shares (when.ts: its dates, `maxDays`,
 * `follows`, `during`, `repeat`), and the ones that belong to something that starts once and can be missed.
 */
export interface Schedule extends Omit<When, "with" | "until"> {
  /** The window closes: not started by then, it is missed. */
  startBy?: string;
  players?: { min?: number; max?: number; minutes: number };
  notWith?: string[];
  /** With `during`: it expires when that event ends. */
  endsWithEvent?: boolean;
  /** While fewer than this many are online for so many minutes, it stands still (off unless written). */
  hold?: { playersBelow: number; minutes: number };
}

const obj = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

function instant(v: unknown, what: string): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw new ArcProblem(`${what}: a date and time, such as 2027-03-10T00:00:00Z`);
  return new Date(Date.parse(v)).toISOString();
}

/** A problem of the shared check, as an arc's: the same sentence. */
function asArc<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    if (e instanceof WhenProblem) throw new ArcProblem(e.message);
    throw e;
  }
}

/**
 * The schedule an arc's fields hold, checked on its own. The part every timed kind shares is when.ts's
 * (`checkWhen`: the words an arc takes, `maxDays`, `follows`, `during`, `repeat`); the rest is an arc's own,
 * here: `startBy`, `players`, `notWith`, `hold` and `endsWithEvent`, the dates in order (not before, then
 * start by, then end by), and a phase's least days not above its days. The arcs and the event it names are
 * checked against the lore by `scheduleProblems`. Throws ArcProblem.
 */
export function checkSchedule(data: unknown, starts: string | undefined, ends: string | undefined, phases: readonly ArcPhase[] = []): Schedule {
  const { with: _with, until: _until, ...shared } = asArc(() => checkWhen("arc", data, starts, ends));
  const s: Schedule = shared;
  const r = obj(obj(data)?.schedule) ?? {};
  const whole = (v: unknown, what: string, min: number, max: number) => asArc(() => wholeIn(v, what, min, max));
  const startBy = instant(r.startBy, "schedule.startBy (start by)");
  if (startBy) s.startBy = startBy;
  if (s.notBefore && s.startBy && s.startBy < s.notBefore) throw new ArcProblem("schedule.startBy (start by) is before not before: the window would never open");
  if (s.endBy && s.startBy && s.endBy < s.startBy) throw new ArcProblem("ends (end by) is before start by: it could expire before it may start");
  if (r.players !== undefined && r.players !== null) {
    const p = obj(r.players);
    if (!p) throw new ArcProblem("schedule.players: {min, max, minutes}");
    const min = whole(p.min, "schedule.players.min", 0, SCHEDULE_PLAYERS_MAX);
    const max = whole(p.max, "schedule.players.max", 0, SCHEDULE_PLAYERS_MAX);
    if (min === undefined && max === undefined) throw new ArcProblem("schedule.players: give min, max or both");
    if (min !== undefined && max !== undefined && min > max) throw new ArcProblem("schedule.players: min is above max");
    s.players = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), minutes: whole(p.minutes, "schedule.players.minutes", 0, SCHEDULE_MINUTES_MAX) ?? 10 };
  }
  if (r.notWith !== undefined && r.notWith !== null && !(Array.isArray(r.notWith) && !r.notWith.length)) s.notWith = asArc(() => arcIds(r.notWith, "schedule.notWith", SCHEDULE_NOT_WITH_MAX));
  if (r.endsWithEvent === true) {
    if (!s.during) throw new ArcProblem("schedule.endsWithEvent: name the event (during)");
    s.endsWithEvent = true;
  }
  if (r.hold !== undefined && r.hold !== null) {
    const h = obj(r.hold);
    const below = whole(h?.playersBelow, "schedule.hold.playersBelow", 1, SCHEDULE_PLAYERS_MAX);
    if (!h || below === undefined) throw new ArcProblem("schedule.hold: {playersBelow, minutes}");
    s.hold = { playersBelow: below, minutes: whole(h.minutes, "schedule.hold.minutes", 0, SCHEDULE_MINUTES_MAX) ?? 10 };
  }
  if (unknownWords(r).length) throw new ArcProblem(unknownRefusal(unknownWords(r)));
  phases.forEach((ph, i) => {
    if (ph.atLeastDays !== undefined && ph.days !== undefined && ph.atLeastDays > ph.days) throw new ArcProblem(`phase ${i + 1} atLeastDays: more than its ${ph.days} day(s)`);
  });
  return s;
}

/** A schedule that says nothing: the arc starts only when a person starts it. */
export const scheduleIsEmpty = (s: Schedule) => Object.keys(s).length === 0;

/** Another piece of the lore, as the schedule's names are checked against it. */
export interface Other {
  id: string;
  kind: string;
  state: string;
  title: string;
  /** For an arc: the ids of its outcomes, and the arcs its own schedule follows. */
  outcomes?: string[];
  follows?: string[];
}

/** The arcs a schedule follows, every id once. */
export const followedArcs = (s: Schedule): string[] => [...new Set((s.follows ?? []).flatMap((f) => f.arc))];

/**
 * What is wrong with the names a schedule holds, checked against the rest of the lore: a followed
 * arc that is not an arc (or, when `existing` is asked, that does not exist), an outcome it does not
 * name, a chain that comes back to this arc, an event that is not an event. Archived arcs are not
 * part of any chain. Each problem is a sentence; none is an empty list.
 */
export function scheduleProblems(id: string, s: Schedule, others: readonly Other[], o: { existing: boolean }): string[] {
  const out: string[] = [];
  const byId = new Map(others.filter((x) => x.id !== id).map((x) => [x.id, x]));
  for (const f of s.follows ?? []) {
    for (const a of f.arc) {
      if (a === id) {
        out.push(`it follows itself (${id})`);
        continue;
      }
      const other = byId.get(a);
      if (!other) {
        if (o.existing) out.push(`it follows ${a}, and the lore has no arc ${a}`);
        continue;
      }
      if (other.kind !== "arc") {
        out.push(`it follows ${a}, which is a ${other.kind}, not an arc`);
        continue;
      }
      if (o.existing && other.state === "archived") out.push(`it follows ${a} ("${other.title}"), which is archived: it would never start`);
      const theirs = other.outcomes ?? [];
      const unknown = (f.outcomes ?? []).filter((x) => !(SPECIAL_OUTCOMES as readonly string[]).includes(x) && !theirs.includes(x));
      if (unknown.length) out.push(`it follows ${a} ("${other.title}") with ${unknown.join(", ")}, which ${theirs.length ? `is not one of its outcomes (${theirs.join(", ")})` : "names no outcomes"}`);
    }
  }
  for (const a of s.notWith ?? []) {
    const other = byId.get(a);
    if (a === id) out.push("it cannot be kept from running with itself (notWith names it)");
    else if (other && other.kind !== "arc") out.push(`notWith names ${a}, which is a ${other.kind}, not an arc`);
    else if (!other && o.existing) out.push(`notWith names ${a}, and the lore has no arc ${a}`);
  }
  if (s.during) {
    const ev = byId.get(s.during);
    if (ev && ev.kind !== "event") out.push(`during names ${s.during}, which is a ${ev.kind}, not an event`);
    else if (!ev && o.existing) out.push(`during names ${s.during}, and the lore has no event ${s.during}`);
  }
  const loop = loopThrough(id, followedArcs(s), others);
  if (loop) out.push(`the arcs it follows come back to it: ${loop.join(" → ")}. A chain that loops would wait forever`);
  return out;
}

/** The chain from `id` back to itself through the arcs that follow one another, when there is one. */
export function loopThrough(id: string, follows: readonly string[], others: readonly Other[]): string[] | undefined {
  const edges = new Map<string, readonly string[]>(others.filter((x) => x.kind === "arc" && x.state !== "archived" && x.id !== id).map((x) => [x.id, x.follows ?? []]));
  edges.set(id, follows);
  const seen = new Set<string>();
  const walk = (at: string, path: string[]): string[] | undefined => {
    for (const next of edges.get(at) ?? []) {
      if (next === id) return [...path, id];
      if (seen.has(next)) continue;
      seen.add(next);
      const found = walk(next, [...path, next]);
      if (found) return found;
    }
    return undefined;
  };
  return walk(id, [id]);
}

/** What must be true for it to start, in order. */
export function startConditions(s: Schedule): Condition[] {
  return [
    ...(s.notBefore ? [{ kind: "not_before", at: s.notBefore } as const] : []),
    ...(s.startBy ? [{ kind: "start_by", at: s.startBy } as const] : []),
    ...(s.follows ?? []).map((f) => ({ kind: "follows", arcs: f.arc, ...(f.outcomes ? { outcomes: f.outcomes } : {}), ...(f.afterDays ? { afterDays: f.afterDays } : {}) }) as const),
    ...(s.notWith ? [{ kind: "not_with", arcs: s.notWith } as const] : []),
    ...(s.during ? [{ kind: "during", event: s.during } as const] : []),
    ...(s.players ? [{ kind: "players", ...s.players } as const] : []),
    // nothing starts at the moment it would expire
    ...(s.endBy ? [{ kind: "end_by", at: s.endBy } as const] : []),
  ];
}

/** What ends it while it runs (or is paused, or held). */
export function endConditions(s: Schedule): Condition[] {
  return [
    ...(s.endBy ? [{ kind: "end_by", at: s.endBy } as const] : []),
    ...(s.maxDays ? [{ kind: "max_days", days: s.maxDays } as const] : []),
    ...(s.during && s.endsWithEvent ? [{ kind: "ends_with_event", event: s.during } as const] : []),
  ];
}

/** The schedule in sentences: what it waits for, what ends it, what holds it. */
export function scheduleWords(s: Schedule, f: Pick<Facts, "titles"> = {}): string[] {
  return [
    ...startConditions(s)
      .filter((c) => c.kind !== "end_by")
      .map((c) => (c.kind === "start_by" ? `must start by ${dateWords(c.at)}, or it is missed` : `starts ${sentence(c, f)}`)),
    ...endConditions(s).map((c) => sentence(c, f)),
    ...(s.hold ? [sentence({ kind: "hold", ...s.hold }, f)] : []),
    ...(s.repeat === "yearly" ? ["when it is over, next year's draft is written"] : []),
  ];
}

export type StartDecision = { what: "start" } | { what: "wait"; why: string[]; open: boolean } | { what: "missed"; why: string };

/**
 * May an armed arc start now? `missed` when its window has closed, or when every arc a follow
 * names has ended and none in a way it starts on (the branch not taken): an arc runs once, and a
 * window a person closed is not opened late. `wait` with every reason, and whether the window is
 * open yet. Unknown is never taken for true: a requirement that cannot be known waits.
 */
export function mayStart(s: Schedule, f: Facts): StartDecision {
  if (s.startBy && f.now > Date.parse(s.startBy)) return { what: "missed", why: `its window closed at ${s.startBy.slice(0, 16).replace("T", " ")} UTC before it started` };
  if (s.endBy && f.now >= Date.parse(s.endBy)) return { what: "missed", why: `its end by date passed before it started` };
  for (const fl of s.follows ?? []) {
    const c: Condition = { kind: "follows", arcs: fl.arc, ...(fl.outcomes ? { outcomes: fl.outcomes } : {}) };
    const runs = fl.arc.map((a) => f.runs.get(a));
    const ended = runs.every((r) => r && (r.state === "ended" || r.state === "cancelled"));
    if (ended && check(c, f).met === false) {
      const v = check(c, f);
      return { what: "missed", why: v.met === false ? v.why : "the arcs it follows ended another way" };
    }
  }
  const why = startConditions(s)
    .map((c) => check(c, f))
    .filter((v): v is { met: false; why: string } | { met: "unknown"; why: string } => v.met !== true)
    .map((v) => v.why);
  if (!why.length) return { what: "start" };
  return { what: "wait", why, open: !s.notBefore || f.now >= Date.parse(s.notBefore) };
}

/** Must a running (or paused, or held) arc end now, and why: its end by date, its most days, or its event. */
export function mustEnd(s: Schedule, f: Facts): { cause: "expired" | "event"; why: string } | undefined {
  for (const c of endConditions(s)) {
    const v = check(c, f);
    if (v.met === false) return { cause: c.kind === "ends_with_event" ? "event" : "expired", why: v.why };
  }
  return undefined;
}

/**
 * Should a running arc be held (paused by rule), or a held one released? undefined: no change,
 * and always when who is online is not known: a run is never held or released on a guess.
 */
export function holdNow(s: Schedule, f: Facts, held: boolean): "hold" | "release" | undefined {
  if (!s.hold || f.online === undefined) return undefined;
  const v = check({ kind: "hold", ...s.hold }, f);
  if (!held && v.met === false) return "hold";
  if (held && f.online >= s.hold.playersBelow && (f.now - (f.since?.back ?? f.now)) / 60_000 >= s.hold.minutes) return "release";
  return undefined;
}

/**
 * Since when each timed requirement has held, after this look: kept while it holds, started now
 * when it begins to, dropped when it stops. Who is online not known: nothing changes. `players`
 * for the start, `hold` for fewer than the hold's number, `back` for the hold's number back again.
 */
export function nextSince(s: Schedule, f: Facts): Record<string, number> {
  const was = { ...(f.since ?? {}) };
  if (f.online === undefined) return was;
  const keep = (key: string, holds: boolean) => {
    if (holds) was[key] ??= f.now;
    else delete was[key];
  };
  if (s.players) keep("players", playersInRange(s.players, f.online) === true);
  if (s.hold) {
    keep("hold", f.online < s.hold.playersBelow);
    keep("back", f.online >= s.hold.playersBelow);
  }
  return was;
}

/** A stored arc's schedule; empty when its fields cannot be read (the content check says why). */
export function scheduleOf(arc: Pick<Content, "data" | "starts" | "ends">): Schedule {
  try {
    const data: unknown = JSON.parse(arc.data);
    return checkSchedule(data, arc.starts, arc.ends, checkPhases(data));
  } catch {
    return {};
  }
}

/** The pieces of the lore, as a schedule's names are checked against them. */
export function othersOf(contents: readonly Content[]): Other[] {
  return contents.map((c) => ({
    id: c.id,
    kind: c.kind,
    state: c.state,
    title: c.title,
    ...(c.kind === "arc" ? { outcomes: outcomesOf(c).map((o) => o.id), follows: followedArcs(scheduleOf(c)) } : {}),
  }));
}

/** The runs as the conditions read them. */
export function runFacts(runs: readonly ArcRun[]): Map<string, import("./conditions.js").RunFact> {
  return new Map(runs.map((r) => [r.arc, { state: r.state, started: r.started, ...(r.ended ? { ended: r.ended } : {}), ...(r.endCause ? { endCause: r.endCause } : {}), ...(r.outcome ? { outcome: r.outcome } : {}) }]));
}

/**
 * The problems of an arc's schedule against the lore as the store holds it now (the only function
 * here that reads, through the store it is handed). `existing`: on approval a followed arc, an arc
 * it may not run with and its event must exist; on save of a draft they may be written later.
 */
export async function scheduleProblemsIn(store: Pick<Store, "listContent">, arc: Pick<Content, "id" | "data" | "starts" | "ends">, existing: boolean): Promise<string[]> {
  const s = scheduleOf(arc);
  if (scheduleIsEmpty(s)) return [];
  const others = othersOf([...(await store.listContent({ kind: "arc" })), ...(await store.listContent({ kind: "event" }))]);
  return scheduleProblems(arc.id, s, others, { existing });
}

/** The schedule's problems as one sentence a person or an agent can act on. */
export const scheduleRefusal = (title: string, problems: readonly string[]) => `the schedule of "${title}" cannot be kept: ${problems.map((p, i) => `${i + 1}. ${p}`).join(" ")}`;

/**
 * What the schedule of an arc that has not started would do now: its requirements in sentences, and
 * whether it would start, wait (and why) or be missed. Who is online is not asked here, so a
 * requirement on players says that it is not known. Nothing acts on it (issue #191, slice 3 does).
 */
export async function wouldRun(store: Pick<Store, "listContent" | "listArcRuns">, arc: Content, now: number): Promise<{ words: string[]; would?: StartDecision } | undefined> {
  const s = scheduleOf(arc);
  if (scheduleIsEmpty(s)) return undefined;
  const contents = [...(await store.listContent({ kind: "arc" })), ...(await store.listContent({ kind: "event" }))];
  const titles = new Map(contents.map((c) => [c.id, c.title]));
  const events = contents.filter((c) => c.kind === "event" && inForce(c, now).state === "in_force");
  const runs = runFacts(await store.listArcRuns());
  return { words: scheduleWords(s, { titles }), ...(runs.has(arc.id) ? {} : { would: mayStart(s, { now, runs, eventsInForce: new Set(events.map((e) => e.id)), titles }) }) };
}
