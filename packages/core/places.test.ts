// The planets' maps: a page as the game returns it, names and categories for a person, and the search.
import { describe, expect, it } from "vitest";
import { categoriesOf, categoryLabel, hasMap, MAP_EVAL_BODY, MAP_PAGE, parseMapPage, placeLine, placeName, searchMaps, type PlanetMap } from "./places.ts";

const PAGE = ["scene=tatooine total=5 from=0", "bank||3499|-4944|Mos Eisley", "cantina||3363|-4586|Lucky Despot", "trainer|trainer_medic|3340|-4700|@tatooine_region_names:mos_eisley", "poi||-5000|-2200|", "cloningfacility||3261|-4634|Mos Eisley ...(cut)"].join("\n");

const MAPS: PlanetMap[] = [
  { planet: "tatooine", read: "2026-12-16T12:00:00.000Z", places: parseMapPage(PAGE).places },
  {
    planet: "naboo",
    read: "2026-12-16T12:00:00.000Z",
    places: [
      { name: "Theed", category: "cantina", x: -5200, z: 4150 },
      { name: "Theed", category: "starport", x: -4860, z: 4160 },
    ],
  },
];

describe("a page of a planet's map", () => {
  it("is read into places, with a name for each", () => {
    const page = parseMapPage(PAGE);
    expect(page).toMatchObject({ planet: "tatooine", total: 5, from: 0 });
    expect(page.places).toEqual([
      { name: "Mos Eisley", category: "bank", x: 3499, z: -4944 },
      { name: "Lucky Despot", category: "cantina", x: 3363, z: -4586 },
      // a name the game could not look up is read from its key
      { name: "Mos Eisley", category: "trainer", sub: "trainer_medic", x: 3340, z: -4700 },
      // a place with no name is called by what it is
      { name: "Point of interest", category: "poi", x: -5000, z: -2200 },
      { name: "Mos Eisley ...(cut)", category: "cloningfacility", x: 3261, z: -4634 },
    ]);
    expect(parseMapPage("scene=naboo total=0 from=0\n").places).toEqual([]);
    expect(() => parseMapPage("ERROR no such class")).toThrow(/not a page of a map/);
  });

  it("asks only zones that can have one", () => {
    expect(["tatooine", "naboo", "yavin4", "kashyyyk_main"].every(hasMap)).toBe(true);
    expect(["database", "space_tatooine", "", "Bad Name"].some(hasMap)).toBe(false);
  });

  it("is asked for in a size the game does not cut", () => {
    expect(MAP_EVAL_BODY).toContain(`i < from + ${MAP_PAGE};`);
    expect(MAP_EVAL_BODY).toContain("getPlanetaryMapLocations(cat, sub)");
    // the body is Java: its newline is written \n inside quotes, never a line break in a string
    expect(MAP_EVAL_BODY).toContain(`from + "\\n");`);
  });
});

describe("names for a person", () => {
  it("calls a category by a plain name, and a new one by its own words", () => {
    expect([categoryLabel("cloningfacility"), categoryLabel("poi"), categoryLabel("terminal_bazaar"), categoryLabel("trainer_medic")]).toEqual(["Cloning facility", "Point of interest", "Bazaar terminal", "Trainer medic"]);
    expect(placeName("@tatooine_region_names:mos_eisley")).toBe("Mos Eisley");
    expect(placeName("  The Lucky Despot ")).toBe("The Lucky Despot");
  });

  it("lists the categories the maps hold", () => {
    expect(categoriesOf(MAPS)).toEqual([
      { id: "bank", label: "Bank", count: 1 },
      { id: "cantina", label: "Cantina", count: 2 },
      { id: "cloningfacility", label: "Cloning facility", count: 1 },
      { id: "poi", label: "Point of interest", count: 1 },
      { id: "starport", label: "Starport", count: 1 },
      { id: "trainer", label: "Trainer", count: 1 },
    ]);
  });
});

describe("looking for a place", () => {
  it("finds by a kind of place, by a name, by both, and by planet", () => {
    expect(searchMaps(MAPS, "cantina").map((p) => `${p.planet} ${p.name}`)).toEqual(["tatooine Lucky Despot", "naboo Theed"]);
    expect(searchMaps(MAPS, "mos eisley").map((p) => p.category)).toEqual(["bank", "trainer", "cloningfacility"]);
    expect(searchMaps(MAPS, "cantina theed")).toHaveLength(1);
    expect(searchMaps(MAPS, "medic")).toHaveLength(1);
    expect(searchMaps(MAPS, "cloning facility")).toHaveLength(1);
    expect(searchMaps(MAPS, "cantina", "naboo").map((p) => p.name)).toEqual(["Theed"]);
    expect(searchMaps(MAPS, "cantina naboo")).toHaveLength(1);
    expect(searchMaps(MAPS, "moisture farm")).toEqual([]);
  });

  it("writes a line an agent can copy the planet and coordinates from", () => {
    expect(placeLine({ planet: "tatooine", name: "Mos Eisley", category: "trainer", sub: "trainer_medic", x: 3340, z: -4700 })).toBe('Trainer, Trainer medic "Mos Eisley"  | planet tatooine, x 3340, z -4700');
  });
});
