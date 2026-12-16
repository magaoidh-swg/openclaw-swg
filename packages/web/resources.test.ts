// What the Resources page says (apps/web/src/lib/resources.ts): counts behind the floor of three,
// asking prices, the small trend, and how fresh the report is.
import { describe, expect, it } from "vitest";
import { A_FEW, credits, daysWords, freshWords, harvesterWords, marketWords, trendOf } from "../../apps/web/src/lib/resources.ts";
import * as core from "../core/resources.ts";

describe("the Resources page's words", () => {
  it("uses the service's word for a count behind the floor", () => {
    expect(A_FEW).toBe(core.A_FEW);
  });

  it("a count of harvesters is a number, a few, or none", () => {
    expect(harvesterWords(14)).toBe("14");
    expect(harvesterWords(1200)).toBe("1,200");
    expect(harvesterWords("a few")).toBe("a few");
    expect(harvesterWords(undefined)).toBe("none");
  });

  it("shows no price when fewer than three sellers stand behind it", () => {
    expect(marketWords({ lots: 6, low: 4, median: 5.25, high: 9.5 })).toEqual({ listings: "6", prices: "4 · 5.25 · 9.50" });
    expect(marketWords({ lots: "a few" })).toEqual({ listings: "a few", prices: "fewer than 3 sellers: no price shown" });
    // a few is a few, whatever came with it
    expect(marketWords({ lots: "a few", low: 4, median: 5, high: 6 }).prices).toBe("fewer than 3 sellers: no price shown");
    expect(marketWords(undefined)).toEqual({ listings: "none", prices: "" });
    expect(credits(12000)).toBe("12,000");
  });

  it("says days left as an estimate", () => {
    expect(daysWords(6.5)).toBe("about 6.5 days");
    expect(daysWords(1)).toBe("about 1 day");
    expect(daysWords(0.4)).toBe("under a day");
  });

  it("draws a trend from two priced readings or more, as steps, and says which way it went", () => {
    const at = (minutes: number) => new Date(Date.parse("2026-12-16T12:00:00Z") + minutes * 60_000).toISOString();
    expect(trendOf([])).toBeUndefined();
    expect(trendOf([{ ts: at(0), low: 4, lots: 6 }])).toBeUndefined();
    // a reading with a few sellers has no price, and is no point of the line
    expect(trendOf([{ ts: at(0), low: 4, lots: 6 }, { ts: at(15), lots: null }])).toBeUndefined();
    const up = trendOf([{ ts: at(0), low: 4, lots: 6 }, { ts: at(15), lots: null }, { ts: at(30), low: 8, lots: 7 }]);
    expect(up).toEqual({ line: "1,16 71,16 71,2", words: "up from 4 to 8 over 2 readings", direction: "up" });
    expect(trendOf([{ ts: at(0), low: 8, lots: 6 }, { ts: at(30), low: 2.5, lots: 7 }])?.words).toBe("down from 8 to 2.50 over 2 readings");
    expect(trendOf([{ ts: at(0), low: 5, lots: 6 }, { ts: at(30), low: 5, lots: 9 }])).toMatchObject({ direction: "level", words: "level at 5 over 2 readings", line: "1,9 71,9 71,9" });
  });

  it("says how fresh the report is, and when the game's clock stands", () => {
    const now = Date.parse("2026-12-16T12:20:00Z");
    expect(freshWords({ read: "2026-12-16T12:00:00.000Z", minutes: 15, saveAge: 240 }, now)).toBe("Read 20 min ago, and again every 15 min. The game had saved 4 min before that.");
    expect(freshWords({ read: "2026-12-16T12:19:50.000Z" }, now)).toBe("Read just now.");
    expect(freshWords({ read: "2026-12-16T06:20:00.000Z", stands: true }, now)).toBe("Read 6 h ago. The game did not save between the last two readings: it may be down, and the days left do not run while it is.");
    expect(freshWords({}, now)).toBe("The game's database has not been read yet.");
  });
});
