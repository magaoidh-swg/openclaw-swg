# x is east and z is north; a direction is worked out by the service

**The fact.** On every planet of SWG Source a position on the ground is `x` and `z`: `x` grows to
the east and `z` to the north (`y` is height). The game's own scripts say so:

- `utils.getHeadingToLocation` (`script/library/utils.java`, line 1998 in the checkout read) is
  `atan2(-dx, dz)` with `dx = there.x - here.x` and `dz = there.z - here.z`: a place straight
  ahead on `+z` has heading 0.
- `utils.getStringCardinalDirection` (the same file, line 5391) names a heading from -22.5 to 22.5
  degrees "north", one from -67.5 to -22.5 (`dx > 0`, `dz > 0`) "northeast", and one near -90
  (`dx > 0`) "east". Missions use it for the words they show a player.
- The bridge's `situation` gives `position: <x> <z>` from `getWorldLocation`, the world position,
  also inside a building (`script/gm/gm_bridge_player.java`, `doSituation`).

Core3 names its axes differently: there `y` is north-south and `z` the height
(`skills/core3/teleport-and-locations/SKILL.md`).

**How it was found.** On a deployed server a model at low effort was given the player's position
and a place's coordinates and asked which way the place was. It gave the right distance and north
and south swapped, twice ("south-east" for a place 46 m east and 70 m north). Then the scripts
above were read.

**What it means for us.**

- A model is not left to work out a direction. In a turn of the runner, every place that
  `catalog kind=place` finds ends with how far and which way it is from the player who asked
  (`| 84 m north-east of kira`), worked out in the service from where the player stands when the
  lookup runs: `withBearings` in `packages/core/bearing.ts`, wired in `fromTheAsker` in
  `drivers/swg-source/tools.ts`. The turn's header and the Support prompt say to give those words
  as they are.
- The compass word comes from `direction` in `packages/core/placecheck.ts`, the same that a
  checked point's "nearest good point" and `beside <character>` use, with `x` east and `z` north.
- A test over the eight directions and the case seen on the server is
  `packages/core/bearing.test.ts`.
