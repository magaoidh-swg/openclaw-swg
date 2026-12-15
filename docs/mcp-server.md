# Running the MCP server

One instance serves one game server. Today there is one driver, `swg-source` (SWG Source: NGE, and
the CU hybrid later). Design: [design/architecture.md](design/architecture.md).

## What it needs

- The Docker socket of the host that runs the game server's containers. The driver runs the server
  console, the script compiler and the database client inside them. That is host-level access:
  give the token only to agents you would give a shell on that host.
- On the game server: the GM bridge scripts ([protocol](design/gm-bridge-protocol.md)). Without
  them the read-only tools work and the game-master tools answer that the bridge is not deployed.

## Run

```
docker run -d --name swg-mcp \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e SWG_MCP_TOKEN_FILE=/run/secrets/token -v /path/to/token:/run/secrets/token:ro \
  -e SWG_MCP_SERVER_CONTAINER=<cluster container> \
  -e SWG_MCP_DATABASE_CONTAINER=<oracle container> \
  -e SWG_MCP_DB_CONNECT='<user>/<password>@localhost/FREEPDB1' \
  -v swg-mcp-state:/state \
  -p 8080:8080 ghcr.io/magaoidh-swg/swg-mcp:latest
```

Images: `:<version>` and `:latest` for a release, `:edge` for the main branch. Or build it:
`docker build -t swg-mcp .`

From a checkout, without a container: `npm ci && npm run build`, then
`node dist/swg-source-mcp.mjs` (HTTP) or `node dist/swg-source-mcp.mjs --stdio`.

| Variable | Default | |
|---|---|---|
| `SWG_MCP_DRIVER` | `swg-source` | Which driver the image starts |
| `SWG_MCP_PORT`, `SWG_MCP_HOST` | `8080`, `0.0.0.0` | Where HTTP listens |
| `SWG_MCP_TOKEN` or `SWG_MCP_TOKEN_FILE` | none, required for HTTP | Bearer token, at least 24 characters |
| `SWG_MCP_SERVER_CONTAINER`, `SWG_MCP_DATABASE_CONTAINER`, `SWG_MCP_DB_CONNECT` | none | The deployment; tools that need one refuse until it is set |
| `SWG_MCP_STATE_DIR` | `/state` in the image | Where the journal is kept, so undo survives a restart. Mount a volume there |
| `SWG_MCP_CONFIG` | none | A JSON file with any other setting: `protectedCharacters`, `staffCharacters`, `agentChatName`, `creditsCap`, `bulkCount`, `resultWaitMs`, `readRoots`, `evalKeep` (the keys of `resolveSettings` in `drivers/swg-source/tools.ts`) |

Endpoints: `POST /mcp` (Streamable HTTP, stateless, `Authorization: Bearer <token>`) and
`GET /healthz` (no token; says only that the process is up).

## Connect a client

Any MCP client that speaks Streamable HTTP with a header:

```json
{ "url": "http://<host>:8080/mcp", "headers": { "Authorization": "Bearer <token>" } }
```

- **OpenClaw**: an entry under `mcp.servers` with `"transport": "streamable-http"`; allow the tools
  per agent as `<server name>__*`.
- **Claude Code**: `claude mcp add --transport http swg http://<host>:8080/mcp --header "Authorization: Bearer <token>"`.
- **A client that only launches local commands**: run `node dist/swg-source-mcp.mjs --stdio` on a
  machine that can reach the Docker socket.

## What an agent gets

| | How it arrives | Where it is written |
|---|---|---|
| Rules that hold for every agent on this server | Server instructions, sent on connect; clients put them in the system prompt | `drivers/swg-source/instructions.ts` |
| What each tool does, when to use it, examples | The tool's description | `drivers/swg-source/tools.ts`, `tool-docs.ts`; printed in [tools/swg-source.md](tools/swg-source.md) |
| How-to guides for multi-step work | The `nge_guide` tool (any client), MCP resources `swg://skills/<name>` | [`skills/swg-source/`](../skills/README.md) |
| A starting system prompt | MCP prompt `system_prompt`, resource `swg://prompts/system` | [`prompts/swg-source.md`](../prompts/README.md) |

The skills are standard agent skill folders, so a host with skill support can also install them
as they are. An agent on a client with none still reaches them through `nge_guide`.

## Checked against a live server

On 2026-12-15, on a SWG Source NGE server, through an OpenClaw agent and in-game tells: every tool
called with its documented examples; `nge_inspect`, `nge_quest` (list, complete, grant),
`nge_grant`, `nge_spawn`, `nge_undo` and `nge_player` on an online character, each with the
result the game reported and no game server stopping. That test found that completing a quest did
not start its follow-on; the bridge now completes the quest's tasks first (see the protocol).

## What is not here yet

- No `tells_wait` tool: in-game tells still reach an agent only through the OpenClaw channel plugin.
- Crash handling as an incident (pause risky tools, tell the owner) is designed, not built.
- The Core3 driver: Pre-CU servers still use the OpenClaw plugin `swg-emu-precu`.
