import { describe, expect, it } from "vitest";
import { chronicleRelics, chronicleXp, xpRates } from "./quest-xp.js";

const relics = chronicleRelics([
  "bookName\tcollectionName\tslotName\tcategory1",
  "s\ts\ts\ts",
  "saga_relic_book\tsaga_relic_goto_location\ttravel\trelic_data:90:0:0:0",
  "\tsaga_relic_destroy_multiple\thunt\trelic_data:90:0:0:0",
  "\tsaga_relic_destroy_multiple_loot\tloot\trelic_data:90:0:0:0",
].join("\n"));
const stockRates = { multiplier: 1, gcwPercent: 15 };

describe("native Chronicle XP", () => {
  it("uses tier 1 at the relic level, the minimum weight and the creator discount", () => {
    const bound = chronicleXp([{ relic: "travel" }], relics, (level) => level === 90 ? 501 : undefined, stockRates);
    expect(bound).toEqual({ amount: 11_575, unknown: [] });
  });

  it("uses task counts and drop rates, and leaves the lightest task out of a four-task quest", () => {
    const read = () => 501;
    const get = (tasks: Parameters<typeof chronicleXp>[0]) => chronicleXp(tasks, relics, read, stockRates).amount;
    const travel = { relic: "travel" };
    const longHunt = { relic: "hunt", count: 12 };
    expect(get([longHunt, longHunt, longHunt, travel])).toBe(get([longHunt, longHunt, longHunt]));
    expect(get([longHunt, longHunt, longHunt])).toBeGreaterThan(get([{ relic: "hunt" }, { relic: "hunt" }, { relic: "hunt" }]));
    const rare = { relic: "loot", count: 1, drop: 99 };
    expect(get([rare, rare, rare])).toBe(get([longHunt, longHunt, longHunt]));
    const certain = { ...rare, drop: 100 };
    expect(get([certain, certain, certain])).toBeLessThan(get([rare, rare, rare]));
  });

  it("reads the configured native rate and covers an observed or unavailable override", () => {
    expect(xpRates("xpRates=3,15,none")).toEqual({ multiplier: 3, gcwPercent: 15 });
    expect(xpRates("xpRates=3,24.5,12")).toEqual({ multiplier: 12, gcwPercent: 24.5 });
    expect(xpRates("xpRates=3,15,offline")).toEqual({ multiplier: 20, gcwPercent: 15 });
    expect(xpRates("xpRates=30,15,offline")).toEqual({ multiplier: 30, gcwPercent: 15 });
  });
});
