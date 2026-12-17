---
name: swg-source-quests
description: Ground quests on a SWG Source (NGE) server - how a quest chain is stored in the quest tables, how to read the next quest and its branches from disk, and how to move a character along a chain with quest without skipping rewards. Use when asked to complete, skip, fix, reset or explain quests or a quest line such as Legacy.
---

# Ground quests

## What the game stores

A character's journal holds **active** and **completed** ground quests. `quest action=list`
reads it (`state=completed` for the finished ones, `match=<text>` to filter). It is not in the
database tables you can query with `sql`, and not in object variables.

## Where a quest is defined

Two tables per quest, both under
`dsrc/sku.0/sys.shared/compiled/game/datatables/` (read with `read`, search with `find`):

| File | Useful columns |
|---|---|
| `questlist/quest/<name>.tab` (one row) | `LEVEL`, `PREREQUISITE_QUESTS`, `EXCLUSION_QUESTS`, `ALLOW_REPEATS`, the `QUEST_REWARD_*` columns, `QUEST_REWARD_FACTION_NAME` |
| `questtask/quest/<name>.tab` (one row per task) | `ATTACH_SCRIPT` (the task type), `TASKS_ON_COMPLETE`, `GRANT_QUEST_ON_COMPLETE` (the next quest) |

Line 1 is the column names, line 2 the column types, data starts on line 3. The quest's name for
`quest` is the file name without `.tab`.

Which items a quest gives, asks for, only counts or pays, read for you from both tables:
`catalog kind=quest_item query=<quest name or journal title>`. Only a `give_item` task puts an item
into the inventory; a `retrieve_item` task counts an object the player uses in the world.

A chain is not one list. The next quest is started in one of three ways:

1. **By a task**: `GRANT_QUEST_ON_COMPLETE` on one of the quest's tasks. The game starts it when
   that task completes, and `quest action=complete` completes the tasks, so it starts by itself.
2. **By an NPC conversation**: nothing in the quest's tables names it. A conversation script grants
   it when the player talks to the NPC. Find it with
   `find pattern=<finished quest name> path=dsrc/sku.0/sys.server/compiled/game/script/conversation`
   and read the hits: a condition that checks the finished quest, and an action with
   `grantQuest(... "<next quest>")`. One NPC often offers several (a faction or profession choice).
3. **By a prerequisite**: another quest's `PREREQUISITE_QUESTS` names the finished one; an NPC or a
   location offers it once the prerequisite is met.

## Moving a character along a chain

1. `quest action=list match=<line>` to see what is active now.
2. `quest action=complete name=<active quest>`. The game gives that quest's rewards and its
   own scripts may start the next quest.
3. List again. Take what the game started; do not guess a name.
4. Nothing new is active: the game expects the player to talk to an NPC. Search the conversation
   scripts for the finished quest's name (way 2 above), or find the quest whose
   `PREREQUISITE_QUESTS` names it (`find pattern=<name> path=…/questlist/quest`). Say which NPC
   it is and what they offer. `action=grant` the next quest only when asked to skip the
   conversation, and when the NPC offers a choice, ask which unless it was already given.
5. Repeat, one quest at a time, reporting each. Stop at the number asked for.

Rules that keep a character's journal sane:

- `complete` works only on an **active** quest. To finish one that was never started, `grant`
  first, then `complete`.
- Do not grant a quest far down the chain to skip ahead unless asked: its prerequisites stay
  incomplete and later quests may refuse.
- Completing skips the story steps but not the rewards. Tell the player what they received.
- `clear` removes a quest, active or completed, so it can be taken again. It does not take
  rewards back.

## A step that waits for a signal

Many steps wait for a **signal** (a `wait_for_signal` task): the game's own script sends it when the
player talks to someone, uses an object or reaches a place. `quest action=status name=<quest>`
lists each such step of an active quest: `waits task=<n> signals=<name>(<got>/<needed>)`.

When a player is stuck on one because its sender failed, `quest action=signal name=<quest>
signal_name=<name>` wakes it the way the sender would: the game counts it, completes the step and
runs what follows (the next step, a follow-on quest, its messages). That keeps the rest of the
quest; `complete` would skip every remaining step.

- **Find the sender first**: `find pattern=<signal name>` under
  `dsrc/sku.0/sys.server/compiled/game/script/`. The sender may also give an item, count a
  collection or spawn something; a signal does none of that. Say what the player misses.
- A signal still skips what the player was meant to do. Use it to unstick, not to hurry.
- It is refused when the quest does not wait for that name, and when another waiting step of any
  quest of the character listens for the same name: the game would wake them all.
- The game moves the step on a moment after the signal: read `status` again before saying it
  worked. It needs GM bridge 9.

## Branches

Faction and other choices are separate quests with similar names (for example `…_imp` and
`…_reb` variants, `_v2` remakes). `EXCLUSION_QUESTS` shows quests that cannot both be done, and
`QUEST_REWARD_FACTION_NAME` shows a side. When the choice was given ("Rebel, light side"), follow
it; when it was not and the branch matters, ask before choosing.

## Limits

- Space quests are a different system and `quest` does not cover them. Say so.
- A grant the game refuses returns its result code: 1 already active, 4 already complete,
  5 prerequisites not met, 6 excluded by another quest.
