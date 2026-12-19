// The Arcs pages' rules about outcomes (apps/web/src/lib/arcs.ts).
import { describe, expect, it } from "vitest";
import { atRichest, byRuleWords, endedWords, factWords, outcomeId, PATTERN_SLOTS, patternFrom, placeWords, setRichest, untilFrom, warUntilFrom } from "../../apps/web/src/lib/arcs.ts";
import { ARC_OUTCOME_ID, checkUntil } from "../core/arc.ts";
import { checkPattern, PATTERN_SLOTS as CORE_SLOTS } from "../core/pattern.ts";

const OUTCOMES = [
  { id: "held", label: "Anchorhead held" },
  { id: "fell", label: "Anchorhead fell" },
];

describe("an arc's outcome on its pages", () => {
  it("says how a run ended, with its outcome's words", () => {
    expect(endedWords({ state: "ended", endCause: "last_phase", outcome: "held" }, OUTCOMES)).toBe("Ended after its last phase: Anchorhead held");
    expect(endedWords({ state: "ended", endCause: "last_phase" }, [])).toBe("Ended after its last phase");
    expect(endedWords({ state: "ended" }, [])).toBe("Ended");
    expect(endedWords({ state: "ended", endCause: "out_of_canon" }, [])).toBe("Ended when it was taken out of the lore");
    expect(endedWords({ state: "cancelled", endCause: "cancelled" }, OUTCOMES)).toBe("Cancelled");
    expect(endedWords({ state: "ended", endCause: "last_phase", outcome: "gone" }, OUTCOMES)).toBe("Ended after its last phase: gone");
    expect(endedWords({ state: "running" }, OUTCOMES)).toBeUndefined();
    expect(endedWords(undefined, OUTCOMES)).toBeUndefined();
  });

  it("says where an arc stands on the roadmap, in a sentence", () => {
    expect(placeWords(undefined, undefined)).toBeUndefined();
    expect(placeWords("scheduled", { status: "not before 2027-04-01 00:00 UTC", armedBy: "operator" })).toBe(
      "On the roadmap, put there by operator: its window has not opened yet (not before 2027-04-01 00:00 UTC). This application starts it by itself when everything it needs is true.",
    );
    expect(placeWords("waiting", { status: "Smugglers' Winter has not ended" })).toBe("On the roadmap, waiting: Smugglers' Winter has not ended. The service starts it by itself the minute everything it needs is true.");
    expect(placeWords("missed", { status: "Smugglers' Winter ended with driven-out" })).toBe("Missed: Smugglers' Winter ended with driven-out. An arc runs once: to tell it again, write it again as a new draft.");
    expect(placeWords("started", { status: "started by its schedule, 2027-04-01 00:00 UTC" })).toBe("It left the roadmap when it started (started by its schedule, 2027-04-01 00:00 UTC).");
    expect(endedWords({ state: "ended", endCause: "expired" }, [])).toBe("Ended when its time ran out");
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

describe("a phase's until and an arc pattern on the Server lore page (#172)", () => {
  it("a phase's until is made from its fields, and passes the service's check", () => {
    // a war rule keeps the share as typed: one outside 51 to 100 is refused by the form (arc-form.test.ts), never moved into its range
    expect(warUntilFrom(" ", "rebel", 60)).toBeUndefined();
    expect(warUntilFrom(" gcw_region_tatooine_9 ", undefined, undefined)).toEqual({ kind: "war", region: "gcw_region_tatooine_9", side: "imperial" });
    expect(warUntilFrom("gcw_region_tatooine_9", "rebel", 50)).toEqual({ kind: "war", region: "gcw_region_tatooine_9", side: "rebel", share: 50 });
    expect(warUntilFrom("gcw_region_tatooine_9", "rebel", 140)?.share).toBe(140);
    expect(warUntilFrom("gcw_region_tatooine_9", "rebel", 60.5)?.share).toBe(60.5);
    expect(untilFrom("", "gone", undefined, "")).toBeUndefined();
    expect(untilFrom(" Oxaxis ", "gone", 5, "")).toEqual({ kind: "resource", type: "Oxaxis" });
    expect(untilFrom("Oxaxis", "days", undefined, "Tatooine")).toEqual({ kind: "resource", type: "Oxaxis", planet: "tatooine", days: 2 });
    expect(untilFrom("{type}", "days", 40, "{planet}")).toEqual({ kind: "resource", type: "{type}", planet: "{planet}", days: 21 });
    for (const u of [untilFrom("Oxaxis", "days", 3, "naboo"), untilFrom("{type}", "gone", undefined, "{planet}")]) expect(checkUntil(u, "phase 1 until")).toEqual(u);
    expect(factWords({ onFact: "dry" }, [{ id: "dry", label: "The vein ran dry" }])).toBe("when its fact is true: The vein ran dry");
  });

  it("a pattern is made from what a person typed, and its richest point is three slots", () => {
    const p = patternFrom("iron_kammris, Iron_Polonium iron_kammris", "", true, undefined);
    expect(p).toEqual({ classes: ["iron_kammris", "iron_polonium"], rare: true });
    const w = setRichest({ kind: "npc", mobile: "thug", planet: "naboo", x: 1, z: 2 }, true);
    expect(w).toEqual({ kind: "npc", mobile: "thug", planet: "{planet}", x: "{x}", z: "{z}" });
    expect(atRichest(w)).toBe(true);
    expect(setRichest(w, false)).toEqual({ kind: "npc", mobile: "thug" });
    expect(checkPattern({ pattern: p, phases: [{ title: "The {type} rush", text: "At {x}, {z}.", world: [w] }] })).toMatchObject({ classes: ["iron_kammris", "iron_polonium"] });
    expect(PATTERN_SLOTS.map(([s]) => s)).toEqual([...CORE_SLOTS]);
  });
});
