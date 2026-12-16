# A timed spawn region spawns once; a lair respawns

**The fact.** The game has three ways to put creatures somewhere and leave them to it. Only one
of them keeps a hunting ground full.

- **A dynamic spawn region** (`createCircleRegionWithSpawn`): a named circle with a spawn table and
  a duration in minutes. The game creates the creatures of the table **once**, at fixed offsets
  from the centre, and never again: a creature killed stays dead. When the duration is over it
  destroys them (waiting up to a third longer while one is in combat) and deletes the region. A
  restart of the game deletes it at once. The table is a server data file:
  `datatables/dynamic_region_spawns/` ships two, three banthas for a test and April Fools'
  AT-ATs. When the call runs on a game server other than the universe's, it forwards the creation
  and returns no id.
- **A theater**: a set of objects from a table under `datatables/theater/`, placed together, with
  `getGoodLocation` free to move it, and removed together. It is a camp's dressing, not a spawn.
- **A lair**: an object (`object/tangible/lair/npc_lair.iff`) with a lair type, one of the 1,829
  tables under `datatables/npc_lair/` (`bantha_herd`, `alkahara_bandit_camp`, …). It spawns that
  table's creatures at the level it is given, respawns them, and can be destroyed by players. The
  game's own spawners make one with four calls.

**How it was found.** Read, not run (`script/…` is in swgsource-dsrc, `src:…` in swgsource-src,
lines of `magaoidh` at `c3d0b16b`):

- Region: `script/base_class.java:18531`;
  `src:engine/server/library/serverScript/src/shared/ScriptMethodsRegion.cpp:1135-1168`;
  `src:engine/server/library/serverGame/src/shared/region/RegionMaster.cpp:1156-1252` (only the
  universe process creates it, `:1165-1170`; the object is persisted, `:1192-1196`; the duration
  and its third more, `:1247-1248`). The spawning and the end:
  `script/systems/regions/dynamic_region_master.java:24-131` (the restart, `:24-31`; the end,
  `:37-98`; one `create.object` for each row, `:99-131`). `deleteRegion` destroys the region's
  object (`ScriptMethodsRegion.cpp:645-664`). The game's only caller is a test:
  `script/test/mboudreaux_test.java:574`.
- Theater: `script/library/theater.java`;
  `src:engine/server/library/serverScript/src/shared/ScriptMethodsObjectCreate.cpp:196-300`;
  `src:engine/server/library/serverGame/src/shared/object/IntangibleObject.cpp:200-380`.
- Lair: `script/systems/npc_lair/npc_lair.java:70-124` (set up from its type),
  `:260-442` (spawn), `:518-700` (spawn each creature, respawn); `lair_destruct.java:29-55`
  (destroyed by players); made as the game's spawners make one:
  `script/systems/spawning/spawn_base.java:180-215`, and by hand in a developer's script,
  `script/working/cmayer/lairtest.java:15-38`.
- A kill counts for a Chronicles kill task by the creature's name, whoever spawned it, unless the
  Storyteller did (`script/library/pgc_quests.java:1890-1935`;
  [chronicle limits](chronicle-limits.md)).

*Unverified in a running game*: that a region's or a lair's creatures count for a kill task (by
reading they do: neither is a Storyteller creature); whether a lair is saved across a restart;
whether destroying a lair takes its creatures with it.

**What it means for us.**

- A timed spawn region is not a hunting ground. Its creatures run out, and its tables are not
  ours to choose: two ship, and a new one is a file in the game's image. `world` with `respawn`
  does more today. Not used.
- A theater is a camp's objects placed together; `world` places objects one by one and can check
  each. Not used.
- A lair is the game's own hunting ground: a shipped creature mix, respawning, at a level. It is
  the candidate for a phase's hunting ground, as a bridge verb that places and removes one
  ([game systems](../proposals/game-systems.md#9-what-a-design-must-not-assume) and issue #155).
