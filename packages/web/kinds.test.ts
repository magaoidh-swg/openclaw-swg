// The kinds of lore entry (apps/web/src/lib/kinds.ts, #430): every kind is said in the same four parts, is in one
// group of the chooser, and has an example for the form's placeholders. And a few sentences are held to the code they
// describe, so that a change of the service's does not leave the page saying what is no longer true.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ARC_FACTS, ARC_PATTERN, isPattern, KIND_GROUPS, KIND_PARTS, KINDS, kindWord as kindLabel, RETIRED } from "../../apps/web/src/lib/kinds.ts";
import { EVENT_LOOKAHEAD_MS } from "../core/content.ts";
import { PLAN_QUESTS_MAX, PLAN_STEPS_MAX } from "../core/plan.ts";
import { CONTENT_KINDS, CONTENT_SUMMARY_MAX, CONTENT_TEXT_MAX, CONTENT_TITLE_MAX, RETIRED_KINDS, STORED_KINDS } from "../core/store.ts";

describe("the kinds of lore entry", () => {
  it("says every kind in all four parts, each a sentence", () => {
    expect(Object.keys(KINDS).sort()).toEqual([...CONTENT_KINDS].sort());
    expect(KIND_PARTS.map((p) => p.label)).toEqual(["What it is", "Who it reaches", "Game system", "What a player sees"]);
    for (const kind of CONTENT_KINDS) {
      expect(KINDS[kind].label, kind).toMatch(/^[a-z][a-z ]+$/);
      for (const part of KIND_PARTS) {
        const text = KINDS[kind][part.key];
        expect(text.length, `${kind} ${part.key}`).toBeGreaterThan(10);
        expect(text.length, `${kind} ${part.key}`).toBeLessThanOrEqual(260);
        expect(text, `${kind} ${part.key}`).toMatch(/^[A-Z].*\.$/);
      }
    }
  });

  it("gives every kind an example that the form could save: a title, a summary and a text inside the service's limits", () => {
    for (const kind of CONTENT_KINDS) {
      const { title, summary, text } = KINDS[kind].example;
      expect(title.length, kind).toBeGreaterThan(3);
      expect(title.length, kind).toBeLessThanOrEqual(CONTENT_TITLE_MAX);
      expect(summary.length, kind).toBeGreaterThan(10);
      expect(summary.length, kind).toBeLessThanOrEqual(CONTENT_SUMMARY_MAX);
      expect(text.length, kind).toBeGreaterThan(40);
      expect(text.length, kind).toBeLessThanOrEqual(CONTENT_TEXT_MAX);
    }
  });

  it("puts every kind in exactly one group of the chooser", () => {
    const grouped = KIND_GROUPS.flatMap((g) => g.kinds);
    expect([...grouped].sort()).toEqual([...CONTENT_KINDS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(KIND_GROUPS.map((g) => g.title)).toEqual(["Background", "Characters and places", "Playable content", "Schedules and events"]);
  });

  it("says of a kind nothing reaches a player through that it reaches nobody directly", () => {
    for (const kind of ["setting", "theme", "place"] as const) {
      expect(KINDS[kind].reaches, kind).toBe("Nobody directly.");
      expect(KINDS[kind].carriedBy, kind).toMatch(/^None: background/);
      expect(KINDS[kind].sees, kind).toMatch(/^Nothing by itself/);
    }
  });

  it("keeps its numbers equal to the service's", () => {
    expect(EVENT_LOOKAHEAD_MS).toBe(14 * 24 * 60 * 60 * 1000);
    expect(KINDS.event.carriedBy).toContain("two weeks before it starts");
    expect(PLAN_QUESTS_MAX).toBe(5);
    expect(PLAN_STEPS_MAX).toBe(10);
    expect(KINDS.story.what).toContain("one to five quests, each of up to ten steps");
  });

  it("answers the owner's question about an arc: no journal quest, the layer above", () => {
    expect(KINDS.arc.carriedBy).toContain("puts no quest into anyone's journal");
    expect(ARC_FACTS.map((f) => f.label)).toEqual(["Is it a quest?", "Beside a playable story", "A phase begins", "Who took part", "A phase ends", "Payout"]);
    expect(ARC_FACTS[0].text).toMatch(/^No\./);
    for (const fact of ARC_FACTS) expect(fact.text.length, fact.label).toBeLessThanOrEqual(300);
  });

  it("offers the seven kinds the service saves, and names the three retired ones the store still reads (#482)", () => {
    // the pages' copies of the lists (apps/web/src/lib/api.ts), read as text: that file's imports are the web build's
    const api = readFileSync(new URL("../../apps/web/src/lib/api.ts", import.meta.url), "utf8");
    const list = (name: string) => JSON.parse(new RegExp(`export const ${name} = (\\[[^\\]]*\\]) as const;`).exec(api)?.[1] ?? "null") as string[];
    expect(list("CONTENT_KINDS")).toEqual([...CONTENT_KINDS]);
    expect(list("RETIRED_KINDS")).toEqual([...RETIRED_KINDS]);
    expect(api).toContain("export const STORED_KINDS = [...CONTENT_KINDS, ...RETIRED_KINDS] as const;");
    expect([...CONTENT_KINDS, ...RETIRED_KINDS]).toEqual([...STORED_KINDS]);
    expect(Object.keys(RETIRED).sort()).toEqual([...RETIRED_KINDS].sort());
    for (const kind of RETIRED_KINDS) expect(kindLabel(kind), kind).toMatch(/ template \(retired\)$/);
    expect(kindLabel("cast")).toBe("character");
  });

  it("tells a setting from a theme by time, and says on the form how much of either agents are told (#482, D5)", () => {
    expect(KINDS.setting.carriedBy).toMatch(/^None: background, always\./);
    expect(KINDS.theme.carriedBy).toMatch(/^None: background, for its time\./);
    for (const kind of ["setting", "theme"] as const) expect(KINDS[kind].sees, kind).toContain("its summary with each situation on its planets and its whole text in the lore");
  });

  it("gives an arc pattern a card of its own, and knows one from its data", () => {
    for (const part of KIND_PARTS) expect(ARC_PATTERN[part.key].length, part.key).toBeLessThanOrEqual(260);
    expect(isPattern("arc", JSON.stringify({ phases: [], pattern: { classes: ["iron_kammris"] } }))).toBe(true);
    expect(isPattern("arc", JSON.stringify({ phases: [] }))).toBe(false);
    expect(isPattern("theme", JSON.stringify({ pattern: {} }))).toBe(false);
    expect(isPattern("arc", "not json")).toBe(false);
  });
});
