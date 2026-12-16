# swg-source-nge

OpenClaw channel plugin for a SWG Source (NGE) server run in Docker: players talk to the agent in
game with `/tell`, and it answers in tells. What they can ask: [EXAMPLES.md](EXAMPLES.md).

It registers **no tools**. The agent's tools come from the
[swg-gamemaster server](../../docs/mcp-server.md): add it under `mcp.servers` in `openclaw.json` and allow
`<server name>__*` for the agent. Every tool is documented in
[docs/tools/swg-source.md](../../docs/tools/swg-source.md).

## How a tell reaches the agent

A player sends `/tell <agentChatName> …`. The server's ChatServer (when
`[ChatServer] agentChatName` is set) appends each such tell to `exe/linux/logs/agent-inbox.jsonl`
and tells the sender it was delivered. The channel:

1. follows that file through the Docker socket, every `pollIntervalMs` (on start it also reads the
   last 64 KB; tells it has already handled are dropped);
2. admits tells from characters `allowFrom` and `access` let through into OpenClaw's durable
   ingress queue, one session per character; the host's bindings choose the agent, and the
   channel checks the choice (see [two agents](#two-agents-the-owners-and-everyone-elses));
3. sends the agent's reply back with the GM bridge's `tell` verb, from `agentChatName`, split at
   512 characters. Text only.

The game master service reads the same file by itself, from a place of its own, and records each
tell with where its Names page would send it
([a tell's way in](../../docs/design/game-master.md#a-tells-way-in)). It takes nothing from this
channel, and with its setting `tellIntake` at `record` (the default) it says nothing to players:
this channel's agent stays the one voice. Do not set `tellIntake` to `answer-refusals` while this
channel's `access` refuses senders, or a refused player is answered twice.

A player must be online to receive a tell, and `/reply` does not work on the agent's tells: answer
with `/tell <agentChatName>` again.

## What a scene's actors sense

An agent's turn ends, and its scene is still standing in the game. When a player then speaks to an
actor, attacks it or gives it something, the bridge writes that to `exe/linux/logs/gm-bridge-events.jsonl`.
The channel follows that file too and passes those moments to the agent as a message from that
player, in the player's own conversation:

```text
(scene dunes) This is not a tell. While you were away your actors sensed: actor 501 heard kira say: "who sent you?". Carry the scene on through actor and scene_events. What you write as your answer is not shown to the player.
```

- Only what a player causes wakes the agent: heard, attacked, half health, nearly defeated,
  defeated, a gift. Arrivals, departures and expiries do not.
- One message per player and scene per read, at most six moments in it.
- Nothing is sent for a player whose turn is running: that turn reads the scene itself.
- The agent's written answer to such a message is not sent as a tell, and the player gets no
  "working on it" notices: the actor answers. The same `allowFrom` and `access` rules apply.
- Events from before the gateway started are not replayed.
- A character that answers by itself is left alone: its events wake nobody, because the game
  master service answers for it. That is a character placed in the world (a scene id that starts
  with `wv-`) and the characters of a story's scene on a server that has a model for them (`sv-`).

The same goes for a quest the game master wrote: when the game reports it completed or abandoned,
the agent gets one message that starts with `(quest <title>)`, so the story can go on. The server
pays the quest's rewards and starts the quest that follows by itself; the message is for whatever
else should happen.

And for a player who comes back: when the game master service sees the login of a player who has
an open story, it has the game write a `story` event, and the agent gets one message that starts
with `(story <title>)` and names the story's id. The agent can then stage what the player's next
step needs without being asked. At most once per player in half an hour.

And for an answer: when a player answers, or closes, a window an agent opened with `ask`, the
agent gets one message that starts with `(answer <question id>)` and reads the answer with
`ask action=answer`. The same for a support ticket's "is it fixed?" window, whose yes or no the
service has already recorded on the ticket. A playable story's choice wakes nobody: the server
takes the branch by itself.

## Channel settings

`channels.swg-source-nge` in `openclaw.json`:

```json5
{
  channels: {
    "swg-source-nge": {
      allowFrom: ["*"],         // character first names, or "*"; empty drops every tell
      access: "all",            // all | admins | godmode
      agentId: "swgnge",        // optional: only this agent gets and sends tells
      // ownerAgentId, owners: a second agent for the owner alone, see "Two agents" below
      pollIntervalMs: 2000,
    },
  },
}
```

| Setting | Default | What |
|---|---|---|
| `allowFrom` | none | Character first names allowed to talk to the agent (case-insensitive), or `"*"` for anyone. Empty drops every tell |
| `access` | `all` | Who may talk to the agent, on top of `allowFrom`: `all`, `admins` (the account is in the server's admin table) or `godmode` (god mode is on now). The channel asks the game through the GM bridge and remembers the answer for a minute; what it cannot confirm is refused |
| `accessDeniedText` | `I only answer staff on this server.` | Sent to a refused sender, at most once every five minutes |
| `agentId` | none | The agent players reach. Tells go only to it (and, from an owner, to `ownerAgentId`), and sends from another agent's session are refused |
| `ownerAgentId` | none | The agent that holds the developer's tools. A tell is given to it only when its sender is in `owners`. Must differ from `agentId` |
| `owners` | none | The owner's characters, by first name: the only senders whose tells may reach `ownerAgentId`. `"*"` is not accepted |
| `pollIntervalMs` | `2000` | How often the inbox file is read (minimum 500) |
| `ackAfterMs` | `6000` | After this long with nothing sent to the player yet, send `ackText` once. `0` = off |
| `ackText` | `On it, give me a moment...` | |
| `stillWorkingMs` | `45000` | Then, whenever this long passes with no tell to the player, send `stillWorkingText` (at most 5 per request). `0` = off |
| `stillWorkingText` | `Still working on it...` | |

The agent's reply only goes out when its run ends, which can take a minute or more, so the channel
sends the short notices above while it works. Any tell to that character counts, including the
agent's own `tell` progress lines, so an agent that keeps the player informed never triggers
the automatic ones.

## Two agents: the owner's, and everyone else's

One in-game name, two agents behind it. The owner's characters reach an agent that holds the
developer's token; every other character reaches an agent that holds the game master's or the
support token, which has no tool that gives credits, runs code, reads the database or stops the
server. A player's tell must never reach the first one.

Three places decide it, and each is needed:

| Where | What it decides | How |
|---|---|---|
| The game master service | What each token may do | `SWG_MCP_TOKEN` is the developer's; `SWG_MCP_TOKEN_GAMEMASTER` (or `_SUPPORT`) the other's. [Modes](../../docs/mcp-server.md#modes) |
| The agent host (`openclaw.json`) | Which agent holds which token, and which agent a tell is routed to | Two `mcp.servers` entries with the two tokens; each agent allows only its own server's tools; `bindings` send the owner's characters to one agent and the channel to the other |
| This channel | That a mistake in the bindings cannot hand a player's tell to the owner's agent | `ownerAgentId` and `owners`: a tell routed to `ownerAgentId` from a character not in `owners` is not dispatched |

The channel cannot choose an agent's token: that is the host's configuration. What it can do, and
does, is refuse to pass a tell to the wrong agent.

```json5
{
  // 1. The same service twice, once for each token.
  mcp: {
    servers: {
      swgdev: { transport: "streamable-http", url: "http://<host>:8080/mcp", headers: { Authorization: "Bearer <the developer's token: SWG_MCP_TOKEN>" } },
      swggm:  { transport: "streamable-http", url: "http://<host>:8080/mcp", headers: { Authorization: "Bearer <SWG_MCP_TOKEN_GAMEMASTER, or _SUPPORT>" } },
    },
  },
  // 2. Two agents (where your host's version keeps its agents). Each is allowed its own server's
  //    tools and denied the other's:
  //      swgdev: tools: { allow: [..., "swgdev__*"], deny: [..., "swggm__*"] }
  //      swggm:  tools: { allow: [..., "swggm__*"],  deny: [..., "swgdev__*"] }
  // 3. Which agent a tell reaches. A binding with a peer wins over the channel's.
  bindings: [
    { type: "route", agentId: "swgdev", match: { channel: "swg-source-nge", peer: { kind: "direct", id: "<owner's character, lower case>" } } },
    { type: "route", agentId: "swggm",  match: { channel: "swg-source-nge" } },
  ],
  // 4. The channel: everyone may write, and only the owner's characters reach the owner's agent.
  channels: {
    "swg-source-nge": {
      allowFrom: ["*"],
      access: "all",
      agentId: "swggm",
      ownerAgentId: "swgdev",
      owners: ["<owner's character>"],
    },
  },
}
```

- One `bindings` entry with `peer` for each of the owner's characters, and the same names in
  `owners`. The peer id is the character's first name in lower case.
- Deny `swgdev__*` for **every** other agent on the host, not only `swggm`.
- `agentId` is the agent players reach. With it set, a tell that the host routes anywhere else
  (other than an owner's to `ownerAgentId`) is not dispatched, and the sender is told the agent is
  not available.
- `allowFrom` and `access` still decide who may write at all. To let only staff reach support,
  keep `access: "admins"`; a character that is refused never reaches either agent.
- Give each agent its mode's prompt: the MCP prompt `system_prompt` of its server is written for
  its role.
- A support agent instead of a game master: use `SWG_MCP_TOKEN_SUPPORT` for `swggm`. Both at once
  need a third agent and a way to choose between them; the channel has none yet, so pick one for
  the in-game name (support tickets are issue #136).
- What an actor of a scene senses, a finished quest and a login with an open story reach the
  agent as messages from that player, so they go where that player's tells go.

Check it after a change, without asking an agent to try a dangerous tool: read each agent's tool
list on the host; send a tell from a character that is not the owner's and look for it in the
activity log under the role `gamemaster` (never `developer`); and look for
`not in channels.swg-source-nge.owners` in the gateway log, which is the channel refusing a
misrouted tell.

## Plugin config

The channel reaches the game the way the tools do, so it needs to know the deployment.
`plugins.entries.swg-source-nge.config`:

```json
{
  "serverContainer": "<cluster container>",
  "databaseContainer": "<oracle container>",
  "dbConnect": "<user>/<password>@localhost/FREEPDB1",
  "agentChatName": "Holocron"
}
```

| Key | Default | What |
|---|---|---|
| `serverContainer` | none | The cluster container. Required |
| `agentChatName` | `Holocron` | The agent's in-game name: what players `/tell`, and the sender of its tells |
| `inboxFile` | `exe/linux/logs/agent-inbox.jsonl` | Where the ChatServer writes tells to the agent |
| `eventsFile` | `exe/linux/logs/gm-bridge-events.jsonl` | The bridge's event log, read for `access` checks |
| `swgMainDir` | `/swg-main` | The server checkout in the cluster container |
| `socketPath` | `/var/run/docker.sock` | Docker Engine socket |

The schema in [`openclaw.plugin.json`](openclaw.plugin.json) lists every key. The gateway needs the
Docker socket.

## What the game server must provide

- `[ChatServer] agentChatName=<name>` in the server configuration, with a chat server built to
  write the inbox file, and the name reserved against character creation.
- The GM bridge scripts (`gm.gm_bridge`): the channel sends its tells and checks `access` through
  them. See the [protocol](../../docs/design/gm-bridge-protocol.md).

## Install

```bash
openclaw plugins install ./openclaw-swg-source-nge-<version>.tgz
```

Releases are tagged `swg-source-nge-v<version>` on
[magaoidh-swg/swg-gamemaster](https://github.com/magaoidh-swg/swg-gamemaster/releases), each with a tarball and
its `.sha256`. Add `swg-source-nge` to `plugins.allow`, set the config above, and restart the
gateway.
