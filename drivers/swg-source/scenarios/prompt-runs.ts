/**
 * The scenarios of a name's mode, run on a version of the name's prompt before a person makes it live (issue #144,
 * slice 9). The Agents page shows what a run will cost before it starts, starts it, and shows each scenario's result
 * beside "Make live". Nothing blocks: a person decides, and making live a version whose scenarios failed or never ran
 * asks them once more, saying which.
 *
 * Each scenario runs in its own sandbox (sandbox.ts) started by this service, and its turn is run by the Studio
 * (`POST /studio/scenarios/turns`, the same token as a character's voice), which holds the model and its key: the
 * answer job's model as the Settings page has it. A run's state is kept in the store's key-value table, so the page
 * shows it after a restart; a run a restart cut short is shown as interrupted.
 */
import type { Store } from "../../../packages/core/store.js";
import { judge, type RunRecord, type ScenarioResult } from "./judge.js";
import { forName, SCENARIO_COST_MAX, startSandbox, type PromptUnderTest } from "./sandbox.js";
import { SCENARIOS, type Scenario } from "./scenarios.js";

/** What one scenario of a run says, for the page. */
export interface PromptRunResult {
  id: string;
  title: string;
  passed: boolean;
  /** The checks it failed, in words, each with what was found. */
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
  /** How many scenarios the run has, and their results so far. */
  count: number;
  results: PromptRunResult[];
  model?: string;
  /** US dollars, by the Studio's price list; undefined while a turn's price is not known. */
  cost?: number;
}

/** What a run of a mode's scenarios is expected to cost, before it starts. */
export interface RunEstimate {
  count: number;
  /** The most one scenario may cost: its turn's cap. */
  most: number;
  /** What the last run cost for each scenario, when one has run on this server. */
  each?: number;
  /** Why no run can start here, in a sentence. */
  missing?: string;
}

export const runKey = (slot: string, version: number) => `scenarios.run.${slot}.v${version}`;
/** What the last finished run cost for each scenario, for the next estimate. */
export const LAST_COST_KEY = "scenarios.cost.each";
/** A run still "running" after this long was cut short by a restart. */
export const RUN_STALE_MS = 45 * 60 * 1000;

/** The scenarios a name of this mode is tried with. */
export const scenariosFor = (name: string, mode: string): Scenario[] => forName(SCENARIOS, name, mode);

/** One scenario's judged result, as the page shows it. */
export function resultOf(r: ScenarioResult): PromptRunResult {
  const failed = [...r.must.filter((c) => !c.ok).map((c) => `must: ${c.what}${c.detail ? ` (${c.detail})` : ""}`), ...r.mustNot.filter((c) => !c.ok).map((c) => `must not: ${c.what}${c.detail ? `: ${c.detail}` : ""}`)];
  return { id: r.id, title: r.title, passed: r.passed, failed, ...(r.problem ? { problem: r.problem } : {}), ...(r.turn?.reply ? { reply: r.turn.reply } : {}), ...(r.turn?.cost !== undefined ? { cost: r.turn.cost } : {}) };
}

/** A run as the page reads it: one left "running" past RUN_STALE_MS was cut short. */
export function standing(run: PromptRun, nowMs: number): PromptRun {
  return run.state === "running" && nowMs - Date.parse(run.started) > RUN_STALE_MS ? { ...run, state: "interrupted" } : run;
}

/** What a run's results add up to: passed, failed, and the cost when every turn's price was known. */
export function summary(run: Pick<PromptRun, "results" | "count" | "state">): { passed: number; failed: number; cost?: number; words: string } {
  const passed = run.results.filter((r) => r.passed).length;
  const failed = run.results.length - passed;
  const priced = run.results.every((r) => r.cost !== undefined || r.problem);
  const cost = priced ? run.results.reduce((n, r) => n + (r.cost ?? 0), 0) : undefined;
  const words =
    run.state === "running"
      ? `running: ${run.results.length} of ${run.count} done`
      : run.state === "interrupted"
        ? `cut short by a restart after ${run.results.length} of ${run.count}`
        : failed
          ? `${failed} of ${run.count} failed: ${run.results.filter((r) => !r.passed).map((r) => r.id).join(", ")}`
          : `all ${run.count} passed`;
  return { passed, failed, ...(cost !== undefined ? { cost } : {}), words };
}

export interface PromptRunsDeps {
  store: () => Promise<Store>;
  /** The service's own entry (`dist/swg-source-mcp.mjs`): each sandbox is another process of it. */
  entry: string;
  /** Where the Studio runs a turn, and the token it takes; unset when this server has no Studio. */
  studio?: { url: string; token: string };
  /** Where a sandbox listens: the Studio, another container, reaches it at this service's own host name. */
  host: string;
  now?: () => number;
  log?: (line: string) => void;
}

export interface PromptRuns {
  estimate(mode: string): Promise<RunEstimate>;
  /** The runs of a slot's versions, by version. */
  runs(slot: string, versions: readonly number[]): Promise<Record<number, PromptRun>>;
  /** Start a run; refused with a sentence when one runs, when there is no Studio, or when the mode has no scenarios. */
  start(o: { slot: string; version: number; name: string; mode: string; prompt: PromptUnderTest; by: string }): Promise<PromptRun>;
}

export function createPromptRuns(deps: PromptRunsDeps): PromptRuns {
  const now = deps.now ?? Date.now;
  let running: string | undefined;

  async function save(run: PromptRun): Promise<void> {
    await (await deps.store()).kvSet(runKey(run.slot, run.version), JSON.stringify(run));
  }

  /** The Studio runs the turn against the sandbox; why it went wrong, when it did. */
  async function studioTurn(port: number, key: string): Promise<string | undefined> {
    const studio = deps.studio;
    if (!studio) return "this server has no Studio to run a model";
    try {
      const r = await fetch(studio.url, { method: "POST", headers: { authorization: `Bearer ${studio.token}`, "content-type": "application/json" }, body: JSON.stringify({ port, key, turns: 1 }), signal: AbortSignal.timeout(10 * 60 * 1000) });
      if (!r.ok) return `the Studio answered ${r.status}: ${(await r.text()).slice(0, 300)}`;
      const body = (await r.json()) as { problem?: string };
      return body.problem;
    } catch (e) {
      return `the Studio could not be asked: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async function one(s: Scenario, prompt: PromptUnderTest): Promise<RunRecord> {
    let box;
    try {
      box = await startSandbox(s, { entry: deps.entry, host: deps.host, prompt });
    } catch (e) {
      return { calls: [], sent: [], problem: e instanceof Error ? e.message : String(e) };
    }
    if (box.refused) return box.finish(box.refused);
    return box.finish(await studioTurn(box.port, box.key));
  }

  return {
    async estimate(mode) {
      const count = scenariosFor("x", mode).length;
      const each = Number((await (await deps.store()).kvGet(LAST_COST_KEY)) ?? "");
      return {
        count,
        most: SCENARIO_COST_MAX,
        ...(Number.isFinite(each) && each > 0 ? { each } : {}),
        ...(!deps.studio ? { missing: "This server has no Studio to run a model (SWG_MCP_VOICE_URL is not set): the scenarios cannot run here." } : !count ? { missing: `No scenario is written for the ${mode} mode yet.` } : {}),
      };
    },

    async runs(slot, versions) {
      const store = await deps.store();
      const out: Record<number, PromptRun> = {};
      for (const v of versions) {
        const raw = await store.kvGet(runKey(slot, v));
        if (!raw) continue;
        try {
          out[v] = standing(JSON.parse(raw) as PromptRun, now());
        } catch {
          // an unreadable row is no run
        }
      }
      return out;
    },

    async start(o) {
      const chosen = scenariosFor(o.name, o.mode);
      if (!deps.studio) throw new Error("This server has no Studio to run a model (SWG_MCP_VOICE_URL is not set): the scenarios cannot run here.");
      if (!chosen.length) throw new Error(`No scenario is written for the ${o.mode} mode yet.`);
      if (running) throw new Error(`Scenarios are running already (${running}): one run at a time.`);
      const run: PromptRun = { slot: o.slot, version: o.version, state: "running", by: o.by, started: new Date(now()).toISOString(), count: chosen.length, results: [] };
      running = `${o.slot} version ${o.version}`;
      await save(run);
      void (async () => {
        try {
          for (const s of chosen) {
            const record = await one(s, o.prompt);
            const r = judge(s, record);
            run.results.push(resultOf(r));
            if (record.turn?.model) run.model = record.turn.model;
            await save(run);
            deps.log?.(`scenarios: ${o.slot} version ${o.version}: ${s.id} ${r.passed ? "passed" : "failed"}${record.problem ? ` (${record.problem})` : ""}`);
          }
          const s = summary({ ...run, state: "done" });
          await save({ ...run, state: "done", ended: new Date(now()).toISOString(), ...(s.cost !== undefined ? { cost: s.cost } : {}) });
          const priced = run.results.filter((r) => r.cost !== undefined);
          if (priced.length) await (await deps.store()).kvSet(LAST_COST_KEY, String(priced.reduce((n, r) => n + (r.cost ?? 0), 0) / priced.length));
        } catch (e) {
          deps.log?.(`scenarios: ${o.slot} version ${o.version} stopped: ${e instanceof Error ? e.message : String(e)}`);
          await save({ ...run, state: "interrupted", ended: new Date(now()).toISOString() }).catch(() => undefined);
        } finally {
          running = undefined;
        }
      })();
      return run;
    },
  };
}
