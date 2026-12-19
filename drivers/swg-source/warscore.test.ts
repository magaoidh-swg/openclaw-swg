import { describe, expect, it } from "vitest";
import { pendingText, readWarScore, scoreText, warScoreText } from "./warscore.ts";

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

  it("reads bridge 10's pending grants after either answer, beside the score and never in it (gcwPending)", () => {
    // one region: one side, or both
    expect(readWarScore("region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:50")).toEqual({ kind: "region", score: { region: "gcw_region_tatooine_9", imperial: 62, points: 1834, pending: { rebel: 50 } } });
    expect(readWarScore("region=gcw_region_tatooine_1 imperial=unknown points=0 pending=gcw_region_tatooine_1:imperial:200,gcw_region_tatooine_1:rebel:75")).toEqual({
      kind: "region",
      score: { region: "gcw_region_tatooine_1", imperial: undefined, points: 0, pending: { imperial: 200, rebel: 75 } },
    });
    // a planet: the entries of several regions, after regions=, each with its own region
    expect(readWarScore("scene=tatooine regions=gcw_region_tatooine_1:unknown:0,gcw_region_tatooine_2:55:240,gcw_region_tatooine_3:100:12 pending=gcw_region_tatooine_1:imperial:200,gcw_region_tatooine_3:rebel:40,gcw_region_tatooine_3:imperial:5")).toEqual({
      kind: "scene",
      scene: "tatooine",
      regions: [
        { region: "gcw_region_tatooine_1", imperial: undefined, points: 0, pending: { imperial: 200 } },
        { region: "gcw_region_tatooine_2", imperial: 55, points: 240 },
        { region: "gcw_region_tatooine_3", imperial: 100, points: 12, pending: { rebel: 40, imperial: 5 } },
      ],
    });
  });

  it("refuses a pending suffix that is not the bridge's: the whole answer is not known", () => {
    for (const text of [
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:neutral:50",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:0",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:-5",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel",
      // another region than the one read, a side twice, a trailing comma, words after it
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_8:rebel:50",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:50,gcw_region_tatooine_9:rebel:10",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:50,",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 pending=gcw_region_tatooine_9:rebel:50 more=1",
      "region=gcw_region_tatooine_9 imperial=62 points=1834 waiting=gcw_region_tatooine_9:rebel:50",
      // a planet's entry for a region it did not list
      "scene=tatooine regions=gcw_region_tatooine_1:unknown:0 pending=gcw_region_naboo_1:imperial:200",
      "scene=tatooine regions=gcw_region_tatooine_1:unknown:0 pending=gcw_region_tatooine_1:imperial:x",
    ]) {
      expect(readWarScore(text), text).toBeUndefined();
    }
  });

  it("says the pending points beside the score, honestly, and nothing when none wait", () => {
    expect(scoreText({ region: "gcw_region_tatooine_9", imperial: 62, points: 1834, pending: { rebel: 50 } })).toBe(
      "gcw_region_tatooine_9: Imperial 62%, Rebel 38% (the Empire holds it; 1834 points in all); 50 Rebel points granted and not yet counted by the game (about a minute; not in the figures above)",
    );
    expect(scoreText({ region: "gcw_region_tatooine_1", points: 0, pending: { imperial: 1, rebel: 2 } })).toBe(
      "gcw_region_tatooine_1: points are not yet reported. The game also gives this answer when the total is under one point; 1 Imperial point and 2 Rebel points granted and not yet counted by the game (about a minute; not in the figures above).",
    );
    expect(pendingText(undefined)).toBe("");
    expect(pendingText({})).toBe("");
  });

  it("says who holds it in words: a side over half, a tie, and no side under one point", () => {
    expect(scoreText({ region: "gcw_region_tatooine_9", imperial: 62, points: 1834 })).toBe("gcw_region_tatooine_9: Imperial 62%, Rebel 38% (the Empire holds it; 1834 points in all)");
    expect(scoreText({ region: "gcw_region_tatooine_2", imperial: 41, points: 1 })).toBe("gcw_region_tatooine_2: Imperial 41%, Rebel 59% (the Rebels hold it; 1 point in all)");
    expect(scoreText({ region: "gcw_region_naboo_1", imperial: 50, points: 12 })).toBe("gcw_region_naboo_1: Imperial 50%, Rebel 50% (a tie; 12 points in all)");
    expect(scoreText({ region: "gcw_region_tatooine_1", points: 0 })).toBe("gcw_region_tatooine_1: points are not yet reported. The game also gives this answer when the total is under one point.");
    expect(warScoreText({ kind: "scene", scene: "naboo", regions: [{ region: "gcw_region_naboo_1", imperial: 50, points: 12 }] })).toBe("naboo: 1 war region\n- gcw_region_naboo_1: Imperial 50%, Rebel 50% (a tie; 12 points in all)");
  });
});
