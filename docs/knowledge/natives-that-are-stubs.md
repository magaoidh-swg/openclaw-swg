# A native can be a stub

**The fact.** `script/base_class.java` lists every native function a script can call. A name there
is a promise, not a fact. Two that sound like "can a player stand here" do nothing:

- `isValidLocation(location, radius)` always returns true.
- `getCollidesWithObject(location, radius)` always returns false.

`getValidLocation` rests on the same call as the first. `getCoverAtLocation(x, z)` is the one
script native that runs a real collision query: a sphere of 4 m at ground level, whose size cannot
be chosen.

**How it was found.** In
`src:engine/server/library/serverScript/src/shared/ScriptMethodsWorldInfo.cpp`:

- `ScriptMethodsWorldInfoNamespace::isValidLocation` (line 1441): the whole body is `return true;`.
- `ScriptMethodsWorldInfoNamespace::getCollidesWithObject` (line 1524):
  `CollisionWorld::query(Sphere(location, radius), nullptr)`. It passes no list for the results,
  and the query then tests nothing.
- The declarations: `script/base_class.java:17735` (`isValidLocation`), `:5322`
  (`_getCollidesWithObject`), `:18954` (`getCoverAtLocation`).

**What it means for us.**

- Before a design builds on a native, read its C++ in
  [swgsource-src](https://github.com/magaoidh-swg/swgsource-src): find the name in the `JF(...)`
  table of a `ScriptMethods*.cpp` file, then read the function. Then run it against a live game
  before you claim it works.
- A native that was not read in C++ is marked *unverified* in
  [game-systems.md](../proposals/game-systems.md).
- The place check does not use the two stubs. What it uses, and how good each answer is:
  [a valid point can be inside a wall](a-valid-point-can-be-inside-a-wall.md).
