// The Memory page's rules (apps/web/src/lib/lessons.ts), held to the service's numbers.
import { describe, expect, it } from "vitest";
import { LESSON_LIMITS, SCOPES, scopeLine } from "../../apps/web/src/lib/lessons.ts";
import { LESSON_SCOPES, LESSON_TEXT_MAX, LESSONS_MAX_ALL, LESSONS_MAX_SCOPE } from "../core/lessons.ts";

describe("the Memory page", () => {
  it("shows the scopes and the limits the service holds", () => {
    expect(SCOPES.map(([s]) => s)).toEqual([...LESSON_SCOPES]);
    expect(LESSON_LIMITS).toEqual({ text: LESSON_TEXT_MAX, all: LESSONS_MAX_ALL, scope: LESSONS_MAX_SCOPE });
  });

  it("says how full a scope is, and who gets it", () => {
    expect(scopeLine("all", 3)).toBe("3 of 10 active: the next run of every job of the Studio gets them, oldest first.");
    expect(scopeLine("job:story", 1)).toBe("1 of 20 active: the next run of the story job gets it, after those for every job, oldest first.");
  });
});
