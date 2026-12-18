// Autonomy (autonomy.ts): what a mode at `autonomous` may pass alone, its counts from rows, and its pause.
import { describe, expect, it } from "vitest";
import { decide, matches, pausedKey, pauseOf, pauseValue, usedOf, type Autonomy } from "./autonomy.ts";

const LIST: Autonomy = {
  may: [{ tool: "world", action: "place", words: "place by hand" }],
  counts: [{ tool: "world", action: "place", perDay: 3, words: "world changes placed by hand" }],
};
const place = { action: "place", kind: "npc", planet: "tatooine" };
const row = (state: "done" | "failed", args: Record<string, unknown> = place, tool = "world") => ({ tool, args: JSON.stringify(args), state });

describe("a mode's autonomy", () => {
  it("names a call by its tool and, when it says one, its action", () => {
    expect(matches({ tool: "world", action: "place" }, "world", place)).toBe(true);
    expect(matches({ tool: "world", action: "place" }, "world", { action: "remove" })).toBe(false);
    expect(matches({ tool: "world", action: "place" }, "world", {})).toBe(false);
    expect(matches({ tool: "world" }, "world", { action: "remove" })).toBe(true);
    expect(matches({ tool: "world", action: "place" }, "world", '{"action":"place"}')).toBe(true);
    expect(matches({ tool: "world", action: "place" }, "world", "not json")).toBe(false);
    expect(matches({ tool: "world", action: "place" }, "news", place)).toBe(false);
  });

  it("counts the calls that ran and changed the game, not the ones that failed or are of another kind", () => {
    const c = LIST.counts[0] as Autonomy["counts"][number];
    expect(usedOf(c, [row("done"), row("failed"), row("done", { action: "remove" }), row("done", place, "news")])).toBe(1);
  });

  it("lets a call on the list pass while the count has room and the mode is not paused", () => {
    const base = { mode: "gamemaster", autonomy: LIST, tool: "world", args: place };
    expect(decide({ ...base, rows: [] })).toEqual({ ok: true });
    expect(decide({ ...base, rows: [row("done"), row("done"), row("failed")] })).toEqual({ ok: true });
    expect(decide({ ...base, rows: [row("done"), row("done"), row("done")] })).toEqual({ ok: false, why: "the gamemaster mode has used 3 of its 3 world changes placed by hand for today; more wait for a person until the next UTC day" });
    expect(decide({ ...base, rows: [], pause: { by: "operator", at: "2026-12-16T12:00:00.000Z", why: "a bad night" } })).toEqual({
      ok: false,
      why: "the gamemaster mode's autonomy is paused (by operator, 2026-12-16T12:00:00.000Z: a bad night); a person resumes it on the Agents page",
    });
    expect(decide({ ...base, rows: [], args: { action: "remove" } })).toEqual({ ok: false, why: "this is not on the list of what the gamemaster mode may do alone" });
    expect(decide({ mode: "support", rows: [], tool: "world", args: place })).toEqual({ ok: false, why: "the support mode has no list of what it may do alone" });
  });

  it("reads a pause from the settings: who, when and why", () => {
    const saved = { [pausedKey("gamemaster")]: { value: pauseValue("  Stop everything: a test  "), by: "operator", updated: "2026-12-16T12:00:00.000Z" } };
    expect(pauseOf(saved, "gamemaster")).toEqual({ by: "operator", at: "2026-12-16T12:00:00.000Z", why: "Stop everything: a test" });
    expect(pauseOf(saved, "support")).toBeUndefined();
    expect(pauseOf({ [pausedKey("gamemaster")]: { value: "plain words", by: "x", updated: "t" } }, "gamemaster")?.why).toBe("plain words");
    expect(JSON.parse(pauseValue("x".repeat(400))).why).toHaveLength(300);
  });
});
