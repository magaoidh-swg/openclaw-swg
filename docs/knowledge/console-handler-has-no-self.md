# A console handler has no self

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A console handler has no self](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/console-handler-has-no-self.md). Read it there. This note
keeps what is specific to this product.

**In the bridge.**

- `script/gm/gm_bridge.java:48`: "Console context has no self: never call base_class helpers that
  use getSelf() (messageTo, LOG)", and line 155: `remoteMessageTo`, "not messageTo: messageTo
  needs a self".
- `script/gm/gm_bridge.java:413`: "A creature cannot be created from here (the console has no
  script context), so an unseen keeper is placed and its own script spawns and keeps the
  characters."

**What it means for us.**

- A verb about a player finds the player and hands the work to `gm.gm_bridge_player` on the
  player's own game server. The console reply is `OK <id> accepted`; the outcome is an event.
- A verb that must spawn creatures with no player places an object and lets that object's script
  spawn them. `world kind=npc` does this with a keeper (`gm.gm_world`).
- The same holds for an `eval` with no `player`: it runs in the console context.
- A verb about a place is sent to the process that runs the planet (`game <pid> runScript …`, the
  pid from `game enumerate`).
