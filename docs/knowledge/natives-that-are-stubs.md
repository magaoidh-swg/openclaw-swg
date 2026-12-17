# A native can be a stub

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A native can be a stub](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/natives-that-are-stubs.md). Read it there. This note
keeps what is specific to this product.

**What it means for us.**

- Before a design builds on a native, read its C++ in
  [swgsource-src](https://github.com/magaoidh-swg/swgsource-src), as the shared note says, then run
  it against a live game before you claim it works.
- `getLocalDayLength` always answers 0.5 (`src:engine/server/library/serverScript/src/shared/ScriptMethodsTerrain.cpp:569-579`).
  The "day" or "night" that `situation` writes (`gm_bridge_player.java:1163`, `utils.isNightTime`,
  `script/library/utils.java:2496-2499`) is the first or the second half of the planet's cycle, not a
  length the game knows. *Not yet in the shared note.*
- A native that was not read in C++ is marked *unverified* in
  [game-systems.md](../proposals/game-systems.md).
- The place check does not use the two stubs. What it uses, and how good each answer is:
  [a valid point can be inside a wall](a-valid-point-can-be-inside-a-wall.md).
