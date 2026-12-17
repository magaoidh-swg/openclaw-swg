# An older Core3 game master module ignores a field it does not know

**The fact.** The Core3 fork's game master module takes one Lua table per call
(`GameMaster:_move(spec)`, `_give(spec)`, …) and reads only the keys it knows. A key it does not
know is not refused: it is ignored, and the call does what it did before the key existed. So a
newer call against an older module can do something else than asked, with a reply that says `ok`.

**How it was found.** In `MMOCoreORB/bin/scripts/custom_scripts/screenplays/game_master/game_master.lua`
of magaoidh-swg/swgemu-Core3 (branch `magaoidh`), `GameMaster:_move` before commit `00ffb11a4d`
(the commit that added `zone`, issue magaoidh-swg/swgemu-Core3#118) reads `spec.undo`, `spec.parent`,
`spec.x`, `spec.y`, `spec.z` and `spec.dry`, and teleports within the planet the character is on:
a `zone = "naboo"` in the table is never read. Its dry run answers
`{ok = true, dry = true, target = …}` with no `zone`. From `00ffb11a4d` on, `cross_zone` checks the
zone first: `bad_argument` (`field = "zone"`) for a malformed or space name, `zone_not_loaded` for a
planet the server has not loaded, and a dry run that would change planet answers with `zone` and
`from`.

**What it means for us.** A tool that uses a new field of the module asks first with a dry run and
reads the reply for the new field's own answer, never only `ok`: the Core3 staff tool's warp to
another planet (`drivers/core3/staff.ts`, `crossPlanetRefusal`) sends the move only when the dry run
names the planet it would go to, and otherwise says "this server cannot move between planets" and
moves nobody. The same holds for any later field: an older server would answer `ok` and do the old
thing. It is the Core3 side of [a missing verb answers nothing](a-missing-verb-answers-nothing.md).
