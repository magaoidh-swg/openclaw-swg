// The Modes page's rules (apps/web/src/lib/modes.ts): the policies in plain words, where a policy
// comes from, and a typed list of test characters.
import { describe, expect, it } from "vitest";
import { APPROVAL_POLICIES } from "../core/approvals.ts";
import { heldBy, modeTitle, parseNames, POLICIES, POLICY_WORDS, policySource, policyWords, toolLabel } from "../../apps/web/src/lib/modes.ts";
import { DEVELOPER, MODES } from "../../drivers/swg-source/roles.ts";

/** The modes as /api/modes names them. */
const modes = MODES.map((m) => ({ name: m.name, title: m.title, everyTool: m === DEVELOPER }));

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

  it("names a tool by its label, or by its name in words", () => {
    const labels = new Map<string, string | undefined>([["grant", "Grant to a player"], ["scene_events", undefined]]);
    expect(toolLabel("grant", labels)).toBe("Grant to a player");
    expect(toolLabel("scene_events", labels)).toBe("scene events");
  });

  it("names a mode by its title, as the Modes page does, and by its id when the server did not say", () => {
    expect(modeTitle("gamemaster", modes)).toBe("Game master");
    expect(modeTitle("qa", modes)).toBe("QA");
    expect(modeTitle("unheard_of", modes)).toBe("unheard_of");
    expect(modeTitle("support", undefined)).toBe("support");
    for (const m of modes) expect(modeTitle(m.name, modes)).not.toBe(m.name);
  });

  it("says who can use a tool: the Developer always, then its modes by title", () => {
    expect(heldBy(["support", "gamemaster"], modes)).toBe("Developer (every tool), Support, Game master");
    expect(heldBy([], modes)).toBe("Developer (every tool)");
    expect(heldBy(["qa"], undefined)).toBe("Developer (every tool), qa");
  });
});
