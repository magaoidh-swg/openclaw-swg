# A completed chronicle always pays quest experience

**The fact.** When the last task of a chronicle completes, the game pays its quest experience
itself, whatever the quest's reward list holds, and it cannot be told to pay nothing:

- `pgc_quests.setQuestComplete` (`script/library/pgc_quests.java:1244`) calls
  `grantPgcNonChroniclesQuestXp` (:1324, :1333) for every completed chronicle that is not a recipe.
- The amount is `getQuestExperienceReward(player, questLevel, 1, 0)` times a weight of half the
  quest's weight, held between **5** and 25 (:1335-:1344), halved when the quest carries the
  player's own account id (:1346-:1349). It is paid in the class's quest type (combat, crafting or
  social).
- `questLevel` is the holocron's `chronicles.quest_level`, set at creation to the highest task
  level and **never below 1** (`script/player/player_saga_quest.java:583`, :628-:631, :791;
  `pgc_quests.getTaskLevel` :444 starts at 1). `getQuestExperienceReward` returns nothing only for a
  level below 1 or tier 0 (`script/library/groundquests.java:1379-:1388`), neither of which a
  chronicle has.
- The cap of half the XP required for the character's level (`groundquests.getQuestXpCap`, :1410) is applied
  **before** the weight. The amount before weighting is the smaller of that cap and the tier-one XP
  table's entry for the relic-derived quest level. Either can limit the award.
- The social XP path multiplies by 3.4. Species and inspiration can further change the grant
  (`script/library/xp.java`:165, :275, :373 and :1242). The native then applies the character or server
  XP multiplier and the faction bonus in `PlayerObject::grantExperiencePoints`
  (`engine/server/library/serverGame/src/shared/object/PlayerObject.cpp`:782).
  The native skill cap can lower the final amount.
- Abandoning a chronicle (`pgc_quests.setQuestAbandoned`, :1600) pays nothing.
- GM bridge 8 cannot change a chronicle's level or weight: `objvar` acts on the player only
  (`gm_bridge_player.java` `doObjvar`), and `chronicle action=task` takes no level.

**How it was found.** A whole rehearsal of a draft story (#362) on a deployed NGE server: its quest
was written with no rewards, and when the game completed it the level 13 test character reached
level 14, with the level's abilities and item. Then read in the scripts above.

**What it means for us.**

- Every completed chronicle of a story pays the character the game's quest experience, on top of
  what the story's reward list pays. The budget uses the relic levels, task weights and rate
  modifiers to price the grant when the quest is written. The same bound stays on the promise
  until the quest settles. The game handles its own Chronicles currency in the completion script.
  [Payout calculation](../design/game-master.md).
- A quest that must pay nothing (a rehearsal) must never complete: the runner writes it with one
  more task that only this server could complete and never does, and takes the quest out of the
  journal when the story's own tasks are done (`REHEARSAL_HELD_TASK` in
  `drivers/swg-source/storyrun.ts`). The extra task needs room: a quest of twelve journal tasks
  cannot be rehearsed whole.
