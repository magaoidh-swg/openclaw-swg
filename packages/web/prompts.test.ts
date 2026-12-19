// The Agents page's rules (apps/web/src/lib/prompts.ts).
import { describe, expect, it } from "vitest";
import { diffLines, diffWords, foldDiff, promptStanding, PROMPT_VERSIONS_READ, runFindText, versionFindText, versionFromWords, versionLiveWords } from "../../apps/web/src/lib/prompts.ts";
import { PROMPT_VERSIONS_MAX } from "../core/prompts.ts";

describe("the Agents page", () => {
  it("shows a version against another line by line", () => {
    const d = diffLines("one\ntwo\nthree", "one\n2\nthree\nfour");
    expect(d).toEqual([
      { kind: "same", text: "one" },
      { kind: "del", text: "two" },
      { kind: "add", text: "2" },
      { kind: "same", text: "three" },
      { kind: "add", text: "four" },
    ]);
    expect(diffWords(d)).toBe("2 lines added, 1 line taken out");
    expect(diffWords(diffLines("same", "same"))).toBe("the same");
    expect(diffLines("", "a")).toEqual([
      { kind: "del", text: "" },
      { kind: "add", text: "a" },
    ]);
  });

  it("folds the long stretches that stayed the same", () => {
    const before = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 5", "line five");
    expect(foldDiff(diffLines(before, after), 1)).toEqual([
      { kind: "skip", count: 4 },
      { kind: "same", text: "line 4" },
      { kind: "del", text: "line 5" },
      { kind: "add", text: "line five" },
      { kind: "same", text: "line 6" },
      { kind: "skip", count: 3 },
    ]);
  });

  it("says which text runs use, and when the built-in one changed under the live version", () => {
    const builtIn = { text: "Built in, now.", hash: "bbbbbbbbbbbbbbbb" };
    const versions = [
      { version: 2, text: "Ballads.", baseHash: "aaaaaaaaaaaaaaaa" },
      { version: 1, text: "Sonnets.", baseHash: "bbbbbbbbbbbbbbbb" },
    ];
    expect(promptStanding(builtIn, versions, undefined)).toMatchObject({ text: "Built in, now.", words: "the built-in one", builtInChanged: false });
    expect(promptStanding(builtIn, versions, { version: 1 })).toMatchObject({ text: "Sonnets.", words: "version 1", builtInChanged: false });
    expect(promptStanding(builtIn, versions, { version: 2 })).toMatchObject({ text: "Ballads.", words: "version 2", builtInChanged: true });
    // a pointer to a version that is not there: the built-in one, as the service reads it
    expect(promptStanding(builtIn, versions, { version: 9 })).toMatchObject({ words: "the built-in one" });
  });

  it("names a version's list filters and what the versions and runs look in", () => {
    expect(PROMPT_VERSIONS_READ).toBe(PROMPT_VERSIONS_MAX);
    expect(versionLiveWords(true)).toBe("live");
    expect(versionLiveWords(false)).toBe("not live");
    expect(versionFromWords(true)).toBe("an older built-in text");
    expect(versionFromWords(false)).toBe("this release's built-in text");
    expect(versionFindText({ version: 2, by: "operator", why: "shorter", text: "Greet by name." })).toContain("shorter");
    expect(runFindText({ prompt: "v2", at: "2026-12-16T12:00:00.000Z" })).toContain("v2");
  });
});
