// The countdown bar of a phase's last hour (#396): its prompt, and the part of its hour already gone. A login after the
// phase's end, or before its last hour, shows nothing. The flows with the game are in story.test.ts.
import { describe, expect, it } from "vitest";
import { BAR_SECONDS, barElapsed, barPrompt } from "./phasebar.ts";

describe("the bar of a phase's last hour", () => {
  const ends = Date.parse("2027-01-02T10:00:00Z");
  it("counts the part of the hour already gone, and nothing outside the hour", () => {
    expect(barElapsed(ends, ends - BAR_SECONDS * 1000)).toBe(0);
    expect(barElapsed(ends, ends - 30 * 60_000)).toBe(1800);
    expect(barElapsed(ends, ends - 1500)).toBe(BAR_SECONDS - 2);
    expect(barElapsed(ends, ends - 1)).toBe(BAR_SECONDS - 1);
    // before the hour, at the end and after it: no bar (a login after the deadline sends nothing)
    expect(barElapsed(ends, ends - BAR_SECONDS * 1000 - 1000)).toBeUndefined();
    expect(barElapsed(ends, ends)).toBeUndefined();
    expect(barElapsed(ends, ends + 60_000)).toBeUndefined();
  });

  it("says what the seconds count, in one line the bridge takes", () => {
    expect(barPrompt({ title: "The Pass" }, { title: "Hold the pass" })).toBe("The Pass: Hold the pass ends in");
    const long = barPrompt({ title: "A".repeat(80) }, { title: "B".repeat(80) + "\n" + "C".repeat(80) });
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).toMatch(/… ends in$/);
    expect(long).not.toContain("\n");
  });
});
