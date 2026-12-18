// The rules of a turn of this application's runner (turns.ts). Pure, no game and no store.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lessonsBlock } from "./lessons.ts";
import {
  clockOf,
  dayStart,
  PROMPT_HEADING,
  SERVICE_HEADING,
  TURN_HEADING,
  TURN_GIVEN_MAX,
  givenCut,
  keptGiven,
  turnParts,
  turnSystem,
  endNotice,
  isEnd,
  laneOf,
  limitsOf,
  limitsProblem,
  newTurnToken,
  notQueued,
  TURN_ENDS,
  TURN_LIMITS_DEFAULT,
  TURN_TOKEN_PREFIX,
  turnHeader,
  turnTokenHash,
  eventHeader,
  HONEST_LINE,
  UNKEPT_FILTER,
  UNKEPT_WHY,
} from "./turns.ts";


describe("a turn's rules", () => {
  it("has a lane for each player and name, whatever the case", () => {
    expect(laneOf("Support", " Kira ")).toBe("support:kira");
    expect(laneOf("SUPPORT", "kira")).toBe(laneOf("support", "KIRA"));
  });

  it("ends in one of its end states, and an end is not queued or running", () => {
    expect(TURN_ENDS).not.toContain("queued");
    expect(TURN_ENDS).not.toContain("running");
    expect(isEnd("done")).toBe(true);
    expect(isEnd("running")).toBe(false);
    expect(isEnd("anything")).toBe(false);
  });

  it("makes a token that says it is a turn's, and keeps only its hash", () => {
    const a = newTurnToken();
    expect(a.startsWith(TURN_TOKEN_PREFIX)).toBe(true);
    expect(a).not.toBe(newTurnToken());
    expect(turnTokenHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(turnTokenHash(a)).not.toContain(a);
  });

  it("takes the limits a person set where they are whole numbers in range, and the default for the rest", () => {
    expect(limitsOf(undefined)).toEqual(TURN_LIMITS_DEFAULT);
    expect(limitsOf({ calls: 10, seconds: 5, tokens: 1.5, perDay: 7 })).toEqual({ ...TURN_LIMITS_DEFAULT, calls: 10, perDay: 7 });
    expect(limitsProblem(undefined)).toBeUndefined();
    expect(limitsProblem({ calls: 10, dayTokens: 0 })).toBeUndefined();
    expect(limitsProblem({ seconds: 5 })).toBe("Seconds for one turn: a whole number from 30 to 900.");
    expect(limitsProblem({ calls: "ten" })).toBe("Tool calls in one turn: a whole number from 1 to 100.");
    expect(limitsProblem([1])).toMatch(/^The limits are numbers/);
    // a conversation's window (#217): the kept turns are fewer than the turns that start a summary
    expect(TURN_LIMITS_DEFAULT).toMatchObject({ keepTurns: 6, summariseAfter: 12, idleHours: 2, keepDays: 30 });
    expect(limitsProblem({ keepTurns: 12 })).toBe("Turns kept word for word (12) must be fewer than the turns that start a summary (12).");
    expect(limitsProblem({ keepTurns: 4, summariseAfter: 5, idleHours: 0, keepDays: 1 })).toBeUndefined();
    expect(limitsProblem({ keepDays: 31 })).toBe("Days a conversation nobody uses is kept: a whole number from 1 to 30.");
    expect(limitsOf({ keepTurns: 20, summariseAfter: 10 })).toMatchObject({ keepTurns: 6, summariseAfter: 12 });
  });

  it("tells the player plainly how a turn ended without an answer, and nothing for one that answered", () => {
    expect(endNotice("done", "Support")).toBeUndefined();
    expect(endNotice("undelivered", "Support")).toBeUndefined();
    expect(endNotice("failed", "Support")).toBe("Support cannot answer right now. A person can see what went wrong. Try again later, or ask a person.");
    for (const s of ["timed_out", "over_limit", "stopped", "interrupted"] as const) expect(endNotice(s, "Support")).toMatch(/\.$/);
    // never a provider's words, a key or a tool name
    for (const s of TURN_ENDS) expect(endNotice(s, "Support") ?? "").not.toMatch(/key|API|tool|token|model/i);
    expect(notQueued("per_day", "Support")).toBe("You have asked Support a lot today. Come back tomorrow, or ask a person.");
    expect(notQueued("agent_off", "Support")).toBe("Support is not available right now.");
  });

  it("counts a day from midnight UTC", () => {
    expect(dayStart(Date.parse("2026-12-16T23:59:59Z"))).toBe("2026-12-16T00:00:00.000Z");
  });

  it("starts the model's instructions with who asked, as which name, and the turn's limits", () => {
    const header = turnHeader({ name: "Support", player: "kira", limits: { ...TURN_LIMITS_DEFAULT, calls: 9 } });
    expect(header).toContain("This turn was started by kira: you act for kira and nobody else");
    expect(header).toContain("sent to kira as tells from Support");
    expect(header).toContain("may make 9 tool calls and run 180 seconds");
    expect(header).not.toContain("Where kira");
    // what it says about its own words: advice, the runner checks the answer against the calls (#383)
    expect(header).toContain(HONEST_LINE);
  });

  it("tells a turn the game started the same about its words when its answer is sent, and not when it is a note (#383)", () => {
    const sent = eventHeader({ name: "GM", player: "kira", kind: "decided", quiet: false, limits: TURN_LIMITS_DEFAULT });
    expect(sent).toContain(HONEST_LINE);
    const note = eventHeader({ name: "GM", player: "kira", kind: "scene", quiet: true, limits: TURN_LIMITS_DEFAULT });
    expect(note).not.toContain(HONEST_LINE);
  });

  it("is the marker the Studio's runner writes and the Turns page reads (#383)", () => {
    const runner = readFileSync(new URL("../../apps/studio/src/studio/runner.py", import.meta.url), "utf8");
    expect(runner).toContain(`UNKEPT = "${UNKEPT_WHY}"`);
    const page = readFileSync(new URL("../../apps/web/src/lib/names.ts", import.meta.url), "utf8");
    expect(page).toContain(`filter: "${UNKEPT_FILTER}",
  why: "${UNKEPT_WHY}",`);
  });

  it("gives the turn where the asker is, so a question about places is answered from it (#218)", () => {
    const where = ["planet: tatooine", "position: 3470 -4850, day"].join("\n");
    const at = turnHeader({ name: "Support", player: "kira", limits: TURN_LIMITS_DEFAULT, where });
    expect(at).toContain(`Where kira is now, read from the game as this turn started:\n${where}`);
    expect(at).toContain("give that distance and direction as they are. Never work one out yourself, and never guess one.");
    const unknown = turnHeader({ name: "Support", player: "kira", limits: TURN_LIMITS_DEFAULT, where: null });
    expect(unknown).toContain("could not be read as this turn started: read it (situation)");
  });

  it("gives the turn the driver's line about the asker, after where they are (#357)", () => {
    const aside = 'kira has a rehearsal of the draft story "What Pell Owes" running for them now.';
    const header = turnHeader({ name: "GM", player: "kira", limits: TURN_LIMITS_DEFAULT, where: "planet: tatooine", aside });
    expect(header.indexOf(aside)).toBeGreaterThan(header.indexOf("planet: tatooine"));
    expect(turnHeader({ name: "GM", player: "kira", limits: TURN_LIMITS_DEFAULT })).not.toContain("rehearsal");
  });
});

describe("a turn's system prompt in two parts (#286)", () => {
  const limits = limitsOf({});
  const of = (player: string, where: string) =>
    turnParts({
      header: turnHeader({ name: "Holocron", player, limits, where }),
      instructions: "You are connected in the game master role.",
      prompt: "You are the game master on <server name>.",
      lessons: [{ text: "Keep scenes short." }],
      notes: `NOTES ABOUT THIS PLAYER\nAbout ${player}:\n1. Likes smugglers.`,
    });

  it("gives every player of a name the same fixed part, and puts who asked, where and the notes after it", () => {
    const kira = of("kira", "planet: tatooine");
    const tobin = of("tobin", "planet: naboo");
    expect(kira.fixed).toBe(tobin.fixed);
    expect(kira.fixed).toBe(`${SERVICE_HEADING}\nYou are connected in the game master role.\n\n${PROMPT_HEADING}\nYou are the game master on <server name>.${lessonsBlock([{ text: "Keep scenes short." }])}`);
    for (const word of ["kira", "tatooine", "Likes smugglers", "NOTES"]) expect(kira.fixed).not.toContain(word);
    expect(kira.turn.startsWith(`${TURN_HEADING}\nYou answer tells in game as Holocron. This turn was started by kira`)).toBe(true);
    expect(kira.turn).toContain("planet: tatooine");
    expect(kira.turn.endsWith("1. Likes smugglers.")).toBe(true);
    expect(turnSystem({ header: "H", prompt: "P", lessons: [] })).toBe(`${SERVICE_HEADING}\n\n${PROMPT_HEADING}\nP\n\n${TURN_HEADING}\nH`);
  });

  it("keeps a turn's own part as it was, and cuts a long one with a line that says how much was left out (#436)", () => {
    const kira = of("kira", "planet: tatooine").turn;
    expect(keptGiven(kira)).toBe(kira);
    const long = `${TURN_HEADING}\n${"x".repeat(TURN_GIVEN_MAX + 500)}`;
    const kept = keptGiven(long);
    expect(kept.startsWith(long.slice(0, TURN_GIVEN_MAX))).toBe(true);
    expect(kept.endsWith(givenCut(long.length - TURN_GIVEN_MAX))).toBe(true);
    expect(kept).toContain("cut: ");
    expect(kept.length).toBeLessThan(TURN_GIVEN_MAX + 100);
  });

  it("gives the time to the minute only to a mode with a tool that takes a time of day", () => {
    expect(clockOf(["inspect", "ticket", "events"])).toBe("minute");
    expect(clockOf(["news"])).toBe("minute");
    expect(clockOf(["inspect", "story", "scene"])).toBe("date");
    expect(clockOf([])).toBe("date");
  });
});
