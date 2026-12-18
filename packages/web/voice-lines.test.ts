// A character's line the game would not say (#446), as the Game log and the World page word it.
import { describe, expect, it } from "vitest";
import { unsaidNote, wouldHaveSaid } from "../../apps/web/src/lib/voice-lines.ts";

describe("a line the game would not say", () => {
  it("is shown in the Game log with what it was", () => {
    expect(wouldHaveSaid("Twelve a unit, last I looked. (test model, 1.5 s)")).toBe('would have said: "Twelve a unit, last I looked. (test model, 1.5 s)"');
    expect(wouldHaveSaid(undefined)).toBeUndefined();
    expect(wouldHaveSaid("  ")).toBeUndefined();
    expect(wouldHaveSaid(7)).toBeUndefined();
  });

  it("is marked in the conversation with why, and that it is not said later", () => {
    expect(unsaidNote("Kira is not online")).toBe("Not said: Kira is not online. Kept here, and not said later.");
    expect(unsaidNote("the game refused it: no such object 9002.")).toBe("Not said: the game refused it: no such object 9002. Kept here, and not said later.");
  });
});
