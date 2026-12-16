# Planets start when first visited

**The fact.** A SWG Source cluster is several processes: a central server, a planet server and one
or more game servers for each zone, and others (login, chat, database). Not every zone is started
at boot. A zone that is listed in the configuration but not running is started when a character
first logs in to it or travels there. Until then the planet has no game server: no map to read, no
point to check, nothing to place, and a console line sent to it has no process to go to.

**How it was found.**

- `src:engine/server/application/CentralServer/src/shared/CentralServer.cpp`, the handler of
  `RequestGameServerForLoginMessage` (near line 3295): when no game server holds the scene and the
  scene is known, "Starting planet server for login", `startPlanetServer(...)`, and the login
  waits. A scene that is not in the `startPlanet=` list is refused with a warning.
- The list: `startPlanet=<scene>` lines under `[CentralServer]` in the game's configuration
  (`linux/localOptions.cfg` in [SWG-Source/configs](https://github.com/SWG-Source/configs)).
- In game: the maps of four zones were read from a live game
  ([README](../../README.md#state-of-the-project)); what the service does about the others is
  in the [design document](../design/game-master.md#the-planets-own-maps).
- Which zones a given server starts at boot depends on its own configuration: *unverified* here.

**What it means for us.**

- `game enumerate` on the console lists the processes that run, with a pid for each planet. The
  service sends a verb about a place to that pid, and treats a planet that is not listed as "not
  started", never as an error of the caller.
- The data API lists such planets as `notStarted`, and the place picker shows them and does not
  let them be chosen.
- On a planet that is not up nothing is tried and nothing fails: a world change, a story's step
  and the planet's news wait, and are placed within a minute of the planet coming up. The one place
  that says which zones are up is `packages/core/zones.ts`; the rule and what each feature does
  are in the [design document](../design/game-master.md#zones-that-come-and-go).
- A story or an arc may name a planet that is not up right now: it starts when a player travels
  there. Only a planet a person switched off is refused.
- A tool says one sentence about such a planet: "<planet> is not running now; it starts when a
  player travels there. Nothing was placed; it will be placed when it is up".
- A place on a planet that has not started is "not checked", and the answer says so.
- In a test in game, travel to the planet with the test character first, then read its map.
