# The face of a comm call

**The fact.** A comm call shows a speaker's portrait and a text for some seconds. Where the face
comes from depends on who makes the call.

- **A narration** (`narrate how=comm`): the face is a server object template of the speaker, such
  as `object/mobile/dressed_commoner_tatooine_rodian_male_01.iff`. With none, the call has no
  portrait.
- **A chronicle's message task**: the face is the task's relic. A comm relic (`relic_comm_…`, a
  slot of `saga_relic_book`) is a call from that relic's speaker, complete after six seconds.
  Another message relic is a plain window, which the game's script means to complete when OK is
  pressed. A free template cannot be given.
- **The plain window did not complete its task in game.** On a deployed SWG Source game
  (2026-12-17, bridge 7, issue #304) a chronicle's first task on `relic_comm_message_box` showed
  its window; OK closed it, and the task stayed open (no `chronicle … kind=task` event, `status`
  on task 1 minutes later). *Unverified why*: read in the sources, the window's owner is the quest's
  holocron and its callback `ChroniclesMessageBoxCompleted` (`quest/task/pgc/quest_holocron.java`,
  near line 698) completes the task, and the engine routes an OK to every script of the owner
  (`ServerUIManager.cpp`, `receiveMessage`; `script_entry.java`, `callMessageHandlers`). The game
  opens that window once, when the task activates, so it cannot be shown again either.

The text of both is the game's own string `saga_system:holocron_string_message` with our text as
its parameter ([why](client-strings-cannot-be-added.md)).

## What completes a message task

Read in the game's scripts (swgsource-dsrc, `sys.server/compiled/game/script`). When a chronicle's
task of the kind `saga_relic_comm_message` activates, `pgc_quests.handleCommMessageTaskActivated`
(`library/pgc_quests.java:2038`, called at `:842`) does one of two things, by the relic's
`appearance`:

- **A speaker relic (a comm call).** It sends the call (`commPlayerQuest`, `:2070`; the native
  `_commPlayers`, `base_class.java:25487`) and, in the same moment, a `messageTo` of
  `handleCommMessageTaskCompletion` to the quest's holocron, six seconds later
  (`COMM_TASK_COMPLETION_DELAY`, `:41`; `:2074`). That message completes the task
  (`quest/task/pgc/quest_holocron.java:683-697`, `setTaskComplete`) when the holocron is in the
  quest control device of the datapad. **The comm window has no part in it**: no script handles
  anything from it, and the task completes, or not, whether the window is still on the screen or
  not. The message is not guaranteed (its last argument is
  `false`): it is lost when the holocron is not loaded on that game server six seconds later (a
  logout, a restart of the planet), and nothing sends it again.
- **The plain window (`relic_comm_message_box`, appearance `message_box`).** It opens the game's
  message box (`showChroniclesMessageBox`, `:2066`), owned by the holocron, with the callback
  `ChroniclesMessageBoxCompleted`; that callback completes the task when the player presses OK
  (`quest_holocron.java:698-716`). Nothing else completes it, and the window is opened once, when
  the task activates.

Nothing in the game completes a message task later: once its six seconds or its window are gone,
only `chronicle action=advance` does.

**Not established.** In a trial of bridge 10 on a test server, a chronicle's Message task did not
complete by itself while its comm window stayed open, and completed only with `advance`. By the
source above it should have completed six seconds after it activated, window or not. Which relic
that task used, and why the six-second message did not complete it (lost, or the holocron not in
its control device at that moment), is not known: the bridge's watcher logs no line for
`handleCommMessageTaskCompletion` (it only looks a second later, `gm/gm_chronicle.java:142`), so
the game server's log of that trial cannot say. Until it is, treat a message task as one that may
need `advance`, as the plain window already is.

**How it was found.**

- `script/gm/gm_bridge_player.java`, the `comm` case of `narrate` (near line 1984): the portrait
  must match `object/[a-z0-9_/]{1,120}\.iff`, then
  `commPlayers(self, portrait, null, seconds, self, pp)`.
- [game-systems.md, 6.2](../proposals/game-systems.md#62-tasks), the Message row.
- `drivers/swg-source/tools.ts`: a story's `message` step takes `speaker`, "a comm relic for the
  speaker's face"; `narrate` takes `portrait`.
- In game: a playable story's opening call was played with a test character
  ([showcase.md](../showcase.md)). A call lasts a few seconds.

**What it means for us.**

- A story step that is a call needs a relic that exists: `catalog kind=relic query=relic_comm`
  lists them, and the names check refuses one the game does not have.
- A portrait's template is checked the same way before it is sent.
- A playable story does not use the plain window: its plain message is a task only the service
  completes (`drivers/swg-source/storyrun.ts`, `MESSAGE_TARGET`). On bridge 8 it is shown with the
  bridge's own window with an OK button only (`ask kind=ok`, owned by the player, answered through
  `gmBridgeAnswer` as the other kinds), and completed with `advance` when the answer is `yes`; on an
  older bridge with `narrate how=box`, completed at once. A chronicle an agent writes on
  `relic_comm_message_box` may need `advance`.
- Bridge 8 also writes a line `ChroniclesMessageBoxCompleted page=… button=… phase=… task=… inDevice=…`
  to the game server's log (channel `gm_bridge`) when the game's own window answers, to tell apart
  why it does not complete (issue #313). *Unverified* until read on a game with bridge 8.
- A comm message task left open at logout never completes by itself
  ([chronicle limits](chronicle-limits.md)).
- A story started for a character who is offline plays its first steps while the game is still
  loading; the call can be over before the player sees the world. Start it with the character
  already in the world when you want to watch it.
