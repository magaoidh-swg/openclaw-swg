# The face of a comm call

**The fact.** A comm call shows a speaker's portrait and a text for some seconds. Where the face
comes from depends on who makes the call.

- **A narration** (`narrate how=comm`): the face is a server object template of the speaker, such
  as `object/mobile/dressed_commoner_tatooine_rodian_male_01.iff`. With none, the call has no
  portrait.
- **A chronicle's message task**: the face is the task's relic. A comm relic (`relic_comm_…`, a
  slot of `saga_relic_book`) is a call from that relic's speaker, complete after six seconds.
  Another message relic is a plain window, complete when OK is pressed. A free template cannot be
  given.

The text of both is the game's own string `saga_system:holocron_string_message` with our text as
its parameter ([why](client-strings-cannot-be-added.md)).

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
- A comm message task left open at logout never completes by itself
  ([chronicle limits](chronicle-limits.md)).
- A story started for a character who is offline plays its first steps while the game is still
  loading; the call can be over before the player sees the world. Start it with the character
  already in the world when you want to watch it.
