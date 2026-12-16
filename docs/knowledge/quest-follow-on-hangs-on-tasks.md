# A shipped quest's follow-on hangs on its tasks

**The fact.** For the ground quests the game ships, the quest that follows and the signals other
scripts wait for are attached to the quest's tasks, not to the quest. Completing the quest object
alone skips them: the journal shows the quest done and the next quest never starts.

**How it was found.** In game: completing a quest for a character did not start its follow-on.
The bridge was changed to complete each active task first (a completed task can activate the
next) and then the quest if it is still open, and that was confirmed in game
([changelog](../history/CHANGELOG.md), "Live checks").

**What it means for us.**

- `quest action=complete` completes only an active quest, tasks first
  ([the bridge protocol](../design/gm-bridge-protocol.md#quest-ground-quests)).
- A follow-on can start in three ways: from a task, from an NPC conversation, or as a
  prerequisite. The guide `skills/swg-source/swg-source-quests` says how to tell which.
- A quest name is resolved with `questGetQuestId`, which returns 0 for an unknown name; an unknown
  name is refused before any other quest call.
- A support fix that "completes a quest" is read back afterwards: is the next quest active?
- Space quests are a different system and are not covered.
