# The planetary map lives in memory

**The fact.** The map a player opens in game (banks, cantinas, starports, trainers, points of
interest, player cities) is not in any file. Each planet's game server keeps the list in memory:
a building adds itself when it loads, and a player city when it is founded. So the list can be
read only from a running game server of that planet, and it changes while the game runs.

**How it was found.**

- `src:engine/server/library/serverGame/src/shared/core/PlanetMapManagerServer.h`: the class that
  holds it.
- `script/base_class.java:18286`: `getPlanetaryMapLocations(String category, String subCategory)`,
  the native the reader calls; `:18234`: `_addPlanetaryMapLocation(...)`, what a building's script
  calls.
- In game: four zones of a live game were read in 11 seconds, 18 places a call
  ([README](../../README.md#state-of-the-project); the flow is in the
  [design document](../design/game-master.md#the-planets-own-maps)).

**What it means for us.**

- The service reads each running planet's map through a small reader run with `eval` on that
  planet's process, and keeps it in its own store with the time it was read
  (`packages/core/places.ts`). It is read again after a day, or at once on request.
- A planet that has not started has no map
  ([planets start when first visited](planets-start-when-first-visited.md)).
- A place on the map is where players are sent, beside the building, not inside it. The place
  check must pass such a point.
- Putting the game master's own places on a player's map would use the same native
  (`addPlanetaryMapLocation`); it is not built, and the entry would be gone with a restart.
