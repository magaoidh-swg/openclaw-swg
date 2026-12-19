# The events file resumes from its saved place

**The fact.** The service reads the bridge's events file from the byte offset it saved, so a line
written while the service was down is delivered on the next start. A `heard` in that stretch is
acted on then, however long ago it was said. The reader does not drop a line for being old.

**How it was found.** `primeTail` in `drivers/swg-source/server.ts` reads `events_position` and
calls `primeAt` with that offset and inode. `primeAt` in `drivers/swg-source/tail.ts` sets the
next read to that offset. After the lines are stored, the new offset is saved. With nothing
saved, the first read starts at the end of the file and so skips what is already there. A `heard`
line in a batch is passed to `gameEvents` with the rest of that batch.

**What it means for us.**

- A rule that acts on `heard` can see a line that was said while the service was stopped. The
  reader will not have thrown it away.
- Such a rule decides for itself how old a line still is. Nothing in the reader does that.
