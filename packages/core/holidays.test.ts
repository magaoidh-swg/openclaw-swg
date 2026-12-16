// The game's shipped holidays as events of the canon (holidays.ts). The whole path, with the made-up
// game and its verb holiday: drivers/swg-source/story.test.ts.
import { describe, expect, it } from "vitest";
import { checkContent } from "./content.ts";
import { cannotStart, checkHoliday, holidayEvents, holidayMoves, holidayOf, parseHolidayReply, type HolidayFacts } from "./holidays.ts";
import type { Content } from "./store.ts";

const facts = (running: string[], on: string[] = ["lifeday"]): HolidayFacts => ({ running, keys: { halloween: on.includes("halloween"), lifeday: on.includes("lifeday"), loveday: on.includes("loveday"), empireday_ceremony: on.includes("empireday_ceremony") } });
const ev = (id: string, holiday: string, state = "approved"): Content => ({ id, kind: "event", title: id, summary: "s", text: "t", data: JSON.stringify({ holiday }), state, author: "human", starts: "2026-12-01T00:00:00Z", ends: "2026-12-31T00:00:00Z", created: "", updated: "", version: 1 }) as Content;

describe("a holiday on an event", () => {
  it("is one of the four the game knows, and needs an end", () => {
    expect(checkHoliday({ holiday: "lifeday" })).toBe("lifeday");
    expect(checkHoliday({})).toBeUndefined();
    expect(() => checkHoliday({ holiday: "xmas" })).toThrow(/one of the game's holidays, halloween \(Galactic Moon Festival\)/);
    expect(checkContent({ kind: "event", title: "Life Day", summary: "s", text: "t", starts: "2026-12-20T00:00:00Z", ends: "2026-12-31T00:00:00Z", data: { holiday: "lifeday" } }, "life-day").data).toContain("lifeday");
    expect(() => checkContent({ kind: "event", title: "Life Day", summary: "s", text: "t", starts: "2026-12-20T00:00:00Z", data: { holiday: "lifeday" } }, "life-day")).toThrow(/needs ends/);
    expect(holidayOf(ev("a", "lifeday"))).toBe("lifeday");
    expect(holidayOf({ ...ev("a", "lifeday"), kind: "arc" })).toBeUndefined();
  });

  it("reads the verb's answer", () => {
    expect(parseHolidayReply("started=lifeday running=lifeday,loveday keys=halloween:0,lifeday:1,loveday:1,empireday_ceremony:0")).toEqual({ running: ["lifeday", "loveday"], keys: { halloween: false, lifeday: true, loveday: true, empireday_ceremony: false } });
    expect(parseHolidayReply("running= keys=halloween:1")).toEqual({ running: [], keys: { halloween: true, lifeday: false, loveday: false, empireday_ceremony: false } });
    expect(parseHolidayReply("accepted")).toBeUndefined();
    expect(cannotStart("halloween", facts([]))).toMatch(/^this game was not started with \[GameServer\] halloween=true/);
    expect(cannotStart("lifeday", facts([]))).toBeUndefined();
  });

  it("starts what an event in force names, stops what runs with none, and leaves alone what no event names", () => {
    const events = holidayEvents([ev("life", "lifeday"), ev("moon", "halloween"), ev("love", "loveday"), ev("draft", "empireday_ceremony", "draft")], (c) => c.id !== "love");
    expect(events.map((e) => `${e.id} ${e.holiday} ${e.inForce}`)).toEqual(["life lifeday true", "moon halloween true", "love loveday false"]);
    expect(holidayMoves(events, facts(["loveday", "empireday_ceremony"]))).toEqual({ start: ["lifeday"], stop: ["loveday"], blocked: [{ holiday: "halloween", why: expect.stringContaining("halloween=true") }] });
    expect(holidayMoves(events, facts(["lifeday"]))).toEqual({ start: [], stop: [], blocked: [{ holiday: "halloween", why: expect.any(String) }] });
  });
});
