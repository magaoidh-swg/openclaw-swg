# Text for the client is a string id, and we cannot add one

**The fact.** Most text a player reads is not sent by the server. The server sends a string id, a
table and a key (`@table:key`, in a script `new string_id("table", "key")`), and the client looks
the text up in its own files. A string the client does not have shows as the bare id. This product
adds nothing to the client ([AGENTS.md](../../AGENTS.md), principle 4), so it cannot add a string.
Quest titles in the main journal, mission text, item names and the NewsNet terminal's own
headlines are all string ids.

**How it was found.**

- [The NewsNet assessment](../proposals/news-terminals.md#1-what-the-game-has): "The headline
  text is a string the client holds, picked by the server."
- [game-systems.md, section 9](../proposals/game-systems.md#9-what-a-design-must-not-assume):
  "Mission or main-journal quest text can be free text. It cannot."
- The server has a copy of the string tables (`string/en/*.stf` in
  [SWG-Source/serverdata](https://github.com/SWG-Source/serverdata)). That the client shows its
  own copy and not the server's is *unverified* in the client; it is what every use above
  rests on.

**What it means for us.** Free text reaches a player only through a channel that takes plain
text, or through a string that takes a parameter:

| Channel | How | Used for |
|---|---|---|
| A message window | `sui.msgbox(player, player, <text>, …)` takes plain text | A letter, a narration box, the news |
| A system message, spatial chat, a tell, mail | Plain text | Narration, an actor's lines |
| A comm call | The game's string `saga_system:holocron_string_message` with the text as its `%TO` parameter (`script/gm/gm_bridge_player.java`, the `comm` case; the game's own use is `script/library/pgc_quests.java:2050`) | A story's calls |
| A chronicle | Title and text are free text kept on the quest object | Quests the game master writes |
| An object's name | `setName` takes plain text | A prop, an actor, a placed character |

Before proposing a feature that shows text, find which of these carries it. If none does, the
feature needs a client change and is out of scope.
