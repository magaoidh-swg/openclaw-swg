// The Agents page's rules (apps/web/src/lib/lessons.ts), held to the service's numbers.
import { describe, expect, it } from "vitest";
import { isNames, LESSON_LIMITS, LESSONS_READ, lessonFindText, lessonStateWords, nameScope, SCOPES, scopeLine, scopeWords, toolOf } from "../../apps/web/src/lib/lessons.ts";
import { isScope, LESSON_SCOPES, LESSON_TEXT_MAX, LESSONS_MAX_ALL, LESSONS_MAX_SCOPE, nameScope as serviceScope } from "../core/lessons.ts";

describe("the Agents page", () => {
  it("shows the scopes and the limits the service holds", () => {
    expect(SCOPES.map(([s]) => s)).toEqual([...LESSON_SCOPES]);
    expect(LESSON_LIMITS).toEqual({ text: LESSON_TEXT_MAX, all: LESSONS_MAX_ALL, scope: LESSONS_MAX_SCOPE });
  });

  it("says how full a scope is, and who gets it", () => {
    expect(scopeLine("all", 3)).toBe("3 of 10 active: the next run of every job of the Studio gets them, oldest first.");
    expect(scopeLine("job:story", 1)).toBe("1 of 20 active: the next run of the story job gets it, after those for every job, oldest first.");
    expect(scopeWords("names")).toBe("every name in game");
    expect(scopeWords("name:support")).toBe("the name support");
    expect(scopeWords("name:support:ticket")).toBe("support's use of ticket");
    expect(scopeWords("job:story")).toBe("Writing a story");
    expect(scopeLine("names", 2)).toBe("2 of 10 active: the next turn of every name in game gets them, oldest first.");
    expect(scopeLine("name:support", 1)).toMatch(/^1 of 20 active, with those for one of its tools: the next turn of support gets it, after those for every name/);
    // a page names the scope as a person reads it (#330): the name as it is spelled, a job by its label
    expect(scopeLine("name:holocron", 0, "Holocron")).toContain("the next turn of Holocron gets them");
    expect(scopeLine("job:story", 2, "Writing a story")).toBe('2 of 20 active: the next run of "Writing a story" gets them, after those for every job, oldest first.');
  });

  it("a name's scopes are its own and its tools', and the service reads them so", () => {
    expect(nameScope("Support")).toBe("name:support");
    expect(nameScope("Support", "ticket")).toBe("name:support:ticket");
    expect(toolOf("name:support:ticket", "Support")).toBe("ticket");
    expect(toolOf("name:support", "Support")).toBeUndefined();
    expect(isNames("name:support:ticket", "support")).toBe(true);
    expect(isNames("name:supporter", "support")).toBe(false);
    expect(serviceScope(nameScope("Support", "ticket"))).toEqual({ name: "support", tool: "ticket" });
    expect(isScope(nameScope("GM"))).toBe(true);
  });

  it("names a lesson's list filters and what its text filter looks in", () => {
    expect(LESSONS_READ).toBe(1000);
    expect(lessonStateWords("active")).toBe("active");
    expect(lessonStateWords("retired")).toBe("retired");
    expect(lessonFindText({ n: 3, text: "Say where the shuttleport is.", by: "operator", scope: "names" })).toContain("shuttleport");
  });
});
