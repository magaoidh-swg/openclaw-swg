// The Agents page's rules (apps/web/src/lib/modes.ts): the policies in plain words, where a policy
// comes from, and a typed list of test characters.
import { describe, expect, it } from "vitest";
import { APPROVAL_POLICIES } from "../core/approvals.ts";
import { autonomyConfirm, countLine, heldBy, modeTitle, parseNames, POLICIES, POLICY_WORDS, policySource, policyWords, toolLabel } from "../../apps/web/src/lib/modes.ts";
import { DEVELOPER, MODES } from "../../drivers/swg-source/roles.ts";

/** The modes as /api/modes names them. */
const modes = MODES.map((m) => ({ name: m.name, title: m.title, everyTool: m === DEVELOPER }));

describe("the Agents page", () => {
  it("offers exactly the policies the service knows, each in plain words", () => {
    expect([...POLICIES]).toEqual([...APPROVAL_POLICIES]);
    for (const p of POLICIES) expect(POLICY_WORDS[p].label.length).toBeGreaterThan(5);
    expect(policyWords("all").label).toBe("Every change waits");
    expect(policyWords("something else").label).toBe("Risky actions wait");
  });

  it("names a mode's list and its counts before it acts alone, and today's use as a line", () => {
    const gm = MODES.find((m) => m.name === "gamemaster");
    const may = gm?.autonomy?.may.map((m) => m.words) ?? [];
    const text = autonomyConfirm("Game master", may, gm?.autonomy?.counts ?? []);
    expect(text.split("\n")[0]).toBe("Game master will do this with nobody asked:");
    expect(text).toContain("while an approved arc's phase runs");
    expect(text).toContain("At most 3 world changes placed by hand in a day; more wait for you.");
    expect(countLine({ words: "world changes placed by hand", perDay: 3, used: 1 })).toBe("1 of 3 world changes placed by hand today");
  });

  it("says where the policy in force comes from", () => {
    const when = (iso: string) => `on ${iso.slice(0, 10)}`;
    expect(policySource({ policyFrom: "saved", policySavedBy: "operator", policySavedAt: "2026-12-16T12:00:00.000Z" }, when)).toBe("Chosen here by operator, on 2026-12-16.");
    expect(policySource({ policyFrom: "file" }, when)).toContain("settings file");
    expect(policySource({ policyFrom: "built in" }, when)).toBe("Its default. Choosing another here replaces it.");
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

  it("names a mode by its title, as the Agents page does, and by its id when the server did not say", () => {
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
    // a tool marked with the developer too names it once (#330), and a page may name each in its own words
    expect(heldBy(["developer", "support"], modes)).toBe("Developer (every tool), Support");
    expect(heldBy(["support"], modes, (r) => (r === "developer" ? "Developer key" : r))).toBe("Developer key (every tool), support");
  });
});
