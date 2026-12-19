// The Names and Tells pages' rules (apps/web/src/lib/names.ts): who may use a name and what was
// decided about a tell, in plain words, and what the form says before the service is asked.
import { describe, expect, it } from "vitest";
import { checkName, NAME_ACCESS, NameProblem, routeTell, TELL_REFUSALS } from "../core/route.ts";
import { ACCESS, ACCESS_WORDS, accessText, accessWords, answeredHere, forwardedLine, forwardedOf, FORWARDING_UNKNOWN, offeredName, centsAsDollars, decisionText, intakeText, keptNote, LIMIT_WORDS, nameAnswersWords, nameFindText, nameLimitLines, nameOnWords, nameProblem, REASON_WORDS, TURN_STATE_WORDS, turnStateWords, turnTokensText, unpricedLimitText, waitingNamesText, waitingText } from "../../apps/web/src/lib/names.ts";
import { TELL_INTAKE } from "../../drivers/swg-source/tells.ts";
import { TURN_LIMITS_DEFAULT, TURN_LIMITS_RANGE, TURN_STATES } from "../core/turns.ts";

const MODES = [
  { name: "developer", title: "Developer", everyTool: true },
  { name: "support", title: "Support", everyTool: false, inside: true },
];

describe("the Agents page", () => {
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

  it("names a name's list filters and what its text filter looks in", () => {
    expect(nameOnWords(true)).toBe("switched on");
    expect(nameOnWords(false)).toBe("switched off");
    expect(nameAnswersWords(true)).toBe("answers");
    expect(nameAnswersWords(false)).toBe("waiting for a person");
    expect(nameFindText({ name: "Holocron", greeting: "Well met.", access: "everyone", characters: [] })).toContain("Holocron");
    expect(nameFindText({ name: "Holocron", greeting: "Well met.", access: "everyone", characters: [] })).toContain("Well met.");
    expect(nameFindText({ name: "Holocron", greeting: "", access: "staff", characters: [] })).toContain("The server's team");
  });

  it("says what stops a form before the service is asked, and the service agrees", () => {
    const form = { name: "Support", mode: "support", access: "everyone", characters: "" };
    const rules = { modes: MODES.map((m) => m.name), ownerOnly: ["developer"], inside: MODES.filter((m) => m.inside).map((m) => m.name) };
    expect(nameProblem(form, MODES)).toBeUndefined();
    expect(() => checkName(form, rules)).not.toThrow();
    for (const bad of [{ ...form, name: "" }, { ...form, name: "two words" }, { ...form, mode: "" }, { ...form, mode: "developer" }, { ...form, access: "list" }]) {
      expect(nameProblem(bad, MODES)).toBeTypeOf("string");
      expect(() => checkName(bad, rules)).toThrow(NameProblem);
    }
    expect(nameProblem({ ...form, mode: "developer" }, MODES)).toContain("holds every tool");
    // no name leads to the developer's mode, whoever may use it: this application cannot answer it
    expect(nameProblem({ ...form, mode: "developer", access: "staff" }, MODES)).toMatch(/cannot answer a name in the Developer mode/);
    expect(() => checkName({ ...form, mode: "developer", access: "staff" }, rules)).toThrow(NameProblem);
    expect(nameProblem({ ...form, access: "list", characters: "kira" }, MODES)).toBeUndefined();
  });

  it("says what the service does with the game's tells, for each setting", () => {
    for (const mode of TELL_INTAKE) expect(intakeText(mode).length).toBeGreaterThan(20);
    expect(intakeText("on")).toContain("answers each name with its agent");
    expect(intakeText("off")).toContain("does not read");
  });

  it("says that a name kept from before every name was answered here waits for a person, and that nothing answers by itself (#229)", () => {
    const n = (name: string, answers: boolean) => ({ name, answers });
    expect(waitingNamesText([n("Holocron", true)])).toBeUndefined();
    expect(waitingNamesText([n("Holocron", true), n("Support", false)])).toMatch(/^The name Support was answered outside this application before an update, and nothing answers it now\. A person must choose an agent for each on the Agents page/);
    expect(waitingNamesText([n("Support", false), n("Writer", false), n("GM", false)])).toMatch(/^The names Support, Writer and GM were .* nothing answers them now/);
    expect(waitingNamesText([n("Support", false)])).toContain("Nothing starts answering by itself");
    expect(waitingText({ name: "Support" })).toContain("until a person chooses its agent and saves it");
    expect(centsAsDollars(25)).toBe("$0.25");
    expect(centsAsDollars(300)).toBe("$3.00");
  });
});

describe("the Tells page", () => {
  it("has words for every reason the service refuses a tell with", () => {
    expect(Object.keys(REASON_WORDS).sort()).toEqual([...TELL_REFUSALS].sort());
  });

  it("says what was decided in a few words", () => {
    const names = [{ name: "Support", mode: "support", access: "everyone" as const, characters: [], on: true, greeting: "", answers: false, limits: TURN_LIMITS_DEFAULT }];
    expect(decisionText(routeTell({ from: "kira", to: "support", text: "hi" }, names))).toBe("Refused: the name waits for a person to choose its mode and save it");
    // a tell recorded before every name was answered here keeps its words
    expect(decisionText({ decision: "routed", reason: "", name: "Support", mode: "support", note: "would go to Support (support)" })).toBe("Would go to Support (support)");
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

  it("lists a name's limits as a few short lines, in place of one sentence (#468)", () => {
    const name = { on: true, limits: { ...TURN_LIMITS_DEFAULT, seconds: 120, calls: 12, tokens: 200_000, perDay: 30, dayTokens: 0, eventsPerDay: 0, cost: 0, dayCost: 0, keepTurns: 6, summariseAfter: 20, idleHours: 0, keepDays: 30 } };
    expect(nameLimitLines(name)).toEqual([
      { key: "answer", mark: "yes", text: "One answer: at most 120 seconds, 12 tool calls, 200,000 tokens." },
      { key: "player", mark: "yes", text: "One player: 30 answers in a day." },
      { key: "conversation", mark: "yes", text: "A conversation: its newest 6 turns word for word, the older ones summarised past 20 turns; forgotten after 30 days unused." },
    ]);
    // the cents, the name's day and the hours away are said only when they are set
    const held = { ...name, limits: { ...name.limits, cost: 25, dayTokens: 2_000_000, dayCost: 300, idleHours: 12 } };
    expect(nameLimitLines(held).map((l) => l.text)).toEqual([
      "One answer: at most 120 seconds, 12 tool calls, 200,000 tokens, $0.25.",
      "One player: 30 answers in a day.",
      "The name in a day: at most 2,000,000 tokens and $3.00.",
      "A conversation: its newest 6 turns word for word, the older ones summarised past 20 turns or after 12 hours away; forgotten after 30 days unused.",
    ]);
    // the game's events, for an agent that takes them: a cross while they start nothing, a tick with how many
    const kinds = [{ kind: "scene", label: "A line heard in a scene" }, { kind: "quest", label: "A finished quest" }];
    expect(nameLimitLines(name, { events: true, kinds }).find((l) => l.key === "events")).toEqual({ key: "events", mark: "no", text: "The game's events start no turn (0 in a day)." });
    const some = { ...name, limits: { ...name.limits, eventsPerDay: 40 } };
    expect(nameLimitLines(some, { events: true, kinds }).find((l) => l.key === "events")).toEqual({ key: "events", mark: "no", text: "The game's events start no turn: none is chosen." });
    expect(nameLimitLines({ ...some, events: ["quest"] }, { events: true, kinds }).find((l) => l.key === "events")).toEqual({ key: "events", mark: "yes", text: "The game's events (a finished quest): at most 40 turns in a day, while its agent is on." });
    // a server whose own rules choose the events names none; a name switched off for tells still takes them
    expect(nameLimitLines({ ...some, on: false }, { events: true }).find((l) => l.key === "events")?.text).toBe("The game's events: at most 40 turns in a day, while its agent is on; switched off for players' tells, events still reach it.");
    // an agent that takes no events has no such line
    expect(nameLimitLines(some).some((l) => l.key === "events")).toBe(false);
  });

  it("binds a name only to a mode the runner knows, as the service does", () => {
    expect(nameProblem(form, MODES_INSIDE)).toBeUndefined();
    expect(nameProblem({ ...form, mode: "author" }, MODES_INSIDE)).toMatch(/cannot answer a name in the Author mode/);
    expect(() => checkName({ ...form, mode: "author" }, { modes: MODES_INSIDE.map((m) => m.name), ownerOnly: ["developer"], inside: ["support"] })).toThrow(NameProblem);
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
    // the Agents page says it too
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

describe("a name kept for the Writer (#327)", () => {
  const modes = [
    { name: "support", inside: true },
    { name: "author", inside: false },
  ];
  it("says why it answers nothing and where the team writes now; nothing for a name answered in game", () => {
    expect(keptNote({ name: "Writer", mode: "author" }, modes)).toMatch(/^The Writer works in the web application only and is not reached from the game, so Writer was switched off and kept/);
    expect(keptNote({ name: "Writer", mode: "author" }, modes)).toContain("in the Writers' room");
    expect(keptNote({ name: "Support", mode: "support" }, modes)).toBeUndefined();
    // a mode the page does not know is not guessed at
    expect(keptNote({ name: "Old", mode: "wizard" }, modes)).toBeUndefined();
  });
});

describe("which names the game hands over (#510)", () => {
  it("is seen when a tell for it came, listed when chatNames alone says so, and unlisted otherwise", () => {
    const chat = ["Holocron", "Support"];
    expect([forwardedOf("support", chat), forwardedOf("GM", chat), forwardedOf("gm", chat, { gm: "2026-12-16T12:00:00.000Z" })]).toEqual(["listed", "unlisted", "seen"]);
    expect(forwardedLine(["Support", "gm"], chat, {})).toBe("Support: chatNames lists it, and no tell for it has come yet. gm: not in chatNames: the game may not hand over a tell for it. List it in the game's chat configuration and in chatNames.");
    // the service says plainly what it cannot know
    expect(FORWARDING_UNKNOWN).toMatch(/^This service cannot read the game's chat configuration/);
  });

  it("offers gm or support only when chatNames lists it, else a name the game hands over, and says why", () => {
    expect(offeredName("gm", ["GM", "Support"], [])).toEqual({ name: "gm" });
    // a new server whose game lists Holocron alone: Holocron is offered, and the page says how to have gm
    const holo = offeredName("gm", ["Holocron"], []);
    expect(holo.name).toBe("Holocron");
    expect(holo.note).toBe("gm is not among the names chatNames says the game hands over (Holocron), so Holocron is offered. To use gm, list it in the game's chat configuration (on SWG Source [ChatServer] agentChatName) and in this service's chatNames.");
    // every listed name is taken: gm is still offered, with the warning
    expect(offeredName("support", ["Holocron"], ["holocron"])).toMatchObject({ name: "support", note: expect.stringMatching(/^support is not among the names chatNames says the game hands over \(Holocron\): a tell to it may never arrive\./) });
  });
});
