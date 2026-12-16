// How the web application shows a call's arguments to the person who approves it
// (apps/web/src/lib/readable.ts): lines to read, never JSON.
import { describe, expect, it } from "vitest";
import { argLines, argSummary } from "../../apps/web/src/lib/readable.ts";

describe("a call's arguments, readable", () => {
  it("shows each argument on a line, in plain words", () => {
    expect(argLines('{"player":"kira","kind":"credits","count":5000000,"with_previous":true,"wander":false}')).toEqual([
      { label: "player", value: "kira", depth: 0 },
      { label: "kind", value: "credits", depth: 0 },
      { label: "count", value: "5000000", depth: 0 },
      { label: "with previous", value: "yes", depth: 0 },
      { label: "wander", value: "no", depth: 0 },
    ]);
  });

  it("opens groups and lists into lines of their own, one level deeper", () => {
    const quest = { title: "Rich", tasks: [{ relic: "relic_goto_anywhere", place: "The well" }, { relic: "relic_comm" }], rewards: [{ kind: "credits", count: 5_000_000 }], then: { title: "Next", tags: ["a", "b"], data: {} } };
    expect(argLines(quest).map((l) => `${"  ".repeat(l.depth)}${l.label}${l.value === undefined ? ":" : ` = ${l.value}`}`)).toEqual([
      "title = Rich",
      "tasks 1:",
      "  relic = relic_goto_anywhere",
      "  place = The well",
      "tasks 2:",
      "  relic = relic_comm",
      "rewards 1:",
      "  kind = credits",
      "  count = 5000000",
      "then:",
      "  title = Next",
      "  tags = a, b",
      "  data = (nothing)",
    ]);
  });

  it("shows what is not an object as it is, and nothing as nothing", () => {
    expect(argLines("{}")).toEqual([{ label: "arguments", value: "(none)", depth: 0 }]);
    expect(argLines("not json")).toEqual([{ label: "arguments", value: "not json", depth: 0 }]);
    expect(argLines("[1,2]")).toEqual([{ label: "arguments", value: "[1,2]", depth: 0 }]);
    expect(argLines({ list: [], gone: null })).toEqual([
      { label: "list", value: "(none)", depth: 0 },
      { label: "gone", value: "(nothing)", depth: 0 },
    ]);
  });

  it("sums a call up in one line for a table", () => {
    expect(argSummary('{"player":"kira","kind":"credits","count":5000000}')).toBe("player kira · kind credits · count 5000000");
    expect(argSummary({ title: "Rich", tasks: [{ a: 1 }] })).toBe("title Rich · tasks 1 …");
    expect(argSummary({ text: "x".repeat(300) }, 20)).toHaveLength(20);
  });
});
