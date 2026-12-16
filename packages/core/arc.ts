/**
 * Arcs: a story for the whole server, in phases, over days or weeks.
 *
 * The arc itself is a piece of the canon (kind `arc`) that a person approved; its phases are in
 * its structured fields. A run is the arc in motion: which phase it is in, since when, and what
 * has been counted. This server is the clock: a phase ends when its days are over or its count is
 * reached, whichever comes first, or when someone advances it. Nothing here touches the game.
 */
import type { ArcRun, Content, Store } from "./store.js";

export const ARC_PHASES_MAX = 12;
export const ARC_PHASE_TITLE_MAX = 80;
export const ARC_PHASE_TEXT_MAX = 1500;
export const ARC_PHASE_DAYS_MAX = 60;
export const ARC_COUNT_MAX = 100_000;
export const ARC_COUNTS_MAX = 60;

export interface ArcPhase {
  title: string;
  /** What is true while this phase runs, and what the game master should stage. */
  text: string;
  /** The phase ends after this many days. */
  days?: number;
  /** The phase ends when this many have been counted. */
  count?: number;
  /** What is counted, in a few words: "raiders defeated by anyone". */
  counts?: string;
}

export class ArcProblem extends Error {}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The phases in an arc's structured fields, checked. Throws ArcProblem naming what is wrong. */
export function checkPhases(data: unknown): ArcPhase[] {
  const phases = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { phases?: unknown }).phases : undefined;
  if (!Array.isArray(phases) || phases.length < 1 || phases.length > ARC_PHASES_MAX) {
    throw new ArcProblem(`an arc needs data.phases: a list of 1 to ${ARC_PHASES_MAX} phases, each {title, text, days?, count?, counts?}`);
  }
  return phases.map((raw, i) => {
    const n = i + 1;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ArcProblem(`phase ${n}: an object with title and text`);
    const p = { ...(raw as Record<string, unknown>) };
    // A model often sends a number as text: "3" is taken as 3.
    for (const key of ["days", "count"] as const) {
      const value = p[key];
      if (typeof value === "string" && /^[0-9]+([.][0-9]+)?$/.test(value.trim())) p[key] = Number(value);
    }
    if (typeof p.title !== "string" || !p.title.trim() || p.title.trim().length > ARC_PHASE_TITLE_MAX || /[\r\n]/.test(p.title)) throw new ArcProblem(`phase ${n} title: one line of 1 to ${ARC_PHASE_TITLE_MAX} characters`);
    if (typeof p.text !== "string" || !p.text.trim() || p.text.trim().length > ARC_PHASE_TEXT_MAX) throw new ArcProblem(`phase ${n} text: what is true in this phase and what to stage, 1 to ${ARC_PHASE_TEXT_MAX} characters`);
    const phase: ArcPhase = { title: p.title.trim(), text: p.text.trim() };
    if (p.days !== undefined && p.days !== null) {
      if (typeof p.days !== "number" || !Number.isFinite(p.days) || p.days <= 0 || p.days > ARC_PHASE_DAYS_MAX) throw new ArcProblem(`phase ${n} days: a number above 0, up to ${ARC_PHASE_DAYS_MAX}`);
      phase.days = p.days;
    }
    if (p.count !== undefined && p.count !== null) {
      if (typeof p.count !== "number" || !Number.isInteger(p.count) || p.count < 1 || p.count > ARC_COUNT_MAX) throw new ArcProblem(`phase ${n} count: a whole number from 1 to ${ARC_COUNT_MAX}`);
      if (typeof p.counts !== "string" || !p.counts.trim() || p.counts.trim().length > ARC_COUNTS_MAX) throw new ArcProblem(`phase ${n} counts: what is counted, in a few words (needed with count)`);
      phase.count = p.count;
      phase.counts = p.counts.trim();
    }
    return phase;
  });
}

/** The phases of a stored arc; an empty list when its fields are not an arc's. */
export function phasesOf(arc: Content): ArcPhase[] {
  try {
    return checkPhases(JSON.parse(arc.data));
  } catch {
    return [];
  }
}

/** When the current phase ends by the clock; undefined when it has no days, or the run is not running. */
export function phaseEnds(run: ArcRun, phases: readonly ArcPhase[]): number | undefined {
  const days = phases[run.phase]?.days;
  if (run.state !== "running" || days === undefined) return undefined;
  return Date.parse(run.phaseStarted) + days * DAY_MS;
}

/** Whether the current phase is over at `now`, and why. */
export function phaseOver(run: ArcRun, phases: readonly ArcPhase[], now: number): "time" | "count" | undefined {
  if (run.state !== "running") return undefined;
  const phase = phases[run.phase];
  if (!phase) return undefined;
  if (phase.count !== undefined && run.count >= phase.count) return "count";
  const ends = phaseEnds(run, phases);
  return ends !== undefined && ends <= now ? "time" : undefined;
}

/** One line on where a run stands: "phase 2 of 3 "The raids": 12 of 30 raiders defeated, 2 d left". */
export function standing(run: ArcRun, phases: readonly ArcPhase[], now: number): string {
  if (run.state === "ended" || run.state === "cancelled") return run.state;
  const phase = phases[run.phase];
  if (!phase) return run.state;
  const parts: string[] = [];
  if (phase.count !== undefined) parts.push(`${run.count} of ${phase.count} ${phase.counts ?? "counted"}`);
  const ends = phaseEnds(run, phases);
  if (ends !== undefined) {
    const left = ends - now;
    parts.push(left <= 0 ? "time is up" : left >= DAY_MS ? `${Math.round((left / DAY_MS) * 10) / 10} d left` : `${Math.max(1, Math.round(left / 3_600_000))} h left`);
  }
  if (!parts.length && run.state === "running") parts.push("ends when it is advanced");
  return `${run.state === "suspended" ? "SUSPENDED, " : ""}phase ${run.phase + 1} of ${phases.length} "${phase.title}"${parts.length ? `: ${parts.join(", ")}` : ""}`;
}

export interface ArcMove {
  arc: string;
  title: string;
  what: "phase" | "ended";
  text: string;
}

/**
 * Move one run on from its current phase: to the next, or to its end after the last. The arc's
 * content is marked ended with it. `why` goes into the arc's log.
 */
export async function advanceArc(store: Store, arc: Content, run: ArcRun, phases: readonly ArcPhase[], why: string, now: string): Promise<ArcMove> {
  const next = run.phase + 1;
  if (next >= phases.length) {
    await store.updateArcRun(run.arc, { state: "ended", ended: now }, now);
    await store.addArcLog(run.arc, "ended", `the arc ended after phase ${run.phase + 1} "${phases[run.phase]?.title ?? ""}" (${why})`, now);
    if (arc.state !== "ended") await store.setContentState(arc.id, "ended", "clock", now);
    return { arc: arc.id, title: arc.title, what: "ended", text: `"${arc.title}" ended (${why})` };
  }
  await store.updateArcRun(run.arc, { phase: next, phaseStarted: now, count: 0 }, now);
  const text = `phase ${next + 1} of ${phases.length} "${phases[next]?.title ?? ""}" began (${why})`;
  await store.addArcLog(run.arc, "phase", text, now);
  return { arc: arc.id, title: arc.title, what: "phase", text: `"${arc.title}": ${text}` };
}

/**
 * The clock's tick: every running arc whose phase is over moves on. An arc whose content is no
 * longer in the canon (ended or archived by a person, or gone) is ended with it. Returns what moved.
 */
export async function tickArcs(store: Store, nowMs: number): Promise<ArcMove[]> {
  const now = new Date(nowMs).toISOString();
  const moves: ArcMove[] = [];
  for (const first of await store.listArcRuns(["running"])) {
    const arc = await store.getContent(first.arc);
    if (!arc || arc.kind !== "arc" || arc.state === "ended" || arc.state === "archived" || arc.state === "draft") {
      await store.updateArcRun(first.arc, { state: "ended", ended: now }, now);
      await store.addArcLog(first.arc, "ended", "the arc was taken out of the canon, so its run ended", now);
      moves.push({ arc: first.arc, title: arc?.title ?? first.arc, what: "ended", text: `"${arc?.title ?? first.arc}" ended: it is no longer in the canon` });
      continue;
    }
    const phases = phasesOf(arc);
    // A long gap (this server was down) can end more than one phase; each later phase then starts now.
    for (let guard = 0; guard <= ARC_PHASES_MAX; guard++) {
      const run = await store.getArcRun(first.arc);
      if (!run) break;
      const over = phaseOver(run, phases, nowMs);
      if (!over) break;
      const phase = phases[run.phase];
      const why = over === "count" ? `${run.count} of ${phase?.count} ${phase?.counts ?? "counted"}` : `its ${phase?.days} day(s) were over`;
      moves.push(await advanceArc(store, arc, run, phases, why, now));
    }
  }
  return moves;
}
