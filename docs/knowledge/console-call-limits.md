# The limits of one console call

**The fact.** The service reaches the game with one line to the cluster's console:
`game any runScript gm.gm_bridge <method> <query>`. Four limits come with that.

1. **One line, 2,000 bytes.** The query is URL-encoded and has no line break.
2. **The handler gets the text after the first occurrence of the method name in the line.** A
   method whose name occurs in `game any runScript gm.gm_bridge` would get the wrong text, and a
   call with nothing after the method name throws.
3. **A reply from a console handler is cut at 1,500 characters**, with ` ...(cut)` added. Line
   breaks in it are escaped as `\n`.
4. **A result event's `detail` is cut at 3,000 characters**, and an event line stays under 4 KB.

**How it was found.**

- 2: `src:engine/server/library/serverGame/src/shared/console/CentralCommandParserGame.cpp`,
  `performParsing`: `originalMessage.substr(originalMessage.find(argv[4]) + argv[4].length() + 1)`.
- 3: `script/gm/gm_bridge.java`, `doEvalHere`: `oneLine(detail[0], 1500)` (line 534), and
  `oneLine` below it. The cut is the bridge's own.
- 4: `script/library/gm_bridge_lib.java:22`: `DETAIL_MAX = 3000`.
- 1 and the rest: [the bridge protocol](../design/gm-bridge-protocol.md#1-request).
- In the service: `packages/core/places.ts` (`MAP_PAGE = 18`) and
  `packages/core/placecheck.ts` (`PLACE_BATCH = 6`) are sized to the 1,500 characters.

**What it means for us.**

- Anything long is read in pages. A planet's map is read 18 places a call, a place check asks six
  points a call.
- Anything long to write is built in steps kept on the game's side until a last call: a chronicle
  is `draft`, then one `task` for each task, then `start`.
- A reader run through `eval` in the console context prints short rows with a separator, not
  prose.
- Every request carries `id`; the reply and the event carry it back. Always send a query, even
  for `ping`.
- A game built before a verb existed answers that verb with no `OK`/`ERROR` line at all. The
  service treats silence after an answered `ping` as "this game does not have the verb".
