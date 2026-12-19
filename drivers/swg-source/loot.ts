/** The initial stock loot tables reviewed for direct grants. The bridge must also allow these
 * table/column pairs and verify the compiled outcomes against those checked by the service. */
import { creditValue } from "../../packages/core/budget.js";
import { ranked, readable, type CatalogFound, type CatalogRow, type CatalogVerdict } from "../../packages/core/catalog.js";
import { STATIC_ITEM_KEY } from "../../packages/core/fit.js";
import { encodeQuery, OBJECT_ID, QUERY_MAX_BYTES } from "./bridge.js";

export const LOOT_TABLES = [
  "creature/krayt_dragon_high",
  "creature/krayt_dragon_low",
  "creature/peko_peko_albatross_high",
  "creature/ris_armor_components:gurk_king",
  "creature/ris_armor_components:woolamander",
] as const;
export const LOOT_ROOT = "dsrc/sku.0/sys.server/compiled/game/datatables/loot";
export const LOOT_NAME = /^[a-z0-9_]+\/[a-z0-9_]+(?::[a-z0-9_]+)?$/;
const ITEM_TABLE = /^(?:cash_loot|consumables|crafting_loot|weapons)\/[a-z0-9_]+(?::[a-z0-9_]+)?$/;
const ITEM_TEMPLATE = /^object\/tangible\/(?:component|loot|weapon)\/(?:[a-z0-9_]+\/)*[a-z0-9_]+\.iff$/;
const UNSAFE_ITEM = /(?:^|[\/_])(?:quest|collection|collectible|col|token|static_quest|treasure_map)(?:[\/_]|$)|^st_cn_|^dynamic_/;
const EMPTY = "resource";
export const LOOT_COUNT_MAX = 50;
const DETAIL_MAX = 3000;
const OID_CHARS = 19;

export function lootCountMax(name: string, level: number, outcomes: readonly string[]): number {
  const header = "rolled loot " + name + " L" + level + " x";
  const longest = Math.max(...outcomes.map((outcome) => outcome.length));
  const fits = Math.floor((DETAIL_MAX - header.length - " of 50:".length - 2) / (OID_CHARS + 2 + longest));
  return Math.min(LOOT_COUNT_MAX, fits);
}

function column(text: string, key: string): string[] | undefined {
  const [head, type, ...rows] = text.replace(/\r/g, "").split("\n");
  const headers = head?.split("\t") ?? [];
  const i = headers.indexOf(key);
  if (i < 0 || i !== headers.lastIndexOf(key) || type?.split("\t")[i] !== "s") return undefined;
  return rows.map((line) => line.split("\t")[i] ?? "").filter(Boolean);
}

export function lootItem(name: string): { kind: "static_item" | "template"; name: string } | undefined {
  if (UNSAFE_ITEM.test(name)) return undefined;
  if (STATIC_ITEM_KEY.test(name) && !name.startsWith("resource")) return { kind: "static_item", name };
  if (ITEM_TEMPLATE.test(name)) return { kind: "template", name };
  return undefined;
}

interface LootDeps {
  read: (relative: string, signal?: AbortSignal) => Promise<string | undefined>;
  staticItemValue: (name: string, signal?: AbortSignal) => Promise<number | undefined>;
  refusal: (name: string, signal?: AbortSignal) => Promise<string | undefined>;
}

interface LootBound {
  outcomes: Record<string, number>;
  worth: number;
}

type LootCheck = { bound: LootBound } | { why: string };

export function createLoot(d: LootDeps) {
  async function check(name: string, signal?: AbortSignal): Promise<LootCheck> {
    if (!(LOOT_TABLES as readonly string[]).includes(name)) return { why: "that table or column is outside the reviewed loot catalog" };
    const [table, field = "strItems"] = name.split(":");
    const types = await d.read(`${LOOT_ROOT}/loot_types/${table}.tab`, signal);
    if (types === undefined) return { why: "the game's loot table could not be read" };
    if (types.split(/\r?\n/, 1)[0]?.split("\t").includes("strRequiredItems")) {
      const required = column(types, "strRequiredItems");
      if (!required || required.length) return { why: "the table may give required items in addition to the roll" };
    }
    const refs = column(types, field);
    if (!refs?.length) return { why: `the game has no readable loot rows in column ${field}` };

    const files = new Map<string, Promise<string | undefined>>();
    async function outcomesOf(ref: string, parents: readonly string[] = []): Promise<string[]> {
      if (!ITEM_TABLE.test(ref) || parents.includes(ref) || parents.length >= 8) throw new Error(`unreviewed or recursive loot item table ${ref}`);
      const [path, field = "strItemType"] = ref.split(":");
      let file = files.get(path!);
      if (!file) {
        file = d.read(`${LOOT_ROOT}/loot_items/${path}.tab`, signal);
        files.set(path!, file);
      }
      const text = await file;
      const rows = text === undefined ? undefined : column(text, field);
      if (!rows?.length) throw new Error(`no readable loot item rows in ${ref}`);
      const results = new Set<string>();
      for (const row of new Set(rows)) {
        if (!row.startsWith("loot_items/")) results.add(row);
        else {
          const nested = row.slice("loot_items/".length);
          if (!nested.includes(":")) throw new Error(`nested loot item table ${nested} needs a column`);
          for (const result of await outcomesOf(nested, [...parents, ref])) results.add(result);
        }
      }
      return [...results];
    }

    const all = new Set<string>();
    try {
      for (const ref of new Set(refs)) for (const result of await outcomesOf(ref)) all.add(result);
    } catch (e) {
      return { why: e instanceof Error ? e.message : String(e) };
    }
    const names = [...all].sort();
    const outcomes: Record<string, number> = {};
    let worth = 0;
    for (const name of names) {
      if (name === EMPTY) {
        outcomes[name] = 0;
        continue;
      }
      const item = lootItem(name);
      if (!item) return { why: `the table can roll an unreviewed or unsupported item: ${name}` };
      const refusal = await d.refusal(name, signal);
      if (refusal) return { why: `the table can roll ${name}, which cannot be given: ${refusal}` };
      // A raw template has the service's object value. A static item also has a game value.
      const gameValue = item.kind === "static_item" ? await d.staticItemValue(name, signal) : 0;
      if (gameValue === undefined) return { why: "the value of " + name + " could not be read from master_item.tab" };
      outcomes[name] = Math.max(creditValue(item.kind, 1, item.name), gameValue);
      worth = Math.max(worth, outcomes[name]);
    }
    // Reserve space for the player, request id, level, count and table name.
    if (encodeQuery({ allow: names.join(",") }).length + 300 > QUERY_MAX_BYTES) return { why: "the checked rows do not fit in one bridge request" };
    return { bound: { outcomes, worth } };
  }

  const row = (name: string, bound: LootBound): CatalogRow => ({
    id: name,
    label: readable(name),
    detail: `Up to ${bound.worth.toLocaleString("en-US")} credits' worth per roll`,
  });

  return {
    check,
    async search(text: string, limit: number, signal?: AbortSignal): Promise<CatalogFound> {
      const matches = ranked(LOOT_TABLES.map((id) => ({ id, label: readable(id) })), text, LOOT_TABLES.length).rows;
      const rows: CatalogRow[] = [];
      let problem: string | undefined;
      for (const { id } of matches) {
        const checked = await check(id, signal);
        if ("bound" in checked) rows.push(row(id, checked.bound));
        else problem ??= `${id}: ${checked.why}`;
      }
      return { rows: rows.slice(0, limit), more: rows.length > limit, ...(!rows.length && problem ? { problem } : {}) };
    },
    async one(name: string, signal?: AbortSignal): Promise<CatalogVerdict> {
      if (!(LOOT_TABLES as readonly string[]).includes(name)) return { state: "unknown", close: [] };
      const checked = await check(name, signal);
      return "bound" in checked ? { state: "known", row: row(name, checked.bound) } : { state: "unchecked", why: checked.why };
    },
  };
}

interface RollClaim {
  level: number;
  outcomes: Readonly<Record<string, number>>;
}

export function lootDelivery(
  name: string,
  count: number,
  roll: RollClaim,
  ok: boolean | undefined,
  detail: string | undefined,
  objects: readonly string[] = [],
): { made: number; value: number } | undefined {
  if (ok !== true) {
    return ok === false && !objects.length && detail?.startsWith("loot grant refused: ") ? { made: 0, value: 0 } : undefined;
  }
  const prefix = `rolled loot ${name} L${roll.level} x${objects.length} of ${count}:`;
  if (!detail?.startsWith(prefix) || objects.length > count || new Set(objects).size !== objects.length) return undefined;
  const tail = detail.slice(prefix.length);
  const pairs = tail === "" ? [] : tail.startsWith(" ") ? tail.slice(1).split(" ") : [""];
  if (pairs.length !== objects.length) return undefined;
  let value = 0;
  for (const [i, pair] of pairs.entries()) {
    const [id, name, extra] = pair.split("=");
    if (!id || !name || name === EMPTY || extra !== undefined || !OBJECT_ID.test(id) || id !== objects[i] || !Object.hasOwn(roll.outcomes, name)) return undefined;
    value += roll.outcomes[name]!;
  }
  return { made: objects.length, value };
}
