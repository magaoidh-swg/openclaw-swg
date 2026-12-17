// The Names and Tells pages' rules (apps/web/src/lib/names.ts): who may use a name and what was
// decided about a tell, in plain words, and what the form says before the service is asked.
import { describe, expect, it } from "vitest";
import { checkName, NAME_ACCESS, NameProblem, routeTell, TELL_REFUSALS } from "../core/route.ts";
import { ACCESS, ACCESS_WORDS, accessText, accessWords, answeredHere, decisionText, intakeText, LIMIT_WORDS, nameProblem, REASON_WORDS, TURN_STATE_WORDS, turnStateWords, turnTokensText, unpricedLimitText } from "../../apps/web/src/lib/names.ts";
import { TELL_INTAKE } from "../../drivers/swg-source/tells.ts";
import { TURN_LIMITS_DEFAULT, TURN_LIMITS_RANGE, TURN_STATES } from "../core/turns.ts";

const MODES = [
  { name: "developer", title: "Developer", everyTool: true },
  { name: "support", title: "Support", everyTool: false },
];

describe("the Names page", () => {
  it("offers exactly the kinds of access the service knows, each in plain words", () => {
    expect([...ACCESS]).toEqual([...NAME_ACCESS]);
    for (const a of ACCESS) expect(ACCESS_WORDS[a].means.length).toBeGreaterThan(20);
    expect(accessWords("staff").label).toBe("The server's team");
    expect(accessWords("something else").label).toBe("Everyone");
  });

  it("says who may use a name in one phrase", () => {
    expect(accessText({ access: "everyone", characters: [] })).toBe("everyone");
    expect(accessText({ access: "staff", characters: ["kira"] })).toBe("the server's team");
    expect(accessText({ access: "list", characters: ["kira"] })).toBe("kira");
    expect(accessText({ access: "list", characters: ["kira", "tobin", "mira"] })).toBe("kira, tobin and mira");
    expect(accessText({ access: "list", characters: [] })).toBe("nobody (its list is empty)");
  });

  it("says what stops a form before the service is asked, and the service agrees", () => {
    const form = { name: "Support", mode: "support", access: "everyone", characters: "" };
    const rules = { modes: MODES.map((m) => m.name), ownerOnly: ["developer"] };
    expect(nameProblem(form, MODES)).toBeUndefined();
    expect(() => checkName(form, rules)).not.toThrow();
    for (const bad of [{ ...form, name: "" }, { ...form, name: "two words" }, { ...form, mode: "" }, { ...form, mode: "developer" }, { ...form, access: "list" }]) {
      expect(nameProblem(bad, MODES)).toBeTypeOf("string");
      expect(() => checkName(bad, rules)).toThrow(NameProblem);
    }
    expect(nameProblem({ ...form, mode: "developer" }, MODES)).toContain("holds every tool");
    expect(nameProblem({ ...form, mode: "developer", access: "staff" }, MODES)).toBeUndefined();
    expect(nameProblem({ ...form, access: "list", characters: "kira" }, MODES)).toBeUndefined();
  });

  it("says what the service does with the game's tells, for each setting", () => {
    for (const mode of TELL_INTAKE) expect(intakeText(mode).length).toBeGreaterThan(20);
    expect(intakeText("record")).toContain("says nothing to players");
    expect(intakeText("answer-refusals")).toContain("once in ten minutes");
  });
});

describe("the Tells page", () => {
  it("has words for every reason the service refuses a tell with", () => {
    expect(Object.keys(REASON_WORDS).sort()).toEqual([...TELL_REFUSALS].sort());
  });

  it("says what was decided in a few words", () => {
    const names = [{ name: "Support", mode: "support", access: "everyone" as const, characters: [], on: true, greeting: "", answers: false, limits: TURN_LIMITS_DEFAULT }];
    expect(decisionText(routeTell({ from: "kira", to: "support", text: "hi" }, names))).toBe("Would go to Support (support)");
    expect(decisionText(routeTell({ from: "kira", to: "Writer", text: "hi" }, names))).toBe("Refused: no such name");
    expect(decisionText({ decision: "refused", reason: "not_allowed", name: "Writer" })).toBe("Refused: the sender may not use this name");
    expect(decisionText({ decision: "refused", reason: "something new" })).toBe("Refused: something new");
  });
});

describe("the Turns page and a name answered here", () => {
  const MODES_INSIDE = [
    { name: "developer", title: "Developer", everyTool: true },
    { name: "support", title: "Support", everyTool: false, inside: true },
    { name: "author", title: "Author", everyTool: false },
  ];
  const form = { name: "Support", mode: "support", access: "everyone", characters: "" };

  it("has words for every state of a turn", () => {
    expect(Object.keys(TURN_STATE_WORDS).sort()).toEqual([...TURN_STATES].sort());
    expect(turnStateWords("done").label).toBe("Answered");
    expect(turnStateWords("something new")).toEqual({ label: "something new", means: "" });
  });

  it("asks for each limit the service holds, in the service's ranges", () => {
    expect(LIMIT_WORDS.map((l) => l.key).sort()).toEqual(Object.keys(TURN_LIMITS_DEFAULT).sort());
    for (const l of LIMIT_WORDS) expect([l.min, l.max]).toEqual([...TURN_LIMITS_RANGE[l.key]]);
  });

  it("answers a name here only in a mode the runner knows, as the service does", () => {
    expect(nameProblem({ ...form, answers: true }, MODES_INSIDE)).toBeUndefined();
    expect(nameProblem({ ...form, mode: "author", answers: true }, MODES_INSIDE)).toMatch(/cannot answer a name in the Author mode/);
    expect(() => checkName({ ...form, mode: "author", answers: true }, { modes: MODES_INSIDE.map((m) => m.name), ownerOnly: ["developer"], inside: ["support"] })).toThrow(NameProblem);
  });

  it("never binds the staff mode to a name everyone may use, and asks a lowest admin level as a number", () => {
    const modes = [...MODES_INSIDE, { name: "staff", title: "Staff", everyTool: false, inside: true, forStaff: true }];
    expect(nameProblem({ name: "GM", mode: "staff", access: "everyone", characters: "" }, modes)).toMatch(/so any player could ask it for credits/);
    expect(nameProblem({ name: "GM", mode: "staff", access: "staff", characters: "", level: "15" }, modes)).toBeUndefined();
    expect(nameProblem({ name: "GM", mode: "staff", access: "staff", characters: "", level: "fifteen" }, modes)).toMatch(/whole number/);
    expect(accessText({ access: "staff", characters: [], level: 15 })).toBe("the server's team, admin level 15 and above");
  });

  it("says a routed tell to a name answered here went there", () => {
    const answered = [{ name: "Support", mode: "support", access: "everyone" as const, characters: [], on: true, greeting: "", answers: true, limits: TURN_LIMITS_DEFAULT }];
    const routed = routeTell({ from: "kira", to: "support", text: "hi" }, answered);
    expect(answeredHere(routed)).toBe(true);
    expect(decisionText(routed)).toBe("To Support, answered here");
    expect(answeredHere({ decision: "routed", note: "would go to Support (support)" })).toBe(false);
  });
});

describe("a turn's tokens on the Turns page (issue #140)", () => {
  it("says what the limit counts, and what was read from the cache beside it", () => {
    expect(turnTokensText({ tokensIn: 10_000, tokensOut: 500, tokensCached: 225_000 })).toBe("10,500 tokens counted (10,000 in, 500 out; 225,000 more read from the cache, not counted)");
    expect(turnTokensText({ tokensIn: 2_000, tokensOut: 100 })).toBe("2,100 tokens counted (2,000 in, 100 out)");
    expect(turnTokensText({})).toBe("");
    // the Names page says it too
    expect(LIMIT_WORDS.find((l) => l.key === "tokens")?.means).toContain("not counted here");
  });
});

describe("a cents limit on a model with no price (#288)", () => {
  const unpriced = { provider: "openai", model: "gpt-made-up", priced: false };
  it("is said for a name with a cents limit, and only then", () => {
    expect(unpricedLimitText({ cost: 25, dayCost: 0 }, unpriced)).toMatch(/^Its cents limits cannot be applied: the model that answers players here, openai gpt-made-up, has no price/);
    expect(unpricedLimitText({ cost: 0, dayCost: 300 }, unpriced)).toContain("refused before it starts");
    expect(unpricedLimitText({ cost: 0, dayCost: 0 }, unpriced)).toBeUndefined();
    expect(unpricedLimitText({ cost: 25 }, { ...unpriced, priced: true })).toBeUndefined();
    // a Studio that does not say (older, or not answering) is not read as unpriced
    expect(unpricedLimitText({ cost: 25 }, { provider: "anthropic", model: "claude-haiku-5-5" })).toBeUndefined();
    expect(unpricedLimitText({ cost: 25 }, undefined)).toBeUndefined();
  });
});
