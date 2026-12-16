# A valid point can be inside a wall

**The fact.** A coordinate on a planet can be under water, on a cliff, inside a building or inside
a wall. The game can answer some of this exactly, some as an estimate, and some not at all.

| Question | Asked with | How good |
|---|---|---|
| Height, water, slope | `getHeightAtLocation`, `isBelowWater`, `getWaterTableHeight` | Exact |
| Something solid around the point | `getCoverAtLocation` at the point and 3 m away in eight directions (a fixed 4 m sphere) | An estimate: a street narrower than about 8 m reads as walled in |
| Which building's bounds reach it | `getNonCreaturesInRange`, `getObjectCollisionRadius` | An estimate: a bounding sphere is far wider than the walls (73 m for a cantina, 149 m for a hangar) |
| Inside a building's footprint | Nothing. `isValidLocation` and `getCollidesWithObject` are [stubs](natives-that-are-stubs.md) | Not available |
| Scenery that is not an object (part of the world's own geometry) | Nothing | Not seen at all |

`getGoodLocation` and its kin are about where a house may stand: they refuse every point within a
town building's no-build radius, so a plaza beside a palace fails. They fit the wilderness.

**How it was found.**

- Read in C++ and in the scripts; the table with every native is in the
  [design document](../design/game-master.md#a-place-is-checked-before-anything-is-put-there).
- In game, once, read-only: six points in a city. The checker told a building from open ground
  and refused a point below the edge of the city's platform. Two points believed to be inside a
  palace wall read exactly like the open plaza. The replies are fixtures in
  `packages/core/placecheck.test.ts`.
- In game, when the site's pictures were taken: a point a few metres to the side of a good one was
  inside a wall ([showcase.md](../showcase.md)).

**What it means for us.**

- The service asks the game before it places anything (`packages/core/placecheck.ts`), moves a bad
  point up to 15 m, and refuses beyond that. A pass means "nothing the game can see is wrong", not
  "a player can stand here".
- Place things relative to something known to be good (a map point, where a character stands),
  and look in game.
- The rule for buildings rests on two buildings read live. It is not calibrated. Issue #138 stays
  open until the wall case is detected or shown not to have been a wall.
