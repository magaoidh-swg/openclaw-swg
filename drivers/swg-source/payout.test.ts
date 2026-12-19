// What a creature the bridge places pays (GM bridge 10, #566): the calls' words, the answers' tails, and the bounds the
// budgets count. The answers are written as gm_bridge.java and gm_bridge_player.java write them (swgsource-dsrc).
import { describe, expect, it } from "vitest";
import {
  placedCount,
  preparePayout,
  xpForPlaced,
  COMBAT_XP_TABLE_MAX,
  combatXpBound,
  creatureGifts,
  LOOT_REFUSAL,
  paidMismatch,
  paidNote,
  parseLairPlaced,
  parsePaid,
  parseStock,
  parseWorldNpc,
  payoutArgs,
  payoutWords,
  splitPaid,
  STOCK_LOOT_CASH_MAX,
  STOCK_LOOT_ROLLS_MAX,
  stockGifts,
  stockWords,
  XP_REFUSAL,
} from "./payout.ts";

const NONE = { loot: "none", xp: "stock" } as const;
const STOCK = { loot: "stock", xp: "stock" } as const;

describe("what a call asks its creatures to pay", () => {
  it("defaults to no loot and the game's own experience, and refuses anything else in the bridge's own words", () => {
    expect(payoutArgs({})).toEqual(NONE);
    expect(payoutArgs({ loot: "", xp: null })).toEqual(NONE);
    expect(payoutArgs({ loot: "stock", xp: "none" })).toEqual({ loot: "stock", xp: "none" });
    expect(LOOT_REFUSAL).toBe("loot: none (the default) or stock");
    expect(XP_REFUSAL).toBe("xp: stock (the default) or none");
    expect(() => payoutArgs({ loot: "all" })).toThrow(LOOT_REFUSAL);
    expect(() => payoutArgs({ loot: 1 })).toThrow(LOOT_REFUSAL);
    expect(() => payoutArgs({ xp: "double" })).toThrow(XP_REFUSAL);
    expect(payoutWords(NONE)).toBe("no loot, the game's own experience");
    expect(payoutWords({ loot: "stock", xp: "none" })).toBe("the game's own loot, no experience");
  });
});

describe("the tail of an answer that placed creatures", () => {
  it("spawn and scene: the result's detail ends '; loot=… xp=…', and with loot=stock each creature's stock loot", () => {
    expect(splitPaid("spawned bantha x2; loot=none xp=stock")).toEqual({ head: "spawned bantha x2", paid: { loot: "none", xp: "stock" } });
    expect(splitPaid("scene alley: thug x2; loot=none xp=none")).toEqual({ head: "scene alley: thug x2", paid: { loot: "none", xp: "none" } });
    expect(splitPaid("spawned bantha x1 of 2: the creature could not be made; loot=none xp=stock")).toEqual({ head: "spawned bantha x1 of 2: the creature could not be made", paid: { loot: "none", xp: "stock" } });
    const stock = splitPaid("spawned thug x2 level 12; loot=stock xp=stock stock=501(table=npc/thug items=2 level=12 cash=10-50),502(table=none items=0 level=12 cash=0-0)");
    expect(stock.head).toBe("spawned thug x2 level 12");
    expect(stock.paid).toEqual({
      loot: "stock",
      xp: "stock",
      stock: [
        { oid: "501", table: "npc/thug", items: 2, level: 12, cash: { lo: 10, hi: 50 } },
        { oid: "502", items: 0, level: 12, cash: { lo: 0, hi: 0 } },
      ],
    });
    // a creature the game could not read: none
    expect(splitPaid("spawned thug x0 of 1: no such creature; loot=stock xp=stock stock=none").paid).toEqual({ loot: "stock", xp: "stock", stock: [] });
    // an answer of an older bridge has no tail; words this service does not read are not taken for one
    expect(splitPaid("spawned bantha x2")).toEqual({ head: "spawned bantha x2" });
    expect(splitPaid("spawned bantha x2; loot=some xp=stock").paid).toBeUndefined();
    expect(parseStock("501(table=x items=a level=1 cash=0-0)")).toBeUndefined();
    expect(parsePaid("loot=stock xp=stock stock=garbage")).toBeUndefined();
  });

  it("world kind=npc: 'objects=… actors=… loot=… xp=…', and lair: 'objects=… loot=… xp=…'", () => {
    expect(parseWorldNpc("objects=111 actors=112,113 loot=none xp=stock")).toEqual({ objects: ["111"], actors: ["112", "113"], paid: { loot: "none", xp: "stock" } });
    expect(parseWorldNpc("objects=111 actors=112 loot=stock xp=none stock=112(table=npc/thug items=1 level=20 cash=5-25)")).toEqual({
      objects: ["111"],
      actors: ["112"],
      paid: { loot: "stock", xp: "none", stock: [{ oid: "112", table: "npc/thug", items: 1, level: 20, cash: { lo: 5, hi: 25 } }] },
    });
    // gm_bridge.java writes "stock=" and nothing more when no creature could be read
    expect(parseWorldNpc("objects=111 actors=112 loot=stock xp=stock stock=")?.paid).toEqual({ loot: "stock", xp: "stock", stock: [] });
    expect(parseWorldNpc("objects=111 actors=112")).toEqual({ objects: ["111"], actors: ["112"] });
    expect(parseWorldNpc("placed")).toBeUndefined();
    expect(parseLairPlaced("objects=222 loot=none xp=stock")).toEqual({ oid: "222", paid: { loot: "none", xp: "stock" } });
    expect(parseLairPlaced("objects=222")).toEqual({ oid: "222" });
  });

  it("an answer that is not what was asked is said, and so is the stock loot the game attached", () => {
    expect(paidMismatch(NONE, { loot: "none", xp: "stock" })).toBeUndefined();
    expect(paidMismatch(NONE, { loot: "stock", xp: "none" })).toBe("the game answered loot=stock where loot=none was asked and xp=none where xp=stock was asked");
    expect(paidMismatch(NONE, undefined)).toBe("the game did not say what its creatures pay (a bridge 10 answer ends loot= xp=)");
    const attached = [{ oid: "1", table: "npc/thug", items: 2, level: 12, cash: { lo: 10, hi: 50 } }, { oid: "2", items: 1, level: 12, cash: { lo: 0, hi: 30 } }];
    expect(stockWords(attached)).toBe("stock loot on 2: table npc/thug, none, 3 items, up to 80 credits");
    expect(stockWords([])).toBe("no stock loot was attached");
    expect(paidNote(STOCK, { loot: "stock", xp: "stock", stock: attached })).toBe("stock loot on 2: table npc/thug, none, 3 items, up to 80 credits");
    expect(paidNote(NONE, { loot: "none", xp: "stock" })).toBe("");
  });
});

describe("what it is counted at, against the budgets", () => {
  it("combat experience: the game's table at the higher of the two levels, 5% for an aggressive creature, the server's rates; the table's most when the level is not known", () => {
    const plain = { multiplier: 1, gcwPercent: 0 };
    expect(combatXpBound(1, 1, plain)).toBe(Math.ceil(66 * 1.05));
    expect(combatXpBound(20, 34, plain)).toBe(Math.ceil(329 * 1.05));
    expect(combatXpBound(90, 1, plain)).toBe(Math.ceil(1838 * 1.05));
    // a character's level not known: the table's row 90
    expect(combatXpBound(10, undefined, plain)).toBe(Math.ceil(1838 * 1.05));
    expect(combatXpBound(undefined, 34, plain)).toBe(Math.ceil(COMBAT_XP_TABLE_MAX * 1.05));
    // the server's multiplier and a factional kill's war bonus raise it; a multiplier under 1 never lowers the bound
    expect(combatXpBound(20, 34, { multiplier: 3, gcwPercent: 15 })).toBe(Math.ceil(329 * 1.05 * 3 * 1.15));
    expect(combatXpBound(20, 34, { multiplier: 0.5, gcwPercent: 0 })).toBe(Math.ceil(329 * 1.05));
  });

  it("stock loot: the most item rolls and credits a creature can carry; what the game attached is what is recorded", () => {
    expect(creatureGifts(2, NONE, 345, "thug")).toEqual([{ kind: "xp", name: "combat experience for 2 x thug (the game's own)", amount: 690 }]);
    expect(creatureGifts(2, { loot: "none", xp: "none" }, 345, "thug")).toEqual([]);
    expect(creatureGifts(2, STOCK, 0, "thug")).toEqual([
      { kind: "credits", name: "the stock loot of 2 x thug: credits", amount: 2 * STOCK_LOOT_CASH_MAX },
      { kind: "item", name: "the stock loot of 2 x thug: items", amount: 2 * STOCK_LOOT_ROLLS_MAX, value: 2 * STOCK_LOOT_ROLLS_MAX * 1000 },
    ]);
    expect(stockGifts([{ oid: "1", table: "t", items: 2, level: 1, cash: { lo: 1, hi: 40 } }], "thug")).toEqual([
      { kind: "credits", name: "the stock loot of 1 x thug: credits (at most)", amount: 40 },
      { kind: "item", name: "the stock loot of 1 x thug: items rolled", amount: 2 },
    ]);
    expect(stockGifts([], "thug")).toEqual([]);
  });
});

describe("one reading of loot and xp, and what a partial spawn records (#566)", () => {
  it("normalises loot and xp once, before any check, and refuses what the bridge does not take in its words", () => {
    expect(preparePayout({ player: "kira", loot: " STOCK ", xp: "None\t" })).toEqual({ player: "kira", loot: "stock", xp: "none" });
    expect(preparePayout({ player: "kira", loot: "", xp: null })).toEqual({ player: "kira" });
    expect(() => preparePayout({ loot: "st ock" })).toThrow(LOOT_REFUSAL);
    expect(() => preparePayout({ loot: 1 })).toThrow(LOOT_REFUSAL);
    expect(() => preparePayout({ xp: "double" })).toThrow("xp: stock (the default) or none");
  });

  it("reads how many creatures the game placed, and records the bound of those", () => {
    expect(placedCount("spawned thug x1 of 4 (unknown mobile or create failed) level 20", "thug")).toBe(1);
    expect(placedCount("spawned thug x4 level 20", "thug")).toBe(4);
    expect(placedCount("scene x1: thug x2 of 3: the bridge is not leased", "thug")).toBe(2);
    expect(placedCount("spawned thug", "thug")).toBeUndefined();
    const xp = [{ kind: "xp" as const, name: "combat experience for 4 x thug (the game's own)", amount: 1000 }];
    expect(xpForPlaced(xp, 4, 1, "thug")).toEqual([{ kind: "xp", name: "combat experience for 1 x thug (the game's own)", amount: 250 }]);
    expect(xpForPlaced(xp, 4, 4, "thug")).toEqual(xp);
    expect(xpForPlaced(xp, 4, 0, "thug")).toEqual([]);
  });
});
