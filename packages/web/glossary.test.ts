// "What the words mean" (apps/web/src/lib/words.ts, #330). The file imports the application's own modules, so it is
// read here as text: every word a server's features hide is a word of the list, and no entry speaks of what the pages
// no longer have.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FEATURES } from "../../apps/web/src/lib/features.ts";

const source = readFileSync(new URL("../../apps/web/src/lib/words.ts", import.meta.url), "utf8");
const words = [...source.matchAll(/word: "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
const needsBlock = /export const WORD_NEEDS[^=]*= \{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
const needs = [...needsBlock.matchAll(/^\s+(?:"((?:[^"\\]|\\.)*)"|([A-Za-z]+)): "([a-z]+)",$/gm)].map((m) => ({ word: m[1] ?? m[2] ?? "", feature: m[3] ?? "" }));

describe("what the words mean", () => {
  it("hides a word only by a feature a server can lack, and only a word that is in the list", () => {
    expect(needs.length).toBeGreaterThan(40);
    for (const n of needs) {
      expect(words, n.word).toContain(n.word);
      expect(FEATURES as readonly string[], n.word).toContain(n.feature);
    }
  });

  it("speaks of agents and keys, never of modes, roles, names answered here or pages that are gone", () => {
    const entries = source.slice(source.indexOf("export const WORDS"));
    expect(entries).not.toMatch(/\bmodes?\b/i);
    expect(entries).not.toMatch(/answered here/);
    expect(entries).not.toMatch(/Now page|Modes page/);
    expect(words).not.toContain("Role");
    expect(words).toContain("Job");
  });
});
