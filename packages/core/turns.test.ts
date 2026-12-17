// The rules of a turn of this application's runner (turns.ts). Pure, no game and no store.
import { describe, expect, it } from "vitest";
import {
  dayStart,
  endNotice,
  isEnd,
  laneOf,
  limitsOf,
  limitsProblem,
  newTurnToken,
  notQueued,
  sessionMessages,
  SESSION_MS,
  SESSION_TURNS,
  TURN_ENDS,
  TURN_LIMITS_DEFAULT,
  TURN_TOKEN_PREFIX,
  turnHeader,
  turnTokenHash,
} from "./turns.ts";

const NOW = Date.parse("2026-12-16T18:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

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

  it("gives the model the lane's last turns within two hours, the player's words and the name's reply", () => {
    const turns = [
      { text: "too old", reply: "x", state: "done", ended: ago(SESSION_MS + 1000) },
      { text: "my quest is stuck", reply: "I have asked a person.", state: "done", ended: ago(600_000) },
      { text: "hello?", state: "timed_out", ended: ago(300_000) },
      { text: "nobody came", state: "expired", ended: ago(200_000) },
      { text: "still running", state: "running" },
    ];
    expect(sessionMessages(turns, NOW)).toEqual([
      { role: "user", text: "my quest is stuck" },
      { role: "assistant", text: "I have asked a person." },
      { role: "user", text: "hello?" },
      { role: "assistant", text: "(no answer: the turn ended as timed out)" },
    ]);
    const many = Array.from({ length: SESSION_TURNS + 5 }, (_, i) => ({ text: `t${i}`, reply: `r${i}`, state: "done", ended: ago(1000) }));
    expect(sessionMessages(many, NOW)).toHaveLength(SESSION_TURNS * 2);
    expect(sessionMessages(many, NOW)[0]).toEqual({ role: "user", text: "t5" });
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
  });

  it("gives the turn where the asker is, so a question about places is answered from it (#218)", () => {
    const where = ["planet: tatooine", "position: 3470 -4850, day"].join("\n");
    const at = turnHeader({ name: "Support", player: "kira", limits: TURN_LIMITS_DEFAULT, where });
    expect(at).toContain(`Where kira is now, read from the game as this turn started:\n${where}`);
    expect(at).toContain("Never guess one.");
    const unknown = turnHeader({ name: "Support", player: "kira", limits: TURN_LIMITS_DEFAULT, where: null });
    expect(unknown).toContain("could not be read as this turn started: read it (situation)");
  });
});
