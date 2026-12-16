# swg-gamemaster

An MCP server that lets an AI agent act as game master on a Star Wars Galaxies server. Any MCP
client can connect: OpenClaw, Claude, Codex, or your own.

```text
/tell Holocron spawn three womp rats near me, level 5
Holocron tells you: Three lesser desert womp rats (level 5) are within 10 m of you. Say "undo" and I will remove them.
```

The agent reads the server, changes the live game, and reports what the game said. Every change
is journalled, most can be undone, and anything risky needs the server owner's confirmation.

## Supported servers

One driver per game engine. The engines differ too much to share game-master tools, so each driver
has its own.

| Server | Driver | Tools | How the agent changes the game |
|---|---|---|---|
| **SWG Source** (NGE; C++ engine, Java scripts, Oracle) | `swg-source` | 36 `nge_*` tools: [reference](docs/tools/swg-source.md) | Typed tools (grant, quest, faction, spawn, a situation report, directed scenes, journal quests, a story memory, …); scoped roles for agents that should hold fewer tools over a small game-master endpoint in the game's scripts |
| **Core3** (SWGEmu Pre-CU; C++ engine, Lua scripts, MariaDB) | `core3` | 18 `precu_*` tools: [reference](docs/tools/core3.md) | Lua run on the live server, each change with its undo |

A CU-hybrid server built on the SWG Source engine uses the `swg-source` driver with its own
configuration.

## Run it

```bash
docker run -d --name swg-gamemaster \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v swg-gamemaster-state:/state \
  -e SWG_MCP_DRIVER=swg-source \
  -e SWG_MCP_TOKEN=<a long random token> \
  -e SWG_MCP_SERVER_CONTAINER=<game server container> \
  -e SWG_MCP_DATABASE_CONTAINER=<database container> \
  -e SWG_MCP_DB_CONNECT='<user>/<password>@localhost/FREEPDB1' \
  -p 8080:8080 ghcr.io/magaoidh-swg/swg-gamemaster:latest
```

Then point a client at `http://<host>:8080/mcp` with `Authorization: Bearer <token>`. One instance
serves one game server. Settings, the Core3 variant and client examples:
[docs/mcp-server.md](docs/mcp-server.md).

The server reaches the game through the Docker socket of the host that runs it (console, script
compiler, database client, logs). That is host-level access: give the token only to an agent you
would give a shell on that host.

## What an agent gets

| | From | Written in |
|---|---|---|
| The rules that hold on this server | Server instructions, sent on connect | `drivers/<driver>/instructions.ts` |
| What each tool does, when to use it, worked examples | Each tool's description | `drivers/<driver>/tools.ts`, `tool-docs.ts`; printed in [docs/tools/](docs/tools/) |
| How-to guides for multi-step work | The guide tool (`nge_guide`, `precu_guide`) and MCP resources `swg://skills/<name>` | [skills/](skills/README.md) |
| A starting system prompt for this kind of server | MCP prompt `system_prompt`, resource `swg://prompts/system` | [prompts/](prompts/README.md) |

## Safety

- **Protected characters** can be read, but changing them needs the owner's confirmation.
- **Journal and undo.** Every change is recorded on disk. Granted objects, spawned creatures and
  scripted changes can be undone.
- **Owner confirmation** for large grants, wide broadcasts, dangerous code, and stopping or
  restarting the server. A restart also needs nobody online and a fresh backup.
- **Validated before the game sees it.** Tools check names and values first; a typed tool cannot
  stop the game server. Running agent-written code in the game (`nge_eval`, `precu_eval`) can, so
  it is a last resort, and on SWG Source the server must switch it on.
- **No secrets in this repository.** Every deployment value is configuration.

## In-game tells (OpenClaw)

MCP is pull-only: a server cannot wake an agent when a player sends a tell. For OpenClaw, the
plugins in `plugins/` add that as a channel, so players talk to the agent with `/tell`:

| Plugin | Server | |
|---|---|---|
| [`swg-source-nge`](plugins/swg-source-nge) | SWG Source | The tells channel. Tools come from the MCP server |
| [`swg-emu-precu`](plugins/swg-emu-precu) | Core3 | The tells channel, and the Core3 tools registered directly in OpenClaw |

## Layout

```text
packages/core/           MCP server, tool type, guides, tool documentation checks, guards
packages/server-driver/  what every driver can be asked: status, logs, find, read, sql, backup, restart
packages/docker-engine/  Docker Engine socket client, and a fake engine for tests
drivers/swg-source/      SWG Source: bridge client, tools, instructions, entry point
drivers/core3/           Core3: Lua, console, MariaDB, tools, instructions, entry point
plugins/                 OpenClaw adapters: in-game tells channels
skills/                  how-to guides for agents, baked into each driver
prompts/                 system prompt examples, one per kind of server
docs/                    how to run it, tool reference, architecture, bridge protocol
docs/history/            decisions, earlier plans and release notes: the only place the past is kept
```

The game-side endpoint for SWG Source lives with the game's scripts
([protocol](docs/design/gm-bridge-protocol.md)), not in this repository.

## Develop

Node 22.

```bash
npm ci
npm run typecheck
npm test          # the Docker tests need a Unix socket: run on Linux, macOS or WSL
npm run gen       # after editing skills/ or prompts/
npm run build     # dist/<driver>-mcp.mjs and each plugin's dist/
```

Tests keep the documentation honest: every tool must have a use case and examples that fit its
schema, and the pages in `docs/tools/` are generated from the tools (`UPDATE_DOCS=1 npm test`).

Releases: a tag `v<version>` publishes the image `ghcr.io/magaoidh-swg/swg-gamemaster:<version>`; a tag
`<plugin id>-v<version>` publishes that plugin's tarball.

## License

[MIT](LICENSE)
