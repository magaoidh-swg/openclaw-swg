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
docker build -t swg-mcp .
docker run -d --name swg-mcp \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e SWG_MCP_TOKEN_FILE=/run/secrets/token -v /path/to/token:/run/secrets/token:ro \
  -e SWG_MCP_SERVER_CONTAINER=<cluster container> \
  -e SWG_MCP_DATABASE_CONTAINER=<oracle container> \
  -e SWG_MCP_DB_CONNECT='<user>/<password>@localhost/FREEPDB1' \
  -p 8080:8080 swg-mcp
```

From a checkout, without a container: `npm ci && npm run build`, then
`node dist/swg-source-mcp.mjs` (HTTP) or `node dist/swg-source-mcp.mjs --stdio`.

| Variable | Default | |
|---|---|---|
| `SWG_MCP_DRIVER` | `swg-source` | Which driver the image starts |
| `SWG_MCP_PORT`, `SWG_MCP_HOST` | `8080`, `0.0.0.0` | Where HTTP listens |
| `SWG_MCP_TOKEN` or `SWG_MCP_TOKEN_FILE` | none, required for HTTP | Bearer token, at least 24 characters |
| `SWG_MCP_SERVER_CONTAINER`, `SWG_MCP_DATABASE_CONTAINER`, `SWG_MCP_DB_CONNECT` | none | The deployment; tools that need one refuse until it is set |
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

The server sends its instructions when a client connects (the rules that span tools); clients put
them in the agent's system prompt. Tool descriptions carry the rest.

## What is not here yet

- The journal is in memory: it starts empty when the server restarts.
- No `tells_wait` tool: in-game tells still reach an agent only through the OpenClaw channel plugin.
- Crash handling as an incident (pause risky tools, tell the owner) is designed, not built.
- A published image; build it from the Dockerfile for now.
