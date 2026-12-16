# swg-source-nge

OpenClaw channel plugin for a SWG Source (NGE) server run in Docker: players talk to the agent in
game with `/tell`, and it answers in tells. What they can ask: [EXAMPLES.md](EXAMPLES.md).

It registers **no tools**. The agent's `nge_*` tools come from the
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
   ingress queue, one session per character;
3. sends the agent's reply back with the GM bridge's `tell` verb, from `agentChatName`, split at
   512 characters. Text only.

A player must be online to receive a tell, and `/reply` does not work on the agent's tells: answer
with `/tell <agentChatName>` again.

## What a scene's actors sense

An agent's turn ends, and its scene is still standing in the game. When a player then speaks to an
actor, attacks it or gives it something, the bridge writes that to `exe/linux/logs/gm-bridge-events.jsonl`.
The channel follows that file too and passes those moments to the agent as a message from that
player, in the player's own conversation:

```text
(scene dunes) This is not a tell. While you were away your actors sensed: actor 501 heard kira say: "who sent you?". Carry the scene on through nge_actor and nge_scene_events. What you write as your answer is not shown to the player.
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

## Channel settings

`channels.swg-source-nge` in `openclaw.json`:

```json5
{
  channels: {
    "swg-source-nge": {
      allowFrom: ["*"],         // character first names, or "*"; empty drops every tell
      access: "all",            // all | admins | godmode
      agentId: "swgnge",        // optional: only this agent gets and sends tells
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
| `agentId` | none | The one agent this channel belongs to. Tells go only to it, and sends from another agent's session are refused |
| `pollIntervalMs` | `2000` | How often the inbox file is read (minimum 500) |
| `ackAfterMs` | `6000` | After this long with nothing sent to the player yet, send `ackText` once. `0` = off |
| `ackText` | `On it, give me a moment...` | |
| `stillWorkingMs` | `45000` | Then, whenever this long passes with no tell to the player, send `stillWorkingText` (at most 5 per request). `0` = off |
| `stillWorkingText` | `Still working on it...` | |

The agent's reply only goes out when its run ends, which can take a minute or more, so the channel
sends the short notices above while it works. Any tell to that character counts, including the
agent's own `nge_tell` progress lines, so an agent that keeps the player informed never triggers
the automatic ones.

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
