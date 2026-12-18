/**
 * Autonomy: what a mode may do with nobody asked, when a person chose the approval policy
 * `autonomous` for it on the Agents page.
 *
 * A mode's list (`autonomy` on its role, drivers/swg-source/roles.ts) names the calls whose risky
 * reason (`needsApproval`) it may pass by itself, and counts that hold how many in a UTC day. A held
 * reason (`needsPerson`) is never on it. The counts are read from the store's rows (the approvals
 * that ran without asking), so they survive a restart and are the same for every process that
 * shares the store. A paused mode asks again until a person resumes it.
 *
 * No I/O here: the rows and the pause are handed in.
 */
import type { Approval, StoredSetting } from "./store.js";

/** One kind of call a mode may make alone: a tool, and the action of it when only one action is meant. */
export interface AutonomyItem {
  tool: string;
  action?: string;
  /** What it is, for people: the Agents page shows it. */
  words: string;
}

/** How many of a kind of call a mode makes alone in a UTC day. Over it, the call waits for a person. */
export interface AutonomyCount {
  tool: string;
  action?: string;
  perDay: number;
  /** What is counted, for people: "world changes placed by hand". */
  words: string;
}

/** A mode's list of what it may do alone, and its counts. */
export interface Autonomy {
  may: readonly AutonomyItem[];
  counts: readonly AutonomyCount[];
  /** Extra rules for people, shown on the Agents page under the list (a whole plan or nothing, per player). */
  rules?: string;
  /** Only a person choosing `autonomous` turns it on: a saved `none` is read as `risky`, not as `autonomous` (support). */
  chosenOnly?: true;
}

/** The setting that pauses a mode's autonomy. Its row says who paused it and when; its value, why. */
export const pausedKey = (mode: string) => `autonomy.paused.${mode}`;
export const PAUSE_WHY_MAX = 300;
export const pauseValue = (why: string) => JSON.stringify({ why: why.trim().slice(0, PAUSE_WHY_MAX) });

/** Who paused a mode's autonomy, when, and why. */
export interface Pause {
  by: string;
  at: string;
  why: string;
}

/** A mode's pause as the settings hold it; undefined when it is not paused. */
export function pauseOf(saved: Readonly<Record<string, StoredSetting>>, mode: string): Pause | undefined {
  const s = saved[pausedKey(mode)];
  if (!s) return undefined;
  let why = "";
  try {
    const v: unknown = JSON.parse(s.value);
    if (typeof v === "object" && v !== null && typeof (v as { why?: unknown }).why === "string") why = (v as { why: string }).why;
  } catch {
    why = s.value.slice(0, PAUSE_WHY_MAX);
  }
  return { by: s.by, at: s.updated, why };
}

/** What the approval row of a call that ran without asking says decided it. */
export const autonomyBy = (mode: string) => `the ${mode} mode's autonomy`;

function argsOf(args: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof args !== "string") return args;
  try {
    const v: unknown = JSON.parse(args);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Is this call of the kind an item or a count names? */
export function matches(item: { tool: string; action?: string }, tool: string, args: Record<string, unknown> | string): boolean {
  if (item.tool !== tool) return false;
  return item.action === undefined || argsOf(args).action === item.action;
}

/**
 * How many calls of a count ran without asking among `rows` (the mode's approvals that ran without
 * asking since the UTC day began: `dayStart` in budget.ts). A call that failed is not counted: it
 * did not change the game.
 */
export function usedOf(count: Pick<AutonomyCount, "tool" | "action">, rows: ReadonlyArray<Pick<Approval, "tool" | "args" | "state">>): number {
  return rows.filter((r) => r.state === "done" && matches(count, r.tool, r.args)).length;
}

export type AutonomyDecision = { ok: true } | { ok: false; why: string };

/**
 * May this call of a mode at `autonomous` pass its risky reasons with nobody asked? Only when it is
 * on the mode's list, the mode is not paused, and every count it falls under has room today. The
 * answer's `why` is added to the reason the call then waits with.
 */
export function decide(o: {
  mode: string;
  autonomy?: Autonomy;
  pause?: Pause;
  rows: ReadonlyArray<Pick<Approval, "tool" | "args" | "state">>;
  tool: string;
  args: Record<string, unknown>;
}): AutonomyDecision {
  if (!o.autonomy) return { ok: false, why: `the ${o.mode} mode has no list of what it may do alone` };
  if (!o.autonomy.may.some((m) => matches(m, o.tool, o.args))) return { ok: false, why: `this is not on the list of what the ${o.mode} mode may do alone` };
  if (o.pause) return { ok: false, why: `the ${o.mode} mode's autonomy is paused (by ${o.pause.by}, ${o.pause.at}${o.pause.why ? `: ${o.pause.why}` : ""}); a person resumes it on the Agents page` };
  for (const c of o.autonomy.counts) {
    if (!matches(c, o.tool, o.args)) continue;
    const used = usedOf(c, o.rows);
    if (used >= c.perDay) return { ok: false, why: `the ${o.mode} mode has used ${used} of its ${c.perDay} ${c.words} for today; more wait for a person until the next UTC day` };
  }
  return { ok: true };
}
