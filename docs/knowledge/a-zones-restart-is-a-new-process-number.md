# A zone's restart is told by its process number

**The fact.** `game enumerate` on the console prints one row for each game server process:
`pid, ospid, address, scene`. The first number is not the operating system's: the central server
gives it to a process when the process connects, from a counter that only goes up. A zone that
went down and runs again is therefore listed under a number it never had before, for as long as
the central server itself keeps running. The second number is the operating system's process id,
which the system may give out again. The game gives no start time for a zone.

A zone can have more than one row: a busy planet runs several game servers.

**How it was found.**

- The rows: `src:engine/server/application/CentralServer/src/shared/ConsoleCommandParserGame.cpp`,
  the `enumerate` branch (near line 102): `"%u, %u, %s, %s\n"` of `getProcessId()`,
  `getOsProcessId()`, `getRemoteAddress()`, `getSceneId()`, for every connection in
  `CentralServer::getGameServers()`. Nothing else is printed, so there is no start time to read.
- The number: `src:engine/server/library/serverUtility/src/shared/ServerConnection.cpp`.
  `onConnectionOpened` (near line 192) sets `processId = makeProcessId()`, and `makeProcessId`
  (near line 97) is `static unsigned long pid = 0; return ++pid;`: one counter in the central
  server's process, shared by every kind of connection. The central server then tells the process
  its number (`CentralGameServerSetProcessId`, `CentralServer.cpp` near line 905).
- The operating system's id: the connecting process sends `SystemAssignedProcessId(Os::getProcessId())`
  from the constructor of `ServerConnection` (near line 156), and the receiver keeps it as
  `osProcessId`.
- A game server that stops is started again by its planet server after a delay
  (`PlanetServer.cpp` near line 470, `gameServerRestartDelayTimeSeconds`, 60 by default in
  `ConfigPlanetServer.cpp`), and a planet server that stops is started again by the central server
  (`PlanetManager.cpp` near line 131). Seen in the source only; how long a zone is away on a live
  game is *unverified*.
- Whether the central server can be started again inside a running container, which would begin
  the counter at 1 with the container's start time unchanged, is *unverified*. The supported way
  to restart the game is to restart its container.

**What it means for us.**

- A zone's mark is the start of the whole game (the container's start time) and the central
  server's numbers of the zone's processes: `<start>#<pid>+<pid>` (`zoneMark` in
  `packages/core/zones.ts`). Everything placed on a planet is recorded with the mark of that
  moment. When the mark of a zone is another one, what was placed there is gone, and it is put
  back without asking the game about each object.
- The operating system's id is not used: it can come round again.
- A zone that went down and came back between two looks at the game is still caught: its number
  changed, though it was never seen to be away.
- The service sends a verb about a place to the process by this number (`game <pid> runScript …`),
  so the list is read again whenever the zones are looked at: a number from before a restart names
  no process.
- With more than one process for a planet, the loss of one changes the planet's mark and
  everything recorded for the planet is put back. A remove for the old object ids is sent first, so
  that what a surviving process still holds is not doubled. *Unverified* on a game with two
  processes for one planet: the tests have one for each.
- What the service does with all this: [the design document, "Zones that come and go"](../design/game-master.md#zones-that-come-and-go).
