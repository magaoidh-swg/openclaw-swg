# What the line of sight sees

The bridge's `place` verb asks, for each point, whether a character who stands in the open (the
anchor) sees it: `canSee(anchor, new location(x, ground + 1.5, z, scene))`
(`swgsource-dsrc:sku.0/sys.server/compiled/game/script/gm/gm_bridge.java:593`, bridge 5). A point
it does not see is called bad. Points behind the front wall of a starport, asked from the test
character in front of it, did not reliably come back as unseen (issue #238). Read from the
engine's code (`swgsource-src` at `4fe32183`), this is what the check is.

**How it was found.** Reading the chain from the script to the collision query. `canSee(obj_id, location)` (`script/base_class.java:17768`) is
`ScriptMethodsWorldInfo.cpp:1606-1633` (`canSeeLocation`), which answers **yes** when the source
does not exist or the location cannot be read, else `ServerObject::checkLOSTo` (`ServerObject.cpp:1702`),
which is `LineOfSightCache::checkLOS(Object, Location)`
(`engine/server/library/serverGame/src/shared/object/LineOfSightCache.cpp:284-436`).

**The fact.** What it tests:

- **From** the source's first parent in the world, at the top of its collision extent: for an
  upright player the extent's centre plus 1.5 times its radius (`losUprightScale`,
  `ConfigSharedCollision.cpp:68`), and never lower than 0.8 m above its position
  (`lineOfSightCacheMinHeight`, `ConfigServerGame.cpp:343`).
- **To** the point exactly as given, in the cell the location names. The bridge names none, so the
  point is a point of the **open world** even when it lies inside a building.
- `CollisionWorld::queryInteraction` (`sharedCollision/.../CollisionWorld.cpp:1356-1490`) from the
  head to the point, then back: the cell's own collision extent, the **collision extents of the
  objects in that cell**, and the portals the line passes. Through a portal (a door) it goes on in
  the next cell; a line that ends in another cell than the target's is a miss
  (`QIR_MissedTarget`, `CollisionWorld.cpp:1470-1478`), so not seen.
- **Terrain is not tested**: `ignoreTerrainLos` is true unless configured (`ConfigSharedCollision.cpp:59`),
  and no config of ours sets it. A hill between them does not hide a point.
- **The answer is cached** for 1.5 s (`lineOfSightCacheDurationMs`, `ConfigServerGame.cpp:342`)
  under the source and the target **rounded to 5 m** (`lineOfSightLocationRoundValue`,
  `ConfigServerGame.cpp:344`; `LineOfSightCache.cpp:293-299`). Every point of the same 5 m square
  (and height band) asked within 1.5 s gets the first one's answer, computed for the first one's
  exact place. The rounding uses `fmod`, toward zero: the squares that touch 0 are 10 m wide.
- Two points in one cell of a player's house: always seen (`LineOfSightCache.cpp:322-336`).

**What it means for us.**

- One `place` call asks up to six points and then rings of candidates around a bad one
  (`PLACE_RINGS`), all within the same second: **a point behind a wall can inherit "seen" from a
  point in front of it in the same 5 m square.** That alone can explain the starport.
- A wall is seen only when it is a collision extent of an object in the open world, or when the line
  passes a door into a building (then the point, asked as open world, is a miss and unseen).
  *Unverified*: whether a building's outer walls are in its collision extent in the open world; the
  palace and the starport read as if parts of them are not.
- So "seen" near a building is not proof. The service says so on a good point within a building's
  bounds (`placeCautions`, `packages/core/placecheck.ts`), the place picker shows it, and the tools
  tell agents to prefer a good spot or a point beside a character there, and to look.
- What would make it reliable is a change to the bridge, specified on issue #238: report a point
  whose rounded square was already asked in the call as not trusted, and ask points in different
  squares (or after 1.5 s).

See also: [a valid point can be inside a wall](a-valid-point-can-be-inside-a-wall.md).
