// The Arcs pages' rules about outcomes (apps/web/src/lib/arcs.ts).
import { describe, expect, it } from "vitest";
import { byRuleWords, endedWords, outcomeId } from "../../apps/web/src/lib/arcs.ts";
import { ARC_OUTCOME_ID } from "../core/arc.ts";

const OUTCOMES = [
  { id: "held", label: "Anchorhead held" },
  { id: "fell", label: "Anchorhead fell" },
];

describe("an arc's outcome on its pages", () => {
  it("says how a run ended, with its outcome's words", () => {
    expect(endedWords({ state: "ended", endCause: "last_phase", outcome: "held" }, OUTCOMES)).toBe("Ended after its last phase: Anchorhead held");
    expect(endedWords({ state: "ended", endCause: "last_phase" }, [])).toBe("Ended after its last phase");
    expect(endedWords({ state: "ended" }, [])).toBe("Ended");
    expect(endedWords({ state: "ended", endCause: "out_of_canon" }, [])).toBe("Ended when it was taken out of the canon");
    expect(endedWords({ state: "cancelled", endCause: "cancelled" }, OUTCOMES)).toBe("Cancelled");
    expect(endedWords({ state: "ended", endCause: "last_phase", outcome: "gone" }, OUTCOMES)).toBe("Ended after its last phase: gone");
    expect(endedWords({ state: "running" }, OUTCOMES)).toBeUndefined();
    expect(endedWords(undefined, OUTCOMES)).toBeUndefined();
  });

  it("says what the last phase gives by rule", () => {
    expect(byRuleWords({ onCount: "held", onTime: "fell" }, OUTCOMES)).toBe("on its count: Anchorhead held; when its days run out: Anchorhead fell");
    expect(byRuleWords({ onTime: "fell" }, OUTCOMES)).toBe("when its days run out: Anchorhead fell");
    expect(byRuleWords({}, OUTCOMES)).toBeUndefined();
  });

  it("suggests an id the service takes from an outcome's words", () => {
    for (const [label, id] of [
      ["Anchorhead held", "anchorhead-held"],
      ["  The Town Fell!  ", "the-town-fell"],
      ["Café rebuilt", "cafe-rebuilt"],
    ] as const) {
      expect(outcomeId(label)).toBe(id);
      expect(ARC_OUTCOME_ID.test(outcomeId(label))).toBe(true);
    }
    expect(outcomeId("x".repeat(60))).toHaveLength(40);
  });
});
