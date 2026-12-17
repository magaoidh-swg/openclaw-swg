// The ruleset (issue #322): what is read from the rows, what a change writes, and which changes loosen.
import { describe, expect, it } from "vitest";
import { AS_BEFORE, changeLine, loosened, OFFICIAL, planRuleset, RELAXED, RulesetProblem, rulesetConfig, rulesetFrom, SWITCHES, SWITCH_IDS, type SettingRow } from "./ruleset.ts";

const row = (value: string, by = "operator"): SettingRow => ({ value, by, updated: "2026-12-17T10:00:00.000Z" });
const upgraded: Record<string, SettingRow> = {
  ruleset: row("custom", "upgrade"),
  ...Object.fromEntries(SWITCH_IDS.map((id) => [`ruleset.${id}`, row(AS_BEFORE[id], "upgrade")])),
};

describe("the ruleset as it stands", () => {
  it("reads as Official when nothing was chosen, and from the configuration until a person saves one", () => {
    expect(rulesetFrom({})).toEqual({ ruleset: "official", switches: OFFICIAL, from: "unset" });
    expect(rulesetFrom({}, { ruleset: "relaxed" })).toMatchObject({ ruleset: "relaxed", switches: RELAXED, from: "configuration" });
    // under Custom the configuration's rules, and Official's for a switch it leaves out
    expect(rulesetFrom({}, { ruleset: "custom", rules: { sandbox: "team" } }).switches).toEqual({ ...OFFICIAL, sandbox: "team" });
    expect(rulesetFrom({ ruleset: row("official") }, { ruleset: "relaxed" })).toMatchObject({ ruleset: "official", from: "saved", by: "operator", configured: "relaxed" });
  });

  it("reads a running server's upgrade as Custom with every switch as it behaved", () => {
    expect(rulesetFrom(upgraded)).toMatchObject({ ruleset: "custom", switches: AS_BEFORE, from: "saved", by: "upgrade" });
  });

  it("reads a Custom switch with no row, or a value it does not know, as Official's", () => {
    expect(rulesetFrom({ ruleset: row("custom"), "ruleset.sandbox": row("everyone"), "ruleset.code": row("whatever") }).switches).toEqual({ ...OFFICIAL, sandbox: "everyone" });
    // a ruleset it does not know is not a choice
    expect(rulesetFrom({ ruleset: row("lenient") }).ruleset).toBe("official");
  });

  it("takes from the configuration only what it knows", () => {
    expect(rulesetConfig(" Relaxed ", { sandbox: "everyone", code: "maybe", nothing: "x" })).toEqual({ ruleset: "relaxed", rules: { sandbox: "everyone" } });
    expect(rulesetConfig("lenient", [])).toEqual({});
  });

  it("orders every switch's values strictest first: Official sets the first, Relaxed the last", () => {
    for (const s of SWITCHES) {
      expect(OFFICIAL[s.id]).toBe(s.values[0].value);
      expect(RELAXED[s.id]).toBe(s.values[s.values.length - 1].value);
      expect(s.values.map((v) => v.value)).toContain(AS_BEFORE[s.id]);
      expect(s.what.length).toBeGreaterThan(20);
      expect(s.refuses.length).toBeGreaterThan(20);
    }
  });
});

describe("a change", () => {
  const now = rulesetFrom(upgraded);

  it("to Official writes the row, takes Custom's away, and loosens nothing", () => {
    const plan = planRuleset(now, { ruleset: "official" });
    expect(plan.writes[0]).toEqual(["ruleset", "official"]);
    expect(plan.writes.slice(1).every(([k, v]) => k.startsWith("ruleset.") && v === undefined)).toBe(true);
    expect(plan.loosens).toEqual([]);
  });

  it("to Relaxed loosens every switch Custom-as-before held tighter", () => {
    expect(planRuleset(now, { ruleset: "relaxed" }).loosens).toEqual(["sandbox", "rehearsals"]);
    expect(planRuleset(rulesetFrom({}), { ruleset: "relaxed" }).loosens).toEqual(SWITCH_IDS);
  });

  it("of one switch under Custom writes that switch alone, and says whether it loosens", () => {
    const tighter = planRuleset(now, { switches: { sandbox: "nobody" } });
    expect(tighter.writes).toEqual([["ruleset.sandbox", "nobody"]]);
    expect(tighter.loosens).toEqual([]);
    expect(planRuleset(now, { switches: { sandbox: "everyone" } }).loosens).toEqual(["sandbox"]);
    expect(changeLine(now, tighter)).toBe("the ruleset stays Custom; Who may use the Sandbox: Nobody");
  });

  it("to Custom from Official starts every switch from Official, and writes each", () => {
    const official = rulesetFrom({ ruleset: row("official") });
    const plan = planRuleset(official, { ruleset: "custom", switches: { code: "on" } });
    expect(plan.after).toEqual({ ...OFFICIAL, code: "on" });
    expect(plan.writes).toContainEqual(["ruleset", "custom"]);
    expect(plan.writes.filter(([k]) => k.startsWith("ruleset."))).toHaveLength(SWITCH_IDS.length);
    expect(plan.loosens).toEqual(["code"]);
  });

  it("back to the configuration takes every row away", () => {
    const plan = planRuleset(now, { ruleset: null }, { ruleset: "relaxed" });
    expect(plan.cleared).toBe(true);
    expect(plan.writes.every(([, v]) => v === undefined)).toBe(true);
    expect(plan.after).toEqual(RELAXED);
    expect(planRuleset(now, { ruleset: null }).after).toEqual(OFFICIAL);
  });

  it("is refused with a sentence when it is not one", () => {
    expect(() => planRuleset(now, { ruleset: "lenient" })).toThrow(RulesetProblem);
    expect(() => planRuleset(rulesetFrom({ ruleset: row("official") }), { switches: { sandbox: "team" } })).toThrow(/under Custom only/);
    expect(() => planRuleset(now, { switches: { sandbox: "friends" } })).toThrow(/Who may use the Sandbox is one of nobody, team, everyone/);
    expect(() => planRuleset(now, { switches: { cheat: "on" } })).toThrow(/no switch cheat/);
    expect(() => planRuleset(now, { ruleset: "custom" })).toThrow(/Nothing to save/);
  });

  it("loosens when any switch moves toward Relaxed's value", () => {
    expect(loosened(OFFICIAL, AS_BEFORE)).toEqual(["sandbox", "askedGifts", "byHand", "adminLevel", "agentGives", "code", "testList"]);
    expect(loosened(RELAXED, OFFICIAL)).toEqual([]);
  });
});
