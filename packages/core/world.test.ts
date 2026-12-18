// World changes: what one may say, and how it reads.
import { MAP_CATEGORIES } from "./places.ts";
import { describe, expect, it } from "vitest";
import { checkWorld, checkWorldSpec, parseWarRegions, regionWords, townNear, worldId, worldText, WorldProblem } from "./world.ts";

describe("the game's war score table", () => {
  // the table as the game ships it: a header, a row of types, the categories; CRLF
  const head = ["CategoryName", "CategoryScoreWeight", "RegionPlanet", "GcwRegionDefender", "NotifyOnPercentileChange", "GcwGroup1", "GcwGroup2", "Comment"];
  const tab = [
    head.join("\t"),
    "s\ti[0]\ts\tb[0]\tb[0]\ts\ts\tc",
    "tatooine_pvp\t100000\t\t\t\tgalaxy\ttatooine\t",
    "gcw_region_tatooine_9\t100000\ttatooine\t1\t\tgalaxy\ttatooine\ta comment",
    "gcw_region_tatooine_12\t100000\t\t1\t\tgalaxy\ttatooine:250000\t",
    "space_naboo_space_pve\t100000\t\t\t\tgalaxy\t\t",
    "",
  ].join("\r\n");

  it("is read as each category's name, its planet and whether it is a region of a planet", () => {
    expect(parseWarRegions(tab)).toEqual([
      { name: "tatooine_pvp", planet: "tatooine", region: false },
      { name: "gcw_region_tatooine_9", planet: "tatooine", region: true },
      // not on the planetary map, so the table names no RegionPlanet: its planet is the group it counts for
      { name: "gcw_region_tatooine_12", planet: "tatooine", region: true },
      { name: "space_naboo_space_pve", region: false },
    ]);
    // every name it lists is one a gcw change may give as its region
    for (const r of parseWarRegions(tab)) expect(checkWorldSpec({ kind: "gcw", side: "rebel", points: 100, region: r.name }).region).toBe(r.name);
  });

  it("gives each category the name the game's own string file has for it, and none where the file has none", () => {
    // the strings of gcw_regions, by category, as parseStf reads the file
    const names = new Map([
      ["tatooine_pvp", "Tatooine Player vs. Player"],
      ["gcw_region_tatooine_9", " Tatooine Bestine "],
      ["gcw_region_naboo_1", "Naboo Theed"],
      ["space_naboo_space_pve", "two\nlines"],
    ]);
    expect(parseWarRegions(tab, names)).toEqual([
      { name: "tatooine_pvp", planet: "tatooine", region: false, label: "Tatooine Player vs. Player" },
      { name: "gcw_region_tatooine_9", planet: "tatooine", region: true, label: "Tatooine Bestine" },
      // the file does not name it: listed by its id, never with a made-up name
      { name: "gcw_region_tatooine_12", planet: "tatooine", region: true },
      // a string that is not one line of a name is not taken as a label
      { name: "space_naboo_space_pve", region: false },
    ]);
    expect(parseWarRegions(tab, new Map([["gcw_region_tatooine_9", "x".repeat(81)]])).every((r) => r.label === undefined)).toBe(true);
    // with no names the list is as it was
    expect(parseWarRegions(tab, new Map())).toEqual(parseWarRegions(tab));
  });

  it("words a push on the war score with the game's name and the id it holds", () => {
    const push = checkWorldSpec({ kind: "gcw", side: "rebel", points: 5000, region: "gcw_region_tatooine_9" });
    expect(worldText(push)).toBe("5000 war points for the Rebellion in gcw_region_tatooine_9");
    expect(worldText(push, (id) => (id === "gcw_region_tatooine_9" ? "Tatooine Bestine" : undefined))).toBe("5000 war points for the Rebellion in Tatooine Bestine (gcw_region_tatooine_9)");
    expect(worldText(push, () => undefined)).toBe("5000 war points for the Rebellion in gcw_region_tatooine_9");
    // a push named by a place has no region to name
    expect(worldText(checkWorldSpec({ kind: "gcw", side: "imperial", points: 100, planet: "naboo", x: 10, z: -20 }), () => "never asked")).toBe("100 war points for the Empire in the war region on naboo at 10 -20");
    expect([regionWords("gcw_region_naboo_1", "Naboo Theed"), regionWords("gcw_region_naboo_1", undefined)]).toEqual(["Naboo Theed (gcw_region_naboo_1)", "gcw_region_naboo_1"]);
  });

  it("is nothing when the text is not that table", () => {
    expect(parseWarRegions("")).toEqual([]);
    expect(parseWarRegions("INDEX\tENUM\r\ni\ts\r\n1\tresource\r\n")).toEqual([]);
  });
});

describe("a world change", () => {
  it("is a character kept at a place, an object, or a push on a war score", () => {
    expect(checkWorldSpec({ kind: "npc", mobile: "tusken_raider", name: " a sand raider ", count: "6", radius: 25, wander: true, attackable: true, respawn: 600, planet: "Tatooine", x: "60.4", z: -5100 })).toEqual({
      kind: "npc",
      planet: "tatooine",
      x: 60,
      z: -5100,
      name: "a sand raider",
      mobile: "tusken_raider",
      count: 6,
      radius: 25,
      attackable: true,
      wander: true,
      respawn: 600,
    });
    expect(checkWorldSpec({ kind: "npc", cast: "vess-tarkin-k3f9", planet: "naboo", x: -4895, z: 4106, yaw: 180, listens: true })).toMatchObject({ cast: "vess-tarkin-k3f9", listens: true, yaw: 180 });
    expect(checkWorldSpec({ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", planet: "naboo", x: 1, z: 2 })).toEqual({ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", planet: "naboo", x: 1, z: 2 });
    expect(checkWorldSpec({ kind: "gcw", region: "gcw_region_tatooine_9", side: "rebel", points: 5000 })).toEqual({ kind: "gcw", region: "gcw_region_tatooine_9", side: "rebel", points: 5000 });
    expect(checkWorldSpec({ kind: "gcw", planet: "naboo", x: -4900, z: 4101, side: "imperial", points: 1000 })).toEqual({ kind: "gcw", planet: "naboo", x: -4900, z: 4101, side: "imperial", points: 1000 });
  });

  it("is refused with what is wrong", () => {
    const bad = (raw: unknown) => () => checkWorldSpec(raw, "change");
    expect(bad("x")).toThrow(WorldProblem);
    expect(bad({ kind: "storm" })).toThrow(/kind must be one of npc, object, gcw, weather/);
    // a planet's weather: the planet and one of the game's four, and nothing that belongs to a place (#213)
    expect(bad({ kind: "weather", planet: "tatooine" })).toThrow("change weather: one of clear, mild, heavy, severe");
    expect(bad({ kind: "weather", weather: "heavy" })).toThrow("change planet: the planet whose weather it sets");
    expect(bad({ kind: "weather", planet: "tatooine", weather: "heavy", x: 1, z: 2 })).toThrow("change: x is not for kind weather (it is the whole planet's)");
    expect(bad({ kind: "npc", mobile: "noble", planet: "naboo", x: 1, z: 2, weather: "heavy" })).toThrow("change: weather is for kind weather");
    expect(checkWorldSpec({ kind: "weather", planet: " Tatooine ", weather: "SEVERE" })).toEqual({ kind: "weather", planet: "tatooine", weather: "severe" });
    expect(worldText({ kind: "weather", planet: "tatooine", weather: "severe" })).toBe("severe weather on tatooine");
    expect(checkWorld([{ kind: "weather", planet: "naboo", weather: "mild" }], "phase 1 world")).toHaveLength(1);
    // a lair: its type, the level of its creatures, and a point (#226)
    expect(checkWorldSpec({ kind: "lair", lair: "bantha_herd", level: "12", planet: "Tatooine", x: 80.4, z: -4700 })).toEqual({ kind: "lair", planet: "tatooine", x: 80, z: -4700, lair: "bantha_herd", level: 12 });
    expect(bad({ kind: "lair", lair: "bantha_herd", planet: "tatooine", x: 1, z: 2 })).toThrow("change level: a whole number from 1 to 90");
    expect(bad({ kind: "lair", lair: "Bantha Herd", level: 5, planet: "tatooine", x: 1, z: 2 })).toThrow("change lair: a lair type, a table of the game's datatables/npc_lair/");
    expect(bad({ kind: "lair", lair: "bantha_herd", level: 5, planet: "tatooine", x: 1, z: 2, count: 3 })).toThrow("change: count is not for kind lair (the lair's table says what spawns)");
    expect(bad({ kind: "npc", mobile: "noble", planet: "naboo", x: 1, z: 2, lair: "bantha_herd" })).toThrow("change: lair is for kind lair");
    expect(worldText({ kind: "lair", lair: "bantha_herd", level: 12, planet: "tatooine", x: 80, z: -4700 })).toBe("lair bantha_herd at level 12 on tatooine at 80 -4700");
    expect(bad({ kind: "npc", mobile: "noble", x: 1, z: 2 })).toThrow(/planet/);
    expect(bad({ kind: "npc", mobile: "noble", planet: "naboo", x: 9000, z: 2 })).toThrow(/x: a number from -8000 to 8000/);
    expect(bad({ kind: "npc", planet: "naboo", x: 1, z: 2 })).toThrow(/give mobile .* or cast/);
    expect(bad({ kind: "npc", mobile: "noble", cast: "a-cast-0000", planet: "naboo", x: 1, z: 2 })).toThrow(/one of them/);
    expect(bad({ kind: "npc", mobile: "Noble!", planet: "naboo", x: 1, z: 2 })).toThrow(/mobile/);
    expect(bad({ kind: "npc", mobile: "noble", count: 9, planet: "naboo", x: 1, z: 2 })).toThrow(/count: a whole number from 1 to 8/);
    expect(bad({ kind: "npc", mobile: "noble", listens: true, attackable: true, planet: "naboo", x: 1, z: 2 })).toThrow(/listens cannot also be attackable/);
    expect(bad({ kind: "npc", mobile: "noble", listens: true, count: 2, planet: "naboo", x: 1, z: 2 })).toThrow(/is one character/);
    // one that answers by itself: one character, not fought, described, and not also voiced by an agent
    const answers = { kind: "npc", mobile: "noble", answers: true, about: "A farmer.", planet: "naboo", x: 1, z: 2 };
    expect(checkWorldSpec(answers)).toMatchObject({ answers: true, about: "A farmer." });
    expect(checkWorldSpec({ kind: "npc", cast: "vess-tarkin-k3f9", answers: true, planet: "naboo", x: 1, z: 2 })).toMatchObject({ answers: true });
    expect(worldText(checkWorldSpec(answers))).toBe("noble on naboo at 1 2 (cannot be attacked, standing, answers by itself)");
    expect(bad({ ...answers, about: undefined })).toThrow(/needs cast .* or about/);
    expect(bad({ ...answers, attackable: true })).toThrow(/answers cannot also be attackable/);
    expect(bad({ ...answers, count: 2 })).toThrow(/answers is one character/);
    expect(bad({ ...answers, listens: true })).toThrow(/not both/);
    expect(bad({ kind: "npc", mobile: "noble", about: "A farmer.", planet: "naboo", x: 1, z: 2 })).toThrow(/about is for a character that answers/);
    expect(bad({ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", answers: true, planet: "naboo", x: 1, z: 2 })).toThrow(/answers is for kind npc/);
    expect(bad({ kind: "npc", mobile: "noble", template: "object/static/x.iff", planet: "naboo", x: 1, z: 2 })).toThrow(/template is for kind object/);
    // never a building, a creature or a player
    expect(bad({ kind: "object", template: "object/building/player/player_house_generic_small_style_01.iff", planet: "naboo", x: 1, z: 2 })).toThrow(/under object\/static\/ or object\/tangible\//);
    expect(bad({ kind: "object", template: "object/static/x.iff", count: 2, planet: "naboo", x: 1, z: 2 })).toThrow(/count is for kind npc/);
    expect(bad({ kind: "gcw", side: "hutt", points: 10, region: "gcw_region_naboo_1" })).toThrow(/side: imperial or rebel/);
    expect(bad({ kind: "gcw", side: "rebel", points: 20001, region: "gcw_region_naboo_1" })).toThrow(/points/);
    expect(bad({ kind: "gcw", side: "rebel", points: 10 })).toThrow(/give region .* or planet, x and z/);
    expect(bad({ kind: "gcw", side: "rebel", points: 10, region: "gcw_region_naboo_1", name: "x" })).toThrow(/name is not for kind gcw/);
    expect(() => checkWorld(new Array(9).fill({ kind: "gcw", side: "rebel", points: 1, region: "naboo_pve" }), "phase 1 world")).toThrow(/a list of up to 8 changes/);
    expect(() => checkWorld([{ kind: "npc" }], "phase 1 world")).toThrow(/phase 1 world 1 planet/);
  });

  it("reads as one line, and has a short id", () => {
    expect(worldText(checkWorldSpec({ kind: "npc", mobile: "tusken_raider", name: "a sand raider", count: 6, radius: 25, wander: true, attackable: true, planet: "tatooine", x: 60, z: -5100 }))).toBe(
      '6 x tusken_raider "a sand raider" on tatooine at 60 -5100 (can be fought, back 300 s after a defeat, walking 25 m around)',
    );
    expect(worldText(checkWorldSpec({ kind: "npc", cast: "vess-tarkin-k3f9", listens: true, planet: "naboo", x: -4895, z: 4106 }))).toBe("cast vess-tarkin-k3f9 on naboo at -4895 4106 (cannot be attacked, standing, listens)");
    expect(worldText(checkWorldSpec({ kind: "object", template: "object/static/x.iff", name: "A tent", planet: "naboo", x: 1, z: 2 }))).toBe('object/static/x.iff "A tent" on naboo at 1 2');
    expect(worldText(checkWorldSpec({ kind: "gcw", region: "gcw_region_tatooine_9", side: "rebel", points: 5000 }))).toBe("5000 war points for the Rebellion in gcw_region_tatooine_9");
    expect(worldText(checkWorldSpec({ kind: "gcw", planet: "naboo", x: 1, z: 2, side: "imperial", points: 100 }))).toBe("100 war points for the Empire in the war region on naboo at 1 2");
    expect(worldId()).toMatch(/^w-[a-z0-9]{8}$/);
    // a character that answers by itself has an id an agent's channel can tell apart
    expect(worldId(Math.random, true)).toMatch(/^wv-[a-z0-9]{8}$/);
  });
});

describe("a lair keeps out of towns (#226)", () => {
  it("by the planet's map: a city's centre and the buildings a town has", () => {
    const map = [
      { name: "Mos Eisley", category: "city", x: 3500, z: -4800 },
      { name: "Mos Eisley", category: "cantina", x: 3468, z: -4855 },
      { name: "A cave", category: "poi", x: 0, z: 0 },
    ];
    expect(townNear(map, 3480, -4850)).toEqual({ name: "Mos Eisley", category: "cantina", metres: 13 });
    expect(townNear(map, 3900, -4800)).toEqual({ name: "Mos Eisley", category: "city", metres: 400 });
    expect(townNear(map, 4100, -4800)).toBeUndefined();
    // a point of interest is no town
    expect(townNear(map, 5, 5)).toBeUndefined();
  });
});

describe("a world change on the planetary map", () => {
  const tent = { kind: "object", template: "object/static/x.iff", planet: "naboo", x: 1, z: 2 };
  it("names its place and one of the game's map categories, and reads as part of the change", () => {
    const spec = checkWorldSpec({ ...tent, onMap: { name: " The fair ", category: "poi" } });
    expect(spec.onMap).toEqual({ name: "The fair", category: "poi" });
    expect(worldText(spec)).toBe('object/static/x.iff on naboo at 1 2; listed on the map as "The fair" (Point of interest)');
    expect(worldText(checkWorldSpec({ kind: "npc", mobile: "thug", planet: "naboo", x: 1, z: 2, onMap: { name: "The camp", category: "camp" } }))).toBe('thug on naboo at 1 2 (cannot be attacked, standing); listed on the map as "The camp" (Camp)');
    expect(checkWorld([{ ...tent, onMap: { name: "The fair", category: "poi" } }], "phase 1 world")[0]?.onMap?.category).toBe("poi");
    expect(checkWorldSpec(tent).onMap).toBeUndefined();
  });

  it("is refused for a category the planets' maps do not have, a missing name, and a push on the war", () => {
    const bad = (onMap: unknown) => () => checkWorldSpec({ ...tent, onMap });
    expect(bad({ name: "The fair", category: "disco" })).toThrow(/onMap category: one of the game's map categories \(bank, cantina, capitol/);
    expect(bad({ name: "The fair", category: "space" })).toThrow(/onMap category/);
    expect(bad({ name: "The fair" })).toThrow(/onMap category/);
    expect(bad({ category: "poi" })).toThrow(/onMap name: one line of 1 to 40 characters/);
    expect(bad({ name: "x".repeat(41), category: "poi" })).toThrow(/onMap name/);
    expect(bad("poi")).toThrow(/onMap: \{name, category\}/);
    expect(() => checkWorldSpec({ kind: "gcw", side: "rebel", points: 10, region: "gcw_region_naboo_1", onMap: { name: "x", category: "poi" } })).toThrow(/onMap is not for kind gcw/);
    expect(MAP_CATEGORIES).toContain("camp");
    expect(MAP_CATEGORIES).not.toContain("space");
  });
});
