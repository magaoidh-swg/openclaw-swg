# The bridge's tell answers "sent" to a player who is offline

**The fact.** The bridge's `tell` verb (`doTell` in `script/gm/gm_bridge.java` of
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc)) splits the text at 512
characters, calls `chatSendInstantMessage(from, to, text, "")` for each part, and answers
`OK <id> sent` whatever happened to it. Nothing in the script asks whether `to` is in the world,
and the native returns nothing. What the chat server does with a tell to a character who is
offline (drops it, or keeps it until they log in) is *unverified*: it was not tried in game.

The sender can be any name: `from` is passed to the native as it is, so a tell can come from any
of the names on the Names page, not only from the chat server's `agentChatName`.

**How it was found.** Reading `doTell` and `base_class.chatSendInstantMessage(String from, String
to, ...)`, which calls the native `_chatSendInstantMessage` with the same arguments.

**What it means for us.** "Sent" is not "delivered". Where it matters that a player read
something, the service asks who is online first: the turn desk
(`drivers/swg-source/turns.ts`, `online`) keeps a reply for a player who is offline on the turn as
`undelivered` and does not send it, and the Turns page shows it. The working notices and the
refusal answers are sent without asking: a lost "On it." costs nothing.
