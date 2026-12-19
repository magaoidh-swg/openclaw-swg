import { describe, expect, it } from "vitest";
import { readWarScore, scoreText, warScoreText } from "./warscore.ts";

// The answers of docs/design/gm-bridge-protocol.md, `gcw_status` (#499), and what is not one of them.
describe("who holds a war region, as the game answers world action=gcw_status", () => {
  it("reads one region", () => {
    expect(readWarScore("region=gcw_region_tatooine_9 imperial=62 points=1834")).toEqual({ kind: "region", score: { region: "gcw_region_tatooine_9", imperial: 62, points: 1834 } });
    expect(readWarScore("region=gcw_region_tatooine_1 imperial=unknown points=0")).toEqual({ kind: "region", score: { region: "gcw_region_tatooine_1", imperial: undefined, points: 0 } });
    expect(readWarScore("region=tatooine_pvp imperial=100 points=3")).toEqual({ kind: "region", score: { region: "tatooine_pvp", imperial: 100, points: 3 } });
  });

  it("reads every region of a planet, in the game's order", () => {
    const w = readWarScore("scene=tatooine regions=gcw_region_tatooine_1:unknown:0,gcw_region_tatooine_2:55:240,gcw_region_tatooine_3:100:12");
    expect(w).toEqual({
      kind: "scene",
      scene: "tatooine",
      regions: [
        { region: "gcw_region_tatooine_1", imperial: undefined, points: 0 },
        { region: "gcw_region_tatooine_2", imperial: 55, points: 240 },
        { region: "gcw_region_tatooine_3", imperial: 100, points: 12 },
      ],
    });
  });

  it("does not guess at an answer it does not know", () => {
    for (const text of [
      "",
      // the answer of a push (action=gcw), not of a read
      "region=gcw_region_tatooine_9 imperial=62",
      "region=gcw_region_tatooine_9 imperial=62 points=x",
      "region=gcw_region_tatooine_9 imperial=101 points=5",
      "region=gcw_region_tatooine_9 imperial=50.5 points=5",
      "scene=tatooine regions=gcw_region_tatooine_1:unknown",
      "scene=tatooine regions=",
      "objects=9001",
    ]) {
      expect(readWarScore(text), text).toBeUndefined();
    }
  });

  it("says who holds it in words: a side over half, a tie, and no side under one point", () => {
    expect(scoreText({ region: "gcw_region_tatooine_9", imperial: 62, points: 1834 })).toBe("gcw_region_tatooine_9: Imperial 62%, Rebel 38% (the Empire holds it; 1834 points in all)");
    expect(scoreText({ region: "gcw_region_tatooine_2", imperial: 41, points: 1 })).toBe("gcw_region_tatooine_2: Imperial 41%, Rebel 59% (the Rebels hold it; 1 point in all)");
    expect(scoreText({ region: "gcw_region_naboo_1", imperial: 50, points: 12 })).toBe("gcw_region_naboo_1: Imperial 50%, Rebel 50% (a tie; 12 points in all)");
    expect(scoreText({ region: "gcw_region_tatooine_1", points: 0 })).toBe("gcw_region_tatooine_1: points are not yet reported. The game also gives this answer when the total is under one point.");
    expect(warScoreText({ kind: "scene", scene: "naboo", regions: [{ region: "gcw_region_naboo_1", imperial: 50, points: 12 }] })).toBe("naboo: 1 war region\n- gcw_region_naboo_1: Imperial 50%, Rebel 50% (a tie; 12 points in all)");
  });
});
