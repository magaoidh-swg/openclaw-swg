# Dungeon spawning, cutscenes and quest waves

**The fact.** The dungeon sequencer starts from an `instance.data_table` on a controller.
Rows select objects, triggers, positions, scripts and optional respawns. The checked-in
controller references point to authored instances and Galactic Civil War city invasions.
The game also has a cutscene sequencer and a ground-quest wave task with separate entry points.

**How it was found.**

- `script/systems/dungeon_sequencer/sequence_controller.java:34–93,175–192,390–426,679–701`
  reads the table and starts trigger rows, including `default`, after five seconds. Coordinates
  are relative outdoors unless `worldLoc` is set; indoor rows resolve a named cell.
  Tusken buildings have relative offsets in `datatables/spawning/heroic/heroic_tusken_army.tab:3–9`
  and named interior cells in `datatables/spawning/heroic/tusken/cantina.tab:3–8`.
  The Meatlump and Echo Base controllers are instance examples beyond the original heroics
  (`datatables/buildout/dungeon1/mtp_hideout_instance.tab:3`,
  `datatables/buildout/adventure2/echo_base.tab:213`).
  The city controllers set `worldLoc` and attach `gcw_city`
  (`datatables/buildout/naboo/naboo_5_6.tab:53`,
  `datatables/buildout/tatooine/tatooine_4_3.tab:559`,
  `datatables/buildout/talus/talus_5_3.tab:217`). The checked-in `instance.data_table`
  references provide no generic scene encounter. Independently supplied tables are *unverified*.
- `sequence_controller.java:193–277,1459–1492` bumps the session on cleanup or destruction,
  destroys registered children and sweeps nearby temporary objects parented to that controller.
  Both the termination callback and delayed spawn verify the session. Only `respawn >= 0`
  schedules another spawn. `-1` is the default in the Tusken tables (both :2).
  Its NPC spam path builds a `sequencer_spam` string ID (`sequence_controller.java:1632–1638`).
- `script/content_tools/sequencer_master_object.java:95–106,209–392` reads
  `datatables/sequencer/event_sequence/` tables for registered actors' actions, such as facing,
  animation and speech. `script/library/sequencer.java:26–36,160–169` supplies helpers for
  that controller.
- `script/quest/task/ground/wave_event_controller.java:13–20,219–256,260–355` reads
  active ground-quest task data for targets, delays and guards. Its utterance becomes a prose
  string ID (`script/quest/task/ground/wave_event_on_creature.java:21–36`).

**What it means for us.** Scene `wait` and `ambush` beats already schedule timed entrances near
a player (`drivers/swg-source/storyrun.ts:453–525`). A fight can outlast its next timed entrance.
The runner handles defeat and expiry separately, and advances a finished fight when at least one
tracked fighter was defeated (`drivers/swg-source/storyrun.ts:1277–1292`).
The bridge schedules expiry for its actors, normally after 30 minutes
(`script/gm/gm_bridge_player.java:1036,1073`, `script/gm/gm_actor.java:171–175`).
Use an authored quest or dungeon table for its own encounter. A scene wave that must wait
for a previous group's defeat belongs in the scene runner. Replaying instance or invasion
tables at arbitrary locations and the effects on their rewards and lockouts are *unverified*.
