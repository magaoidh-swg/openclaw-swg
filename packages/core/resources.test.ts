// The resource report's rules: what the queries select, a reading from their answer, days left,
// what is rare, what changed between two readings, the floor of three, and the guard on grant.
import { describe, expect, it } from "vitest";
import {
  A_FEW,
  attributeLabel,
  changesBetween,
  changeSentence,
  countWord,
  daysLeft,
  floored,
  isRare,
  isResourceCrate,
  marketText,
  parseAttributes,
  parseClasses,
  parseReading,
  parseSeeds,
  planetReport,
  rarity,
  RESOURCE_QUERIES,
  ResourceProblem,
  resourceScript,
  situationLines,
  topTenth,
  typeReport,
  typeViews,
} from "./resources.ts";
import { answer, DISTRIBUTION_TAB, GAME_TIME, LOWPET, madeUpGame, OXAXIS, QUADRENE, TREE_TAB, VENDU } from "./resources.fixture.ts";

const AT = "2026-12-16T12:00:00.000Z";
const NOW = Date.parse(AT) + 5 * 60_000;
const classes = parseClasses(TREE_TAB, DISTRIBUTION_TAB);
const read = (game = madeUpGame(), at = AT) => parseReading(answer(game), at);

describe("the queries", () => {
  const all = RESOURCE_QUERIES.map((q) => q.sql).join("\n");

  it("select no owner, no seller, no name of a vendor and no position", () => {
    // An owner or a seller is counted inside the database and never selected.
    for (const column of ["owner_id", "creator_id"]) {
      for (const use of all.match(new RegExp(`\\S*${column}\\S*`, "g")) ?? []) expect(use).toMatch(/^[ta]\.(owner_id|creator_id)\)$/);
      expect(all).toContain(`count(distinct ${column === "owner_id" ? "t" : "a"}.${column}) >= 3`);
    }
    for (const never of ["location_name", "auction_locations", "item_name", "user_description", "object_name", "o.x", "o.z", "players", "bidder_id"]) expect(all).not.toContain(never);
  });

  it("send a count or a price only when three owners stand behind it", () => {
    const harvesters = RESOURCE_QUERIES.find((q) => q.tag === "H")!.sql;
    expect(harvesters).toContain("to_char(case when count(distinct t.owner_id) >= 3 then count(*) end)");
    const market = RESOURCE_QUERIES.find((q) => q.tag === "M")!.sql;
    expect(market.match(/case when count\(distinct a\.creator_id\) >= 3 then/g)).toHaveLength(4);
    // every aggregate of the market is behind the floor
    expect(market.replace(/case when count\(distinct a\.creator_id\) >= 3 then [^|]*? end\)/g, "")).not.toMatch(/count\(|min\(|max\(|median\(/);
  });

  it("are read-only statements, one line each, run in one read-only transaction", () => {
    for (const q of RESOURCE_QUERIES) {
      expect(q.sql).toMatch(/^select /);
      expect(q.sql).not.toMatch(/[;\n]|\b(insert|update|delete|merge|drop|alter|create|grant|begin|execute)\b/i);
      expect(q.expect.length).toBeGreaterThan(10);
    }
    const script = resourceScript().split("\n");
    expect(script.slice(0, 3)).toEqual(["set heading off feedback off pagesize 0 linesize 4000 trimspool on trimout on tab off verify off", "whenever sqlerror exit 1", "set transaction read only;"]);
    expect(script.slice(3, 3 + RESOURCE_QUERIES.length)).toEqual(RESOURCE_QUERIES.map((q) => `${q.sql};`));
    expect(script.slice(-3)).toEqual(["rollback;", "exit", ""]);
  });

  it("take live types from the game's clock and leave out the recycled and the space resources", () => {
    const types = RESOURCE_QUERIES.find((q) => q.tag === "R")!.sql;
    expect(types).toContain("r.depleted_timestamp > c.last_save_time and r.resource_name not like '@%'");
    expect(RESOURCE_QUERIES.find((q) => q.tag === "M")!.sql).toContain("bitand(a.active, 1) = 1 and a.buy_now_price > 0 and c.quantity > 0");
    expect(RESOURCE_QUERIES.find((q) => q.tag === "H")!.sql).toContain("o.deleted = 0 and i.activated = 'Y'");
  });
});

describe("a reading", () => {
  it("is parsed from the answer: the clock, the types with their planets and attributes, harvesters and the market", () => {
    const r = read();
    expect(r).toMatchObject({ at: AT, gameTime: GAME_TIME, saveAge: 240 });
    expect(r.types.map((t) => t.name)).toEqual(["Oxaxis", "Vendu", "Lowpet"]);
    expect(r.types[0]).toEqual({ id: OXAXIS.id, name: "Oxaxis", class: "iron_kammris", ends: OXAXIS.ends, planets: ["naboo", "tatooine"], attributes: [["res_decay_resist", 900], ["res_quality", 962], ["res_cold_resist", 700]] });
    // a harvester of a type that is not live is left out
    expect(r.harvesters).toEqual([
      { planet: "naboo", type: OXAXIS.id, count: 14 },
      { planet: "tatooine", type: OXAXIS.id, count: null },
    ]);
    expect(r.market).toEqual([
      { type: OXAXIS.id, lots: 6, low: 4, median: 5.25, high: 9.5 },
      { type: VENDU.id, lots: null },
    ]);
  });

  it("reads what the game packs: attributes and the planets' ids", () => {
    expect(parseAttributes("res_quality 962:res_decay_resist 400:")).toEqual([["res_quality", 962], ["res_decay_resist", 400]]);
    expect(parseAttributes(" ")).toEqual([]);
    expect(parseSeeds("10000003 1804289383:10000004 -77:")).toEqual(["10000003", "10000004"]);
    expect(parseSeeds(" ")).toEqual([]);
  });

  it("passes over what sqlplus adds, a type that has ended and a planet it does not know; prices under one credit are read", () => {
    const game = madeUpGame();
    game.types.push({ id: "20000050", name: "Gone", class: "iron_kammris", ends: GAME_TIME - 5, attributes: " ", planets: ["naboo"] });
    game.market = [[OXAXIS.id, "3", ".5", ".75", "1"]];
    const text = `Session altered.\r\n${answer(game).replace(/\n/g, "\r\n")}\nR|20000051|Nowhere|iron_kammris|${GAME_TIME + 100}| |99 1:\n`;
    const r = parseReading(text, AT);
    expect(r.types.map((t) => t.name)).toEqual(["Oxaxis", "Vendu", "Lowpet", "Nowhere"]);
    expect(r.types.at(-1)).toMatchObject({ planets: [], attributes: [] });
    expect(r.market).toEqual([{ type: OXAXIS.id, lots: 3, low: 0.5, median: 0.75, high: 1 }]);
  });

  it("is refused when the answer has no clock, or was cut short", () => {
    expect(() => parseReading("ORA-00942: table or view does not exist\n", AT)).toThrow(ResourceProblem);
    expect(() => parseReading(answer(madeUpGame(), true), AT)).toThrow(/cut short/);
    expect(() => parseReading("", AT)).toThrow(/without its clock/);
  });

  it("has no save age when the game never wrote one", () => {
    expect(parseReading("C|400000000|\nE|\n", AT).saveAge).toBeUndefined();
  });
});

describe("the floor of three", () => {
  it("keeps a number only when the database sent one, and never one under three", () => {
    expect(floored(14)).toBe(14);
    expect(floored(3)).toBe(3);
    expect(floored(undefined)).toBeNull();
    // the query never sends these; the service would not keep them either
    expect(floored(2)).toBeNull();
    expect(floored(1)).toBeNull();
    expect(countWord(null)).toBe(A_FEW);
    expect(countWord(14)).toBe("14");
  });

  it("shows no price with a few listings, even if the answer held one", () => {
    const game = madeUpGame();
    game.market = [[OXAXIS.id, "2", "4", "5", "6"], [VENDU.id, "", "4", "5", "6"]];
    expect(read(game).market).toEqual([{ type: OXAXIS.id, lots: null }, { type: VENDU.id, lots: null }]);
    const views = typeViews(read(game), classes);
    expect(views[0]?.market).toEqual({ lots: A_FEW });
    expect(marketText(views[0]?.market)).toBe("a few listings (fewer than 3 sellers: no prices are shown)");
    expect(marketText(undefined)).toBe("nothing on offer");
  });
});

describe("days left", () => {
  it("are days of the game's clock, by the server's time scale", () => {
    expect(daysLeft(OXAXIS, GAME_TIME)).toBe(6.5);
    expect(daysLeft(LOWPET, GAME_TIME)).toBe(1.5);
    // a server whose resources live by the hour
    expect(daysLeft({ ends: GAME_TIME + 7200 }, GAME_TIME, 3600)).toBe(2);
    expect(daysLeft({ ends: GAME_TIME - 10 }, GAME_TIME)).toBe(0);
    expect(daysLeft(OXAXIS, GAME_TIME, 0)).toBe(6.5);
  });

  it("stand still while the game is down: the same clock gives the same days, whenever it is read", () => {
    const first = read(madeUpGame(), AT);
    const later = read({ ...madeUpGame(), saveAge: 240 + 3 * 86_400 }, "2026-12-19T12:00:00.000Z");
    expect(typeViews(later, classes)[0]?.daysLeft).toBe(typeViews(first, classes)[0]?.daysLeft);
    expect(changesBetween(first, later)).toEqual([]);
  });
});

describe("the classes and what is rare", () => {
  it("are read from the game's two tables, with their Windows line endings and quoted lists", () => {
    expect([...classes.keys()]).toEqual(["iron_kammris", "fiberplast_naboo", "petrochem_inert_polymer"]);
    expect(classes.get("iron_kammris")).toEqual({ name: "iron_kammris", label: "Kammris Iron", planets: ["naboo", "tatooine", "lok"], spawns: true, ranges: { res_decay_resist: [886, 1000], res_quality: [1, 1000], res_cold_resist: [670, 800] } });
    expect(classes.get("fiberplast_naboo")?.planets).toEqual(["naboo"]);
    expect(parseClasses("", "").size).toBe(0);
    expect(parseClasses("not a table", DISTRIBUTION_TAB).size).toBe(0);
  });

  it("says which classes the game makes types of: the tree's leaves, and none that only recycling makes", () => {
    const head = ["INDEX", "ENUM", "CLASS 1", "CLASS 2", "CLASS 3", "Recycled"];
    const tree = [head.join("\t"), head.map(() => "s").join("\t"), "1\tmetal\tMetal\t\t\t", "2\tiron\t\tIron\t\t", "3\tiron_kammris\t\t\tKammris Iron\t", "4\tiron_smelted\t\t\tSmelted Iron\t1", "5\tgas\tGas\t\t\t", ""].join("\r\n");
    const made = parseClasses(tree, "");
    expect([...made.values()].map((c) => [c.name, c.label, c.spawns])).toEqual([
      ["metal", "Metal", false],
      ["iron", "Iron", false],
      ["iron_kammris", "Kammris Iron", true],
      ["iron_smelted", "Smelted Iron", false],
      ["gas", "Gas", true],
    ]);
  });

  it("top tenth: of the class's range, and a range of one value has none", () => {
    expect(topTenth(901, 1, 1000)).toBe(true);
    expect(topTenth(900, 1, 1000)).toBe(false);
    expect(topTenth(787, 670, 800)).toBe(true);
    expect(topTenth(786, 670, 800)).toBe(false);
    expect(topTenth(200, 200, 200)).toBe(false);
  });

  it("a type is rare for an attribute in the top tenth, or for a class of one planet", () => {
    const [oxaxis, vendu, lowpet] = read().types;
    expect(rarity(oxaxis!, classes)).toEqual({ onePlanet: false, top: [["res_quality", 962]] });
    expect(rarity(vendu!, classes)).toEqual({ onePlanet: true, top: [] });
    expect(rarity(lowpet!, classes)).toEqual({ onePlanet: false, top: [] });
    expect([oxaxis, vendu, lowpet].map((t) => isRare(rarity(t!, classes)))).toEqual([true, true, false]);
    // a class the tables do not have: nobody knows
    expect(rarity({ ...oxaxis!, class: "made_up" }, classes)).toBeUndefined();
    expect(isRare(undefined)).toBe(false);
    expect(attributeLabel("res_decay_resist")).toBe("decay resistance");
    expect(attributeLabel("entangle_resistance")).toBe("entangle resistance");
  });
});

describe("what changed since the last reading", () => {
  it("nothing, when there was no reading before or nothing moved", () => {
    expect(changesBetween(undefined, read())).toEqual([]);
    expect(changesBetween(read(), read())).toEqual([]);
  });

  it("a type ended and another of its class followed it", () => {
    const next = madeUpGame();
    next.gameTime = GAME_TIME + 7 * 86_400;
    next.types = [VENDU, QUADRENE];
    const changes = changesBetween(read(), read(next));
    expect(changes).toEqual([
      { kind: "arrived", name: "Quadrene", class: "iron_kammris", planets: ["tatooine"], daysLeft: 13 },
      { kind: "ended", name: "Oxaxis", class: "iron_kammris", planets: ["naboo", "tatooine"], followed: ["Quadrene"] },
      { kind: "ended", name: "Lowpet", class: "petrochem_inert_polymer", planets: ["lok", "naboo"], followed: [] },
    ]);
    expect(changes.map((c) => changeSentence(c, classes.get(c.class)?.label))).toEqual([
      "Quadrene, a Kammris Iron, arrived on tatooine with about 13 days.",
      "Oxaxis, a Kammris Iron, ended on naboo, tatooine. Quadrene followed it.",
      "Lowpet, a Polymer, ended on lok, naboo. Nothing has followed it yet.",
    ]);
  });

  it("a lowest asking price that moved by more than a third, up or down, and not one that moved by less", () => {
    const priced = (low: string) => {
      const game = madeUpGame();
      game.market = [[OXAXIS.id, "6", low, "9", "9.5"]];
      return read(game);
    };
    expect(changesBetween(priced("4"), priced("5"))).toEqual([]);
    expect(changesBetween(priced("3"), priced("4"))).toEqual([]);
    expect(changesBetween(priced("4"), priced("6"))).toEqual([{ kind: "price", name: "Oxaxis", class: "iron_kammris", planets: ["naboo", "tatooine"], from: 4, to: 6 }]);
    const fell = changesBetween(priced("6"), priced("3.5"));
    expect(fell.map((c) => changeSentence(c))).toEqual(["The lowest asking price of Oxaxis, a iron_kammris, fell from 6 to 3.50 credits a unit."]);
    // a price nobody was shown is not a change
    const few = madeUpGame();
    few.market = [[OXAXIS.id, "", "", "", ""]];
    expect(changesBetween(priced("4"), read(few))).toEqual([]);
    expect(changesBetween(read(few), priced("40"))).toEqual([]);
  });
});

describe("the report", () => {
  const reading = read();
  const views = typeViews(reading, classes);

  it("a planet: its live types, the ones that leave first on top, counts and prices behind the floor", () => {
    const text = planetReport(views, "naboo", reading, NOW);
    expect(text.split("\n")[0]).toBe("Resources on naboo: 3 live type(s). Read 2026-12-16T12:00Z, 5 min ago. The game had last saved 4 min before that. Days left are an estimate: they are days of the game's clock, which stands still while the game is down.");
    expect(text).toContain("  Lowpet  Polymer (petrochem_inert_polymer)  about 1.5 days left  LEAVING\n    harvesters here: none saved; on offer: nothing on offer");
    expect(text).toContain("  Oxaxis  Kammris Iron (iron_kammris)  about 6.5 days left  RARE: top tenth of its class in quality 962\n    harvesters here: 14; on offer: 6 listings, 4 to 9.50 credits a unit, median 5.25");
    expect(text).toContain("  Vendu  Nabooian Fiberplast (fiberplast_naboo)  about 12 days left  RARE: its class is found on one planet only\n    harvesters here: none saved; on offer: a few listings (fewer than 3 sellers: no prices are shown)");
    expect(text.indexOf("Lowpet")).toBeLessThan(text.indexOf("Oxaxis"));
    expect(text.indexOf("Oxaxis")).toBeLessThan(text.indexOf("Vendu"));
    // on Tatooine the same type has harvesters of one or two owners
    expect(planetReport(views, "tatooine", reading, NOW)).toContain("harvesters here: a few;");
    expect(planetReport(views, "naboo", reading, NOW, "IRON")).toMatch(/^Resources on naboo matching "iron": 1 live type\(s\)/);
    expect(planetReport(views, "endor", reading, NOW)).toContain("The report has no planet named endor. It has: lok, naboo, tatooine.");
  });

  it("one type in full, and nothing for a name that is not live", () => {
    expect(typeReport(views, "oxaxis", reading, NOW)).toBe(
      [
        "Oxaxis: Kammris Iron (iron_kammris). Read 2026-12-16T12:00Z, 5 min ago. The game had last saved 4 min before that. Days left are an estimate: they are days of the game's clock, which stands still while the game is down.",
        "  on: naboo, tatooine",
        "  about 6.5 days left",
        "  attributes: decay resistance 900, quality 962 (top tenth), cold resistance 700",
        "  rare: top tenth of its class in quality 962",
        "  harvesters running: naboo 14, tatooine a few",
        "  on offer: 6 listings, 4 to 9.50 credits a unit, median 5.25",
      ].join("\n"),
    );
    expect(typeReport(views, "Quadrene", reading, NOW)).toBeUndefined();
    // without the game's tables, rare is not known and the class is named as the database has it
    expect(typeReport(typeViews(reading, new Map()), "Vendu", reading, NOW)).toContain("Vendu: fiberplast_naboo (fiberplast_naboo).");
    expect(typeReport(typeViews(reading, new Map()), "Vendu", reading, NOW)).toContain("rare: not known (the game's resource tables could not be read)");
  });

  it("says so when the game did not save between two readings", () => {
    expect(planetReport(views, "naboo", { ...reading, stands: true }, NOW)).toContain("The game did not save between the last two readings: it may be down, and its clock, which the days are counted on, stands still while it is.");
  });

  it("gives the situation report two lines for a planet, and none where nothing lives", () => {
    expect(situationLines(views, "naboo")).toEqual([
      "rare and present: Oxaxis (Kammris Iron, quality in the top tenth); Vendu (Nabooian Fiberplast, found on this planet only)",
      "about to leave: Lowpet (Polymer, about 1.5 days)",
    ]);
    expect(situationLines(views, "tatooine")).toEqual(["rare and present: Oxaxis (Kammris Iron, quality in the top tenth)", "about to leave: nothing"]);
    expect(situationLines(views, "endor")).toEqual([]);
  });

  it("names no owner and no seller: a view holds only what the queries sent", () => {
    expect(Object.keys(views[0]!).sort()).toEqual(["attributes", "class", "daysLeft", "harvesters", "label", "leaving", "market", "name", "planets", "rare"]);
  });
});

describe("a crate of a resource", () => {
  it("is a template under object/resource_container/, however it is written", () => {
    expect(isResourceCrate({ kind: "template", name: "object/resource_container/inorganic_minerals.iff" })).toBe(true);
    expect(isResourceCrate({ kind: "template", name: " /Object/Resource_Container/energy_gas.iff " })).toBe(true);
    expect(isResourceCrate({ kind: "template", name: "object/tangible/quest/quest_start/terminal.iff" })).toBe(false);
    expect(isResourceCrate({ kind: "static_item", name: "object/resource_container/inorganic_minerals.iff" })).toBe(false);
    expect(isResourceCrate({ kind: "credits", count: 5 })).toBe(false);
    expect(isResourceCrate({})).toBe(false);
  });
});
