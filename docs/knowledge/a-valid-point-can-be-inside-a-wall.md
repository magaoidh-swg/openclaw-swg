# A valid point can be inside a wall

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A valid point can be inside a wall](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/a-valid-point-can-be-inside-a-wall.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product.**

- The table with every native the place check uses is in the
  [design document](../design/game-master.md#a-place-is-checked-before-anything-is-put-there).
- The six points read in a city are fixtures in `packages/core/placecheck.test.ts`.
- The point inside a wall was found when the site's pictures were taken ([showcase.md](../showcase.md)).

**A probe from a known good point.** `canSee(obj_id source, location target)` (`script/base_class.java:17768`)
is the one script native that asks the server's line of sight to a point: `ScriptMethodsWorldInfo.cpp:1606`
calls `ServerObject::checkLOSTo`, which is `LineOfSightCache::checkLOS(Object, Location)`
(`src:engine/server/library/serverGame/src/shared/object/LineOfSightCache.cpp:284-441`): from the top of the
source's extent (a player's head) to the point, `CollisionWorld::queryInteraction` both ways, terrain
not tested unless configured, cached for 1.5 s per source and 5 m square: what that means is
[what the line of sight sees](what-the-line-of-sight-sees.md). It answers **yes** when the source does not exist
(a "workaround" in the C++), so ask only of an object that exists and is in the world. It sees what
is in the server's collision world, as `getCoverAtLocation` does (`CollisionWorld::query` over
statics, `ScriptMethodsTerrain.cpp:139-159`); a line from a character to a point crosses a wall's
face, where the 4 m sphere at the point may not. The engine's own move test, `CollisionWorld::canMove`,
has no script native: only the in-game `canMove` console command, which needs a look-at target
(`ConsoleCommandParserObject.cpp:3469`). *Unverified in game*: whether the palace wall is in the
server's collision world at all.

**What it means for us.**

- The service asks the game before it places anything (`packages/core/placecheck.ts`), moves a bad
  point up to 15 m, and refuses beyond that. A pass means "nothing the game can see is wrong", not
  "a player can stand here".
- Place things relative to something known to be good (a map point, a good spot, where a character
  stands: `catalog kind=place` `beside <character>` checks each point with the character's line of
  sight), and look in game. A point seen working is kept as a good spot from the World page.
- The rule for buildings rests on two buildings read live. It is not calibrated. Issue #138 stays
  open until the wall case is detected or shown not to have been a wall.
