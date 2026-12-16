# A quest cannot branch: a choice starts a new quest

**The fact.** A chronicle's tasks are fixed when it is written, and they are done in order. The
game has no call that hides a task, skips one, or adds one to a quest that is running. The one
thing a caller can do with a task it does not want played is complete it (the bridge's
`chronicle action=advance`), and that is refused for a task that is not open yet. So a quest that
held the tasks of two branches would have to complete, one by one as each opens, the tasks of the
branch the player did not take. The player would read "completed" in the journal under steps they
never played, hear the completion sound for each, and be paid the quest's experience for them.

A window, on the other side, can ask anything: the bridge's `ask` verb opens a yes/no, a list or a
text box and writes the answer as an event
([the protocol](../design/gm-bridge-protocol.md#ask-a-question-in-a-window)).

**How it was found.** The limits of a chronicle were read in the game's scripts and C++ and played
in game ([what a chronicle cannot do](chronicle-limits.md)); `advance` and "refused for a task
that is not open" are the bridge's own (`script/gm/gm_bridge_player.java`, the handler of the
chronicle verb). The choice itself was built against the made-up game of the tests and has not
been played in a game: that the journal reads well with a branch as its own quest is *unverified*
until it has.

**What it means for us.**

- A `choice` step of a playable story is the **last step of its quest**, and one task: it stays
  open while the question is, and the service completes it when the player has picked
  (`packages/core/plan.ts` refuses a choice anywhere else, with the reason).
- The branch the player picks is written as **a quest of its own, when they pick it**
  (`drivers/swg-source/storyrun.ts`). The branch not taken never reaches the journal. After the
  branch the story goes on with the next quest of the plan, or ends.
- A branch cannot hold another choice; a later quest can ask again. Each choice costs one more
  quest in the journal, never two at once: the game allows four active chronicles, and a branch
  starts after the quest before it has completed.
- The same holds for anything else that must differ by what a player did: write the next quest
  when it is known, not every possible one in advance.
