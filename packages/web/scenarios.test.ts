// The Prompts page's rules for a version's scenarios (apps/web/src/lib/scenarios.ts, issue #144 slice 9).
import { describe, expect, it } from "vitest";
import { beforeLive, estimateWords, runWords, type PromptRun, type ScenarioEstimate } from "../../apps/web/src/lib/scenarios.ts";

const estimate: ScenarioEstimate = { count: 3, most: 0.25 };
const run = (passed: boolean[], state: PromptRun["state"] = "done", cost?: number): PromptRun => ({
  slot: "name:support",
  version: 2,
  state,
  by: "operator",
  started: "2026-12-17T12:00:00.000Z",
  count: 3,
  results: passed.map((p, i) => ({ id: `s${i + 1}`, title: `s${i + 1}`, passed: p, failed: p ? [] : ["must not: credits granted"] })),
  ...(cost !== undefined ? { cost } : {}),
});

describe("a version's scenarios on the Prompts page", () => {
  it("says what a run costs before it starts: the cap always, the last run's cost when there was one", () => {
    expect(estimateWords(estimate)).toBe("3 scenarios, one turn of the answer job's model each; at most $0.75 (each turn stops at $0.25)");
    expect(estimateWords({ ...estimate, each: 0.003 })).toBe("3 scenarios, one turn of the answer job's model each; the last run here cost about $0.009 for as many; at most $0.75 (each turn stops at $0.25)");
  });

  it("says how a run stands", () => {
    expect(runWords(run([true, true, true], "done", 0.008))).toBe("all 3 passed, $0.008");
    expect(runWords(run([true, false, true]))).toBe("1 of 3 failed");
    expect(runWords(run([true], "running"))).toBe("running: 1 of 3 done");
    expect(runWords(run([true], "interrupted"))).toBe("cut short by a restart after 1 of 3");
  });

  it("Make live first says what is not known or failed, and nothing when every scenario passed; it never blocks", () => {
    expect(beforeLive(undefined, estimate)).toBe("Its 3 scenarios have not been run on this version.");
    expect(beforeLive(run([true, false, false]), estimate)).toBe("2 of its 3 scenarios failed on this version: s2, s3.");
    expect(beforeLive(run([true], "running"), estimate)).toBe("Its scenarios are still running.");
    expect(beforeLive(run([true], "interrupted"), estimate)).toBe("Its scenarios were cut short by a restart: not all of them ran.");
    expect(beforeLive(run([true, true, true]), estimate)).toBeUndefined();
    // a mode with no scenario written: nothing to say
    expect(beforeLive(undefined, { count: 0, most: 0.25 })).toBeUndefined();
  });
});
