// The rules behind the rehearsal card of the Lore page (#334): apps/web/src/lib/rehearsal.ts.
import { describe, expect, it } from "vitest";
import { planSteps, rehearsalLine, rehearsalsOn } from "../../apps/web/src/lib/rehearsal.ts";

describe("the rehearsal card", () => {
  it("lists every step of the plan to try alone, and nothing for a plan it cannot read", () => {
    const data = JSON.stringify({ quests: [{ title: "Q", steps: [{ kind: "message", title: "Dravis calls" }, { kind: "scene", title: "Pell at the cantina" }] }, { title: "R", steps: [{ kind: "go", title: "Back" }] }] });
    expect(planSteps(data)).toEqual([
      { quest: 1, step: 1, label: "Quest 1, step 1: Dravis calls (message)" },
      { quest: 1, step: 2, label: "Quest 1, step 2: Pell at the cantina (scene)" },
      { quest: 2, step: 1, label: "Quest 2, step 1: Back (go)" },
    ]);
    expect(planSteps("not json")).toEqual([]);
  });

  it("offers rehearsals only where the ruleset's switch is on, and says why not", () => {
    const rulesets = [{ id: "official", label: "Official" }, { id: "custom", label: "Custom" }];
    expect(rehearsalsOn({ ruleset: "custom", rulesets, switches: [{ id: "rehearsals", value: "on" }] })).toEqual({ on: true });
    expect(rehearsalsOn({ ruleset: "official", rulesets, switches: [{ id: "rehearsals", value: "off" }] })).toEqual({ on: false, why: "Rehearsals are off under this server's ruleset (Official): a draft is not played in game. The Rules page changes it." });
    expect(rehearsalsOn(undefined)).toEqual({ on: false, why: "This server does not rehearse drafts in game." });
  });

  it("says what a running rehearsal is in one line", () => {
    const r = { id: "rh-abc12345", content: "x", version: 1, player: "kira", mode: "step" as const, by: "operator", until: "2026-12-17T15:00:00.000Z", quest: 1, task: 3, log: [] };
    expect(rehearsalLine(r, (iso) => iso.slice(11, 16))).toBe("kira: a step alone, no quest in the journal, quest 1, started by operator; ends by itself at 15:00.");
  });
});
