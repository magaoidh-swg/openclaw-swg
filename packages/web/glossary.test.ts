// "What the words mean" (apps/web/src/lib/words.ts, #330). The file imports the application's own modules, so it is
// read here as text: every word a server's features hide is a word of the list, and no entry speaks of what the pages
// no longer have.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FEATURES } from "../../apps/web/src/lib/features.ts";
import { NAV, RECORDS } from "../../apps/web/src/lib/nav.ts";
import { createDockerClient } from "../docker-engine/docker.ts";
import * as core3 from "../../drivers/core3/tools.ts";
import { featuresOf } from "./features.ts";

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

  it("on a Core3 server lists only what that server has: no lore, arcs, stories or Tester key (#380)", () => {
    const docker = createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 });
    const tools = [...core3.createTools(core3.resolveSettings({}), docker).map((t) => t.name), "guide"];
    // a Core3 server whose agents answer players, as the deployed one is
    const has: readonly string[] = featuresOf({ tools, modes: true, agents: true, tells: true, turns: true });
    const need = new Map(needs.map((n) => [n.word, n.feature]));
    const tester = /export const TESTER_WORDS[^=]*= \[([^\]]*)\]/.exec(source)?.[1] ?? "";
    const shown = words.filter((w) => {
      const f = need.get(w);
      return (f === undefined || has.includes(f)) && !tester.includes(`"${w}"`);
    });
    for (const gone of ["Tester key", "Lore", "Kind", "Where it applies", "Draft, approved, active, ended, archived", "Phase", "Count", "Step", "Choice, option, branch", "Question in a window"]) {
      expect(words, gone).toContain(gone);
      expect(shown, gone).not.toContain(gone);
    }
    // a word every server lists names what this one lacks only as "where this server has them"
    const entry = (word: string) => source.slice(source.indexOf(`word: "${word}"`), source.indexOf(`word: "${word}"`) + 700);
    expect(entry("Earned (what an agent may give)")).toContain("where this server has them, an arc's payout or a ticket's one quest item");
    expect(entry("Feedback")).toContain("where this server has them, on a ticket's page");
    const about = (label: string) => NAV.flatMap((g) => g.items).find((i) => i.label === label)?.about ?? "";
    expect(about("Home")).not.toMatch(/ticket|arc/i);
    expect(about("Settings")).not.toMatch(/ticket|arc/i);
    expect(RECORDS.find((t) => t.label === "Feedback")?.about).toMatch(/^What people said about finished work: calls agents made and their turns, and where this server has them tickets/);
  });

  it('says "this application", never "the service" (#380)', () => {
    expect(source.slice(source.indexOf("export const WORDS"))).not.toMatch(/\bthe service\b/i);
    expect(NAV.flatMap((g) => g.items.map((i) => i.about)).join(" ")).not.toMatch(/\bthe service\b/i);
  });
});
