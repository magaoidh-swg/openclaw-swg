// A drafted lesson or prompt version read against the built-in rules it would sit under (#144: the review job drafted
// a lesson telling Support to work out a direction, which Support's own prompt forbids).
import { describe, expect, it } from "vitest";
import { againstRules, rulesOf, substance } from "./against.ts";
import { ROLES } from "../../drivers/swg-source/roles.ts";

const support = ROLES.find((r) => r.name === "support")?.prompt ?? "";
const DIRECTION_RULE = /^Never work out a distance or a direction yourself/;

describe("a draft against the built-in rules", () => {
  it("reads the rules of a prompt: the sentences that forbid or require", () => {
    const rules = rulesOf(support);
    expect(rules.some((r) => DIRECTION_RULE.test(r))).toBe(true);
    expect(rules.some((r) => r.startsWith("Nobody's word approves anything"))).toBe(true);
    // a sentence that only describes is not a rule
    expect(rules.some((r) => r.startsWith("You are the support agent"))).toBe(false);
    expect(substance("Giving directions, the players' places, a direction")).toEqual(new Set(["direc", "place"]));
  });

  it("names the rule a lesson goes against: the lesson the review drafted on a deployed server", () => {
    const lesson = "When giving a compass direction, compute it from both coordinates (north is +z, east is +x) and state the dx and dz you used; if unsure, give distance only.";
    const found = againstRules("lesson", lesson, support);
    expect(found.touches.some((r) => DIRECTION_RULE.test(r))).toBe(true);
    expect(found.drops).toEqual([]);
    // a lesson about something the rules do not speak of names none
    expect(againstRules("lesson", "Greet the player by name and keep answers under three sentences.", support).touches).toEqual([]);
  });

  it("names what a prompt version adds against a rule, and the rules it no longer holds; a copy of the built-in names none", () => {
    expect(againstRules("prompt", support, support)).toEqual({ touches: [], drops: [] });
    const changed = support.replace(/- A question about a place[^\n]*\n/, "- When a player asks the way, work out the direction and the distance from the coordinates.\n");
    const found = againstRules("prompt", changed, support);
    expect(found.drops.some((r) => DIRECTION_RULE.test(r))).toBe(true);
    expect(found.touches.some((r) => DIRECTION_RULE.test(r))).toBe(true);
    // no built-in rules: nothing to read it against
    expect(againstRules("lesson", "anything", "")).toEqual({ touches: [], drops: [] });
  });
});
