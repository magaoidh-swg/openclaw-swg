import { describe, expect, it } from "vitest";
import { parseEventLine } from "./bridge.js";
import { masterItemLoot } from "./fit.js";
import { createLoot, LOOT_ROOT, LOOT_TABLES, lootCountMax, lootDelivery } from "./loot.js";
import stockTables from "./fixtures/stock-loot/tables.json";

const name = "creature/ris_armor_components:woolamander";
const typeTable = "loot_types/creature/ris_armor_components.tab";
const outcome = (unitValue: number, maxUnits = 1, stacks = false) => ({ unitValue, maxUnits, stacks });
const checkedRows = "crafting_loot/field_supplies";
const loot = (ref = checkedRows, required = "", items = "item_medpack") =>
  createLoot({
    read: async (path) => ({
      [`${LOOT_ROOT}/${typeTable}`]: `strRequiredItems\twoolamander\tgurk_king\r\ns\ts\ts\r\n${required}\t${ref}\tcollectible/bad\r\n`,
      [`${LOOT_ROOT}/loot_items/crafting_loot/field_supplies.tab`]: `strItemType\tparts\r\ns\ts\r\n${items}\titem_stimpack\r\n`,
    })[path],
    staticItemLoot: async (name) => name === "item_unpriced" ? undefined : { value: 0, maxUnits: 1, stacks: false },
    refusal: async () => undefined,
  });

describe("loot tables", () => {
  it("reads the chosen band, follows nested columns, and uses the most valuable possible row", async () => {
    const catalog = loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:parts\titem_stimpack\r\nresource");
    expect(await catalog.check(name)).toEqual({ bound: { outcomes: { item_stimpack: outcome(1000), resource: outcome(0, 0) }, worth: 1000 } });
    expect((await catalog.one(name)).state).toBe("known");
  });

  it.each([
    [loot(checkedRows, "item_required"), /required items/],
    [loot("collectible/items"), /unreviewed/],
    [loot("../crafting_loot/items"), /unreviewed/],
    [loot("crafting_loot/field_supplies:no_such_column"), /no readable loot item rows/],
    [loot(checkedRows, "", "loot_items/crafting_loot/field_supplies:strItemType"), /recursive/],
    [loot(checkedRows, "", "loot_items/crafting_loot/missing:parts"), /no readable loot item rows/],
    [loot(checkedRows, "", "item_unpriced"), /value or charges of item_unpriced could not be read/],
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
      staticItemLoot: async (name) => masterItemLoot(itemRows.get(name) ?? []),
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
      { names: ["object/tangible/component/armor/feather_peko_albatross.iff"], worth: 8000, max: 34 },
      { names: ris(40, "41thru50", "object/tangible/component/armor/hide_gurk_king.iff"), worth: 8700, max: 38 },
      { names: ris(70, "71thru80", "object/tangible/component/armor/bone_fragment_woolamander_harrower.iff"), worth: 8700, max: 30 },
    ];
    for (const [i, table] of LOOT_TABLES.entries()) {
      const result = await catalog.check(table);
      const bound = "bound" in result ? result.bound : undefined;
      expect(bound, JSON.stringify(result)).toBeDefined();
      const stock = expected[i]!;
      expect(Object.keys(bound!.outcomes)).toEqual(stock.names.sort());
      expect(bound!.worth).toBe(stock.worth);
      expect(lootCountMax(table, 90, stock.names)).toBe(stock.max);
      for (const key of stock.names) {
        const cells = itemRows.get(key);
        const units = key.endsWith(".iff") ? 8 : key.startsWith("item_consumable_drop_") ? 3 : 1;
        const value = Math.max(1000, Number(cells?.[9] || 0));
        expect(bound!.outcomes[key]).toEqual(outcome(value, units, /^(item_junk_|item_consumable_drop_)/.test(key)));
        expect(value * units).toBeLessThanOrEqual(bound!.worth);
        expect(lootDelivery(table, 2, { level: 90, outcomes: bound!.outcomes }, true,
          `rolled loot ${table} L90 x1 of 2: 78=${key}:${units}`, ["78"])).toEqual({
          drops: [{ id: "78", outcome: key, units, stacks: bound!.outcomes[key]!.stacks }],
          value: value * units,
        });
      }
    }
  });

  const roll = { level: 25, outcomes: { item_medpack: outcome(1000, 3, true), resource: outcome(0, 0) } };
  const head = `rolled loot ${name} L25 x1 of 2:`;

  it.each([
    "78=item_medpack",
    "78=item_medpack:0",
    "78=item_medpack:04",
    "78=item_medpack:4",
    "78=item_medpack:-1",
    "78=item_medpack:1.5",
    "78=item_medpack:1e0",
    "78=item_medpack:999999",
    "78=item_medpack:1:3",
    "78=item_medpack:1=3",
    "78=item_medpack:1\n",
    "78=item_medpack:1 ",
    "78=resource:1",
    "78=item_unknown:1",
    "79=item_medpack:1",
    "0=item_medpack:1",
  ])("rejects a malformed or mismatched pair (%s)", (pair) => {
    expect(lootDelivery(name, 2, roll, true, `${head} ${pair}`, ["78"])).toBeUndefined();
  });

  it("accepts repeated and missing ids in order, and prices every unit", () => {
    const pairs = "78=item_medpack:3 78=item_medpack:2 0=item_medpack:1";
    const detail = `rolled loot ${name} L25 x3 of 3: ${pairs}`;
    expect(lootDelivery(name, 3, roll, true, detail, ["78", "0", "78"])).toBeUndefined();
    expect(lootDelivery(name, 3, roll, true, detail, ["78", "78", "0"])).toEqual({
      drops: [
        { id: "78", outcome: "item_medpack", units: 3, stacks: true },
        { id: "78", outcome: "item_medpack", units: 2, stacks: true },
        { id: "0", outcome: "item_medpack", units: 1, stacks: true },
      ],
      value: 6000,
    });
  });

  it("requires the wire object array even when nothing was made", () => {
    const detail = `rolled loot ${name} L25 x0 of 2:`;
    for (const objects of [undefined, [null], [0], ["bad"]]) {
      const event = parseEventLine(JSON.stringify({ type: "result", ok: true, detail, objects }))!;
      expect(lootDelivery(name, 2, roll, event.ok, event.detail, event.objects)).toBeUndefined();
    }
  });

  it("settles an empty roll or an explicit pre-roll refusal", () => {
    expect(lootDelivery(name, 2, roll, false, "exception: roll interrupted", [])).toBeUndefined();
    expect(lootDelivery(name, 2, roll, false, "loot grant refused: inventory full", [])).toEqual({ drops: [], value: 0 });
    expect(lootDelivery(name, 2, roll, true, `rolled loot ${name} L25 x0 of 2:`, [])).toEqual({ drops: [], value: 0 });
  });
});
