/**
 * The roadmap (issue #191, slice 5): every arc of a year as a bar a person reads, with the estimates
 * and the conflicts the service can see. No model, no I/O: the data API gathers the rows and this file
 * decides what each bar is.
 *
 * An estimate is always marked as one. It is made from the arc's own fields: its length is the sum of
 * its phases' days (at least their least days); a phase with only a count or an advance has no length
 * the service can know, so the bar is open-ended after it. A follower is placed at the earliest its
 * followed arc could end, plus its days after. Conflicts are warnings, never refusals: a person may
 * mean it.
 */
import type { Schedule } from "./schedule.js";

const DAY = 24 * 60 * 60 * 1000;

/** One arc as the roadmap needs it. */
export interface RoadmapArc {
  id: string;
  title: string;
  summary: string;
  /** The content's state: draft, approved, active, ended, archived. */
  state: string;
  schedule: Schedule;
  phases: ReadonlyArray<{ title?: string; days?: number; atLeastDays?: number }>;
  /** The planets its phases place world changes on. */
  planets: readonly string[];
  /** Its outcomes' labels, by id. */
  outcomes: Readonly<Record<string, string>>;
  run?: { state: string; started: string; ended?: string; phase: number; phaseStarted: string; outcome?: string; endCause?: string };
  /** Its place on the roadmap (arc_schedule): armed, started, missed, disarmed, with the clock's line. */
  place?: { state: string; status: string };
}

/**
 * What a bar is. ran: it ran (solid, start to end); running: it runs now (solid to now, estimated
 * after); scheduled: armed, with a date; estimated: armed, placed after the arc it follows; draft:
 * not approved, never started by the schedule; missed: its window closed; unplanned: approved, not on
 * the roadmap.
 */
export type BarKind = "ran" | "running" | "scheduled" | "estimated" | "draft" | "missed" | "unplanned";

export interface Bar {
  id: string;
  title: string;
  summary: string;
  kind: BarKind;
  /** When it starts or started (ms); undefined: no date the service can give. */
  from?: number;
  /** When it ends or ended (ms); undefined: open-ended or unknown. */
  to?: number;
  /** The part of the bar that is an estimate begins here (ms); undefined: none of it is. */
  estimatedFrom?: number;
  /** The window it may start in: not before and start by. */
  window?: { from?: number; to?: number };
  /** "from phase 2": where its length stops being known (a phase with only a count or an advance). */
  openEnded?: string;
  follows: Array<{ arcs: string[]; titles: string[]; outcomes: string[]; afterDays: number }>;
  /** How it ended, in words; undefined while it has not. */
  outcome?: string;
  /** One line a person reads: what it is waiting for, when it runs, how it ended. */
  status: string;
  planets: readonly string[];
}

/** How long an arc runs by its phases: the days known, and where its length stops being known. */
export function lengthOf(phases: RoadmapArc["phases"], from = 0): { days: number; least: number; openAfter?: number } {
  let days = 0;
  let least = 0;
  for (let i = from; i < phases.length; i++) {
    const p = phases[i];
    if (p?.days === undefined) {
      least += p?.atLeastDays ?? 0;
      return { days: days + (p?.atLeastDays ?? 0), least, openAfter: i };
    }
    days += p.days;
    least += p.atLeastDays ?? p.days;
  }
  return { days, least };
}

const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : undefined);
const capped = (start: number, end: number, s: Schedule) => Math.min(end, ...(s.maxDays ? [start + s.maxDays * DAY] : []), ...(s.endBy ? [Date.parse(s.endBy)] : []));
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Every arc as a bar, the followers placed after what they follow. */
export function bars(arcs: readonly RoadmapArc[], now: number): Bar[] {
  const byId = new Map(arcs.map((a) => [a.id, a]));
  const out = new Map<string, Bar>();
  const titleOf = (id: string) => byId.get(id)?.title ?? id;
  const base = (a: RoadmapArc): Omit<Bar, "kind" | "status"> => ({
    id: a.id,
    title: a.title,
    summary: a.summary,
    follows: (a.schedule.follows ?? []).map((f) => ({ arcs: f.arc, titles: f.arc.map(titleOf), outcomes: (f.outcomes ?? []).map((o) => labelOf(byId, f.arc, o)), afterDays: f.afterDays ?? 0 })),
    planets: a.planets,
    window: { from: ms(a.schedule.notBefore), to: ms(a.schedule.startBy) },
  });
  // what an arc's length is from a start: its end, and where it stops being known
  const span = (a: RoadmapArc, start: number) => {
    const len = lengthOf(a.phases);
    return { to: len.openAfter === undefined ? capped(start, start + len.days * DAY, a.schedule) : undefined, openEnded: len.openAfter === undefined ? undefined : `open-ended from phase ${len.openAfter + 1}` };
  };
  const place = (a: RoadmapArc): Bar | undefined => {
    const b = base(a);
    const run = a.run;
    if (run && (run.state === "ended" || run.state === "cancelled")) {
      const how = run.outcome ? (a.outcomes[run.outcome] ?? run.outcome) : run.endCause === "expired" ? "expired" : run.state === "cancelled" ? "cancelled" : "ended";
      return { ...b, kind: "ran", from: Date.parse(run.started), to: ms(run.ended), outcome: how, status: `ended: ${how}` };
    }
    if (run) {
      // the current phase's end, then the rest
      const cur = a.phases[run.phase];
      const curEnd = cur?.days !== undefined ? Date.parse(run.phaseStarted) + cur.days * DAY : undefined;
      const rest = lengthOf(a.phases, run.phase + 1);
      const open = cur?.days === undefined ? run.phase : rest.openAfter;
      const to = curEnd !== undefined && open === undefined ? capped(Date.parse(run.started), curEnd + rest.days * DAY, a.schedule) : undefined;
      return { ...b, kind: "running", from: Date.parse(run.started), to, estimatedFrom: now, ...(open !== undefined ? { openEnded: `open-ended from phase ${open + 1}` } : {}), status: `${run.state === "suspended" ? "held" : "running"}, phase ${run.phase + 1} of ${a.phases.length}` };
    }
    if (a.place?.state === "missed") return { ...b, kind: "missed", from: b.window?.from, to: b.window?.to, status: `missed: ${a.place.status}` };
    if (a.state === "draft") {
      const from = ms(a.schedule.notBefore);
      return { ...b, kind: "draft", from, ...(from !== undefined ? span(a, from) : {}), status: "draft, not approved" };
    }
    const armed = a.place?.state === "armed";
    // the earliest it could start: its not before, now, and the end of what it follows
    let from = Math.max(now, ms(a.schedule.notBefore) ?? now);
    let estimated = false;
    for (const f of a.schedule.follows ?? []) {
      const ends = f.arc.map((id) => out.get(id)).map((p) => (p?.kind === "ran" ? p.to : p?.to));
      const known = ends.filter((t): t is number => t !== undefined);
      if (!known.length) return undefined; // not yet: what it follows is not placed
      from = Math.max(from, Math.min(...known) + (f.afterDays ?? 0) * DAY);
      estimated = true;
    }
    const kind: BarKind = !armed ? "unplanned" : estimated ? "estimated" : "scheduled";
    const status = armed ? (a.place?.status ?? "on the roadmap") : "approved, not on the roadmap";
    return { ...b, kind, from, ...span(a, from), estimatedFrom: from, status };
  };
  // followers after what they follow; a chain that cannot be placed is left without dates
  for (let pass = 0; pass <= arcs.length && out.size < arcs.length; pass++) {
    for (const a of arcs) {
      if (out.has(a.id)) continue;
      const b = place(a);
      if (b) out.set(a.id, b);
    }
  }
  for (const a of arcs) {
    if (!out.has(a.id)) out.set(a.id, { ...base(a), kind: a.place?.state === "armed" ? "estimated" : a.state === "draft" ? "draft" : "unplanned", status: "it follows an arc whose end cannot be estimated" });
  }
  return arcs.map((a) => out.get(a.id) as Bar);
}

function labelOf(byId: ReadonlyMap<string, RoadmapArc>, arcs: readonly string[], outcome: string): string {
  if (outcome === "expired" || outcome === "cancelled") return outcome;
  for (const id of arcs) {
    const label = byId.get(id)?.outcomes[outcome];
    if (label) return label;
  }
  return outcome;
}

/** Whether a bar touches a year (UTC). */
export function inYear(b: Pick<Bar, "from" | "to" | "window">, year: number): boolean {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const from = b.from ?? b.window?.from;
  const to = b.to ?? b.window?.to ?? from;
  if (from === undefined) return false;
  return from < end && (to === undefined ? from >= start : to >= start);
}

const LIVE: ReadonlySet<BarKind> = new Set(["running", "scheduled", "estimated"]);

/** What the service can see that will not go as planned, in sentences. Warnings, never refusals. */
export function conflicts(all: readonly Bar[], arcs: readonly RoadmapArc[], atOnce: number, now: number): string[] {
  const out: string[] = [];
  const byId = new Map(arcs.map((a) => [a.id, a]));
  const live = all.filter((b) => LIVE.has(b.kind) && b.from !== undefined);
  const endOf = (b: Bar) => b.to ?? Number.POSITIVE_INFINITY;
  // more at once than the setting: the first moment it happens, and who
  const starts = [...new Set(live.map((b) => Math.max(b.from as number, now)))].sort((x, y) => x - y);
  for (const t of starts) {
    const over = live.filter((b) => (b.from as number) <= t && endOf(b) > t);
    if (over.length > atOnce) {
      out.push(`${listWords(over.map((b) => b.title))} overlap from ${day(t)}; this server runs ${atOnce} at once: ${over.length - atOnce === 1 ? "one of them" : `${over.length - atOnce} of them`} will wait.`);
      break;
    }
  }
  for (const b of all) {
    const a = byId.get(b.id);
    if (!a || b.kind === "ran" || b.kind === "missed") continue;
    // a follower whose window closes before what it follows can end
    for (const f of b.follows) {
      const ends = f.arcs.map((id) => all.find((x) => x.id === id)?.to).filter((t): t is number => t !== undefined);
      const startBy = ms(a.schedule.startBy);
      if (startBy !== undefined && ends.length && Math.min(...ends) + f.afterDays * DAY > startBy) out.push(`${b.title} must start by ${day(startBy)}, but ${listWords(f.titles)} cannot end before ${day(Math.min(...ends))}: it would be missed.`);
      for (const id of f.arcs) {
        const other = byId.get(id);
        const bad = !other ? "not in the canon" : other.state === "draft" ? "a draft" : other.state === "archived" ? "archived" : other.place?.state === "missed" ? "missed" : undefined;
        if (bad) out.push(`${b.title} follows ${other?.title ?? id}, which is ${bad}: it can never start.`);
      }
    }
    // an end by date before its least days are over
    const endBy = ms(a.schedule.endBy);
    if (endBy !== undefined && b.from !== undefined && b.kind !== "running" && b.from + lengthOf(a.phases).least * DAY > endBy) out.push(`${b.title} ends by ${day(endBy)}, before its phases' least days can be over (${lengthOf(a.phases).least} days from ${day(b.from)}).`);
  }
  // two at once on one planet
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const x = live[i] as Bar;
      const y = live[j] as Bar;
      const both = x.planets.filter((p) => y.planets.includes(p));
      if (both.length && (x.from as number) < endOf(y) && (y.from as number) < endOf(x)) out.push(`${x.title} and ${y.title} overlap and both place world changes on ${listWords(both)}.`);
    }
  }
  return out;
}

/** "a", "a and b", "a, b and c". */
export function listWords(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
}

/** The arcs that follow this one, and those that follow them: what "arm the chain" offers. */
export function chainOf(id: string, arcs: readonly RoadmapArc[]): string[] {
  const out: string[] = [];
  const seen = new Set([id]);
  let edge = [id];
  while (edge.length) {
    const next = arcs.filter((a) => !seen.has(a.id) && (a.schedule.follows ?? []).some((f) => f.arc.some((x) => edge.includes(x)))).map((a) => a.id);
    for (const n of next) seen.add(n);
    out.push(...next);
    edge = next;
  }
  return out;
}

/** The arcs a year can archive: ended, cancelled or missed, and not archived yet, whose bar is in that year. */
export function archivable(all: readonly Bar[], arcs: readonly RoadmapArc[], year: number): string[] {
  const byId = new Map(arcs.map((a) => [a.id, a]));
  return all.filter((b) => (b.kind === "ran" || b.kind === "missed") && byId.get(b.id)?.state !== "archived" && inYear(b, year)).map((b) => b.id);
}

/** How far ahead an armed arc with a date is announced to agents (decision 8 of the design). */
export const COMING_DAYS = 7;
/** How far ahead `arc action=roadmap` looks when it is given no window. */
export const ROADMAP_DAYS = 90;
/** How far ahead a window of `arc action=roadmap` may reach: a year and a half (#318). */
export const ROADMAP_MAX_DAYS = 548;

/** The window `arc action=roadmap` reads (ms, both ends included). */
export interface RoadmapWindow {
  from: number;
  to: number;
}

/** The next ninety days from now: what `arc action=roadmap` reads when it is given no window. */
export const nextDays = (now: number, days = ROADMAP_DAYS): RoadmapWindow => ({ from: now, to: now + days * DAY });

/**
 * The window an agent asked for, checked: `from` and `to` as dates (2027-05-01) or instants, the
 * end of a bare date being the end of that day. The window ends at most a year and a half from now.
 * Throws a sentence that says what is wrong.
 */
export function roadmapWindow(from: unknown, to: unknown, now: number): RoadmapWindow {
  const none = (v: unknown) => v === undefined || v === null || v === "";
  if (none(from) && none(to)) return nextDays(now);
  const parse = (v: unknown, what: string, end: boolean): number => {
    const t = typeof v === "string" ? v.trim() : "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(t);
    const ms = date ? Date.parse(`${t}T00:00:00.000Z`) : Date.parse(t);
    if (!t || Number.isNaN(ms)) throw new Error(`${what}: a date such as ${day(now + 30 * DAY)}`);
    return date && end ? ms + DAY - 1 : ms;
  };
  const start = none(from) ? now : parse(from, "from", false);
  const end = none(to) ? start + ROADMAP_DAYS * DAY : parse(to, "to", true);
  if (end < start) throw new Error(`to (${day(end)}) comes before from (${day(start)})`);
  const last = now + ROADMAP_MAX_DAYS * DAY;
  if (end > last) throw new Error(`to: the roadmap reads at most a year and a half ahead, to ${day(last)}; ${day(end)} is after it`);
  return { from: start, to: end };
}

/**
 * What agents are told before an arc starts: "coming: The raids, from 2027-03-01: <summary>", for an
 * arc on the roadmap whose not before is within the next seven days. Its phases are not given before
 * it starts: an agent foreshadows, it does not spoil.
 */
export function comingLines(arcs: readonly RoadmapArc[], now: number, days = COMING_DAYS): string[] {
  return arcs
    .filter((a) => a.place?.state === "armed" && !a.run && a.schedule.notBefore !== undefined)
    .map((a) => ({ a, t: Date.parse(a.schedule.notBefore as string) }))
    .filter(({ t }) => t > now && t <= now + days * DAY)
    .sort((x, y) => x.t - y.t)
    .map(({ a, t }) => `coming: ${a.title}, from ${day(t)}: ${a.summary}  (${a.id})`);
}

/**
 * The roadmap as lines for an agent (`arc action=roadmap`): what runs and what is planned in a window
 * (the next ninety days unless it asks for another), by date, each with what it follows and whether
 * its date is an estimate. Titles and summaries only: what a draft must not overlap, not what a phase
 * holds. A bar with no end the service can know reaches every window after its start.
 */
export function roadmapLines(all: readonly Bar[], arcs: readonly RoadmapArc[], window: RoadmapWindow): string[] {
  const byId = new Map(arcs.map((a) => [a.id, a]));
  const shown = all
    .filter((b) => LIVE.has(b.kind) && (b.from === undefined || (b.from <= window.to && (b.to ?? Number.POSITIVE_INFINITY) >= window.from)))
    .sort((x, y) => (x.from ?? Number.POSITIVE_INFINITY) - (y.from ?? Number.POSITIVE_INFINITY));
  return shown.map((b) => {
    const when = b.from === undefined ? "no date yet" : b.kind === "running" ? `since ${day(b.from)}` : `${b.kind === "estimated" ? "about " : ""}${day(b.from)}`;
    const end = b.to === undefined ? (b.openEnded ? `, ${b.openEnded}` : "") : ` to ${b.kind === "scheduled" ? "" : "about "}${day(b.to)}`;
    const follows = b.follows.length ? `; follows ${b.follows.map((f) => `${f.titles.join(" or ")}${f.outcomes.length ? ` (${f.outcomes.join(" or ")})` : ""}`).join("; ")}` : "";
    const kind = b.kind === "running" ? "RUNNING" : b.kind === "estimated" ? "planned, estimated" : "planned";
    return `${kind} ${when}${end}: ${b.title}: ${byId.get(b.id)?.summary ?? b.summary}${follows}  (${b.id})`;
  });
}

/**
 * What a draft arc's dates run into (#318): every arc that runs, or is on the roadmap, while the draft
 * would run, in sentences. Warnings, never refusals: a person may want two arcs at once, and how many
 * run at once is a setting (`atOnce`), so each sentence says whether the draft would wait. A draft
 * with no date (no not before) runs into nothing the service can see. A draft whose length is not
 * known after a phase is held to the days it is known to last.
 */
export function draftOverlaps(id: string, arcs: readonly RoadmapArc[], atOnce: number, now: number): string[] {
  const a = arcs.find((x) => x.id === id);
  if (!a || a.state !== "draft" || a.schedule.notBefore === undefined) return [];
  const all = bars(arcs, now);
  const mine = all.find((b) => b.id === id);
  if (mine?.from === undefined) return [];
  const from = mine.from;
  const known = mine.to === undefined;
  const to = mine.to ?? from + Math.max(lengthOf(a.phases).days, 1) * DAY;
  const others = all.filter((b) => b.id !== id && LIVE.has(b.kind) && b.from !== undefined && (b.from as number) < to && (b.to ?? Number.POSITIVE_INFINITY) > from);
  if (!others.length) return [];
  const out = others.map((b) => {
    const span = `${b.kind === "running" ? `running since ${day(b.from as number)}` : `${b.kind === "estimated" ? "estimated from about" : "on the roadmap from"} ${day(b.from as number)}`}${b.to === undefined ? (b.openEnded ? `, ${b.openEnded}` : "") : ` to ${b.kind === "scheduled" ? "" : "about "}${day(b.to)}`}`;
    const apart = (a.schedule.notWith ?? []).includes(b.id) || (arcs.find((x) => x.id === b.id)?.schedule.notWith ?? []).includes(id) ? " One of the two says it does not run with the other: the draft would wait for it." : "";
    const both = mine.planets.filter((p) => b.planets.includes(p));
    return `Its dates (${day(from)} to ${known ? "at least " : ""}${day(to)}) overlap ${b.title} (${span}).${both.length ? ` Both place world changes on ${listWords(both)}.` : ""}${apart}  (${b.id})`;
  });
  // how many would run at once at the busiest moment of the draft's dates, itself included
  const moments = [from, ...others.map((b) => b.from as number).filter((t) => t > from && t < to)];
  const most = Math.max(...moments.map((t) => others.filter((b) => (b.from as number) <= t && (b.to ?? Number.POSITIVE_INFINITY) > t).length + 1));
  out.push(most > atOnce ? `With it, ${most} arcs would run at once; this server runs ${atOnce} at once (Settings): it would wait, and may be missed. Choose other dates, unless a person wants it so.` : `This server runs ${atOnce} at once (Settings), so it could run beside them; a person decides whether it should.`);
  return out;
}
