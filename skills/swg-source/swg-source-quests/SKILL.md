---
name: swg-source-quests
description: Ground quests on a SWG Source (NGE) server - how a quest chain is stored in the quest tables, how to read the next quest and its branches from disk, and how to move a character along a chain with nge_quest without skipping rewards. Use when asked to complete, skip, fix, reset or explain quests or a quest line such as Legacy.
---

# Ground quests

## What the game stores

A character's journal holds **active** and **completed** ground quests. `nge_quest action=list`
reads it (`state=completed` for the finished ones, `match=<text>` to filter). It is not in the
database tables you can query with `nge_sql`, and not in object variables.

## Where a quest is defined

Two tables per quest, both under
`dsrc/sku.0/sys.shared/compiled/game/datatables/` (read with `nge_read`, search with `nge_find`):

| File | Useful columns |
|---|---|
| `questlist/quest/<name>.tab` (one row) | `LEVEL`, `PREREQUISITE_QUESTS`, `EXCLUSION_QUESTS`, `ALLOW_REPEATS`, the `QUEST_REWARD_*` columns, `QUEST_REWARD_FACTION_NAME` |
| `questtask/quest/<name>.tab` (one row per task) | `ATTACH_SCRIPT` (the task type), `TASKS_ON_COMPLETE`, `GRANT_QUEST_ON_COMPLETE` (the next quest) |

Line 1 is the column names, line 2 the column types, data starts on line 3. The quest's name for
`nge_quest` is the file name without `.tab`.

A chain is not one list. Each quest names what follows it (`GRANT_QUEST_ON_COMPLETE` on its last
task) or what it needs (`PREREQUISITE_QUESTS`), and some steps are started by an NPC conversation
and name nothing.

## Moving a character along a chain

1. `nge_quest action=list match=<line>` to see what is active now.
2. `nge_quest action=complete name=<active quest>`. The game gives that quest's rewards and its
   own scripts may start the next quest.
3. List again. Take what the game started; do not guess a name.
4. Nothing new is active: read the finished quest's `questtask` table for
   `GRANT_QUEST_ON_COMPLETE`, or find the quest whose `PREREQUISITE_QUESTS` names it
   (`nge_find pattern=<name> path=…/questlist/quest`). Then `action=grant` it.
5. Repeat, one quest at a time, reporting each. Stop at the number asked for.

Rules that keep a character's journal sane:

- `complete` works only on an **active** quest. To finish one that was never started, `grant`
  first, then `complete`.
- Do not grant a quest far down the chain to skip ahead unless asked: its prerequisites stay
  incomplete and later quests may refuse.
- Completing skips the story steps but not the rewards. Tell the player what they received.
- `clear` removes a quest, active or completed, so it can be taken again. It does not take
  rewards back.

## Branches

Faction and other choices are separate quests with similar names (for example `…_imp` and
`…_reb` variants, `_v2` remakes). `EXCLUSION_QUESTS` shows quests that cannot both be done, and
`QUEST_REWARD_FACTION_NAME` shows a side. When the choice was given ("Rebel, light side"), follow
it; when it was not and the branch matters, ask before choosing.

## Limits

- Space quests are a different system and `nge_quest` does not cover them. Say so.
- A grant the game refuses returns its result code: 1 already active, 4 already complete,
  5 prerequisites not met, 6 excluded by another quest.
