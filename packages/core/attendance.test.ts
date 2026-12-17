import { describe, expect, it } from "vitest";
import { accountKey, accountScript, attended, checkAttendance, closePresence, parseAccounts, payees, presentSeconds, rewardVerdict, rewardWords, saysWord } from "./attendance.ts";
import { creditValue, totalValue } from "./budget.ts";
import type { Attendance } from "./store.ts";
import { EVENT_TOKENS, GEAR_TOKENS, tokenWorth } from "./tokens.ts";

const herald = { planet: "tatooine", x: 3470, z: -4850, mobile: "commoner", name: "The Herald" };
const badge = { kind: "badge", name: "bdg_community_live_event" };
const row = (player: string, over: Partial<Attendance> = {}): Attendance => ({ event: "e", player, seconds: 0, said: false, first: "2026-12-17T10:00:00.000Z", last: "2026-12-17T10:00:00.000Z", paid: false, ...over });

describe("checkAttendance", () => {
  it("takes the research's defaults: ten minutes, no word, one badge; the herald listens and cannot be fought", () => {
    const a = checkAttendance({ attendance: { herald, reward: badge } }, undefined, "2026-12-17T12:00:00Z");
    expect(a).toMatchObject({ minutes: 10, reward: { kind: "badge", name: "bdg_community_live_event", count: 1 }, herald: { kind: "npc", listens: true, attackable: false, mobile: "commoner" } });
    expect(a?.word).toBeUndefined();
    expect(checkAttendance({}, undefined, undefined)).toBeUndefined();
  });

  it("refuses what is not a token, a second badge, a field it does not know, an event without an end, and a coin outside its holiday", () => {
    const end = "2026-12-17T12:00:00Z";
    expect(() => checkAttendance({ attendance: { herald, reward: { kind: "static_item", name: "item_made_up" } } }, undefined, end)).toThrow(/not one of the game's tokens an event pays/);
    expect(() => checkAttendance({ attendance: { herald, reward: { ...badge, count: 2 } } }, undefined, end)).toThrow(/a badge is held once/);
    expect(() => checkAttendance({ attendance: { herald, reward: badge, radius: 40 } }, undefined, end)).toThrow(/attendance.radius is not a field of attendance/);
    expect(() => checkAttendance({ attendance: { herald: { ...herald, attackable: true }, reward: badge } }, undefined, end)).toThrow(/attendance.herald.attackable/);
    expect(() => checkAttendance({ attendance: { herald, reward: badge } }, undefined, undefined)).toThrow(/needs ends/);
    expect(() => checkAttendance({ attendance: { herald, reward: { kind: "static_item", name: "item_event_lifeday_rebel_token", count: 5 } } }, "halloween", end)).toThrow(/Life Day's currency, paid only while it runs/);
    expect(checkAttendance({ attendance: { herald, word: "Present", reward: { kind: "static_item", name: "item_event_lifeday_rebel_token", count: 5 } } }, "lifeday", end)).toMatchObject({ word: "present", reward: { count: 5 } });
  });

  it("lets a gear token through the check, for the ruleset to refuse under Official and warn of otherwise", () => {
    const gear = { kind: "static_item", name: "item_gcw_rebel_token", count: 3 };
    expect(checkAttendance({ attendance: { herald, reward: gear } }, undefined, "2026-12-17T12:00:00Z")?.reward).toEqual(gear);
    expect(rewardVerdict({ kind: "static_item", name: "item_gcw_rebel_token" }, "official").refused).toMatch(/Galactic Civil War weapons and armour .* refuses it/);
    expect(rewardVerdict({ kind: "static_item", name: "item_gcw_rebel_token" }, "custom").warning).toMatch(/Official would refuse it/);
    expect(rewardVerdict({ kind: "badge", name: "bdg_community_live_event" }, "official")).toEqual({});
  });
});

describe("a token's worth", () => {
  it("is the table's: 100 a holiday coin, 1,000 a badge, and every other object 1,000", () => {
    expect(creditValue("static_item", 20, "item_event_halloween_coin")).toBe(2_000);
    expect(creditValue("badge", 1, "bdg_community_live_event")).toBe(1_000);
    expect(creditValue("static_item", 2, "item_heroic_token_axkva_01_01")).toBe(2_000);
    expect(creditValue("static_item", 2)).toBe(2_000);
    expect(totalValue([{ kind: "static_item", name: "item_event_loveday_chak_heart", amount: 5 }])).toBe(500);
    for (const t of EVENT_TOKENS) expect(tokenWorth(t.kind, t.name)).toBe(t.worth);
    expect(new Set(GEAR_TOKENS.map((t) => t.name)).size).toBe(GEAR_TOKENS.length);
    expect(rewardWords({ kind: "static_item", name: "item_event_halloween_coin", count: 20 })).toBe("20 × Galactic Moon Festival coin");
  });
});

describe("presence", () => {
  const rule = { minutes: 10, word: "present" };
  it("adds the open presence up to now, closes it never before it began, and counts the word", () => {
    const a = row("kira", { seconds: 300, since: "2026-12-17T10:00:00.000Z" });
    expect(presentSeconds(a, "2026-12-17T10:05:00.000Z")).toBe(600);
    expect(attended(a, rule, "2026-12-17T10:04:59.000Z")).toBe(false);
    expect(attended(a, rule, "2026-12-17T10:05:00.000Z")).toBe(true);
    const closed = closePresence(a, "2026-12-17T09:00:00.000Z");
    expect([closed.seconds, closed.since]).toEqual([300, undefined]);
    expect(attended(row("tobin", { said: true }), rule, "2026-12-17T10:00:00.000Z")).toBe(true);
    expect(attended(row("tobin", { said: true }), { minutes: 10 }, "2026-12-17T10:00:00.000Z")).toBe(false);
    expect(saysWord("I'm PRESENT, herald", "present")).toBe(true);
    expect(saysWord("omnipresent", "present")).toBe(false);
  });

  it("pays one character of each account that attended, the longest there, and none of an account already paid", () => {
    const at = "2026-12-17T11:00:00.000Z";
    const rows = [row("kira", { account: "a", seconds: 700 }), row("tobin", { account: "a", seconds: 900 }), row("vel", { account: "b", seconds: 100 }), row("zed", { seconds: 900 }), row("ula", { account: "c", seconds: 900, paid: true }), row("una", { account: "c", seconds: 900 })];
    const p = payees(rows, rule, at);
    expect(p.pay.map((a) => a.player)).toEqual(["tobin"]);
    expect(p.waiting.map((a) => a.player)).toEqual(["zed"]);
    expect(p.sameAccount).toBe(2);
  });
});

describe("accounts", () => {
  it("reads only object ids, in one read-only transaction, and never quotes the answer", () => {
    const script = accountScript(["101", "102", "x; drop table players", "101"]);
    expect(script).toContain("set transaction read only;");
    expect(script).toContain("where p.character_object in (101, 102);");
    expect(script).not.toContain("drop");
    expect(parseAccounts("A|101|5001\nA|102|5001\nE|\n")).toEqual(new Map([["101", "5001"], ["102", "5001"]]));
    expect(() => parseAccounts("A|101|5001\n")).toThrow(/cut short \(1 row\(s\) read, no end line\)/);
    expect(() => parseAccounts("A|101|5001\n")).not.toThrow(/5001/);
  });

  it("reads a negative station id, as a live server's are (#354), and says so when a row cannot be read", () => {
    expect(parseAccounts("A|101|-2061234001\nA|102|0\nE|\n")).toEqual(new Map([["101", "-2061234001"], ["102", "0"]]));
    expect(() => parseAccounts("A|101|5001\nA|102|12x\nE|\n")).toThrow(/1 of 2 row\(s\) .*could not be read/);
    expect(() => parseAccounts("A|101|5001\nA|102|12x\nE|\n")).not.toThrow(/5001|12x/);
  });

  it("keeps a keyed hash: the same station id gives the same key, another key another", () => {
    expect(accountKey("k", "5001")).toBe(accountKey("k", "5001"));
    expect(accountKey("k", "5001")).not.toBe(accountKey("k", "5002"));
    expect(accountKey("k", "5001")).not.toBe(accountKey("j", "5001"));
    expect(accountKey("k", "5001")).not.toContain("5001");
  });
});
