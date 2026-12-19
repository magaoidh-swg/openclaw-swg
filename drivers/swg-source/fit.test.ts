// What fits a use and a place, and why (issue #557): the seven cases of the issue, each read from the game's own lines
// (the .tpf files, master_item.tab, the no-trade, region and city rank tables as SWG Source ships them, cut short) and
// answered with its decision, the reason of each step and the read-back.
import { describe, expect, it } from "vitest";
import { cityReach, decideFit, deliveryLine, deliveryOf, factoryOf, fitLines, parseRegions, regionsAt, siteStep, type SiteFacts } from "../../packages/core/fit.js";
import { unchecked, type PlaceVerdict } from "../../packages/core/placecheck.js";
import { createFit, MASTER_ITEM_TABLE } from "./fit.js";

const CRATE = "object/tangible/container/drum/large_plain_crate_s01.iff";
const BANK = "object/tangible/terminal/terminal_bank.iff";
const DEVICE = "object/intangible/vendor/generic_vendor_control_device.iff";
const BOX = "object/tangible/npe/npe_generic_uniform_box.iff";

const tab = (...rows: string[][]) => rows.map((r) => r.join("\t")).join("\r\n") + "\r\n";

// keyed by the path under the game's main folder; "data/…" files only need to be there (the compiled template the game loads)
const FILES: Record<string, string> = {
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/container/drum/large_plain_crate_s01.tpf": [
    "@base object/tangible/container/base/base_container.iff",
    "@class tangible_object_template 0",
    "@class object_template 8",
    'sharedTemplate = "object/tangible/container/drum/shared_large_plain_crate_s01.iff"',
    "moveFlags = [ MF_gm ]",
  ].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/container/base/base_container.tpf": ["@base object/tangible/base/tangible_base.iff", "@class tangible_object_template 0", 'scripts = ["item.container.base.base_container"]'].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/base/tangible_base.tpf": ["@class tangible_object_template 3", "volume=1", "moveFlags = [ MF_player ]"].join("\r\n"),
  "dsrc/sku.0/sys.shared/compiled/game/object/tangible/container/drum/shared_large_plain_crate_s01.tpf": ["@class tangible_object_template 0", "gameObjectType = GOT_misc_container"].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/terminal/terminal_bank.tpf": ["@base object/tangible/terminal/base/base_terminal.iff", "@class tangible_object_template 0", 'sharedTemplate = "object/tangible/terminal/shared_terminal_bank.iff"', 'scripts = +["terminal.bank","planet_map.map_loc"]'].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/terminal/base/base_terminal.tpf": ["@base object/tangible/base/tangible_base.iff", "@class tangible_object_template 0", "scripts = [ ]", "moveFlags = [ MF_gm ]"].join("\r\n"),
  "dsrc/sku.0/sys.shared/compiled/game/object/tangible/terminal/shared_terminal_bank.tpf": ["@class tangible_object_template 0", "gameObjectType = GOT_terminal_bank"].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/intangible/vendor/generic_vendor_control_device.tpf": ["@base object/intangible/base/intangible_base.iff", "@class intangible_object_template 0", "volume = 1", 'sharedTemplate = "object/intangible/vendor/shared_generic_vendor_control_device.iff"'].join("\r\n"),
  "dsrc/sku.0/sys.server/compiled/game/object/tangible/npe/npe_generic_uniform_box.tpf": ["@base object/tangible/base/tangible_base.iff", "@class tangible_object_template 0", 'objvars = +["noTrade" = 1]'].join("\r\n"),
  [MASTER_ITEM_TABLE]: tab(
    ["name", "template_name", "type", "unique", "required_level", "required_skill"],
    ["s", "s", "e(weapon=1,armor=2,item=3)[item]", "i[0]", "i", "s"],
    ["item_npe_uniform_crate_01_01", BOX, "", "1", "", ""],
  ),
  "dsrc/sku.0/sys.server/compiled/game/datatables/no_trade/no_trade_shared.tab": tab(["Object Template", "Comment"], ["s", "c"], ["item_npe_uniform_crate_01_01", ""]),
  "dsrc/sku.0/sys.server/compiled/game/datatables/no_trade/no_trade_removable.tab": tab(["Object Template", "Comment"], ["s", "c"]),
  "dsrc/sku.0/sys.server/compiled/game/datatables/region/region_tatooine.tab": tab(
    ["regionName", "geometry", "minX_or_centerX", "minZ_or_centerZ", "maxX_or_radius", "maxZ", "pvpType", "geographicalType", "minDifficultyType", "maxDifficultyType", "spawnableType", "missionType", "buildable", "municipal"],
    ["s", "e(rectangle=0,circle=1)[rectangle]", "f", "f", "f", "f", "e", "e", "i", "i", "e", "e", "b", "b"],
    ["@tatooine_region_names:world_spawner", "rectangle", "-8000", "-8000", "8000", "8000", "normal", "default", "10", "30", "default", "other", "1", "0"],
    ["@tatooine_region_names:bestine", "circle", "-1218", "-3688", "336", "", "normal", "city", "0", "0", "spawnFalse", "other", "0", "1"],
    ["@tatooine_region_names:storytellerblocked_sarlacc", "circle", "-6176", "-3372", "200", "", "normal", "default", "0", "0", "spawnFalse", "none", "0", "0"],
  ),
  "dsrc/sku.0/sys.server/compiled/game/datatables/city/city_rank.tab": tab(["RANK", "RADIUS", "POPULATION", "STRING"], ["i", "i", "i", "s"], ["1", "150", "5", "@city/city:rank1"], ["5", "450", "40", "@city/city:rank5"]),
};
const BUILT = new Set(["data/sku.0/sys.server/compiled/game/" + CRATE, "data/sku.0/sys.server/compiled/game/" + BANK, "data/sku.0/sys.server/compiled/game/" + DEVICE, "data/sku.0/sys.server/compiled/game/" + BOX, MASTER_ITEM_TABLE.replace(/^dsrc\//, "data/").replace(/\.tab$/, ".iff")]);

/** The point the made-up game says something of; every other one is open ground. */
const POINTS: Record<string, PlaceVerdict> = {
  // a lake: the place check says what is wrong, and that nothing good is near
  "tatooine 100 100": { state: "bad", x: 100, z: 100, reasons: ["under water (1.4 m deep)"], searched: true },
  // in a player's house: open ground by the check, within the bounds of a building under object/building/player/
  "tatooine 2000 2000": { state: "ok", x: 2000, z: 2000, unknown: [], building: { name: "player/player_house_tatooine_small_style_01", distance: 6, radius: 18 } },
};

function game(more: { files?: Record<string, string | undefined>; halls?: Array<{ name: string; x: number; z: number }>; noMap?: boolean } = {}) {
  const files = { ...FILES, ...more.files };
  const asked: string[] = [];
  const fit = createFit({
    mainPath: (relative) => relative,
    exec: async (cmd) => {
      asked.push(cmd.join(" "));
      const path = cmd[cmd.length - 1] ?? "";
      if (cmd[0] === "stat") return BUILT.has(path) ? { code: 0, stdout: "1797000000\n" } : { code: 1, stdout: "" };
      if (cmd[0] === "cat") {
        const text = files[path];
        return text === undefined ? { code: 1, stdout: "" } : { code: 0, stdout: text };
      }
      if (cmd[0] === "awk") {
        const text = files[path];
        if (text === undefined) return { code: 2, stdout: "" };
        const n = cmd.find((c) => c.startsWith("n="))?.slice(2);
        const c = Number(cmd.find((x) => x.startsWith("c="))?.slice(2));
        const hit = text.split("\r\n").slice(2).find((l) => l.split("\t")[c - 1] === n);
        return { code: 0, stdout: hit ? `${hit}\n` : "" };
      }
      return { code: 127, stdout: "" };
    },
    checkPlace: async (planet, x, z) => POINTS[`${planet} ${x} ${z}`] ?? { state: "ok", x, z, unknown: [] },
    cityHalls: async () => (more.noMap ? undefined : { read: "2026-12-19T06:00:00.000Z", halls: more.halls ?? [] }),
  });
  return { fit, asked };
}

const lines = async (name: string, use: "place" | "give", at?: { planet: string; x: number; z: number }, more?: Parameters<typeof game>[0]) => fitLines(await game(more).fit.answer(name, use, at));

describe("what fits, and why (issue #557)", () => {
  it("a harmless crate may be placed, with each step's reason and how it is read back", async () => {
    const text = await lines(CRATE, "place", { planet: "tatooine", x: 3470, z: -4850 });
    expect(text.split("\n")).toEqual([
      `[fit] ${CRATE}: may be placed`,
      `  name: yes: the game loads data/sku.0/sys.server/compiled/game/${CRATE}, built 2026-12-11 14:40 UTC`,
      "  factory: yes: the template itself: createObject makes it with every script its template lists (gm_bridge.java world, gm_bridge_player.java grant and prop)",
      "  use: yes: it is a container, which does nothing a player can take anything from; only staff can move it (moveFlags MF_gm)",
      "  place: yes: a player can stand at tatooine 3470, -4850, no player's building or city reaches it, and no region there blocks a story's props",
      "  read-back: yes: after it is placed, the service asks the planet's game server whether it holds the new object (world action=check answers alive=<id>). Its cell, exact position and owner tag are not read back: that needs a bridge verb that reads one object (not in bridge 9)",
    ]);
  });

  it("the same crate is not given: only staff could move it out of an inventory", async () => {
    expect((await lines(CRATE, "give")).split("\n")[0]).toBe(`[fit] ${CRATE}: refused (use: only staff can move it (moveFlags MF_gm): in an inventory the player could neither drop, trade nor use it)`);
  });

  it("a functioning terminal is refused, placed or given", async () => {
    expect((await lines(BANK, "place", { planet: "tatooine", x: 3470, z: -4850 })).split("\n")[0]).toBe(
      `[fit] ${BANK}: refused (use: it is a bank terminal (script terminal.bank): a working object, which would work for anyone who reaches it. Only scenery, containers and signs are placed outside the developer's mode)`,
    );
    expect((await lines(BANK, "give")).split("\n")[0]).toBe(`[fit] ${BANK}: refused (use: it is a bank terminal (script terminal.bank), which works from an inventory too: only the developer's mode gives one)`);
  });

  it("a control device is refused: a game system makes it, with its owner and state", async () => {
    const text = await lines(DEVICE, "give");
    expect(text.split("\n")[0]).toBe(
      `[fit] ${DEVICE}: refused (factory: a game system, in context: a datapad object (a control device, a schematic, a quest's internal object) is made by the system that owns it, which sets its owner, its state and its scripts (a vendor's control device: library/vendor_lib.java). The service cannot rebuild that, so it is neither placed nor given)`,
    );
    expect(await game().fit.giveRefusal("template", DEVICE)).toMatch(/^object\/intangible\/vendor\/generic_vendor_control_device\.iff is not given: a game system, in context/);
  });

  it("a private cell: a point within a player's building is refused", async () => {
    expect((await lines(CRATE, "place", { planet: "tatooine", x: 2000, z: 2000 })).split("\n")[0]).toBe(
      `[fit] ${CRATE}: refused (place: tatooine 2000, 2000 is within the bounds of player/player_house_tatooine_small_style_01, a player's building (6 m from its centre, its bounds reach 18 m): its cells and its lot are its owner's, and the service has no right there)`,
    );
  });

  it("a flooded point is refused with what the place check found", async () => {
    expect((await lines(CRATE, "place", { planet: "tatooine", x: 100, z: 100 })).split("\n")[0]).toBe(`[fit] ${CRATE}: refused (place: tatooine 100, 100 is under water (1.4 m deep); no good point within 40 m)`);
  });

  it("a city restriction: a player city, as far as a city can reach, and a region where the game blocks a story's props", async () => {
    const halls = [{ name: "Sandcrest", x: 3700, z: -4700 }];
    expect((await lines(CRATE, "place", { planet: "tatooine", x: 3470, z: -4850 }, { halls })).split("\n")[0]).toBe(
      `[fit] ${CRATE}: refused (place: tatooine 3470, -4850 is 275 m from the city hall of Sandcrest, a player city: its zoning is its mayor's (the game asks a player for zoning rights there, library/storyteller.java), and a city reaches up to 450 m (city_rank.tab), so the service keeps out of all of it)`,
    );
    expect((await lines(CRATE, "place", { planet: "tatooine", x: -6176, z: -3372 })).split("\n")[0]).toBe(
      `[fit] ${CRATE}: refused (place: tatooine -6176, -3372 is in the region @tatooine_region_names:storytellerblocked_sarlacc, where the game refuses a story's props (library/storyteller.java isInStorytellerBlockedRegion))`,
    );
    // a city of the game's own is no player's: a prop stands in its streets as its decorations do
    expect((await lines(CRATE, "place", { planet: "tatooine", x: -1218, z: -3688 })).split("\n")[4]).toBe(
      "  place: yes: a player can stand at tatooine -1218, -3688, no player's building or city reaches it, and no region there blocks a story's props; it is in Bestine, a city of the game's own, where its decorations stand too",
    );
  });

  it("what cannot be read is not known, and refused: a map never read, a region table that is not there, a template not built", async () => {
    expect((await lines(CRATE, "place", { planet: "tatooine", x: 3470, z: -4850 }, { noMap: true })).split("\n")[0]).toBe(
      `[fit] ${CRATE}: not known: refused (place: the map of tatooine has not been read, so whether a player city stands at tatooine 3470, -4850 is not known)`,
    );
    expect((await lines(CRATE, "place", { planet: "naboo", x: 1, z: 1 })).split("\n")[0]).toBe(`[fit] ${CRATE}: not known: refused (place: the region table of naboo could not be read, so whether the game blocks a story's props at naboo 1, 1 is not known)`);
    const unbuilt = "object/tangible/container/drum/large_plain_crate_s02.iff";
    const text = await lines(unbuilt, "place", undefined, { files: { [`dsrc/sku.0/sys.server/compiled/game/${unbuilt.replace(/\.iff$/, ".tpf")}`]: FILES[`dsrc/sku.0/sys.server/compiled/game/${CRATE.replace(/\.iff$/, ".tpf")}`] } });
    expect(text.split("\n")[0]).toBe(`[fit] ${unbuilt}: not known: refused (name: ${unbuilt} has a source file, but its compiled template could not be found, so whether this build has it is not known)`);
    expect((await lines("object/tangible/made_up/nothing.iff", "place")).split("\n")[0]).toBe("[fit] object/tangible/made_up/nothing.iff: refused (name: the game has neither a compiled template nor a source file object/tangible/made_up/nothing.iff: look the name up with catalog kind=template)");
  });

  it("a static item is given through its factory, which says it is unique and cannot be traded; its bare template points to it", async () => {
    const text = await lines("item_npe_uniform_crate_01_01", "give");
    expect(text.split("\n").slice(0, 4)).toEqual([
      "[fit] item_npe_uniform_crate_01_01: may be given",
      `  name: yes: master_item.tab has the row item_npe_uniform_crate_01_01 (template ${BOX}); the game loads data/sku.0/sys.server/compiled/game/datatables/item/master_item/master_item.iff, built 2026-12-11 14:40 UTC`,
      "  factory: yes: the static item factory: its master_item.tab row names the template, and the factory adds the row's scripts, objvars, charges and the no-trade mark (library/static_item.java)",
      "  use: yes: the factory makes it with what its row says; unique: a character holds one, and the factory makes no second; the factory marks it noTrade (no_trade tables): the one who holds it cannot trade it",
    ]);
    expect((await lines(BOX, "give")).split("\n")[2]).toBe(`  factory: yes: the template itself, made in an inventory by createObject (gm_bridge_player.java grant). A bare template skips the factory's work: master_item.tab makes it as item_npe_uniform_crate_01_01, so give kind=static_item name=item_npe_uniform_crate_01_01 instead`);
    expect((await lines(BOX, "give")).split("\n")[3]).toBe("  use: yes: it is scenery, and a player can move it (moveFlags MF_player); it cannot be traded (objvar noTrade)");
    expect((await lines("item_npe_uniform_crate_01_01", "place")).split("\n")[0]).toBe(`[fit] item_npe_uniform_crate_01_01: refused (use: a static item is given, not placed: to place its object use its template ${BOX} (catalog kind=fit query=${BOX} use=place))`);
    expect((await lines("item_no_such_thing", "give")).split("\n")[0]).toBe("[fit] item_no_such_thing: refused (name: master_item.tab has no row item_no_such_thing: look the name up with catalog kind=item)");
  });

  it("a partial batch is recorded as what the game made, and says how to give the rest", () => {
    const d = deliveryOf(5, true, "granted template object/tangible/npe/npe_generic_uniform_box.iff x2 of 5 (inventory full or create failed)", ["11", "12"]);
    expect(d).toEqual({ asked: 5, made: 2, state: "partial" });
    expect(deliveryLine(d, "template x", "kira")).toBe("partial: the game made 2 of 5 template x for kira (an inventory that is full, or an object the game could not make); only 2 are recorded as given. Do not send the whole grant again: if the rest is still wanted, grant count=3 once there is room");
    expect(deliveryOf(2, true, "granted static_item item_x x2", ["1", "2"]).state).toBe("whole");
    expect(deliveryOf(2, true, "done", undefined).state).toBe("unsaid");
    expect(deliveryOf(2, false, "the inventory is full", undefined)).toEqual({ asked: 2, made: 0, state: "none" });
  });
});

describe("the rules without a game", () => {
  it("names a factory by the shape of the name", () => {
    expect([CRATE, "object/static/structure/general/camp_tent_s01.iff", "weapon_pistol_02_01", DEVICE, "object/mobile/tusken_raider.iff", "object/building/player/player_house.iff", "object/weapon/ranged/pistol/pistol_d18.iff", "not a name!"].map(factoryOf)).toEqual(["world_object", "world_object", "static_item", "intangible", "creature", "structure", "template", "none"]);
  });

  it("reads the region and city tables as the game ships them", () => {
    const rows = parseRegions(FILES["dsrc/sku.0/sys.server/compiled/game/datatables/region/region_tatooine.tab"] ?? "");
    expect(rows.map((r) => [r.name.split(":")[1], r.shape, r.municipal, r.buildable])).toEqual([
      ["world_spawner", "rectangle", false, true],
      ["bestine", "circle", true, false],
      ["storytellerblocked_sarlacc", "circle", false, false],
    ]);
    expect(regionsAt(rows, -1218, -3500).map((r) => r.name.split(":")[1])).toEqual(["world_spawner", "bestine"]);
    expect(cityReach(FILES["dsrc/sku.0/sys.server/compiled/game/datatables/city/city_rank.tab"] ?? "")).toBe(450);
    expect(cityReach("nothing")).toBeUndefined();
  });

  it("refuses a site whose stand check could not be made, and allows only when every step says yes", () => {
    const site: SiteFacts = { planet: "tatooine", x: 1, z: 2, verdict: unchecked(1, 2, "no game server runs tatooine"), regions: [], cityHalls: [], cityReach: 450 };
    expect(siteStep(site)).toEqual({ step: "site", answer: "unknown", why: "whether a player can stand at tatooine 1, 2 is not known: no game server runs tatooine" });
    expect(decideFit("x", "place", [{ step: "name", answer: "yes", why: "" }]).decision).toBe("allowed");
    expect(decideFit("x", "place", [{ step: "name", answer: "unknown", why: "" }]).decision).toBe("refused");
  });
});
