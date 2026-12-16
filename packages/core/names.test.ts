import { describe, expect, it } from "vitest";
import { createNameCache, distinct, NAME_CACHE_MS, nameWord, phaseRefs, rewardRefs, uncheckedNote, unknownSentence, worldRefs } from "./names.ts";

describe("the sentence for a name the game does not have", () => {
  it("offers the names that share its longest word, as the check of a story always has", () => {
    expect(unknownSentence({ kind: "creature", name: "crime_lord" }, { word: "crime", close: ["criminal", "crimelord_guard"] })).toBe('the game has no creature named "crime_lord". Names with "crime": criminal, crimelord_guard.');
  });

  it("says where to look when nothing is close, and uses the word the caller has for the thing", () => {
    expect(unknownSentence({ kind: "item", name: "item_made_up" }, { word: "made", close: [] })).toBe('the game has no item named "item_made_up". Nothing in the game has "made" in its name: look with nge_catalog kind=item.');
    expect(unknownSentence({ kind: "relic", name: "relic_comm_nobody", what: "comm relic" }, { word: "nobody", close: [] })).toContain("the game has no comm relic named");
    expect(unknownSentence({ kind: "xp", name: "x1" }, { close: [] })).toBe('the game has no xp type named "x1". Look with nge_find XP_TYPE in datatables/skill/skills.tab.');
  });
});

describe("the word close names are looked for by", () => {
  it("is the longest word that says something", () => {
    expect(nameWord("creature", "crime_lord")).toBe("crime");
    expect(nameWord("relic", "relic_comm_trandoshan_male")).toBe("trandoshan");
    expect(nameWord("item", "item_ab")).toBeUndefined();
  });

  it("comes from a template's file, not its folders", () => {
    expect(nameWord("template", "object/tangible/container/loot/loot_crate.iff")).toBe("crate");
    expect(nameWord("quest", "legacy/legacy_head_start")).toBe("legacy");
  });
});

describe("names nobody could check", () => {
  it("are one line of the result, and no line when there are none", () => {
    expect(uncheckedNote([])).toBe("");
    expect(uncheckedNote([{ ref: { kind: "creature", name: "thug" }, why: "the game's tables could not be read" }])).toBe('name not checked: creature "thug" (the game\'s tables could not be read)');
    expect(
      uncheckedNote([
        { ref: { kind: "relic", name: "relic_a" }, why: "the game's tables could not be read" },
        { ref: { kind: "xp", name: "combat_general" }, why: "the game's tables could not be read" },
      ]),
    ).toBe('names not checked: relic "relic_a", xp type "combat_general" (the game\'s tables could not be read)');
  });
});

describe("answers that are kept", () => {
  it("are kept for a few minutes, and an answer nobody could give is not kept at all", () => {
    let now = 1000;
    const cache = createNameCache(() => now);
    cache.set("creature", "thug", { state: "known" });
    cache.set("creature", "crime_lord", { state: "unknown", word: "crime", close: ["criminal"] });
    cache.set("item", "x", { state: "unchecked", why: "down" });
    expect(cache.get("creature", "thug")).toEqual({ state: "known" });
    expect(cache.get("creature", "crime_lord")).toMatchObject({ state: "unknown", close: ["criminal"] });
    expect(cache.get("item", "x")).toBeUndefined();
    expect(cache.get("item", "thug")).toBeUndefined();
    now += NAME_CACHE_MS + 1;
    expect(cache.get("creature", "thug")).toBeUndefined();
  });

  it("holds no more than it is allowed: the oldest go", () => {
    const cache = createNameCache(() => 0, NAME_CACHE_MS, 2);
    cache.set("creature", "a", { state: "known" });
    cache.set("creature", "b", { state: "known" });
    cache.set("creature", "c", { state: "known" });
    expect(cache.size).toBe(2);
    expect(cache.get("creature", "a")).toBeUndefined();
    expect(cache.get("creature", "c")).toEqual({ state: "known" });
  });
});

describe("what a piece of content names", () => {
  it("a reward names an item, a buff or an xp type; credits name nothing", () => {
    expect(rewardRefs([{ kind: "static_item", name: " item_a " }, { kind: "credits", count: 500 }, { kind: "xp", name: "combat_general", count: 10 }, { kind: "buff", name: "b" }, "x", { kind: "static_item" }])).toEqual([
      { kind: "item", name: "item_a" },
      { kind: "xp", name: "combat_general" },
      { kind: "buff", name: "b" },
    ]);
    expect(rewardRefs(undefined)).toEqual([]);
  });

  it("a world change names its creature or its object, and a push on the war names nothing", () => {
    expect(worldRefs({ kind: "npc", mobile: "noble", mood: "npc_sitting_chair" })).toEqual([{ kind: "creature", name: "noble" }]);
    expect(worldRefs({ kind: "object", template: "object/static/x.iff" })).toEqual([{ kind: "template", name: "object/static/x.iff" }]);
    expect(worldRefs({ kind: "gcw", side: "imperial" })).toEqual([]);
    expect(worldRefs({ kind: "npc", cast: "vess-1a2b" })).toEqual([]);
  });

  it("an arc names what every phase puts into the world and pays, each name once", () => {
    const phases = [
      { world: [{ kind: "npc", mobile: "tusken_raider" }], rewards: [{ kind: "static_item", name: "item_a" }] },
      { world: [{ kind: "npc", mobile: "tusken_raider" }, { kind: "object", template: "object/static/x.iff" }] },
    ];
    expect(phaseRefs(phases)).toEqual([
      { kind: "creature", name: "tusken_raider" },
      { kind: "item", name: "item_a" },
      { kind: "template", name: "object/static/x.iff" },
    ]);
    expect(distinct([{ kind: "item", name: "" }])).toEqual([]);
  });
});
