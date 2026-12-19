import { describe, expect, it } from "vitest";
import { masterItemValue } from "./fit.js";
import { createLoot, LOOT_ROOT, LOOT_TABLES, lootCountMax, lootDelivery } from "./loot.js";
import stockTables from "./fixtures/stock-loot/tables.json";

const name = "creature/ris_armor_components:woolamander";
const typeTable = "loot_types/creature/ris_armor_components.tab";
const checkedRows = "crafting_loot/field_supplies";
const loot = (ref = checkedRows, required = "", items = "item_medpack") =>
  createLoot({
    read: async (path) => ({
      [`${LOOT_ROOT}/${typeTable}`]: `strRequiredItems\twoolamander\tgurk_king\r\ns\ts\ts\r\n${required}\t${ref}\tcollectible/bad\r\n`,
      [`${LOOT_ROOT}/loot_items/crafting_loot/field_supplies.tab`]: `strItemType\tparts\r\ns\ts\r\n${items}\titem_stimpack\r\n`,
    })[path],
    staticItemValue: async (name) => name === "item_unpriced" ? undefined : 0,
    refusal: async () => undefined,
  });

describe("loot tables", () => {
  it("reads the chosen band, follows nested columns, and uses the most valuable possible row", async () => {
    const catalog = loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:parts\titem_stimpack\r\nresource");
    expect(await catalog.check(name)).toEqual({ bound: { outcomes: { item_stimpack: 1000, resource: 0 }, worth: 1000 } });
    expect((await catalog.one(name)).state).toBe("known");
  });

  it.each([
    [loot(checkedRows, "item_required"), /required items/],
    [loot("collectible/items"), /unreviewed/],
    [loot("../crafting_loot/items"), /unreviewed/],
    [loot("crafting_loot/field_supplies:no_such_column"), /no readable loot item rows/],
    [loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:strItemType"), /recursive/],
    [loot(checkedRows, "", "loot_items/crafting_loot/missing:parts"), /no readable loot item rows/],
    [loot(checkedRows, "", "item_unpriced"), /value of item_unpriced could not be read/],
    [loot(checkedRows, "", "dynamic_test"), /unsupported item/],
    [loot(checkedRows, "", "object/tangible/quest/test.iff"), /unsupported item/],
  ])("rejects an unbounded or unreviewed table (%s)", async (catalog, why) => {
    expect(await catalog.check(name)).toEqual({ why: expect.stringMatching(why) });
  });

  it.each(["creature/unknown", "creature/RIS_armor_components:woolamander", "creature/ris_armor_components:rancor", "creature/x/ris_armor_components", "heroic/echo_base_wampa_boss"])(
    "does not accept unchecked table %s",
    async (id) => {
      expect(await loot().check(id)).toEqual({ why: expect.stringContaining("outside the reviewed loot catalog") });
    },
  );

  it("checks the outcomes, values and answer bounds of the five stock tables", async () => {
    const files: Readonly<Record<string, string>> = stockTables;
    const itemRows = new Map(files["master_item.tab"]!.split("\n").slice(2, -1).map((line) => {
      const cells = line.split("\t");
      return [cells[0], cells] as const;
    }));
    const catalog = createLoot({
      read: async (path) => files[path.slice(LOOT_ROOT.length + 1)],
      refusal: async () => undefined,
      staticItemValue: async (name) => masterItemValue(itemRows.get(name) ?? []),
    });
    const numbered = (base: string, count: number) => Array.from({ length: count }, (_, i) => base + String(i + 1).padStart(2, "0"));
    const pearls = numbered("item_junk_imitation_pearl_01_", 2);
    const weapons = ["carbine", "pistol", "rifle"].map((kind) => "weapon_" + kind + "_drop_lvl70_02_01");
    const consumables = (level: number) => ["agi", "con", "lck", "pre", "sta", "str"].map((stat) => "item_consumable_drop_" + stat + "_lvl" + level + "_01_02");
    const ris = (level: number, band: string, template: string) => [
      ...weapons, ...consumables(level), ...numbered("item_junk_creature_" + band + "_01_", 5), template,
    ];
    const expected = [
      { names: [...pearls, ...numbered("item_krayt_pearl_04_", 19)], worth: 1200, max: 50 },
      { names: [...pearls, ...numbered("item_krayt_pearl_04_", 5)], worth: 1200, max: 50 },
      { names: ["object/tangible/component/armor/feather_peko_albatross.iff"], worth: 1000, max: 37 },
      { names: ris(40, "41thru50", "object/tangible/component/armor/hide_gurk_king.iff"), worth: 8700, max: 41 },
      { names: ris(70, "71thru80", "object/tangible/component/armor/bone_fragment_woolamander_harrower.iff"), worth: 8700, max: 32 },
    ];
    for (const [i, table] of LOOT_TABLES.entries()) {
      const result = await catalog.check(table);
      const bound = "bound" in result ? result.bound : undefined;
      expect(bound, JSON.stringify(result)).toBeDefined();
      const stock = expected[i]!;
      expect(Object.keys(bound!.outcomes)).toEqual(stock.names.sort());
      expect(bound!.worth).toBe(stock.worth);
      expect(lootCountMax(table, 90, stock.names)).toBe(stock.max);
      if (table === name) {
        const rifle = "weapon_rifle_drop_lvl70_02_01";
        expect(bound!.outcomes[rifle]).toBe(8700);
        expect(lootDelivery(table, 2, { level: 90, outcomes: bound!.outcomes }, true,
          "rolled loot " + table + " L90 x1 of 2: 78=" + rifle, ["78"])).toEqual({ made: 1, value: 8700 });
      }
    }
  });

  it("does not settle ambiguous failures or mismatched ids", () => {
    const roll = { level: 25, outcomes: { item_medpack: 1000 } };
    expect(lootDelivery(name, 2, roll, false, "exception: roll interrupted")).toBeUndefined();
    expect(lootDelivery(name, 2, roll, false, "loot grant refused: inventory full")).toEqual({ made: 0, value: 0 });
    expect(lootDelivery(name, 2, roll, true, `rolled loot ${name} L25 x1 of 2: 78=item_medpack`, ["7"])).toBeUndefined();
    expect(lootDelivery(name, 2, roll, true, `rolled loot ${name} L25 x1 of 2: 78=item_medpack`, ["78"])).toEqual({ made: 1, value: 1000 });
  });
});
