// The ruleset (issue #322): what is read from the rows, what a change writes, and which changes loosen.
import { describe, expect, it } from "vitest";
import { ALWAYS_HELD, AS_BEFORE, changeLine, capsHeld, configuredNote, DEVELOPER, linesOf, loosened, OFFICIAL, planRuleset, PRESETS, RELAXED, RELAXED_BEFORE, RENAMED_KEY, RulesetProblem, RULESETS, RULESET_WORDS, rulesetConfig, rulesetFrom, SWITCH_GROUPS, SWITCHES, SWITCH_IDS, type SettingRow, type SwitchDef } from "./ruleset.ts";
import { webRuleset } from "./ruleset-now.ts";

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
    expect(rulesetFrom({}, { ruleset: "custom", rules: { forSelf: "team" } }).switches).toEqual({ ...OFFICIAL, forSelf: "team" });
    // a configuration written before #510 says sandbox: it is what a player may ask for themselves, and nothing more
    expect(rulesetFrom({}, { ruleset: "custom", rules: { sandbox: "everyone" } as never }).switches).toEqual({ ...OFFICIAL, forSelf: "everyone" });
    expect(rulesetFrom({ ruleset: row("official") }, { ruleset: "relaxed" })).toMatchObject({ ruleset: "official", from: "saved", by: "operator", configured: "relaxed" });
  });

  it("reads a running server's upgrade as Custom with every switch as it behaved", () => {
    expect(rulesetFrom(upgraded)).toMatchObject({ ruleset: "custom", switches: AS_BEFORE, from: "saved", by: "upgrade" });
  });

  it("reads a Custom switch with no row, or a value it does not know, as Official's", () => {
    expect(rulesetFrom({ ruleset: row("custom"), "ruleset.forSelf": row("everyone"), "ruleset.code": row("whatever") }).switches).toEqual({ ...OFFICIAL, forSelf: "everyone" });
    // a row from before #510 (store migration 47 writes it out) reads as forSelf; a forSelf row beside it wins
    expect(rulesetFrom({ ruleset: row("custom"), "ruleset.sandbox": row("team") }).switches).toEqual({ ...OFFICIAL, forSelf: "team" });
    expect(rulesetFrom({ ruleset: row("custom"), "ruleset.sandbox": row("everyone"), "ruleset.forSelf": row("nobody") }).switches.forSelf).toBe("nobody");
    // a ruleset it does not know is not a choice
    expect(rulesetFrom({ ruleset: row("lenient") }).ruleset).toBe("official");
  });

  it("takes from the configuration only what it knows", () => {
    expect(rulesetConfig(" Relaxed ", { forOthers: "team", code: "maybe", nothing: "x" })).toEqual({ ruleset: "relaxed", rules: { forOthers: "team" } });
    // the old name of the switch is read as forSelf
    expect(rulesetConfig("custom", { sandbox: "team" })).toEqual({ ruleset: "custom", rules: { forSelf: "team" } });
    expect(rulesetConfig("lenient", [])).toEqual({});
  });

  it("orders every switch's values strictest first: Official sets the first, Developer the last, Relaxed one between", () => {
    const at = (s: (typeof SWITCHES)[number], v: string) => s.values.findIndex((x) => x.value === v);
    // two switches of #510 every profile sets as a server behaved before them, so that no profile became looser or
    // narrower: what touches everyone (the Game master always could) and what touches another player (never)
    const asBefore = new Set(["forWorld", "forOthers"]);
    for (const s of SWITCHES) {
      if (!asBefore.has(s.id)) expect(OFFICIAL[s.id]).toBe(s.values[0].value);
      if (!asBefore.has(s.id)) expect(DEVELOPER[s.id]).toBe(s.values[s.values.length - 1].value);
      expect(at(s, RELAXED[s.id])).toBeGreaterThanOrEqual(0);
      expect(s.values.map((v) => v.value)).toContain(AS_BEFORE[s.id]);
      expect(s.what.length).toBeGreaterThan(20);
      // one line, and no quotation to read through
      expect(s.whenRefused.length).toBeGreaterThan(20);
      expect(s.whenRefused.length).toBeLessThan(120);
      expect(SWITCH_GROUPS.map((g) => g.id)).toContain(s.group);
    }
    expect(SWITCH_GROUPS.every((g) => SWITCHES.some((s) => s.group === g.id))).toBe(true);
    for (const p of [OFFICIAL, RELAXED, DEVELOPER, AS_BEFORE, RELAXED_BEFORE]) expect([p.forOthers, p.forWorld]).toEqual(["nobody", "everyone"]);
  });

  it("has four profiles (#426): Developer has every switch at its loosest, the caps off, and Relaxed stands between Official and Developer", () => {
    expect(RULESETS).toEqual(["official", "relaxed", "developer", "custom"]);
    expect(DEVELOPER).toEqual({ forSelf: "everyone", forOthers: "nobody", forWorld: "everyone", askedGifts: "yes", byHand: "free", adminLevel: "yes", agentGives: "anything", caps: "off", code: "on", rehearsals: "on", testList: "free" });
    expect(RELAXED).toEqual({ forSelf: "team", forOthers: "nobody", forWorld: "everyone", askedGifts: "yes", byHand: "free", adminLevel: "yes", agentGives: "anything", caps: "held", code: "test", rehearsals: "on", testList: "free" });
    // the reward caps and the budgets are held under every profile but Developer, and by a server as it behaved before rulesets
    expect([OFFICIAL, RELAXED, AS_BEFORE, RELAXED_BEFORE].map((x) => x.caps)).toEqual(["held", "held", "held", "held"]);
    expect([capsHeld({ switches: OFFICIAL }), capsHeld({ switches: DEVELOPER }), capsHeld(undefined)]).toEqual([true, false, true]);
    // what Relaxed set before #426 is Developer with the caps held: no profile of today
    expect(RELAXED_BEFORE).toEqual({ ...DEVELOPER, caps: "held" });
    // from Official to Relaxed to Developer nothing is made stricter, and each step loosens something
    expect(loosened(RELAXED, OFFICIAL)).toEqual([]);
    expect(loosened(DEVELOPER, RELAXED)).toEqual([]);
    expect(loosened(OFFICIAL, RELAXED)).toEqual(["forSelf", "askedGifts", "byHand", "adminLevel", "agentGives", "rehearsals", "testList"]);
    expect(loosened(RELAXED, DEVELOPER)).toEqual(["forSelf", "caps", "code"]);
    expect(RULESETS.map((r) => RULESET_WORDS[r].means)).toEqual(["A community server, run as the original official servers were", "A small private server, or testing", "Everything unlocked", "Choose each switch"]);
  });

  it("gives every value of every switch one phrase, what it allows or what it refuses, and a profile its list from them", () => {
    for (const s of SWITCHES as readonly SwitchDef[]) {
      for (const v of s.values) {
        const phrase = v.allows ?? v.refuses;
        expect(phrase.length).toBeGreaterThan(10);
        expect(phrase.length).toBeLessThan(70);
        expect(phrase.endsWith(".")).toBe(false);
        expect(v.allows === undefined).not.toBe(v.refuses === undefined);
      }
      // the strictest value refuses and the loosest allows
      expect(s.values[0]?.refuses).toBeDefined();
      expect(s.values.at(-1)?.allows).toBeDefined();
    }
    // Official allows only what touches everyone, Developer refuses only what touches another player (as before #510)
    expect(linesOf(OFFICIAL).filter((l) => l.allowed).map((l) => l.switch)).toEqual(["forWorld"]);
    expect(linesOf(DEVELOPER).filter((l) => !l.allowed).map((l) => l.switch)).toEqual(["forOthers"]);
    // a line for each switch, in the order of the page's headings, so that two profiles read line against line
    expect(linesOf(RELAXED)).toEqual([
      { switch: "forSelf", allowed: true, text: "Requests for oneself, from the team" },
      { switch: "forOthers", allowed: false, text: "Requests that touch another player" },
      { switch: "forWorld", allowed: true, text: "Requests that touch everyone, from every player" },
      { switch: "adminLevel", allowed: true, text: "Names that answer the team alone" },
      { switch: "askedGifts", allowed: true, text: "Gifts because a player asked" },
      { switch: "byHand", allowed: true, text: "A grant by hand without approval" },
      { switch: "agentGives", allowed: true, text: "Gifts that were not earned in game" },
      { switch: "caps", allowed: false, text: "Gifts above the reward caps or over a budget" },
      { switch: "code", allowed: false, text: "The Developer key, on more than test characters" },
      { switch: "rehearsals", allowed: true, text: "Rehearsing a draft in game" },
      { switch: "testList", allowed: true, text: "Adding a test character without the password" },
    ]);
    expect(linesOf(OFFICIAL).map((l) => l.switch)).toEqual(linesOf(DEVELOPER).map((l) => l.switch));
  });

  it("gives the Rules page each profile's list, what Developer still holds, and what each profile sets for a switch", () => {
    const view = webRuleset(rulesetFrom({ ruleset: row("relaxed") }));
    expect(view.rulesets.map((r) => [r.id, r.lines.length, r.holds])).toEqual([["official", 11, undefined], ["relaxed", 11, undefined], ["developer", 11, [...ALWAYS_HELD]], ["custom", 0, undefined]]);
    // protected characters and the record: no profile lifts them; the asker rule is the switch forOthers since #510
    expect(ALWAYS_HELD).toEqual(["A change to a protected character waits for a person", "Everything given is recorded"]);
    expect(view.groups.map((g) => g.title)).toEqual(["Who agents answer", "Gifts", "Development and testing"]);
    const forSelf = view.switches.find((s) => s.id === "forSelf");
    expect(forSelf).toMatchObject({ group: "answers", value: "team", sets: { official: "nobody", relaxed: "team", developer: "everyone" } });
    expect(forSelf?.values.map((v) => [v.value, v.allowed])).toEqual([["nobody", false], ["team", true], ["everyone", true]]);
    expect(view.switches.filter((s) => s.group === "answers").map((s) => s.id)).toEqual(["forSelf", "forOthers", "forWorld", "adminLevel"]);
    for (const s of view.switches) for (const p of ["official", "relaxed", "developer"] as const) expect(s.sets[p]).toBe(PRESETS[p][s.id]);
  });
});

describe("a server that chose Relaxed before #426", () => {
  // as store migration 43 leaves it: Custom, every switch written out as Relaxed set it, the caps held, and a row that says so
  const migrated = { ruleset: row("custom"), ...Object.fromEntries(SWITCH_IDS.map((id) => [`ruleset.${id}`, row(RELAXED_BEFORE[id])])), [RENAMED_KEY]: row("relaxed", "upgrade") };

  it("is Custom with every switch as it was and the caps held, and says what it had", () => {
    expect(rulesetFrom(migrated)).toMatchObject({ ruleset: "custom", switches: RELAXED_BEFORE, from: "saved", by: "operator", renamedFrom: "relaxed" });
    // a row a person could not have written by a choice says nothing, and neither does one beside another profile
    expect(rulesetFrom({ ...migrated, [RENAMED_KEY]: row("relaxed") }).renamedFrom).toBeUndefined();
    expect(rulesetFrom({ ruleset: row("official"), [RENAMED_KEY]: row("relaxed", "upgrade") }).renamedFrom).toBeUndefined();
  });

  it("loses the note when a profile is chosen, and keeps it while only a switch is changed", () => {
    const now = rulesetFrom(migrated);
    for (const change of [{ ruleset: "relaxed" }, { ruleset: "official" }, { ruleset: "developer" }, { ruleset: null }]) expect(planRuleset(now, change).writes).toContainEqual([RENAMED_KEY, undefined]);
    expect(planRuleset(now, { switches: { rehearsals: "off" } }).writes).toEqual([["ruleset.rehearsals", "off"]]);
    // today's Relaxed from there is stricter and asks nothing; Developer lifts the caps and asks for the password
    expect(planRuleset(now, { ruleset: "relaxed" })).toMatchObject({ after: RELAXED, loosens: [] });
    expect(planRuleset(now, { ruleset: "developer" })).toMatchObject({ after: DEVELOPER, loosens: ["caps"] });
  });

  it("reads relaxed in the configuration as today's Relaxed, never looser than it was, and says that the name changed", () => {
    const now = rulesetFrom({}, rulesetConfig("relaxed", undefined));
    expect(now).toMatchObject({ ruleset: "relaxed", switches: RELAXED, from: "configuration" });
    expect(loosened(RELAXED_BEFORE, now.switches)).toEqual([]);
    for (const v of ["relaxed", " Relaxed "]) expect(configuredNote(v)).toMatch(/Up to version 0\.49 that name unlocked everything.*The profile with everything unlocked is developer\./);
    for (const v of ["official", "developer", "custom", "lenient", undefined, 3]) expect(configuredNote(v)).toBeUndefined();
    // the page is told while the configuration is the source, and not once a person has saved a choice
    expect(webRuleset(now).configNote).toBe(configuredNote("relaxed"));
    expect(webRuleset(rulesetFrom({ ruleset: row("relaxed") }, { ruleset: "relaxed" })).configNote).toBeUndefined();
    expect(webRuleset(rulesetFrom({}, { ruleset: "developer" }))).toMatchObject({ ruleset: "developer", from: "configuration" });
    expect(webRuleset(rulesetFrom({}, { ruleset: "developer" })).configNote).toBeUndefined();
  });

  it("leaves a server with nothing saved and nothing configured as it was: Official, the caps held", () => {
    expect(rulesetFrom({})).toMatchObject({ ruleset: "official", switches: { caps: "held" } });
    // and a server the first upgrade wrote out as Custom has no row for the caps: held
    expect(rulesetFrom(upgraded).switches.caps).toBe("held");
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

  it("to Developer loosens every switch Custom-as-before held tighter; to Relaxed only what Relaxed sets looser", () => {
    expect(planRuleset(now, { ruleset: "developer" }).loosens).toEqual(["forSelf", "caps", "rehearsals"]);
    expect(planRuleset(rulesetFrom({}), { ruleset: "developer" }).loosens).toEqual(SWITCH_IDS.filter((id) => id !== "forOthers" && id !== "forWorld"));
    // Relaxed against a server as it behaved before rulesets: a rehearsal is new, the Developer key is held tighter
    expect(planRuleset(now, { ruleset: "relaxed" })).toMatchObject({ loosens: ["rehearsals"], after: RELAXED });
    // from Developer every other profile is stricter or the same, and asks nothing
    for (const to of ["official", "relaxed"]) expect(planRuleset(rulesetFrom({ ruleset: row("developer") }), { ruleset: to }).loosens).toEqual([]);
  });

  it("of one switch under Custom writes that switch alone, and says whether it loosens", () => {
    const tighter = planRuleset(now, { switches: { forSelf: "nobody" } });
    expect(tighter.writes).toEqual([["ruleset.forSelf", "nobody"]]);
    expect(tighter.loosens).toEqual([]);
    expect(planRuleset(now, { switches: { forSelf: "everyone" } }).loosens).toEqual(["forSelf"]);
    expect(planRuleset(now, { switches: { forOthers: "team" } }).loosens).toEqual(["forOthers"]);
    expect(changeLine(now, tighter)).toBe("the ruleset stays Custom; What a player may ask for themselves: Nobody");
  });

  it("to Custom from Official starts every switch from Official, and writes each", () => {
    const official = rulesetFrom({ ruleset: row("official") });
    const plan = planRuleset(official, { ruleset: "custom", switches: { code: "on" } });
    expect(plan.after).toEqual({ ...OFFICIAL, code: "on" });
    expect(plan.writes).toContainEqual(["ruleset", "custom"]);
    expect(plan.writes.filter(([k]) => SWITCH_IDS.some((id) => k === `ruleset.${id}`))).toHaveLength(SWITCH_IDS.length);
    expect(plan.loosens).toEqual(["code"]);
  });

  it("back to the configuration takes every row away", () => {
    const plan = planRuleset(now, { ruleset: null }, { ruleset: "developer" });
    expect(plan.cleared).toBe(true);
    expect(plan.writes.every(([, v]) => v === undefined)).toBe(true);
    expect(plan.after).toEqual(DEVELOPER);
    expect(planRuleset(now, { ruleset: null }).after).toEqual(OFFICIAL);
  });

  it("is refused with a sentence when it is not one", () => {
    expect(() => planRuleset(now, { ruleset: "lenient" })).toThrow(RulesetProblem);
    expect(() => planRuleset(rulesetFrom({ ruleset: row("official") }), { switches: { forSelf: "team" } })).toThrow(/under Custom only/);
    expect(() => planRuleset(now, { switches: { forSelf: "friends" } })).toThrow(/What a player may ask for themselves is one of nobody, team, everyone/);
    // the old name is no switch to save: a saved name never gets another meaning in place
    expect(() => planRuleset(now, { switches: { sandbox: "team" } })).toThrow(/no switch sandbox/);
    expect(() => planRuleset(now, { switches: { cheat: "on" } })).toThrow(/no switch cheat/);
    expect(() => planRuleset(now, { ruleset: "custom" })).toThrow(/Nothing to save/);
  });

  it("loosens when any switch moves toward Developer's value", () => {
    expect(loosened(OFFICIAL, AS_BEFORE)).toEqual(["forSelf", "askedGifts", "byHand", "adminLevel", "agentGives", "code", "testList"]);
    expect(loosened(DEVELOPER, OFFICIAL)).toEqual([]);
  });
});
