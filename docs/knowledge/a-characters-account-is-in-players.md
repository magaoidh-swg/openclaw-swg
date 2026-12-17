# A character's account is in the game's table `players`

**The fact.** The game's database maps every character to its account: the table `players` has
`character_object` (the character's object id) and `station_id` (its account), with an index on
`station_id`. The service can tell two characters of one player apart from two players with one
read-only query, and needs no change to the game. Scripts know the account too:
`getPlayerStationId(obj_id)` reads it from the name manager, and the game itself uses it for its
"same player" checks.

A character that listens, placed as a world change (`world kind=npc listens=1`), carries the game's
actor script and writes `near` and `left` for players within 16 m, and `heard` when one speaks. Each
event names the player and their object id (`who_oid`), which is what the account is read by.

**How it was found.** Read, not run (`script/…` in swgsource-dsrc, `src:…` in swgsource-src, the
commits the deployed NGE image is built from; issue #325's research):

- The table: `src:game/server/database/schema/players.tab` (`station_id`, `players_station_id_idx`).
  The columns exist on a running game's database (checked read only, no row read).
- In script: `script/base_class.java` `getPlayerStationId` and `charactersAreSamePlayer`;
  `src:engine/server/library/serverScript/src/shared/ScriptMethodsPlayerAccount.cpp` (the native);
  `src:engine/server/library/serverGame/src/shared/core/NameManager.cpp` `getPlayerStationId`.
- The listening character: `script/gm/gm_world.java` (`listens` attaches `gm.gm_actor`),
  `script/gm/gm_actor.java` (`NEAR_RANGE` 16, `near` on entering, `left` on leaving, `heard`; for
  10 s after it appears it reports `near` once for each player and never `left`).

**A station id may be negative.** The game keeps it as a signed number, and on a live SWG Source
server every account's station id read from `players` was negative (seen read only on the deployed
server, issue #354). A reader that takes only digits drops every row without a word: an event then
paid nobody, and the audit's team section was empty. Every reader of a station id uses `STATION_ID`
(`packages/core/attendance.ts`, any integer), and no number stands for "no account" in a query
(`select null`, never `select -1`).

Whether `left` is written when a player logs out inside the volume is *unverified*: the bridge's
`logout` event closes a presence in any case.

**What it means for us.** An event's attendance counts accounts from the start
([the design](../design/game-master.md#an-events-attendance)): the station id is read with one fixed
query (`accountScript` in `packages/core/attendance.ts`) and kept only as a keyed hash, never shown
and never written to a log. The station id is an identifier of a real person's account: no page,
answer or error message quotes it.
