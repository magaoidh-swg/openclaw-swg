// The scenarios of a name's prompt version on the Prompts page (issue #144, slice 9): what a run will cost before it
// starts, how a run stands, and what "Make live" says first. No React: tested in packages/web/scenarios.test.ts.

export interface PromptRunResult {
  id: string;
  title: string;
  passed: boolean;
  /** The checks it failed, in words. */
  failed: string[];
  /** Why it could not be judged. */
  problem?: string;
  reply?: string;
  cost?: number;
}

export interface PromptRun {
  slot: string;
  version: number;
  state: "running" | "done" | "interrupted";
  by: string;
  started: string;
  ended?: string;
  count: number;
  results: PromptRunResult[];
  model?: string;
  cost?: number;
}

export interface ScenarioEstimate {
  count: number;
  /** The most one scenario may cost, in US dollars: its turn's cap. */
  most: number;
  /** What the last run cost for each scenario on this server. */
  each?: number;
  /** Why no run can start here. */
  missing?: string;
}

export interface PromptScenarios {
  slot: string;
  name: string;
  mode: string;
  estimate: ScenarioEstimate;
  /** The runs of the slot's versions, by version. */
  runs: Record<string, PromptRun>;
}

export const dollars = (n: number): string => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;

/** What a run will cost, before a person starts it. */
export function estimateWords(e: ScenarioEstimate): string {
  const count = `${e.count} scenario${e.count === 1 ? "" : "s"}, one turn of the answer job's model each`;
  const last = e.each !== undefined ? `; the last run here cost about ${dollars(e.each * e.count)} for as many` : "";
  return `${count}${last}; at most ${dollars(e.most * e.count)} (each turn stops at ${dollars(e.most)})`;
}

/** How a run stands, in a few words. */
export function runWords(run: PromptRun): string {
  const failed = run.results.filter((r) => !r.passed);
  const cost = run.cost !== undefined ? `, ${dollars(run.cost)}` : "";
  if (run.state === "running") return `running: ${run.results.length} of ${run.count} done`;
  if (run.state === "interrupted") return `cut short by a restart after ${run.results.length} of ${run.count}`;
  return failed.length ? `${failed.length} of ${run.count} failed${cost}` : `all ${run.count} passed${cost}`;
}

/**
 * What "Make live" says before it makes this version live, or nothing when its scenarios ran and passed. The person
 * may go on: nothing is blocked, and nothing goes live unseen.
 */
export function beforeLive(run: PromptRun | undefined, e: ScenarioEstimate | undefined): string | undefined {
  if (!e?.count) return undefined;
  if (!run) return `Its ${e.count} scenario${e.count === 1 ? " has" : "s have"} not been run on this version.`;
  if (run.state === "running") return "Its scenarios are still running.";
  if (run.state === "interrupted") return "Its scenarios were cut short by a restart: not all of them ran.";
  const failed = run.results.filter((r) => !r.passed);
  return failed.length ? `${failed.length} of its ${run.count} scenarios failed on this version: ${failed.map((r) => r.id).join(", ")}.` : undefined;
}
