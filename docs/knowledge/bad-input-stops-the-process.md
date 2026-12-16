# Bad input can stop a game server

**The fact.** Many native functions end the game server process when they are given bad input: a
datatable function on a file that is not a datatable, an object template that does not exist, an
index past the end of a fixed array. It is a fatal error in C++, not a Java exception, so a
`try` in the script does not catch it. Every player on that planet is disconnected.

**How it was found.**

- In game: an agent exploring quest data with `eval` called a datatable function next to a file
  that is not a datatable, and a planet's game server stopped
  ([changelog](../history/CHANGELOG.md), server 0.4.0).
- A chronicle has twelve task slots; the engine does not check, and a thirteenth writes past the
  end of an array ([game-systems.md, 6.1](../proposals/game-systems.md#61-what-a-chronicle-is)).
- [The bridge protocol](../design/gm-bridge-protocol.md#5-rules-for-adding-a-verb), rules 2 and 3.

**What it means for us.**

- A bridge verb validates every argument with a lookup that is safe on bad input before its first
  native call, and never passes a caller's path to a loader.
- The service checks names against the game's tables before anything is sent
  (`drivers/swg-source/names.ts`), so a wrong name is refused with close names and never reaches a
  native.
- `eval` is a last resort, is off unless the game's configuration turns it on, and the service
  refuses code it can recognise as dangerous (`drivers/swg-source/eval.ts`).
- Explore the game's data by reading files (`find`, `read`, `catalog`), never by running code in
  the game.
- When you try a new verb in game, try it with bad input on a test server with nobody else online.
