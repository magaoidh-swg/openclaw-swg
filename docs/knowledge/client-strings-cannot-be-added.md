# Text for the client is a string id, and we cannot add one

**The fact.** Most text a player reads is a string id the client looks up in its own files, so a
server that ships no client files cannot add a string; free text reaches a player only through a
channel that takes plain text or a string that takes a parameter. That is true of any SWG-Source
server and is in the shared skill, with its source and the table of channels:
[text for the client is a string id](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/client-strings-are-string-ids.md).
This product adds nothing to the client ([AGENTS.md](../../AGENTS.md), principle 4), so it cannot
add a string. Quest titles in the main journal, mission text, item names and the NewsNet
terminal's own headlines are all string ids.

**How it was found.**

- [The NewsNet assessment](../proposals/news-terminals.md#1-what-the-game-has): "The headline
  text is a string the client holds, picked by the server."
- [game-systems.md, section 9](../proposals/game-systems.md#9-what-a-design-must-not-assume):
  "Mission or main-journal quest text can be free text. It cannot."

**What it means for us.** Which channel each use of this product goes through:

| Channel | Used for |
|---|---|
| A message window (`sui.msgbox`) | A letter, a narration box, the news |
| A system message, spatial chat, a tell, mail | Narration, an actor's lines |
| A comm call: `saga_system:holocron_string_message` with the text as its `%TO` parameter (`script/gm/gm_bridge_player.java`, the `comm` case) | A story's calls |
| A chronicle: title and text are free text kept on the quest object | Quests the game master writes |
| An object's name (`setName`) | A prop, an actor, a placed character |

Before proposing a feature that shows text, find which of these carries it. If none does, the
feature needs a client change and is out of scope.
