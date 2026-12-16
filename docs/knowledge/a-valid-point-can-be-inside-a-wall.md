# A valid point can be inside a wall

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A valid point can be inside a wall](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/a-valid-point-can-be-inside-a-wall.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product.**

- The table with every native the place check uses is in the
  [design document](../design/game-master.md#a-place-is-checked-before-anything-is-put-there).
- The six points read in a city are fixtures in `packages/core/placecheck.test.ts`.
- The point inside a wall was found when the site's pictures were taken ([showcase.md](../showcase.md)).

**What it means for us.**

- The service asks the game before it places anything (`packages/core/placecheck.ts`), moves a bad
  point up to 15 m, and refuses beyond that. A pass means "nothing the game can see is wrong", not
  "a player can stand here".
- Place things relative to something known to be good (a map point, where a character stands),
  and look in game.
- The rule for buildings rests on two buildings read live. It is not calibrated. Issue #138 stays
  open until the wall case is detected or shown not to have been a wall.
