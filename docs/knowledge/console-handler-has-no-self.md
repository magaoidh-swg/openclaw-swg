# A console handler has no self

**The fact.** `game any runScript <script> <method> <text>` calls a public method of a script
class on a game server with no object behind it: `getSelf()` has nothing to return. Every script
helper that uses `getSelf()` fails there. That includes `messageTo`, `LOG`, and `create.object`,
so a creature cannot be created from a console handler.

**How it was found.**

- `src:engine/server/library/serverGame/src/shared/console/CentralCommandParserGame.cpp`,
  `performParsing`: `runScript` calls `GameScriptObject::callScriptConsoleHandler(scriptName,
  methodName, "u", params)` with one string parameter and no object.
- `script/gm/gm_bridge.java:48`: "Console context has no self: never call base_class helpers that
  use getSelf() (messageTo, LOG)", and line 155: `remoteMessageTo`, "not messageTo: messageTo
  needs a self".
- `script/library/create.java:92-115`: `create.object` calls `getSelf()` for its log line and for
  the `spawnedBy` script variable of the creature.
- `script/gm/gm_bridge.java:413`: "A creature cannot be created from here (the console has no
  script context), so an unseen keeper is placed and its own script spawns and keeps the
  characters."

**What it means for us.**

- A console handler does only what static calls with an explicit object can do: look a player up,
  create a plain object (`createObject`), set objvars, send a message to an object with
  `remoteMessageTo`.
- A verb about a player finds the player and hands the work to `gm.gm_bridge_player` on the
  player's own game server. The console reply is `OK <id> accepted`; the outcome is an event.
- A verb that must spawn creatures with no player places an object and lets that object's script
  spawn them. `world kind=npc` does this with a keeper (`gm.gm_world`).
- The same holds for an `eval` with no `player`: it runs in the console context.
- `any` in the console line means any game server. A verb about a place is sent to the process
  that runs the planet (`game <pid> runScript …`, the pid from `game enumerate`).
