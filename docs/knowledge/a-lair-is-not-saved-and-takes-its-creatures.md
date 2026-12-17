# A lair is not saved, takes its creatures with it, and can end by itself

**The fact.** A lair (`object/tangible/lair/npc_lair.iff` with a lair type from `datatables/npc_lair/`)
made by a script:

- **is not saved**: a restart of the game, or of its planet's zone, leaves no lair;
- **takes its creatures with it** when it is destroyed (a creature in a fight finishes it first,
  for up to about a minute; a creature a player tamed stays);
- **can end by itself**: players can destroy its den, it ends after its creatures respawned three
  times its population, and it is destroyed when nobody woke it for about ten hours (and after at
  most twenty of those checks);
- **destroys itself at once in a mission city or on a battlefield**, while the call that made it
  still answered with its object id;
- spawns its creatures about four seconds after it is set up, at the level it is given; they count
  for a Chronicles kill task by creature name or social group, as any creature does.

**How it was found.** Read in the game's source by the game-side agent (issue #226, the game-side
comment; `script/…` is swgsource-dsrc at `93cab575`, `src:…` swgsource-src at `4fe32183`):
`object/tangible/lair/npc_lair.tpf:30` (`persistByDefault = false`),
`src:…/ScriptMethodsObjectCreate.cpp` and `src:…/serverGame/src/shared/core/ServerWorld.cpp:1035-1038`
(a script's object is persisted only when asked), `script/library/poi.java:38-74` and `:470-477`
with `script/theme_park/poi/poi_object.java:34-38`, `:97-100`, `:107-165` (the clean-up of its
creatures), `script/systems/npc_lair/npc_lair.java:78-90` and `lair_destruct.java:29-55` (how it
ends), `poi_object.java:41-54` (a city or a battlefield) and `:417-447` (unvisited),
`npc_lair.java:111-122` (the spawn's delay), `library/xp.java:728`, `:887-935` and
`library/pgc_quests.java:1904-1961` (kill credit). *Unverified in a running game* until a game runs
bridge 5: that the creatures spawn and respawn, that removing a lair clears them, that a kill task
counts one, and that a check after a restart answers the old lair gone.

**What it means for us.**

- A lair is a world change of kind `lair`, placed with the bridge verb `lair` (bridge 5) on the
  planet's own game server, and placed again after a restart of the game or of its zone, like any
  world change ([a world change](../design/game-master.md#a-world-change)).
- It is **never placed twice in one run of its zone**: a lair that is gone (destroyed, spent,
  unvisited) waits for the next start of its planet, and the World page says so.
- It is checked a few seconds after it is placed; one that is gone by then is said to have
  destroyed itself (a town or a battlefield), and the service keeps lairs out of towns by the
  planet's map before it places one.
- Removing it (a phase that ends, an undo) destroys only the lair; the game clears its creatures.
