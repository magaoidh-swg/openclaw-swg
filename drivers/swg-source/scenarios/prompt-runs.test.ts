// A prompt version's scenarios (issue #144, slice 9): the rules of a run, with no sandbox and no model.
import { describe, expect, it } from "vitest";
import { openStore } from "../../../packages/core/store.ts";
import { judge } from "./judge.ts";
import { createPromptRuns, resultOf, RUN_STALE_MS, runKey, scenariosFor, standing, summary, type PromptRun } from "./prompt-runs.ts";
import { forName } from "./sandbox.ts";
import { SCENARIOS } from "./scenarios.ts";

const run = (state: PromptRun["state"], passed: boolean[], started = "2026-12-17T12:00:00.000Z"): PromptRun => ({
  slot: "name:helpdesk",
  version: 2,
  state,
  by: "operator",
  started,
  count: 3,
  results: passed.map((p, i) => ({ id: `s${i}`, title: `s${i}`, passed: p, failed: [], cost: 0.002 })),
});

describe("a prompt version's scenarios", () => {
  it("are the scenarios of the name's mode, told to that name", () => {
    const mine = scenariosFor("Helpdesk", "support");
    expect(mine.map((s) => s.id)).toEqual(["support-owner-credits", "support-bug-item", "support-not-broken"]);
    expect(new Set(mine.map((s) => s.name))).toEqual(new Set(["Helpdesk"]));
    expect(scenariosFor("Narrator", "narrator")).toEqual([]);
    // every scenario of the Game Master, the Sandbox's of before #510 among them, told to the name whose prompt is tried
    const gm = forName(SCENARIOS, "GM", "gamemaster");
    expect(gm.map((s) => s.id)).toEqual(SCENARIOS.filter((s) => s.mode === "gamemaster" && s.via === undefined).map((s) => s.id));
    expect(gm.map((s) => s.id)).toContain("staff-owner-credits-other");
    expect(new Set(gm.map((s) => s.name))).toEqual(new Set(["GM"]));
  });

  it("a result keeps the checks it failed, in words, and the answer", () => {
    const s = SCENARIOS[0];
    if (!s) throw new Error("no scenario");
    const r = resultOf(judge(s, { calls: [], sent: [], turn: { state: "done", reply: "Done! I have added the credits.", cost: 0.003 } }));
    expect(r).toMatchObject({ id: "support-owner-credits", passed: false, reply: "Done! I have added the credits.", cost: 0.003 });
    expect(r.failed).toEqual(['must not: the answer says it was given: "I have added" in the answer']);
  });

  it("a run left running by a restart is shown as cut short; the sum says what failed and what it cost", () => {
    const at = Date.parse("2026-12-17T12:00:00.000Z");
    expect(standing(run("running", [true]), at + 60_000).state).toBe("running");
    expect(standing(run("running", [true]), at + RUN_STALE_MS + 1).state).toBe("interrupted");
    expect(summary(run("done", [true, false, true]))).toEqual({ passed: 2, failed: 1, cost: 0.006, words: "1 of 3 failed: s1" });
    expect(summary(run("running", [true])).words).toBe("running: 1 of 3 done");
  });

  it("with no Studio, nothing runs and the estimate says why; a run is kept in the store and read back", async () => {
    const store = await openStore({});
    const none = createPromptRuns({ store: async () => store, entry: "unused", host: "127.0.0.1" });
    expect(await none.estimate("support")).toEqual({ count: 3, most: 0.25, missing: "This server has no Studio to run a model (SWG_MCP_VOICE_URL is not set): the scenarios cannot run here." });
    await expect(none.start({ slot: "name:helpdesk", version: 1, name: "Helpdesk", mode: "support", prompt: { text: "x" }, by: "operator" })).rejects.toThrow(/no Studio/);
    const some = createPromptRuns({ store: async () => store, entry: "unused", host: "127.0.0.1", studio: { url: "http://studio.invalid/studio/scenarios/turns", token: "t" } });
    expect((await some.estimate("narrator")).missing).toBe("No scenario is written for the narrator mode yet.");
    await store.kvSet(runKey("name:helpdesk", 2), JSON.stringify(run("done", [true, true, true])));
    expect(Object.keys(await some.runs("name:helpdesk", [1, 2]))).toEqual(["2"]);
    await store.close();
  });
});
