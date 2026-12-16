// The Modes page's rules (apps/web/src/lib/modes.ts): the policies in plain words, where a policy
// comes from, and a typed list of test characters.
import { describe, expect, it } from "vitest";
import { APPROVAL_POLICIES } from "../core/approvals.ts";
import { parseNames, POLICIES, POLICY_WORDS, policySource, policyWords, toolLabel } from "../../apps/web/src/lib/modes.ts";

describe("the Modes page", () => {
  it("offers exactly the policies the service knows, each in plain words", () => {
    expect([...POLICIES]).toEqual([...APPROVAL_POLICIES]);
    for (const p of POLICIES) expect(POLICY_WORDS[p].label.length).toBeGreaterThan(5);
    expect(policyWords("all").label).toBe("Every change waits");
    expect(policyWords("something else").label).toBe("Risky actions wait");
  });

  it("says where the policy in force comes from", () => {
    const when = (iso: string) => `on ${iso.slice(0, 10)}`;
    expect(policySource({ policyFrom: "saved", policySavedBy: "operator", policySavedAt: "2026-12-16T12:00:00.000Z" }, when)).toBe("Chosen here by operator, on 2026-12-16.");
    expect(policySource({ policyFrom: "file" }, when)).toContain("settings file");
    expect(policySource({ policyFrom: "built in" }, when)).toContain("The mode's own");
  });

  it("reads a typed list of first names, and sets apart what cannot be one", () => {
    expect(parseNames("Testa, testb\n  Testa;O'Neil  Jar-Jar")).toEqual({ names: ["Testa", "testb", "O'Neil", "Jar-Jar"], bad: [] });
    expect(parseNames("Testa, two2, *, -dash")).toEqual({ names: ["Testa"], bad: ["two2", "*", "-dash"] });
    expect(parseNames("  ")).toEqual({ names: [], bad: [] });
  });

  it("names a tool by its label, or by its name without the prefix", () => {
    const labels = new Map<string, string | undefined>([["nge_grant", "Grant to a player"], ["nge_scene_events", undefined]]);
    expect(toolLabel("nge_grant", labels)).toBe("Grant to a player");
    expect(toolLabel("nge_scene_events", labels)).toBe("scene events");
  });
});
