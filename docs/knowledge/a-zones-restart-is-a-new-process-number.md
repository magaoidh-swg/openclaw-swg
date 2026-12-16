# A zone's restart is told by its process number

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A zone's restart is told by its process number](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/a-zones-restart-is-a-new-process-number.md). Read it there. This note
keeps what is specific to this product.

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
- Whether the central server can be started again inside a running container, which would begin
  the counter at 1 with the container's start time unchanged, is *unverified*. The supported way
  to restart the game is to restart its container.
- What the service does with all this: [the design document, "Zones that come and go"](../design/game-master.md#zones-that-come-and-go).
