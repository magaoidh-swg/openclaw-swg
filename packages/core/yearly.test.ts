import { describe, expect, it } from "vitest";
import { nextYear, yearOn } from "./yearly.ts";

describe("a year of arcs (#191, slice 7)", () => {
  it("moves a date a year on in UTC; 29 February becomes 28 February", () => {
    expect(yearOn("2027-03-10T18:30:00.000Z")).toBe("2028-03-10T18:30:00.000Z");
    expect(yearOn("2028-02-29T00:00:00.000Z")).toBe("2029-02-28T00:00:00.000Z");
    expect(yearOn(undefined)).toBeUndefined();
    expect(yearOn("not a date")).toBeUndefined();
  });

  it("copies the words and rules, moves every date, and follows the copies where they were written", () => {
    const arc = {
      title: "Smugglers' Winter",
      summary: "S",
      text: "T",
      author: "human",
      starts: "2027-01-05T00:00:00.000Z",
      ends: "2027-02-20T00:00:00.000Z",
      data: JSON.stringify({ phases: [{ title: "Rumours", text: "x", days: 7 }], schedule: { startBy: "2027-01-10T00:00:00.000Z", follows: [{ arc: ["autumn"], outcomes: ["held"] }, { arc: ["other"] }], notWith: ["autumn", "fete"], repeat: "yearly" } }),
    };
    const next = nextYear(arc, new Map([["autumn", "autumn-y2028"]]));
    expect(next).toMatchObject({ title: "Smugglers' Winter", summary: "S", text: "T", author: "human", starts: "2028-01-05T00:00:00.000Z", ends: "2028-02-20T00:00:00.000Z" });
    expect(JSON.parse(next.data)).toEqual({
      phases: [{ title: "Rumours", text: "x", days: 7 }],
      schedule: { startBy: "2028-01-10T00:00:00.000Z", follows: [{ arc: ["autumn-y2028"], outcomes: ["held"] }, { arc: ["other"] }], notWith: ["autumn-y2028", "fete"], repeat: "yearly" },
    });
    // an arc with no schedule and no dates is copied as it is
    expect(nextYear({ ...arc, data: "{}", starts: undefined, ends: undefined }, new Map())).toMatchObject({ data: "{}", starts: undefined, ends: undefined });
  });
});
