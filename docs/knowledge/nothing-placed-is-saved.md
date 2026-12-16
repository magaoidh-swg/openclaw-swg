# Nothing the bridge places is saved

**The fact.** What the bridge puts into the world is in the game's memory only: the actors of a
scene, a prop, a world change's object or keeper and its characters, a change's place on the
planetary map, a planet's news edition, a planet's weather (issue #213), a window that asks a player something. A restart of the
game removes all of it. Three things are the game's own and are saved: a chronicle (a quest the
game master wrote is an ordinary quest object, saved with the player's progress), a waypoint in a
datapad (saved with the character), and the login message (an object variable on a planet object).

**How it was found.**

- [The bridge protocol](../design/gm-bridge-protocol.md#world-things-placed-for-everyone):
  "Nothing it makes is saved to the database: the caller remembers what it placed and places it
  again after a restart."
- `script/gm/gm_world.java` and `script/gm/gm_news.java`, the comments at the top of each.
- `script/gm/gm_bridge.java`, the comments of `doMap` (a dynamic map location, in the planet
  object's not-persisted data) and `doMotd` (the objvar `galaxyMessage`), and
  `gm_bridge_player.java`, `doWaypoint`. Read, not yet seen in game: *unverified* there.
- In game: world changes were lost with a restart of the whole game and put back by the service
  ([changelog](../history/CHANGELOG.md), server 0.23.1 and 0.25.0).
- [Design document, "What happens when"](../design/game-master.md#8-what-happens-when).

**What it means for us.**

- The service's store is where such a thing is remembered: what was placed, where, and for which
  arc or story. After a restart of the game the service places it again within a minute, and
  checks the place again as the game is then.
- A single zone's restart loses what was placed in that zone and nothing else. It is told by the
  zone's process number
  ([a zone's restart is told by its process number](a-zones-restart-is-a-new-process-number.md)),
  and only that zone's things are put back.
- A world change keeps the point that was asked for, not the point it was moved to.
- What the game saves itself is never put back: the service remembers that it set the login
  message and gave a waypoint, and reads the game to show how they stand.
- A scene that was in progress at a restart has ended without an ending. Nothing stages it again
  by itself; an agent that picks the story up does.
- Every new thing the bridge places needs an answer to "what survives a restart", written in the
  design document, before it merges.
- Lost at logout as well: the six-second completion of a comm call, a message window that was
  open ([game-systems.md, 6.6](../proposals/game-systems.md#66-what-survives)). `advance` recovers
  each.
