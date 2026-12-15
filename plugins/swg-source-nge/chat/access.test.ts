import { describe, expect, it } from "vitest";
import { ACCESS_CACHE_MS, createAccessChecker, DENIED_NOTICE_MS, parseAccessMode, parseStaffFlags } from "./access.ts";

describe("channel access", () => {
  it("reads the mode, defaulting to all", () => {
    expect(parseAccessMode("admins")).toBe("admins");
    expect(parseAccessMode("godmode")).toBe("godmode");
    expect(parseAccessMode(undefined)).toBe("all");
    expect(parseAccessMode("staff")).toBe("all");
  });

  it("reads god and admin from the inspect line", () => {
    expect(parseStaffFlags("level=90 scene=tatooine god=true admin=false")).toEqual({ god: true, admin: false });
    expect(parseStaffFlags("level=90 god=false admin=true")).toEqual({ god: false, admin: true });
    expect(parseStaffFlags("level=90 quests_completed=2")).toEqual({ god: false, admin: false });
    expect(parseStaffFlags("demigod=true badmin=true")).toEqual({ god: false, admin: false });
  });

  it("all lets everyone in without asking the game", async () => {
    let asked = 0;
    const access = createAccessChecker({ inspect: async () => (asked++, "") });
    expect(await access.allowed("all", "Kira")).toBe(true);
    expect(asked).toBe(0);
  });

  it("admins and godmode ask the game, cache for a minute, and refuse what cannot be confirmed", async () => {
    let now = 1_000;
    const calls: string[] = [];
    const state: Record<string, string | Error> = { kira: "god=false admin=true", dele: "god=true admin=false", ghost: new Error("player offline") };
    const access = createAccessChecker({
      now: () => now,
      inspect: async (name) => {
        calls.push(name);
        const v = state[name];
        if (v === undefined || v instanceof Error) throw v ?? new Error("no such player");
        return v;
      },
    });
    expect(await access.allowed("admins", "Kira")).toBe(true);
    expect(await access.allowed("godmode", "kira")).toBe(false);
    expect(await access.allowed("godmode", "Dele")).toBe(true);
    expect(await access.allowed("admins", "dele")).toBe(false);
    expect(calls).toEqual(["kira", "dele"]);
    expect(await access.allowed("admins", "ghost")).toBe(false);
    expect(await access.allowed("admins", "ghost")).toBe(false);
    expect(calls.filter((c) => c === "ghost")).toHaveLength(2);
    state.kira = "god=false admin=false";
    expect(await access.allowed("admins", "kira")).toBe(true);
    now += ACCESS_CACHE_MS + 1;
    expect(await access.allowed("admins", "kira")).toBe(false);
  });

  it("tells a refused character once per window", () => {
    let now = 0;
    const access = createAccessChecker({ now: () => now, inspect: async () => "" });
    expect(access.shouldNotify("Kira")).toBe(true);
    expect(access.shouldNotify("kira")).toBe(false);
    expect(access.shouldNotify("tobin")).toBe(true);
    now += DENIED_NOTICE_MS + 1;
    expect(access.shouldNotify("kira")).toBe(true);
  });
});
