# The planetary map lives in memory

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [The planetary map lives in memory](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/planetary-map-in-memory.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product.** Four zones of a live game were read in 11 seconds, 18 places a call
([README](../../README.md#state-of-the-project); the flow is in the
[design document](../design/game-master.md#the-planets-own-maps)).

**What it means for us.**

- The service reads each running planet's map through a small reader run with `eval` on that
  planet's process, and keeps it in its own store with the time it was read
  (`packages/core/places.ts`). It is read again after a day, or at once on request.
- A place on the map is where players are sent, beside the building, not inside it. The place
  check must pass such a point.
- The game master's own places are on every player's map through the same native
  (`addPlanetaryMapLocation`): the bridge verb `map` (bridge 1) and `onMap` on a world change. An
  entry is gone with a restart, and the service adds it again.
