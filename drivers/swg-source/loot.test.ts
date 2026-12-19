import { describe, expect, it } from "vitest";
import { createLoot, LOOT_ROOT, lootDelivery } from "./loot.js";

const name = "creature/ris_armor_components:woolamander";
const typeTable = "loot_types/creature/ris_armor_components.tab";
const checkedRows = "crafting_loot/field_supplies";
const loot = (ref = checkedRows, required = "", items = "item_medpack") =>
  createLoot({
    read: async (path) => ({
      [`${LOOT_ROOT}/${typeTable}`]: `strRequiredItems\twoolamander\tgurk_king\r\ns\ts\ts\r\n${required}\t${ref}\tcollectible/bad\r\n`,
      [`${LOOT_ROOT}/loot_items/crafting_loot/field_supplies.tab`]: `strItemType\tparts\r\ns\ts\r\n${items}\titem_stimpack\r\n`,
    })[path],
    refusal: async () => undefined,
  });

describe("loot tables", () => {
  it("reads the chosen band, follows nested columns, and uses the most valuable possible row", async () => {
    const catalog = loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:parts\titem_stimpack\r\nresource");
    expect(await catalog.check(name)).toEqual({ bound: { outcomes: ["item_stimpack", "resource"], worth: 1000 } });
    expect((await catalog.one(name)).state).toBe("known");
  });

  it.each([
    [loot(checkedRows, "item_required"), /required items/],
    [loot("collectible/items"), /unreviewed/],
    [loot("../crafting_loot/items"), /unreviewed/],
    [loot("crafting_loot/field_supplies:no_such_column"), /no readable loot item rows/],
    [loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:strItemType"), /recursive/],
    [loot(checkedRows, "", "loot_items/crafting_loot/missing:parts"), /no readable loot item rows/],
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

  it("does not settle ambiguous failures or mismatched ids", () => {
    const roll = { level: 25, outcomes: ["item_medpack"] };
    expect(lootDelivery(name, 2, roll, false, "exception: roll interrupted")).toBeUndefined();
    expect(lootDelivery(name, 2, roll, false, "loot grant refused: inventory full")).toEqual({ made: 0, value: 0 });
    expect(lootDelivery(name, 2, roll, true, `rolled loot ${name} L25 x1 of 2: 78=item_medpack`, ["7"])).toBeUndefined();
    expect(lootDelivery(name, 2, roll, true, `rolled loot ${name} L25 x1 of 2: 78=item_medpack`, ["78"])).toEqual({ made: 1, value: 1000 });
  });
});
