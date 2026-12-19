// The Glossary (apps/web/src/lib/words.ts, #330). The file imports the application's own modules, so it is
// read here as text: every word a server's features hide is a word of the list, and no entry speaks of what the pages
// no longer have.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FEATURES } from "../../apps/web/src/lib/features.ts";
import { aboutFor, NAV, RECORDS } from "../../apps/web/src/lib/nav.ts";
import { createDockerClient } from "../docker-engine/docker.ts";
import * as core3 from "../../drivers/core3/tools.ts";
import { MODES as CORE3_MODES } from "../../drivers/core3/roles.ts";
import { MODES as SWG_SOURCE_MODES } from "../../drivers/swg-source/roles.ts";
import { featuresOf } from "./features.ts";

const source = readFileSync(new URL("../../apps/web/src/lib/words.ts", import.meta.url), "utf8");
const words = [...source.matchAll(/word: "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
const needsBlock = /export const WORD_NEEDS[^=]*= \{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
const needs = [...needsBlock.matchAll(/^\s+(?:"((?:[^"\\]|\\.)*)"|([A-Za-z]+)): "([a-z]+)",$/gm)].map((m) => ({ word: m[1] ?? m[2] ?? "", feature: m[3] ?? "" }));

describe("the Glossary", () => {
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
    for (const gone of ["Tester key", "Server lore", "Story content", "Writers' room", "Kind", "Where it applies", "Draft, approved, active, ended, archived", "Phase", "Count", "Step", "Choice, option, branch", "Question in a window"]) {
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

  it("on a Core3 server, the menu's lines name only what that server has: Records' tabs, Connect's keys, Rules (#388)", () => {
    const docker = createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 });
    const tools = [...core3.createTools(core3.resolveSettings({}), docker).map((t) => t.name), "guide"];
    const has: readonly string[] = featuresOf({ tools, modes: true, agents: true, tells: true, turns: true });
    const there = (f: string | undefined) => f === undefined || has.includes(f);
    // a Tester key is the qa mode's: the instance's own modes say whether it has one, never the driver's name
    const tester = CORE3_MODES.some((m) => m.name === "qa");
    expect(tester).toBe(false);
    const item = (to: string) => NAV.flatMap((g) => g.items).find((i) => i.to === to)!;
    const records = aboutFor(item("/records"), there, tester);
    // every tab it names is a tab this server shows, and it names every one
    const shownTabs = RECORDS.filter((t) => there(t.needs));
    expect(shownTabs.map((t) => t.label)).not.toContain("Audit");
    for (const gone of ["changes", "the game log", "the audit"]) expect(records, gone).not.toContain(gone);
    for (const t of shownTabs) expect(records, t.label).toContain(t.label === "Model use" ? "model use" : t.label.toLowerCase());
    expect(aboutFor(item("/connect"), there, tester)).not.toMatch(/Tester/);
    expect(aboutFor(item("/connect"), there, tester)).toContain("a Developer key opens everything");
    expect(aboutFor(item("/rules"), there, tester)).not.toMatch(/test list/);
    // the word in the Glossary names what a server may lack only as "where this server has them"
    const recordsWord = source.slice(source.indexOf('word: "Records"'), source.indexOf('word: "Records"') + 400);
    expect(recordsWord).toContain("activity, given and feedback, and where this server has them tells, turns, changes, model use, the game log and the audit");
    expect(needs.find((n) => n.word === "Said it would act, made no call")?.feature).toBe("turns");
    // the Glossary and the menu read these; a server with a Tester key and every tab keeps every word
    const all = () => true;
    expect(SWG_SOURCE_MODES.some((m) => m.name === "qa")).toBe(true);
    expect(aboutFor(item("/records"), all, true)).toBe("Who did what, for looking back, a tab each: activity, tells, turns, changes, given, feedback, model use, the game log and the audit.");
    expect(aboutFor(item("/connect"), all, true)).toBe(item("/connect").about);
    expect(aboutFor(item("/rules"), all, true)).toBe(item("/rules").about);
    // not known yet: nothing is left out
    expect(aboutFor(item("/rules"), all, undefined)).toBe(item("/rules").about);
  });

  it('says "this application", never "the service" (#380)', () => {
    expect(source.slice(source.indexOf("export const WORDS"))).not.toMatch(/\bthe service\b/i);
    expect(NAV.flatMap((g) => g.items.map((i) => i.about)).join(" ")).not.toMatch(/\bthe service\b/i);
  });
});
