# A verb the game does not have answers nothing: ask the bridge what it is

**The fact.** The console calls a bridge verb as a method of the script class
(`game any runScript gm.gm_bridge <verb> <query>`). When the class has no method of that name, as
in a game built from older scripts, the console prints nothing, which cannot be told from a slow
game server, a console that timed out, or a planet whose process has just gone (the engine's side
is in the shared SWG-Source skill:
[calling a script from the console](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/console-runscript.md)).
A caller that guesses from silence guesses wrong sooner or later, and each guess is one console
call wasted for every verb, on every start of the game.

Since bridge version 1 the scripts say what they are. `hello` answers the protocol, the version of
the scripts, every verb the class has (read from the class itself with reflection, so the list
cannot fall behind the code), and whether eval is on
([the protocol, section 6](../design/gm-bridge-protocol.md#6-versions)).

A window that asks a player something has the same trap one level up: the engine says nothing
when the player logs out with the window open, so no event is written and a caller that waits for
the answer waits for ever. That fact, with its source, is in the shared SWG-Source skill:
[a window says nothing when its player logs out](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/a-window-says-nothing-at-logout.md).

**How it was found.** `script/gm/gm_bridge.java` (`doHello`, `VERSION`, `PROTOCOL`) and
`script/gm/gm_bridge_player.java` (`doAsk`, `gmBridgeAnswer`) in
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc), and that repository's pull
request 19, which cites the engine's `ServerUIManager.cpp` for what a window reports. The silent
reply to an unknown method was seen on a live game with the `news` verb, before the game had it.
The verbs of bridge 1 were compiled and have not run in a game: their replies are *unverified*
there.

**What it means for us.**

- The service asks `hello` once for each start of the game and keeps the answer
  (`drivers/swg-source/verbs.ts`, `bridgeInfo`). A game that answers `ping` and not `hello` is
  **bridge 0**. Any other failure says nothing, and it asks again.
- Which bridge first had each verb is a table in code (`BRIDGE_SINCE` in
  `drivers/swg-source/hello.ts`). A path that needs a verb calls `need(verb)` first, which refuses
  with one sentence naming both versions and sends nothing. Never find out by calling the verb.
- A new verb needs three things besides its script: the bridge's `VERSION` raised, its row in the
  protocol's version table, and its row in `BRIDGE_SINCE` (`hello.test.ts` fails without it).
- Whoever opens a window keeps a clock: an agent's and a ticket's question end as "no answer"
  after their minutes, and a story's choice is asked again when the player is next seen.
