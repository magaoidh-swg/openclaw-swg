# What a chronicle cannot do

**The fact.** A chronicle (a player-made quest, the engine's `PlayerQuestObject`) is what the game
master writes quests with. Its limits:

- **Twelve tasks.** The engine does not check; a thirteenth writes past the end of an array. The
  bridge refuses it.
- **Four tasks to a phase**, and four active chronicles in a journal. The second cap is the menu's
  and the bridge's, not the engine function's.
- **Title, text and journal waypoint are fixed at creation.** The engine has no function to change
  them. Rewards cannot be added to a running chronicle either.
- **The game tells nobody when a chronicle completes.** The bridge's watcher (`gm.gm_chronicle`)
  sees the messages the game's own script receives and writes events.
- **A task's kind comes from its relic**, a slot of the collection book `saga_relic_book`. The
  stock "retrieve item" task has no code; "kill and loot" gives no item, it is a counter with a
  message; perform relics hold a value the code cannot read.
- **A kill counts** when the player or their group did the most damage, is within 128 m of the
  corpse, and NPCs did not do more than 65 % of the damage. Ordinary creatures the game master spawns can count.
  The combat-results path skips targets tagged with `storytellerid` before granting quest
  kill credit (`script/library/xp.java:738–741,835–842`).
- **Level and planet requirements are display only.** They stop nobody.
- **A message task does not survive a logout**: the six-second completion of a comm call and an
  open window are lost. `advance` recovers each. A comm call's task is completed by a message
  sent when it activates, never by its window; one was seen not to complete while its window
  stayed open, cause not established ([what completes it](comm-call-face.md#what-completes-a-message-task)).
- **The quest carries the player's own account id.** The game decides "someone else's quest" by
  comparing account ids, and for someone else's quest it opens a rating window whose payout goes
  to the author's object id, which is the player. With the player's own id there is no rating and
  no tokens, and quest experience is half. Half, not none: a completed chronicle
  [always pays quest experience](a-completed-chronicle-always-pays-experience.md).

**How it was found.** Read in the game's scripts and C++, and played in game with a test
character. The detail, with the status of each task kind, is
[game-systems.md, section 6](../proposals/game-systems.md#6-chronicles-in-depth); the verb is in
[the bridge protocol](../design/gm-bridge-protocol.md#chronicle-chronicles-quests). Marked
*unverified* there: whether a finished kill or craft task keeps counting while its phase is open,
and whether arriving on a planet lights a waypoint without a relog.

**What it means for us.**

- A quest is written once and checked before it is created: names, places, the number of tasks.
  What must change later is a new quest (a chain), not an edit.
- Rewards are granted by the service when the game reports the quest complete, under the budget
  rules, never placed inside the quest: the player is on record as the author and could take them
  out before finishing.
- A step no task kind covers (talk to someone, find a thing, decide something) is a scene, a
  prop or a question in a window, and the bridge completes the task with `advance`.
- A quest cannot branch: [a choice ends its quest, and the branch taken is a new quest](a-quest-cannot-branch.md).
