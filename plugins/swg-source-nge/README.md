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
