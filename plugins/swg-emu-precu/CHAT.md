# swg-emu-precu channel: talk to the agent with /tell

An OpenClaw channel plugin, channel id `swg`. A staff member on the SWGEmu
server sends a `/tell` to the agent's in-game name, and the message reaches an
OpenClaw agent (normally `swgemu`) as a direct message. The agent's reply comes
back as tells from that name.

```text
/tell Holocron spawn a krayt at my position
Holocron tells you: Done. One krayt dragon at your feet.
```

The plugin is a client of the Core3 REST API (agent chat, swgemu-Core3 issue
#65). It does not touch the game server any other way.

## How it works

- **Inbound.** When the account starts, the plugin long-polls
  `GET /v1/chat/agent/inbox/?after=<id>&wait=<s>`. Each tell is appended to
  OpenClaw's durable ingress queue for the `swg` channel. The poll cursor
  (`after`) moves past a tell only after that append succeeds, and the server
  acknowledges and drops messages up to `after` on the next poll. A failed
  hand-off or a gateway crash therefore gets the tell delivered again rather
  than lost, and the queue drops repeats by event id.
- **One conversation per character.** Each character name gets its own direct
  session (`dmScope: per-account-channel-peer`), separate from the operator's
  main session.
- **Polling never waits for the agent.** The queue's drain runs the agent turn,
  so the loop keeps polling while the agent thinks. That matters: the server
  tells staff the agent is offline if nobody has polled for 60 seconds.
- **Outbound.** Replies, and messages the agent sends with the `message` tool to
  `swg-emu-precu:<Name>` (the pre-split `swg:<Name>` still works), go to `POST /v1/chat/agent/reply/`. Text only. Replies over
  1500 characters are split across several calls on whitespace. The server
  splits each call into at most 16 tells of 240 characters and refuses a call
  that needs more, and 1500 characters always fit. A character who is
  offline gets nothing; the send fails without retry.
- **Formatting.** The agent is told that replies are in-game tells: plain text,
  short, no Markdown, no media.
- **Errors.** Failed polls back off from 1 s, doubling to a 60 s cap, and reset
  after the next good poll. A 401 or 403 marks the account `blocked`; other
  failures mark it `recovering`. `openclaw channels status` shows `connected`,
  `lastError`, `lastConnectedAt`, `lastInboundAt` and `lastOutboundAt`.

## Config

Everything lives under `channels.swg-emu-precu` in `openclaw.json`:

```json5
{
  channels: {
    "swg-emu-precu": {
      baseUrl: "https://core3-server:44443",
      token: { source: "env", provider: "default", id: "SWG_CORE3_API_TOKEN" },
      caFile: "/home/node/.openclaw/certs/core3.pem",
      allowFrom: ["Han"],
      pollWaitSeconds: 20,
      agentId: "swgemu",
    },
  },
}
```

| Key | Default | Meaning |
|-----|---------|---------|
| `baseUrl` | (required) | Core3 REST API origin. `/v1/chat/agent/...` is appended. |
| `token` | (required) | Bearer token for the REST API. A plain string works, but use a SecretRef so the token stays out of the config file. |
| `caFile` | none | PEM file to trust for the server's self-signed certificate. The preferred way to make TLS work. |
| `insecureSkipVerify` | `false` | Accept any certificate. Only when `caFile` is not possible. |
| `allowFrom` | `[]` | Character first names (case-insensitive) allowed to talk to the agent, or `"*"` for every staff member the server admits. **Empty drops every tell.** |
| `pollWaitSeconds` | `20` | Long-poll wait. The server caps it at 25. |
| `agentId` | none | The one agent the channel belongs to. Tells are dispatched only to it, and a send from any other agent's session is refused. Set it. |
| `enabled` | `true` | `false` stops polling without removing the config. |

`allowFrom` is a second gate. The server already refuses tells from anyone
below its configured admin level, so only staff reach the queue at all.
Tells from staff not on the list are acknowledged and dropped, with a log line.

There is one account (`default`). Changing anything under `channels.swg-emu-precu`
restarts the channel.

### Secrets

`token` supports SecretRefs. The plugin ships `secret-contract-api` so
`openclaw secrets audit` sees `channels.swg-emu-precu.token`. If the reference does not
resolve, the account refuses to start and reports the problem in its status;
it never sends the unresolved text as a token.

### One agent only

The channel speaks as the agent's in-game name, so only that agent should use
it. OpenClaw has no per-channel agent setting, and every agent with the shared
`message` tool can normally send to any configured channel. `agentId` closes
that:

- **Outbound.** A send whose source session belongs to another agent is
  refused (`agent:<id>:...` session keys). A send with no session at all, such
  as an operator's `openclaw message send`, is allowed.
- **Inbound.** If routing resolves a tell to any other agent (a binding removed
  or changed), the tell is not dispatched: the sender is told the agent is not
  available, and the gateway log says why.

## Route the channel to the swgemu agent

Add a binding so every `swg` conversation goes to the `swgemu` agent:

```json5
{
  bindings: [
    { agentId: "swgemu", match: { channel: "swg-emu-precu" } },
  ],
}
```

Without a binding the channel's turns go to the default agent.

## Install

The channel ships inside the `swg-emu-precu` plugin (see [README.md](README.md#install)); there is no separate channel package any more. Set `plugins.entries.swg-emu-precu.enabled: true` (the manifest has
`enabledByDefault: false`), add the `channels.swg-emu-precu` config and the binding, and
restart the gateway. Build the tarball with `scripts/release.sh swg-emu-precu` from the
repository root.

## The Core3 contract

The REST API is HTTPS with a self-signed certificate. Every call carries
`Authorization: Bearer <token>`. Responses are JSON with `"status": "OK"`, or
`"status": "ERROR"` and an `error_message`.

`GET {baseUrl}/v1/chat/agent/inbox/?after=<lastId>&wait=<seconds>`

- Returns at once if there are messages with id above `after`, otherwise after
  up to `wait` seconds (capped at 25).
- Messages up to `after` are acknowledged and dropped server-side.
- Polling is how the server knows the agent is connected. After 60 s without a
  poll, staff who /tell the agent are told it is offline.

```json
{"status":"OK","agent":"Holocron","last_id":12,
 "messages":[{"id":12,"from":"Han","oid":281474976710657,"account":7,"admin_level":15,
              "text":"spawn a krayt at my position","time":1765540000}]}
```

`POST {baseUrl}/v1/chat/agent/reply/` with `{"to":"Han","body":"..."}`

- The body (UTF-8, up to 3840 characters) goes out as tells from the agent's
  name. Short lines are packed into one tell; long ones are cut at whitespace
  into tells of at most 240 characters. A body that needs more than 16 tells is
  refused with an error and nothing is sent.
- `{"status":"OK","delivered":true,"parts":2}`, or `"delivered":false` with
  `"reason":"offline"` when the character is not online.

If the server restarts, its message ids start again from 1. It ignores an
`after` it never issued and returns what it holds; the plugin sees `last_id`
below its cursor and starts counting from zero, so nothing is skipped.

## Layout

| File | What it does |
|------|--------------|
| `index.ts` | `defineChannelPluginEntry`: registers this channel, and the precu_* tools from `dm/` in `registerFull` |
| `secret-contract-api.ts` | SecretRef contract for `channels.swg-emu-precu.token` |
| `chat/channel.ts` | The `ChannelPlugin`: config, formatting hint, targets, status, outbound |
| `chat/monitor.ts` | `startAccount`: poll loop plus durable ingress queue |
| `chat/inbound.ts` | Routes one tell and dispatches it as a direct-message turn |
| `chat/poll.ts` | The long-poll loop, cursor and back-off (no SDK imports) |
| `chat/client.ts` | HTTP client for the two endpoints (no SDK imports) |
| `chat/config.ts` | `channels.swg-emu-precu` resolution (no SDK imports) |
| `chat/send.ts` | Outbound `sendText` |
