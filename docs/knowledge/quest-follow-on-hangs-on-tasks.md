# A shipped quest's follow-on hangs on its tasks

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A shipped quest's follow-on hangs on its tasks](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/quest-follow-on-hangs-on-tasks.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product.** The bridge was changed to complete each active task first and then the
quest if it is still open, and that was confirmed in game ([changelog](../history/CHANGELOG.md),
"Live checks").

**What it means for us.**

- `quest action=complete` completes only an active quest, tasks first
  ([the bridge protocol](../design/gm-bridge-protocol.md#quest-ground-quests)).
- Which of the three ways a follow-on starts (a task, an NPC conversation, a prerequisite): the
  guide `skills/swg-source/swg-source-quests` says how to tell.
- An unknown quest name (`questGetQuestId` returns 0) is refused before any other quest call.
- A support fix that "completes a quest" is read back afterwards: is the next quest active?
