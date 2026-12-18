// The game's fixed lists shipped with the service (packages/core/game-lists.generated.ts) are what
// scripts/game-lists.mjs writes, and its parsers read the game's tables as they are: two header rows,
// CRLF line ends. No network: the parsers run on made-up tables.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NOT_XP_TYPES } from "../packages/core/catalog.ts";
import { GAME_LISTS_COMMIT, MOODS, XP_TYPES } from "../packages/core/game-lists.generated.ts";

const gen = (await import("../scripts/game-lists.mjs" as string)) as {
  NOT_XP_TYPES: string[];
  SOURCES: Record<string, string>;
  tableRows: (text: string) => string[][];
  columnOf: (text: string, name: string) => number;
  xpTypes: (skills: string, xpJava: string) => string[];
  moods: (actor: string, spawns: string[]) => Array<{ id: string; from: string }>;
  listsModule: (commit: string, xp: readonly string[], moods: ReadonlyArray<{ id: string; from: string }>) => string;
};

const tab = (...rows: string[][]) => rows.map((r) => `${r.join("\t")}\r\n`).join("");

describe("the parsers of the game's tables", () => {
  it("skip the two header rows and the CRLF", () => {
    const text = tab(["NAME", "XP_TYPE"], ["s", "s"], ["a", "combat_general"], ["", ""], ["b", ""]);
    expect(gen.tableRows(text)).toEqual([["a", "combat_general"], ["b", ""]]);
    expect(gen.columnOf(text, "xp_type")).toBe(1);
    expect(gen.columnOf(text, "missing")).toBe(-1);
  });

  it("the experience types are those a skill asks for and those the game's script names, each once, without what is not a type", () => {
    const skills = tab(["NAME", "XP_TYPE"], ["s", "s"], ["one", "combat_general"], ["two", "crafting_general"], ["three", "combat_general"], ["four", "unobtainable"], ["five", ""]);
    const script = [
      'public static final String XP = "xp";',
      'public static final String WEAPON_TYPE = "weaponType";',
      'public static final String QUEST_COMBAT = "quest_combat";',
      'public static final String COMBAT_GENERAL = "combat_general";',
      "public static final int COUNT = 3;",
    ].join("\n");
    expect(gen.xpTypes(skills, script)).toEqual(["combat_general", "crafting_general", "quest_combat"]);
    // a table with no such column gives the script's alone
    expect(gen.xpTypes(tab(["NAME"], ["s"], ["one"]), script)).toEqual(["combat_general", "quest_combat"]);
  });

  it("the moods are the stances the spawn tables use, then the moods the game's actors offer", () => {
    const spawns = tab(["spawns", "mood", "animation_mood"], ["s", "s", "s"], ["commoner", "", "npc_sitting_chair"], ["noble", "conversation", ""], ["thug", "city.interior_2_convo", "10"], ["guard", "nervous", ""]);
    const actor = tab(["MOODS"], ["s"], ["none"], ["amazed"], ["nervous"]);
    expect(gen.moods(actor, [spawns])).toEqual([
      { id: "conversation", from: "stance" },
      { id: "nervous", from: "stance" },
      { id: "npc_sitting_chair", from: "stance" },
      { id: "amazed", from: "actor" },
    ]);
  });
});

describe("packages/core/game-lists.generated.ts", () => {
  it("is what the script writes from its own lists, at a commit of the public fork", () => {
    expect(GAME_LISTS_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(readFileSync("packages/core/game-lists.generated.ts", "utf8").replace(/\r\n/g, "\n")).toBe(gen.listsModule(GAME_LISTS_COMMIT, XP_TYPES, MOODS));
  });

  it("names where each list was read", () => {
    const text = readFileSync("packages/core/game-lists.generated.ts", "utf8");
    for (const source of Object.values(gen.SOURCES)) expect(text).toContain(source);
    expect(text).toContain("https://github.com/magaoidh-swg/swgsource-dsrc");
  });

  it("holds names of the game's only, in order, each once", () => {
    expect([...XP_TYPES]).toEqual([...new Set(XP_TYPES)].sort());
    for (const name of XP_TYPES) expect(name).toMatch(/^[a-z0-9_]{1,40}$/);
    for (const not of NOT_XP_TYPES) expect(XP_TYPES as readonly string[]).not.toContain(not);
    expect(XP_TYPES).toContain("quest_combat");
    expect(XP_TYPES).toContain("combat_general");
    expect(XP_TYPES.length).toBeGreaterThan(40);
    const ids = MOODS.map((m) => m.id);
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9_]{1,40}$/);
    expect(MOODS).toContainEqual({ id: "npc_sitting_chair", from: "stance" });
    expect(MOODS).toContainEqual({ id: "happy", from: "actor" });
  });

  it("leaves out the same names the lookup of a running game leaves out", () => {
    expect(gen.NOT_XP_TYPES).toEqual([...NOT_XP_TYPES]);
  });
});
