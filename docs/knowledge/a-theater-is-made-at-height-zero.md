# An engine theater is made at height zero, and only what snaps to the terrain is lifted

**The fact.** `createTheater` places every object of a table under one hidden master object
(an engine theater, `object/intangible/theater/base_theater.iff`):

- **The master is made at height 0**, not at the ground's height, whatever the point given; each
  object is made at the master's position plus its row's offset, which is a few metres at most
  (0 for every row of `graveyard.tab` and `fire_pit.tab`; up to 3 for the X-wing's sparks).
- **An object is lifted onto the ground only when its shared template snaps to the terrain.**
  Static objects do not (`snapToTerrain = false` in the static base, which gravestones, fire pits
  and particle effects inherit); tangible objects such as furniture do. So a table of static
  scenery placed away from sea level is likely to stand at height 0: under the ground, or in the
  air.
- **Nothing of it is saved**, the master and every object; destroying the master destroys every
  object it made.
- There are two systems called a theater: this engine one, and the camps that
  `script/library/theater.java` builds for a lair type whose name holds `theater`.

**How it was found.** Read in the game's source (swgsource-dsrc at `447020a49`, swgsource-src at
`4fe32183`), for #398: `src:engine/server/library/serverScript/src/shared/ScriptMethodsObjectCreate.cpp:293-294`
(the master at height 0, made unsaved), `src:engine/server/library/serverGame/src/shared/object/IntangibleObject.cpp:237-238`
(each object at the master's position plus its row, made unsaved) and `:356-382` (destroyed with the
master), `src:engine/server/library/serverGame/src/shared/object/ServerObject.cpp:1359` (lifted only
when the shared template snaps), `sku.0/sys.shared/compiled/game/object/static/base/shared_static_base.tpf:16`
(`snapToTerrain = false`) and `object/tangible/base/shared_tangible_base.tpf:21` (`true`), the
event perk deed's own call `script/systems/event_perk/event_perk_deed.java:206`, and
`script/systems/npc_lair/npc_lair.java:33-44` (the lair camps), and the `y` column of
`datatables/theater/event_perk/*.tab`. *Unverified in a running game*:
where the client draws such objects, and whether the event perk deeds stand on the ground because
of something not read here.

**What it means for us.** A world change of kind `theater` (proposed in the domain model, decision
D6 of [domain.md](../design/domain.md)) is not built until a spike on a test stack measures each
object's height on the server for every table it would offer. The catalog offers only the tables
that stand on the ground.
