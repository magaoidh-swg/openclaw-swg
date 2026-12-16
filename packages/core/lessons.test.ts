// Lessons (issue #144): one line, a scope, no character the server knows, and room in the scope.
import { describe, expect, it } from "vitest";
import { checkLesson, LESSON_TEXT_MAX, LessonProblem, namesIn, roomFor, scopeWords } from "./lessons.ts";

describe("a lesson", () => {
  it("is one behaviour in one line, for every job or one", () => {
    expect(checkLesson("  Players here are new:   say where the shuttleport is. ", "all", [])).toEqual({ text: "Players here are new: say where the shuttleport is.", scope: "all" });
    expect(checkLesson("Keep scenes short.", "job:story", []).scope).toBe("job:story");
    const refused = (text: unknown, scope: unknown, names: string[] = []) => {
      try {
        checkLesson(text, scope, names);
        return "";
      } catch (e) {
        return e instanceof LessonProblem ? e.message : String(e);
      }
    };
    expect(refused("x", "job:voice")).toMatch(/^scope: who it is for/);
    expect(refused(" ", "all")).toBe("text: the lesson, in one line");
    expect(refused("one\ntwo", "all")).toMatch(/one line/);
    expect(refused("x".repeat(LESSON_TEXT_MAX + 1), "all")).toMatch(/at most 200 characters \(this one has 201\)/);
  });

  it("names no character this server knows: who a name serves is not a model's to be told", () => {
    expect(namesIn("Never give Kira credits.", ["kira", "tobin", "al"])).toEqual(["kira"]);
    expect(namesIn("Speak like an Ithorian; al is a word.", ["al", "kiran"])).toEqual([]);
    expect(() => checkLesson("Never give kira more than she lost.", "all", ["Kira"])).toThrow(/it names kira, a character this server knows/);
  });

  it("fits in its scope: 10 for every job, 20 for one", () => {
    const active = (scope: string, n: number) => Array.from({ length: n }, () => ({ scope }));
    expect(roomFor("all", active("all", 9))).toBeUndefined();
    expect(roomFor("all", active("all", 10))).toBe("every job of the Studio has 10 active lessons, the most it may have: retire one to make room");
    expect(roomFor("job:story", [...active("job:story", 19), ...active("all", 10)])).toBeUndefined();
    expect(roomFor("job:story", active("job:story", 20))).toMatch(/^the story job has 20 active lessons/);
    expect(scopeWords("job:arc")).toBe("the arc job");
  });
});
