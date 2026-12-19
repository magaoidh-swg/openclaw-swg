/**
 * What a creature the bridge places pays when it is killed (GM bridge 10, issue #566; docs/design/gm-bridge-protocol.md,
 * "What a placed creature pays"). Pure: no game, no store.
 *
 * A creature `spawn`, `scene`, `world kind=npc` or `lair` places gives NO loot unless the call says `loot=stock`, and the
 * game's own combat experience unless it says `xp=none`; each is one of the game's own marks, set as the creature is
 * made. The game says so in `hello` (`payout=loot:none,xp:stock`) and at the end of every answer that placed creatures
 * (`loot=<none|stock> xp=<none|stock>`, with `loot=stock` also `stock=<oid>(table=… items=… level=… cash=a-b),…`).
 *
 * The service decides what may be asked for: `loot=stock` is a gift (`gives` in roles.ts, held like one by the ruleset),
 * and both are counted against the budgets before anything is sent, at bounds that cannot be under what the game pays
 * (`combatXpBound`, `creatureGifts`). What the game then attached (the `stock=` tail) is what is recorded.
 */
import type { GiftItem } from "../../packages/core/budget.js";
import { ITEM_VALUE } from "../../packages/core/budget.js";
import { stockLootRefusal } from "../../packages/core/ruleset.js";
import { Refusal } from "./parse.js";

/** The refusal of a direct placement, whether it was called by a person, an agent or the service. */
export const stockLootPlacementWords = (label: string): string =>
  `${stockLootRefusal(label)}: nothing was placed. Place it with loot=none, or a person changes the ruleset on the Rules page`;

export const LOOT_VALUES = ["none", "stock"] as const;
export const XP_VALUES = ["stock", "none"] as const;
export type Loot = (typeof LOOT_VALUES)[number];
export type Xp = (typeof XP_VALUES)[number];

/** What a call asks its creatures to pay: no loot and the game's experience unless it says otherwise. */
export interface Payout {
  loot: Loot;
  xp: Xp;
}

export const PAYOUT_DEFAULT: Payout = { loot: "none", xp: "stock" };

/** The bridge's own refusals of a bad value (gm_bridge_lib.payoutRefusal), word for word: the service says the same. */
export const LOOT_REFUSAL = "loot: none (the default) or stock";
export const XP_REFUSAL = "xp: stock (the default) or none";

const given = (v: unknown): boolean => v !== undefined && v !== null && v !== "";

/** A `loot` or `xp` value as the service reads it everywhere (#566): trimmed and lower-cased; "" for one not given or not text. */
export const payoutValue = (v: unknown): string => (given(v) ? (typeof v === "string" ? v.trim().toLowerCase() : "?") : "");

/** A call's `loot` and `xp`, each left out for its default; anything else is refused in the bridge's words. */
export function payoutArgs(p: { loot?: unknown; xp?: unknown }): Payout {
  const loot = payoutValue(p.loot) || "none";
  if (!(LOOT_VALUES as readonly string[]).includes(loot)) throw new Refusal(LOOT_REFUSAL);
  const xp = payoutValue(p.xp) || "stock";
  if (!(XP_VALUES as readonly string[]).includes(xp)) throw new Refusal(XP_REFUSAL);
  return { loot: loot as Loot, xp: xp as Xp };
}

/**
 * The `prepare` of every tool that places creatures (`spawn`, `scene`, `world`; tools.ts): `loot` and `xp` normalised
 * (payoutValue) and checked ONCE, before the ruleset, the approvals or the tool read them, so that ` STOCK ` is the gift
 * `stock` everywhere and a value the bridge does not take is refused in its words before anything else. A value not given
 * is left out (its default).
 */
export function preparePayout(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...p };
  for (const [key, values, refusal] of [
    ["loot", LOOT_VALUES, LOOT_REFUSAL],
    ["xp", XP_VALUES, XP_REFUSAL],
  ] as const) {
    const v = payoutValue(p[key]);
    if (!v) {
      delete out[key];
      continue;
    }
    if (!(values as readonly string[]).includes(v)) throw new Refusal(refusal);
    out[key] = v;
  }
  return out;
}

/** The parameters sent to the bridge: both, always, so the game's log and the journal say what was asked. */
export const payoutParams = (p: Payout): { loot: Loot; xp: Xp } => ({ loot: p.loot, xp: p.xp });

/** What the game will give at one creature's death with `loot=stock`, as its answer's `stock=` says. */
export interface StockLoot {
  oid: string;
  /** The creature's loot table (`loot.lootTable`), or undefined for `none`. */
  table?: string;
  /** How many items the game rolled for it (`loot.numItems`), each from that table at `level`. */
  items: number;
  level: number;
  /** The range of credits `loot.getNpcMoney` gives (0-0 for a creature that is not an NPC). */
  cash: { lo: number; hi: number };
}

/** What an answer that placed creatures says they pay: the words and, with `loot=stock`, each creature's stock loot. */
export interface PaidTail {
  loot: Loot;
  xp: Xp;
  /** With `loot=stock`: each creature placed at once (none for a lair, whose creatures come later). */
  stock?: StockLoot[];
}

const STOCK_ENTRY = /^(\d+)\(table=(\S+) items=(\d+) level=(-?\d+) cash=(\d+)-(\d+)\)$/;

/** One `stock=` list: `<oid>(table=<t|none> items=<n> level=<n> cash=<lo>-<hi>),…`, or `none`. Undefined for other words. */
export function parseStock(text: string): StockLoot[] | undefined {
  const t = text.trim();
  if (t === "" || t === "none") return [];
  const out: StockLoot[] = [];
  for (const part of t.split(/,(?=\d+\()/)) {
    const m = STOCK_ENTRY.exec(part);
    if (!m) return undefined;
    out.push({ oid: m[1] as string, ...(m[2] === "none" ? {} : { table: m[2] as string }), items: Number(m[3]), level: Number(m[4]), cash: { lo: Number(m[5]), hi: Number(m[6]) } });
  }
  return out;
}

/**
 * The words at the end of an answer that placed creatures: ` loot=<none|stock> xp=<none|stock>[ stock=…]`, at the end
 * of a `world` or `lair` reply, or after `; ` in the detail of `spawn` and `scene`. Undefined when they are not there.
 */
export function parsePaid(text: string): PaidTail | undefined {
  const m = /(?:^|[ ;])loot=(none|stock) xp=(none|stock)(?: stock=(.*))?$/.exec(text.trim());
  if (!m) return undefined;
  const tail: PaidTail = { loot: m[1] as Loot, xp: m[2] as Xp };
  if (m[3] !== undefined) {
    const stock = parseStock(m[3]);
    if (!stock) return undefined;
    tail.stock = stock;
  }
  return tail;
}

/**
 * A `spawn` or `scene` result's detail, split at its payout: `spawned bantha x2 level 10; loot=none xp=stock`, or a
 * partial failure `spawned bantha x1 of 2: <why>; loot=none xp=stock`. `paid` undefined: the detail has no payout words
 * (a refusal before anything was made, such as `loot: none (the default) or stock`).
 */
export function splitPaid(detail: string): { head: string; paid?: PaidTail } {
  const d = detail.trim();
  const at = d.lastIndexOf("; loot=");
  if (at < 0) return { head: d };
  const paid = parsePaid(d.slice(at + 2));
  return paid ? { head: d.slice(0, at), paid } : { head: d };
}

/** A `world kind=npc` reply: `objects=<keeper> actors=<oid>,… loot=… xp=…[ stock=…]`. */
export function parseWorldNpc(text: string): { objects: string[]; actors: string[]; paid?: PaidTail } | undefined {
  const m = /^objects=([0-9,]+) actors=([0-9,]*)(?: (.*))?$/.exec(text.trim());
  if (!m) return undefined;
  const paid = m[3] !== undefined ? parsePaid(m[3]) : undefined;
  return { objects: (m[1] as string).split(",").filter(Boolean), actors: (m[2] as string).split(",").filter(Boolean), ...(paid ? { paid } : {}) };
}

/** A `lair action=place` reply: `objects=<lair> loot=… xp=…`. */
export function parseLairPlaced(text: string): { oid: string; paid?: PaidTail } | undefined {
  const m = /^objects=(\d+)(?: (.*))?$/.exec(text.trim());
  if (!m) return undefined;
  const paid = m[2] !== undefined ? parsePaid(m[2]) : undefined;
  return { oid: m[1] as string, ...(paid ? { paid } : {}) };
}

/** Whether the game paid what was asked; the sentence of what differs otherwise. */
export function paidMismatch(asked: Payout, paid: PaidTail | undefined): string | undefined {
  if (!paid) return "the game did not say what its creatures pay (a bridge 10 answer ends loot= xp=)";
  const off = [asked.loot !== paid.loot ? `loot=${paid.loot} where loot=${asked.loot} was asked` : "", asked.xp !== paid.xp ? `xp=${paid.xp} where xp=${asked.xp} was asked` : ""].filter(Boolean);
  return off.length ? `the game answered ${off.join(" and ")}` : undefined;
}

/** The words a person reads: "no loot, the game's experience". */
export function payoutWords(p: Payout): string {
  return `${p.loot === "stock" ? "the game's own loot" : "no loot"}, ${p.xp === "stock" ? "the game's own experience" : "no experience"}`;
}

// ---------------------------------------------------------------- bounds

/**
 * The game's combat experience for a kill, by level 1 to 90: the column XP of its stat_balance table
 * (sku.0 sys.server datatables/mob/stat_balance.tab, at swgsource-dsrc 50cb6362), which `xp.getLevelBasedXP` reads at
 * the killer's level, raised to the creature's level when it is higher (`combat.getAiLevelDiff`).
 */
const COMBAT_XP_BY_LEVEL: readonly number[] = [
  66, 69, 73, 76, 80, 85, 89, 94, 98, 102, 107, 111, 116, 120, 124, 129, 133, 138, 142, 146, 151, 155, 160, 164, 169, 175, 180, 279, 287, 296, 304, 312, 320, 329, 337, 345, 353, 482, 493, 504, 515,
  526, 537, 548, 561, 574, 587, 601, 614, 627, 640, 653, 667, 680, 693, 706, 719, 916, 933, 949, 966, 982, 999, 1015, 1034, 1054, 1073, 1310, 1333, 1356, 1379, 1403, 1426, 1449, 1472, 1495, 1518,
  1541, 1564, 1587, 1610, 1634, 1657, 1680, 1706, 1733, 1759, 1785, 1812, 1838,
];
/**
 * The most the table pays at any level (its 500 rows; level 500 pays 2,683): the row for a creature whose own level is
 * not known, which may be above 90.
 */
export const COMBAT_XP_TABLE_MAX = 2683;
/** `xp.getLevelBasedXP`: 5% more for a creature that is a killer, aggressive or assists. */
const AGGRESSIVE_BONUS = 1.05;

/**
 * The most combat experience one kill pays one character, before the game's own experience settings (`multiplier`, the
 * server's xpMultiplier or the character's override, as `nativeXpRates` reads them, and a factional kill's war bonus
 * `gcwPercent`). `level`: the creature's level when the call sets it, else undefined (its own, not known here);
 * `playerLevel`: the character's when known. A group never raises it: `applyGroupXpModifier` divides by more than it
 * multiplies.
 */
export function combatXpBound(level: number | undefined, playerLevel: number | undefined, rates: { multiplier: number; gcwPercent: number }): number {
  const at = (l: number) => COMBAT_XP_BY_LEVEL[Math.min(90, Math.max(1, Math.floor(l))) - 1] ?? COMBAT_XP_TABLE_MAX;
  // the row is the higher of the two levels; a level not known is the table's most
  const base = level === undefined ? COMBAT_XP_TABLE_MAX : Math.max(at(level), playerLevel === undefined ? at(90) : at(playerLevel));
  return Math.ceil(base * AGGRESSIVE_BONUS * Math.max(1, rates.multiplier) * (1 + Math.max(0, rates.gcwPercent) / 100));
}

/**
 * The most items and credits the game's own loot of one creature gives, from the game's creatures table read whole
 * (creatures.tab at swgsource-dsrc 50cb6362): at most 3 item rolls (`intLootRolls`), each an object counted as
 * ITEM_VALUE, and at most 160,000 credits (`maxCash`). What the game decides only at the death is not in it (the
 * collection item, the rare chest, a Chronicles relic, a card, a loot table's required items): `STOCK_LOOT_UNKNOWN`.
 */
export const STOCK_LOOT_ROLLS_MAX = 3;
export const STOCK_LOOT_CASH_MAX = 160_000;
export const STOCK_LOOT_UNKNOWN = "a creature's own loot also gives what the game decides only at its death (the collection item, the rare chest, a Chronicles relic, a card, a loot table's required items), which no table bounds";

/** What a call's creatures may pay one character, as gifts for the budgets: `count` kills, with or without stock loot. */
export function creatureGifts(count: number, p: Payout, xpPerKill: number, mobile: string): GiftItem[] {
  const out: GiftItem[] = [];
  if (p.xp === "stock" && xpPerKill > 0) out.push({ kind: "xp", name: `combat experience for ${count} x ${mobile} (the game's own)`, amount: count * xpPerKill });
  if (p.loot === "stock") {
    out.push({ kind: "credits", name: `the stock loot of ${count} x ${mobile}: credits`, amount: count * STOCK_LOOT_CASH_MAX });
    out.push({ kind: "item", name: `the stock loot of ${count} x ${mobile}: items`, amount: count * STOCK_LOOT_ROLLS_MAX, value: count * STOCK_LOOT_ROLLS_MAX * ITEM_VALUE });
  }
  return out;
}

/**
 * The experience bound held for `asked` creatures, recorded for the `placed` the game says it made (#566): a partial spawn
 * records what its creatures can pay, not what the call asked for.
 */
export function xpForPlaced(xp: readonly GiftItem[], asked: number, placed: number, mobile: string): GiftItem[] {
  if (placed >= asked || asked <= 0) return [...xp];
  if (placed <= 0) return [];
  return xp.map((g) => ({ ...g, name: `combat experience for ${placed} x ${mobile} (the game's own)`, amount: Math.ceil((g.amount / asked) * placed) }));
}

/** What the game said it attached, as gifts to record: each creature's items and the top of its cash. */
export function stockGifts(stock: readonly StockLoot[], mobile: string): GiftItem[] {
  const items = stock.reduce((n, s) => n + s.items, 0);
  const cash = stock.reduce((n, s) => n + s.cash.hi, 0);
  return [
    ...(cash > 0 ? [{ kind: "credits", name: `the stock loot of ${stock.length} x ${mobile}: credits (at most)`, amount: cash }] : []),
    ...(items > 0 ? [{ kind: "item", name: `the stock loot of ${stock.length} x ${mobile}: items rolled`, amount: items }] : []),
  ];
}

/** What the game attached, for a record a person reads: `stock loot on 2: table creature_loot, 4 items, up to 600 credits`. */
export function stockWords(stock: readonly StockLoot[]): string {
  if (!stock.length) return "no stock loot was attached";
  const tables = [...new Set(stock.map((s) => s.table ?? "none"))];
  const items = stock.reduce((n, s) => n + s.items, 0);
  const cash = stock.reduce((n, s) => n + s.cash.hi, 0);
  return `stock loot on ${stock.length}: table ${tables.join(", ")}, ${items} item${items === 1 ? "" : "s"}, up to ${cash} credits`;
}

/** The note a placing answer leaves in its record: a payout the game did not answer as asked, or what stock loot it attached. */
export function paidNote(asked: Payout, paid: PaidTail | undefined): string {
  const off = paidMismatch(asked, paid);
  if (off) return off;
  return paid?.stock ? stockWords(paid.stock) : "";
}

/**
 * How many creatures a spawn or scene result's head says the game placed: `spawned bantha x1 of 2: …` and
 * `scene raid: bantha x1 of 2: …` are 1. Undefined when it does not say.
 */
export function placedCount(head: string, mobile: string): number | undefined {
  const at = head.indexOf(`${mobile} x`);
  const m = at < 0 ? null : /^x(\d+)\b/.exec(head.slice(at + mobile.length + 1));
  return m ? Number(m[1]) : undefined;
}
