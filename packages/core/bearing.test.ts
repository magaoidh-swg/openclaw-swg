import { describe, expect, it } from "vitest";
import { bearing, bearingWords, spotFrom, spotInLine, withBearings } from "./bearing.ts";

describe("how far and which way a place is from a player (issue #249)", () => {
  const theed = { planet: "naboo", x: -4898, z: 4101 };

  it("the case seen on a deployed server: the starport is 84 m north-east of the plaza, not south-east", () => {
    // 46 m east and 70 m north: x grows to the east, z to the north
    expect(bearing(theed, { planet: "naboo", x: -4852, z: 4171 })).toEqual({ metres: 84, direction: "north-east" });
    expect(bearingWords(theed, { planet: "naboo", x: -4852, z: 4171 }, "kira")).toBe("84 m north-east of kira");
  });

  it("gives each of the eight directions, as the game's own scripts name them (utils.getHeadingToLocation: atan2(-dx, dz))", () => {
    const o = { planet: "tatooine", x: 100, z: 100 };
    const at = (dx: number, dz: number) => bearing(o, { planet: "tatooine", x: 100 + dx, z: 100 + dz });
    expect(at(0, 50)).toEqual({ metres: 50, direction: "north" });
    expect(at(30, 30)).toEqual({ metres: 42, direction: "north-east" });
    expect(at(50, 0)).toEqual({ metres: 50, direction: "east" });
    expect(at(30, -30)).toEqual({ metres: 42, direction: "south-east" });
    expect(at(0, -50)).toEqual({ metres: 50, direction: "south" });
    expect(at(-30, -30)).toEqual({ metres: 42, direction: "south-west" });
    expect(at(-50, 0)).toEqual({ metres: 50, direction: "west" });
    expect(at(-30, 30)).toEqual({ metres: 42, direction: "north-west" });
    // the edges between two words: up to 22.5 degrees from north is north
    expect(at(20, 100)?.direction).toBe("north");
    expect(at(50, 100)?.direction).toBe("north-east");
    expect(at(-100, -20)?.direction).toBe("west");
  });

  it("on another planet, or where the player stands, gives no direction", () => {
    expect(bearing(theed, { planet: "tatooine", x: 0, z: 0 })).toBeUndefined();
    expect(bearingWords(theed, { planet: "tatooine", x: 0, z: 0 }, "kira")).toBe("on tatooine, and kira is on naboo: no distance");
    expect(bearingWords(theed, { planet: "naboo", x: -4897, z: 4101 }, "kira")).toBe("where kira stands");
    expect(bearingWords(theed, { planet: "naboo", x: -4898, z: 4101 }, "kira")).toBe("where kira stands");
  });

  it("reads where a character stands from the situation's WHERE lines; space has no ground", () => {
    expect(spotFrom("planet: naboo\nposition: -4898 4101, day\ncity: theed")).toEqual(theed);
    expect(spotFrom("planet: space_naboo (space)\nposition: 10 20, night")).toBeUndefined();
    expect(spotFrom(undefined)).toBeUndefined();
    expect(spotFrom("planet: naboo")).toBeUndefined();
  });

  it("finds the place in every kind of line the place lookup gives", () => {
    expect(spotInLine('  Starport "Theed Starport"  | planet naboo, x -4852, z 4171')).toEqual({ planet: "naboo", x: -4852, z: 4171 });
    expect(spotInLine("  theed  | planet naboo, x -5000, z 4100, radius 400 m")).toEqual({ planet: "naboo", x: -5000, z: 4100 });
    expect(spotInLine("[canon place] The fountain: naboo -4870 4120 (a good spot: seen in game, kept 2026-12-01)  (c-1)")).toEqual({ planet: "naboo", x: -4870, z: 4120 });
    expect(spotInLine("[place] naboo -4852, 4171: a player can stand here")).toEqual({ planet: "naboo", x: -4852, z: 4171 });
    expect(spotInLine("[map] 2 place(s) on the planets' own maps")).toBeUndefined();
  });

  it("adds the words to every line that names a place, and says first where the player stands", () => {
    const found = ["[map] 1 place(s) on the planets' own maps (what a player sees on the map in game)", '  Starport "Theed Starport"  | planet naboo, x -4852, z 4171', '  Cantina "Mos Eisley Cantina"  | planet tatooine, x 3500, z -4800'].join("\n");
    expect(withBearings(found, theed, "kira").split("\n")).toEqual([
      "[from kira] kira stands on naboo at x -4898, z 4101, read from the game now. Each place below says how far and which way it is from kira, worked out by this server: give those words as they are, and never work out a distance or a direction yourself.",
      "[map] 1 place(s) on the planets' own maps (what a player sees on the map in game)",
      '  Starport "Theed Starport"  | planet naboo, x -4852, z 4171  | 84 m north-east of kira',
      '  Cantina "Mos Eisley Cantina"  | planet tatooine, x 3500, z -4800  | on tatooine, and kira is on naboo: no distance',
    ]);
    // nothing named, nothing added
    expect(withBearings("(no place matches)", theed, "kira")).toBe("(no place matches)");
  });
});
