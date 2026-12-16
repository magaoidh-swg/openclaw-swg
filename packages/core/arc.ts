/**
 * Arcs: a story for the whole server, in phases, over days or weeks.
 *
 * The arc itself is a piece of the canon (kind `arc`) that a person approved; its phases are in
 * its structured fields. A run is the arc in motion: which phase it is in, since when, and what
 * has been counted. This server is the clock: a phase ends when its days are over or its count is
 * reached, whichever comes first, or when someone advances it. Nothing here touches the game.
 */
import { arcPlanet, headlineFrom, newsPeople, postNews, type NewsFact, type NewsOptions } from "./news.js";
import type { ArcRun, Content, Store } from "./store.js";
import { checkWorld, type WorldSpec } from "./world.js";

export const ARC_PHASES_MAX = 12;
export const ARC_PHASE_TITLE_MAX = 80;
export const ARC_PHASE_TEXT_MAX = 1500;
export const ARC_PHASE_DAYS_MAX = 60;
export const ARC_COUNT_MAX = 100_000;
export const ARC_COUNTS_MAX = 60;
export const ARC_REWARDS_MAX = 5;
/** What a phase can pay those who took part: the same kinds a quest can pay. */
export const ARC_REWARD_KINDS = ["static_item", "credits", "xp", "buff"] as const;

export interface ArcReward {
  kind: (typeof ARC_REWARD_KINDS)[number];
  name?: string;
  count?: number;
}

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
  /** What everyone who took part in this phase is paid when it ends. */
  rewards?: ArcReward[];
  /** What this phase puts into the world while it runs: characters, objects, a push on a war score. */
  world?: WorldSpec[];
}

function checkRewards(value: unknown, n: number): ArcReward[] {
  if (!Array.isArray(value) || value.length > ARC_REWARDS_MAX) throw new ArcProblem(`phase ${n} rewards: a list of up to ${ARC_REWARDS_MAX} rewards, each {kind, name, count}`);
  return value.map((raw, i) => {
    const what = `phase ${n} reward ${i + 1}`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ArcProblem(`${what}: an object with kind, and name or count`);
    const r = raw as Record<string, unknown>;
    if (typeof r.kind !== "string" || !(ARC_REWARD_KINDS as readonly string[]).includes(r.kind)) throw new ArcProblem(`${what} kind must be one of ${ARC_REWARD_KINDS.join(", ")}`);
    const kind = r.kind as ArcReward["kind"];
    const count = typeof r.count === "string" && /^[0-9]+$/.test(r.count.trim()) ? Number(r.count) : r.count;
    if (count !== undefined && count !== null && (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 2_000_000_000)) throw new ArcProblem(`${what} count: a whole number of 1 or more`);
    if (kind === "credits") {
      if (typeof count !== "number") throw new ArcProblem(`${what}: credits need count, the amount`);
      return { kind, count };
    }
    if (typeof r.name !== "string" || !/^[A-Za-z0-9_./:-]{1,200}$/.test(r.name.trim())) throw new ArcProblem(`${what} name: the item, xp type or buff`);
    if (kind === "xp" && typeof count !== "number") throw new ArcProblem(`${what}: xp needs count, the amount`);
    return { kind, name: r.name.trim(), ...(typeof count === "number" && kind !== "buff" ? { count } : {}) };
  });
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
    if (p.rewards !== undefined && p.rewards !== null) {
      const rewards = checkRewards(p.rewards, n);
      if (rewards.length) phase.rewards = rewards;
    }
    if (p.world !== undefined && p.world !== null) {
      let world: WorldSpec[];
      try {
        world = checkWorld(p.world, `phase ${n} world`);
      } catch (e) {
        throw new ArcProblem(e instanceof Error ? e.message : String(e));
      }
      if (world.length) phase.world = world;
    }
    return phase;
  });
}

/** Longest "who it is for" of an arc. */
export const ARC_AUDIENCE_MAX = 200;

/** Who an arc is for, when it is not for everyone: one line a game master can judge a character against. Throws when it is not one line of text. */
export function checkAudience(data: unknown): string | undefined {
  const audience = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { audience?: unknown }).audience : undefined;
  if (audience === undefined || audience === null || audience === "") return undefined;
  if (typeof audience !== "string" || audience.trim().length > ARC_AUDIENCE_MAX || /[\r\n]/.test(audience)) {
    throw new ArcProblem(`data.audience: who the arc is for, in one line of up to ${ARC_AUDIENCE_MAX} characters (such as "Rebel characters on Tatooine"); leave it out for everyone`);
  }
  return audience.trim() || undefined;
}

/** Who a stored arc is for; undefined for everyone. */
export function audienceOf(arc: Content): string | undefined {
  try {
    return checkAudience(JSON.parse(arc.data));
  } catch {
    return undefined;
  }
}

/** The phases of a stored arc; an empty list when its fields are not an arc's. */
export function phasesOf(arc: Content): ArcPhase[] {
  try {
    return checkPhases(JSON.parse(arc.data));
  } catch {
    return [];
  }
}

/**
 * Does this phase place a change like this one: a character or an object (never a push on a war
 * score), on a planet where the phase itself places one of that kind? A game master's change by
 * hand that does is a risky reason a mode's autonomy may waive; any other is held for a person.
 */
export function phasePlaces(phase: Pick<ArcPhase, "world"> | undefined, spec: Pick<WorldSpec, "kind" | "planet">): boolean {
  if (!phase?.world || spec.kind === "gcw" || !spec.planet) return false;
  return phase.world.some((w) => w.kind === spec.kind && w.planet === spec.planet);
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
    parts.push(
      left <= 0
        ? "time is up"
        : left >= DAY_MS
          ? `${Math.round((left / DAY_MS) * 10) / 10} d left`
          : left >= 3_600_000
            ? `${Math.round(left / 3_600_000)} h left`
            : `${Math.max(1, Math.round(left / 60_000))} min left`,
    );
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

/** How a phase came to its end, and what the news needs to know to report it. */
export interface AdvanceOptions {
  /** count: its count was reached; time: its days were over. Neither: `why` is the outcome someone gave. */
  cause?: "count" | "time";
  news?: NewsOptions;
}

/**
 * The headline for a phase that ended: the outcome that was given (or the count, or the time), who
 * took part, and what comes next. Never throws: the news is not worth an arc that cannot move on.
 */
async function phaseNews(store: Store, arc: Content, run: ArcRun, phases: readonly ArcPhase[], why: string, now: string, o: AdvanceOptions): Promise<void> {
  try {
    const phase = phases[run.phase];
    if (!phase) return;
    const players = [...new Set((await store.participation({ arc: arc.id, phase: run.phase, limit: 2000 })).map((p) => p.player))].reverse();
    const fact: NewsFact = {
      what: "phase_ended",
      arc: arc.id,
      title: arc.title,
      index: run.phase,
      phase: phase.title,
      why: o.cause === "count" && phase.count !== undefined ? { by: "count", count: phase.count, counts: phase.counts ?? "counted" } : o.cause === "time" ? { by: "time" } : { by: "outcome", text: why },
      next: phases[run.phase + 1]?.title,
      who: await newsPeople(players, o.news),
    };
    await postNews(store, headlineFrom(fact, o.news?.names !== false), arcPlanet(phases), now);
  } catch (e) {
    console.error(`[swg-gamemaster] the news of arc ${arc.id} could not be written: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Move one run on from its current phase: to the next, or to its end after the last. The arc's
 * content is marked ended with it. `why` goes into the arc's log, and the end of the phase is news.
 */
export async function advanceArc(store: Store, arc: Content, run: ArcRun, phases: readonly ArcPhase[], why: string, now: string, o: AdvanceOptions = {}): Promise<ArcMove> {
  await queuePayouts(store, arc, run, phases, now);
  await phaseNews(store, arc, run, phases, why, now, o);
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
 * The phase that is ending owes its rewards to everyone in the ledger for it. The payouts are
 * queued here; whoever can reach the game pays them when each player is online.
 */
export async function queuePayouts(store: Store, arc: Content, run: ArcRun, phases: readonly ArcPhase[], now: string): Promise<number> {
  const rewards = phases[run.phase]?.rewards;
  const players = [...new Set((await store.participation({ arc: arc.id, phase: run.phase, limit: 2000 })).map((p) => p.player))];
  if (!players.length) return 0;
  if (!rewards?.length) {
    await store.addArcLog(arc.id, "ledger", `phase ${run.phase + 1}: ${players.length} took part (${players.slice(0, 20).join(", ")}${players.length > 20 ? ", …" : ""}); the phase pays nothing`, now);
    return 0;
  }
  let queued = 0;
  for (const player of players) {
    if (await store.addPayout({ player, arc: arc.id, phase: run.phase, rewards: JSON.stringify(rewards) }, now)) queued += 1;
  }
  if (queued) await store.addArcLog(arc.id, "ledger", `phase ${run.phase + 1}: ${players.length} took part; ${queued} payout(s) queued, paid to each when they are online`, now);
  return queued;
}

/**
 * The clock's tick: every running arc whose phase is over moves on. An arc whose content is no
 * longer in the canon (ended or archived by a person, or gone) is ended with it. Returns what moved.
 */
export async function tickArcs(store: Store, nowMs: number, news?: NewsOptions): Promise<ArcMove[]> {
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
      moves.push(await advanceArc(store, arc, run, phases, why, now, { cause: over, news }));
    }
  }
  return moves;
}
