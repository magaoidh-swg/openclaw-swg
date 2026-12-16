# A /report carries no reason

**The fact.** The game's `/report <name>` command takes no reason. What a player types in the
client's harassment window goes to the customer-service server and never reaches a game server or
a script. The only text a player can add is after a `|`: `/report Bob|he would not stop`. The game
attaches the reporter's recent chat log, and fires the script trigger `OnPlayerReportedChat` only
for a report it accepted: the reported name said something in that log, and the reporter is past a
ten-second throttle.

**How it was found.** Read in the game's source by the game-side agent (issue #210, the comment on
the game side): `command_table.tab:912` (row `report`, a C++ hook), `CommandCppFuncs.cpp:6822`
`commandFuncReport` (the split at `|`), `ClientCommandQueue.cpp:694-696` (the NGE client appends
its voice chat details after a `|`), `SwgCuiHarassmentReport.cpp:134-137` and
`ClientConnection.cpp:785-790` (the window's text goes to the CustomerServiceServer),
`ReportManager.cpp:60` (the throttle), `:113` (the chat log is asked for) and `:348` (the trigger).
Whether the trigger fires on a live server, what the chat server attaches and whether a player can
type `|` in the command are *unverified* until a game runs bridge 3.

**What it means for us.**

- The bridge's `gm_bridge_player` handles the trigger and writes a `report` event with the chat
  lines, without the report's header (account names, station ids) or the voice chat details
  ([the protocol](../design/gm-bridge-protocol.md#2-reply-and-events)).
- The service opens a ticket for the reporter with the chat, and, because a reason is usually
  missing, asks the reporter once in a text window what happened
  ([a player's report](../design/game-master.md#a-players-report)).
- A report the game refused (nothing said by that name, too soon) writes nothing, so the service
  never sees it.
