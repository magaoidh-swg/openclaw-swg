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
import { ARC_OUTCOME_ID, ArcProblem, checkPhases, outcomesOf, type ArcPhase } from "./arc.js";
import type { ArcRun, Content, Store } from "./store.js";
import { check, dateWords, playersInRange, sentence, SPECIAL_OUTCOMES, type Condition, type Facts } from "./conditions.js";
import { appliesNow } from "./content.js";

export const SCHEDULE_MAX_DAYS = 365;
export const SCHEDULE_PLAYERS_MAX = 10_000;
export const SCHEDULE_MINUTES_MAX = 24 * 60;
export const SCHEDULE_AFTER_DAYS_MAX = 365;
export const SCHEDULE_FOLLOWS_MAX = 6;
export const SCHEDULE_NOT_WITH_MAX = 12;
/** An arc's id, as the canon keeps it. */
const ARC_ID = /^[a-z0-9-]{3,60}$/;

/** One arc (or one of several) this arc follows: with one of these outcomes, after so many days. */
export interface Follow {
  arc: string[];
  outcomes?: string[];
  afterDays?: number;
}

/** What an arc says about when it runs. */
export interface Schedule {
  /** The window opens (the content's `starts`). */
  notBefore?: string;
  /** The window closes: not started by then, it is missed. */
  startBy?: string;
  /** It expires then, in whatever phase (the content's `ends`). */
  endBy?: string;
  /** It expires this many days after it started. */
  maxDays?: number;
  players?: { min?: number; max?: number; minutes: number };
  follows?: Follow[];
  notWith?: string[];
  /** It starts only while this event of the canon is in force; with `endsWithEvent` it expires when the event ends. */
  during?: string;
  endsWithEvent?: boolean;
  /** While fewer than this many are online for so many minutes, it stands still (off unless written). */
  hold?: { playersBelow: number; minutes: number };
  /** When it has ended, expired or been missed, next year's draft is written (issue #191, slice 7). */
  repeat?: "yearly";
}

const obj = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const asNumber = (v: unknown) => (typeof v === "string" && /^[0-9]+([.][0-9]+)?$/.test(v.trim()) ? Number(v) : v);

function whole(v: unknown, what: string, min: number, max: number): number | undefined {
  const n = asNumber(v);
  if (n === undefined || n === null || n === "") return undefined;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new ArcProblem(`${what}: a whole number from ${min} to ${max}`);
  return n;
}

function instant(v: unknown, what: string): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw new ArcProblem(`${what}: a date and time, such as 2027-03-10T00:00:00Z`);
  return new Date(Date.parse(v)).toISOString();
}

function ids(v: unknown, what: string, max: number): string[] {
  const list = typeof v === "string" ? [v] : v;
  if (!Array.isArray(list) || !list.length || list.length > max) throw new ArcProblem(`${what}: an arc's id, or a list of 1 to ${max}`);
  return list.map((x) => {
    if (typeof x !== "string" || !ARC_ID.test(x.trim())) throw new ArcProblem(`${what}: ${String(x)} is not an arc's id`);
    return x.trim();
  });
}

/**
 * The schedule an arc's fields hold, checked on its own: types, ranges, the dates in order (not
 * before, then start by, then end by), a phase's least days not above its days. The arcs and the
 * event it names are checked against the canon by `scheduleProblems`. Throws ArcProblem.
 */
export function checkSchedule(data: unknown, starts: string | undefined, ends: string | undefined, phases: readonly ArcPhase[] = []): Schedule {
  const raw = obj(obj(data)?.schedule);
  if (obj(data)?.schedule !== undefined && obj(data)?.schedule !== null && !raw) throw new ArcProblem("data.schedule: an object of when the arc runs");
  const s: Schedule = {};
  if (starts) s.notBefore = starts;
  if (ends) s.endBy = ends;
  const r = raw ?? {};
  const startBy = instant(r.startBy, "schedule.startBy (start by)");
  if (startBy) s.startBy = startBy;
  if (s.notBefore && s.startBy && s.startBy < s.notBefore) throw new ArcProblem("schedule.startBy (start by) is before not before: the window would never open");
  if (s.endBy && s.startBy && s.endBy < s.startBy) throw new ArcProblem("ends (end by) is before start by: it could expire before it may start");
  const maxDays = whole(r.maxDays, "schedule.maxDays (at most days)", 1, SCHEDULE_MAX_DAYS);
  if (maxDays !== undefined) s.maxDays = maxDays;
  if (r.players !== undefined && r.players !== null) {
    const p = obj(r.players);
    if (!p) throw new ArcProblem("schedule.players: {min, max, minutes}");
    const min = whole(p.min, "schedule.players.min", 0, SCHEDULE_PLAYERS_MAX);
    const max = whole(p.max, "schedule.players.max", 0, SCHEDULE_PLAYERS_MAX);
    if (min === undefined && max === undefined) throw new ArcProblem("schedule.players: give min, max or both");
    if (min !== undefined && max !== undefined && min > max) throw new ArcProblem("schedule.players: min is above max");
    s.players = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), minutes: whole(p.minutes, "schedule.players.minutes", 0, SCHEDULE_MINUTES_MAX) ?? 10 };
  }
  if (r.follows !== undefined && r.follows !== null) {
    if (!Array.isArray(r.follows) || r.follows.length > SCHEDULE_FOLLOWS_MAX) throw new ArcProblem(`schedule.follows: a list of up to ${SCHEDULE_FOLLOWS_MAX} arcs it follows, each {arc, outcomes?, afterDays?}`);
    const follows = r.follows.map((raw, i): Follow => {
      const f = obj(raw);
      const what = `schedule.follows ${i + 1}`;
      if (!f) throw new ArcProblem(`${what}: {arc, outcomes?, afterDays?}`);
      const arc = ids(f.arc, `${what} arc`, SCHEDULE_FOLLOWS_MAX);
      let outcomes: string[] | undefined;
      if (f.outcomes !== undefined && f.outcomes !== null && !(Array.isArray(f.outcomes) && !f.outcomes.length)) {
        if (!Array.isArray(f.outcomes) || f.outcomes.length > 8) throw new ArcProblem(`${what} outcomes: a list of the outcomes it starts on`);
        outcomes = f.outcomes.map((o) => {
          if (typeof o !== "string" || !ARC_OUTCOME_ID.test(o.trim())) throw new ArcProblem(`${what} outcomes: ${String(o)} is not an outcome's id`);
          return o.trim();
        });
      }
      const afterDays = whole(f.afterDays, `${what} afterDays`, 0, SCHEDULE_AFTER_DAYS_MAX);
      return { arc, ...(outcomes ? { outcomes } : {}), ...(afterDays ? { afterDays } : {}) };
    });
    if (follows.length) s.follows = follows;
  }
  if (r.notWith !== undefined && r.notWith !== null && !(Array.isArray(r.notWith) && !r.notWith.length)) s.notWith = ids(r.notWith, "schedule.notWith", SCHEDULE_NOT_WITH_MAX);
  if (r.during !== undefined && r.during !== null && r.during !== "") {
    if (typeof r.during !== "string" || !ARC_ID.test(r.during.trim())) throw new ArcProblem("schedule.during: the id of an event of the canon");
    s.during = r.during.trim();
  }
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
  if (r.repeat !== undefined && r.repeat !== null && r.repeat !== "") {
    if (r.repeat !== "yearly") throw new ArcProblem('schedule.repeat: "yearly", or nothing');
    s.repeat = "yearly";
  }
  const unknown = Object.keys(r).filter((k) => !["startBy", "maxDays", "players", "follows", "notWith", "during", "endsWithEvent", "hold", "repeat"].includes(k));
  if (unknown.length) throw new ArcProblem(`schedule: ${unknown.join(", ")} is not something a schedule says`);
  phases.forEach((ph, i) => {
    if (ph.atLeastDays !== undefined && ph.days !== undefined && ph.atLeastDays > ph.days) throw new ArcProblem(`phase ${i + 1} atLeastDays: more than its ${ph.days} day(s)`);
  });
  return s;
}

/** A schedule that says nothing: the arc starts only when a person starts it. */
export const scheduleIsEmpty = (s: Schedule) => Object.keys(s).length === 0;

/** Another piece of the canon, as the schedule's names are checked against it. */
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
 * What is wrong with the names a schedule holds, checked against the rest of the canon: a followed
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
        if (o.existing) out.push(`it follows ${a}, and the canon has no arc ${a}`);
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
    else if (!other && o.existing) out.push(`notWith names ${a}, and the canon has no arc ${a}`);
  }
  if (s.during) {
    const ev = byId.get(s.during);
    if (ev && ev.kind !== "event") out.push(`during names ${s.during}, which is a ${ev.kind}, not an event`);
    else if (!ev && o.existing) out.push(`during names ${s.during}, and the canon has no event ${s.during}`);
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

/** The pieces of the canon, as a schedule's names are checked against them. */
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
 * The problems of an arc's schedule against the canon as the store holds it now (the only function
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
  const events = contents.filter((c) => c.kind === "event" && (c.state === "approved" || c.state === "active") && appliesNow(c, now) === "running");
  const runs = runFacts(await store.listArcRuns());
  return { words: scheduleWords(s, { titles }), ...(runs.has(arc.id) ? {} : { would: mayStart(s, { now, runs, eventsInForce: new Set(events.map((e) => e.id)), titles }) }) };
}
