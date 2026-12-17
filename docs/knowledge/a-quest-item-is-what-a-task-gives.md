# A quest item is what a task gives, and most quests give none

**The fact.** A ground quest's tables say, task by task, what happens to an item, and only one kind
of task puts one into the inventory:

| Task (`ATTACH_SCRIPT`) | Columns | What the game does | Where |
|---|---|---|---|
| `quest.task.ground.give_item` with `CREATE_ITEM` 1 | `ITEM_TO_GIVE` | Makes the first item of the comma list in the inventory when the task starts (a static item through `static_item.createNewItemFunction`, else a template); with `DESTROY_ITEM` 1 takes it back when the task ends | `script/quest/task/ground/give_item.java:34-56`, `cleanup` :142-157 |
| `quest.task.ground.give_item` | `ITEM_TO_GIVE`, `NUM_TO_GIVE` | The player hands each item of the list to a character; the task counts them down | `give_item.java:79-101` |
| `quest.task.ground.retrieve_item` (and `_on_item`, `_on_item_spawned`) | `SERVER_TEMPLATE`, `ITEM_NAME` | The player uses an object of that template in the world; the task only counts it. Nothing is put into the inventory | `retrieve_item.java:57-97`, `retrieve_item_on_item.java:200-206` |
| `quest.task.ground.destroy_multi_and_loot` | `LOOT_ITEM_NAME` | A kill counts as a find; nothing is put into the inventory | `destroy_multi_and_loot.java:76-100` |
| `quest.task.ground.reward` | `ITEM`, `WEAPON`, `ARMOR`, `LOOT_NAME` | Paid at once, as a reward | `reward.java:22-49` |
| The quest's own row (`questlist/quest/<name>.tab`) | `QUEST_REWARD_LOOT_NAME`, `_2`, `_3`, `QUEST_REWARD_EXCLUSIVE_LOOT_NAME` to `_5`, the GCW rewards | Paid when the quest is completed | `library/groundquests.java:63-65`, :106-120 |

**How it was found.** Reading those scripts, and counting the tables of `swgsource-dsrc` on
2026-12-17: of 2,738 task tables, 84 have a `give_item` task, and 16 of those set `CREATE_ITEM` (the
smuggler's contraband crate, a few Nym and Exar Kun quests). "A Speeder For Me"
(`speeder_quest`) has four `retrieve_item` tasks: its parts are found in the world and counted,
never held, and its one item is the landspeeder deed it pays as a reward.

An item a character hands over in conversation is in that character's conversation script, not in
the quest's tables.

**A quest's journal title is a string.** `JOURNAL_ENTRY_TITLE` in the quest's row is a reference,
`@quest/ground/<file>:journal_entry_title`. The text is in `serverdata/string/en/quest/ground/<file>.stf`,
a binary file: the magic `0xABCD` (four bytes), a version byte, the next id and the count (four
bytes each), then each entry (id, crc, length, the text in UTF-16), then each name (id, length,
ASCII). Read with `parseStf` in `drivers/swg-source/quest-items.ts`, checked on the real
`speeder_quest.stf` ("A Speeder For Me"). Its text is UTF-16, so a plain `grep` does not find a
title; `grep -P` with a zero byte after each character does (`titlePattern`).

**What it means for us.**

- Support gives back a quest item, and a quest item is what a task puts into the inventory or asks
  the player to hand in: `catalog kind=quest_item` lists a quest's items with that mark, and the
  support role's `grant` is refused for anything else (`questItem` in `drivers/swg-source/gm.ts`,
  `BOOK.more` in `drivers/swg-source/roles.ts`). A reward, and an object found in the world, are not
  given back.
- A player who "lost" a part of a `retrieve_item` quest lost nothing: the fix is the quest (complete
  the step, or grant the quest again), never an item.
- An item only a conversation gives cannot be checked against the tables, so support does not give
  it back. Giving one back would need the conversation's script read, which nothing does yet.
- The English strings are read from `serverdata/` of the game's main folder, as `read` reads it.
  `grep -P` there is GNU grep's, built with PCRE in the game image (Ubuntu 18.04); *unverified* on a
  deployed server until a title is looked up there.
