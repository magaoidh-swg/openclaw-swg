// The game's names as rows a form picks from: the rules, with no game.
import { describe, expect, it } from "vitest";
import { fileRow, fixedRows, isLookupKind, LOOKUP_ID, LOOKUP_KINDS, LOOKUP_QUERY, notAnswering, ranked, readable, rowLines, squash, TABLE_ROWS, type CatalogRow } from "./catalog.ts";
import { MOODS, XP_TYPES } from "./game-lists.generated.ts";
import { NAME_KINDS, NAME_SAFE } from "./names.ts";

/** A row of a table with the cells at the given columns, the rest empty. */
const cells = (at: Record<number, string>): string[] => Array.from({ length: 16 }, (_, i) => at[i] ?? "");

describe("a name made readable", () => {
  it("is the last part of the game's name, in words", () => {
    expect(readable("tusken_raider")).toBe("Tusken raider");
    expect(readable("object/static/structure/general/camp_tent_s01.iff")).toBe("Camp tent s01");
    expect(readable("quest_combat")).toBe("Quest combat");
    expect(readable("burstRun")).toBe("BurstRun");
    expect(readable("___")).toBe("___");
  });
});

describe("a row of one of the game's tables", () => {
  it("a creature is its name, its level, where it lives and its group", () => {
    expect(TABLE_ROWS.creature?.row(cells({ 0: "bantha_matriarch", 1: "21", 9: "tatooine", 10: "bantha" }))).toEqual({ id: "bantha_matriarch", label: "Bantha matriarch", detail: "level 21 · tatooine · bantha" });
    // a group that only repeats the name, and a level of 0, say nothing
    expect(TABLE_ROWS.creature?.row(cells({ 0: "commoner", 1: "0", 10: "commoner" }))).toEqual({ id: "commoner", label: "Commoner" });
    expect(TABLE_ROWS.creature?.row(cells({}))).toBeUndefined();
  });

  it("an item carries the name players read, and its own name on the second line", () => {
    expect(TABLE_ROWS.item?.row(cells({ 0: "weapon_rifle_02_01", 2: "weapon", 4: "5", 13: "Basic DLT-20 Rifle" }))).toEqual({ id: "weapon_rifle_02_01", label: "Basic DLT-20 Rifle", detail: "weapon · from level 5 · weapon_rifle_02_01" });
    // an item with no name of its own is shown by the game's name
    expect(TABLE_ROWS.item?.row(cells({ 0: "item_token_01", 2: "item" }))).toEqual({ id: "item_token_01", label: "Item token 01", detail: "item" });
  });

  it("a buff says what it changes and for how long", () => {
    expect(TABLE_ROWS.buff?.row(cells({ 0: "burstRun", 6: "30", 7: "movement_speed" }))).toEqual({ id: "burstRun", label: "BurstRun", detail: "movement speed · 30 s" });
    expect(TABLE_ROWS.buff?.row(cells({ 0: "event_long", 6: "5400" }))?.detail).toBe("90 min");
    expect(TABLE_ROWS.buff?.row(cells({ 0: "forever", 6: "-1" }))).toEqual({ id: "forever", label: "Forever" });
  });

  it("a relic is a slot of the collection table whose name starts relic_", () => {
    expect(TABLE_ROWS.relic?.row(cells({ 2: "saga_relics", 3: "relic_comm_boba_fett" }))).toEqual({ id: "relic_comm_boba_fett", label: "Comm boba fett", detail: "Saga relics" });
    expect(TABLE_ROWS.relic?.row(cells({ 3: "kill_quenker_01_04" }))).toBeUndefined();
  });
});

describe("a file of the game's", () => {
  it("an object template is saved as the path a tool takes", () => {
    expect(fileRow("prop", "object/static/structure/general/camp_tent_s01.tpf")).toEqual({ id: "object/static/structure/general/camp_tent_s01.iff", label: "Camp tent s01", detail: "object/static/structure/general" });
    expect(fileRow("template", "object/readme.txt")).toBeUndefined();
  });

  it("a lair type and a quest are the table's name", () => {
    expect(fileRow("lair", "./bantha_herd.tab")).toEqual({ id: "bantha_herd", label: "Bantha herd" });
    expect(fileRow("quest", "naboo/legacy_borvos_vault.tab")).toEqual({ id: "naboo/legacy_borvos_vault", label: "Legacy borvos vault", detail: "naboo" });
  });
});

describe("what was found, in order", () => {
  const rows: CatalogRow[] = [
    { id: "womp_rat_tusken_pet", label: "Womp rat tusken pet" },
    { id: "tusken_raider_elite", label: "Tusken raider elite" },
    { id: "tusken_raider", label: "Tusken raider" },
    { id: "bantha", label: "Bantha", detail: "tatooine · tusken" },
    { id: "tusken_raider", label: "Tusken raider" },
  ];

  it("the name itself comes first, then names that start with the text, then names that hold it, each once", () => {
    expect(ranked(rows, "tusken raider", 10).rows.map((r) => r.id)).toEqual(["tusken_raider", "tusken_raider_elite"]);
    expect(ranked(rows, "tusken", 10).rows.map((r) => r.id)).toEqual(["tusken_raider", "tusken_raider_elite", "womp_rat_tusken_pet", "bantha"]);
    expect(ranked(rows, "krayt", 10)).toEqual({ rows: [], more: false });
  });

  it("no text keeps the game's own order, and says when there are more than fit", () => {
    expect(ranked(rows, "", 2)).toEqual({ rows: [rows[0], rows[1]], more: true });
    expect(ranked(rows, "", 10).more).toBe(false);
  });

  it("a space is the game's underscore", () => {
    expect(squash(" Tusken  Raider ")).toBe("tusken_raider");
  });
});

describe("the kinds", () => {
  it("each is checked as a kind the name check knows, or is a fixed list shipped here", () => {
    for (const [kind, spec] of Object.entries(LOOKUP_KINDS)) {
      if ("checks" in spec) expect(Object.keys(NAME_KINDS), kind).toContain(spec.checks);
      else expect(fixedRows(kind as keyof typeof LOOKUP_KINDS)?.length, kind).toBeGreaterThan(0);
    }
    expect(isLookupKind("creature")).toBe(true);
    expect(isLookupKind("place")).toBe(false);
    expect(isLookupKind("__proto__")).toBe(false);
  });

  it("nothing but a name's own characters reaches a lookup", () => {
    for (const bad of ["a\\b", "a*b", "a$(b)", "a;b", "a\nb", '"', "", "x".repeat(61)]) expect(LOOKUP_QUERY.test(bad), bad).toBe(false);
    for (const good of ["tusken raider", "object/static", "relic_comm", "ma'jorie"]) expect(LOOKUP_QUERY.test(good), good).toBe(true);
    // an id is what the name check takes
    expect(LOOKUP_ID.source).toBe(NAME_SAFE.source);
  });

  it("the fixed lists are the shipped ones, by a readable name", () => {
    expect(fixedRows("xp")?.length).toBe(XP_TYPES.length);
    expect(fixedRows("xp")).toContainEqual({ id: "quest_combat", label: "Quest combat" });
    expect(fixedRows("mood")?.length).toBe(MOODS.length);
    expect(fixedRows("mood")).toContainEqual({ id: "npc_sitting_chair", label: "Sitting chair", detail: "a pose" });
    expect(fixedRows("creature")).toBeUndefined();
  });

  it("a list that cannot be read says so in a sentence a person can act on", () => {
    expect(notAnswering("creature")).toBe("The game is not answering, so its creatures cannot be listed now. A name typed here is saved as it is and checked when the game is back.");
    expect(notAnswering("lair", "no container")).toContain("its lair types cannot be listed now (no container).");
  });
});

describe("a search as an agent reads it", () => {
  it("lists each name with what is known of it, and says when more match", () => {
    expect(rowLines("lair", "bantha", { rows: [{ id: "bantha_herd", label: "Bantha herd" }, { id: "naboo/x", label: "X", detail: "naboo" }], more: true }, "world kind=lair")).toBe("[lair] 2 shown, more match (narrow the query or raise max); world kind=lair\n  bantha_herd\n  naboo/x  | naboo");
    expect(rowLines("lair", "zz", { rows: [], more: false }, "u")).toBe('(no lair type matches "zz")');
    expect(rowLines("lair", "zz", { rows: [], more: false, problem: "The game is not answering." }, "u")).toBe("[lair] The game is not answering.");
  });
});
