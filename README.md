# swg-gamemaster

An AI game master for Star Wars Galaxies servers, as an MCP server. Any MCP client can connect:
OpenClaw, Claude, Codex, or your own.

It gives an agent two kinds of work on a live server:

- **Game-master support.** Read the server, help a player, change the game, undo it.
- **Storytelling** (SWG Source). Look at where a player is and who they are, write a quest into
  their journal, stage NPCs that talk and fight on cue, and remember the story for another day.

```text
/tell Holocron spawn three womp rats near me, level 5
Holocron tells you: Three lesser desert womp rats (level 5) are within 10 m of you. Say "undo" and I will remove them.
```

It is an add-on. The game server gets a small bridge in its scripts and nothing else: no client
files, no engine change, no table in the game's database.

## Supported servers

One driver per game engine. The engines differ too much to share game-master tools, so each driver
has its own.

| Server | Driver | Tools | How the agent changes the game |
|---|---|---|---|
| **SWG Source** (NGE; C++ engine, Java scripts, Oracle) | `swg-source` | 37 `nge_*` tools: [reference](docs/tools/swg-source.md) | Typed tools over a small game-master endpoint in the game's scripts |
| **Core3** (SWGEmu Pre-CU; C++ engine, Lua scripts, MariaDB) | `core3` | 18 `precu_*` tools: [reference](docs/tools/core3.md) | Lua run on the live server, each change with its undo |

A CU-hybrid server built on the SWG Source engine uses the `swg-source` driver with its own
configuration.

## What the SWG Source driver can do

| | Tools |
|---|---|
| See the server | `nge_status`, `nge_online`, `nge_logs`, `nge_console`, `nge_sql`, `nge_events` |
| Look things up | `nge_catalog`, `nge_find`, `nge_read`, `nge_guide` |
| Help a character | `nge_inspect`, `nge_inventory`, `nge_grant`, `nge_player`, `nge_quest`, `nge_faction`, `nge_badge`, `nge_collection`, `nge_lots`, `nge_objvar`, `nge_tell`, `nge_broadcast`, `nge_spawn` |
| Tell a story | `nge_situation` (place, war standing, the character, who is near), `nge_chronicle` (a quest in the journal, with waypoints), `nge_scene`, `nge_actor`, `nge_scene_events` (NPCs it directs), `nge_narrate`, `nge_story` (the plan and the log, kept between sessions) |
| Keep it safe | `nge_journal`, `nge_undo`, `nge_activity` (every call an agent made), `nge_backup`, `nge_restart` |
| Last resort | `nge_eval`, `nge_qatool` |

How the storytelling side fits together, with diagrams of its layers, state and flows:
[docs/design/game-master.md](docs/design/game-master.md).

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
compiler, database client, logs). That is host-level access: give the main token only to an agent
you would give a shell on that host.

## See what it is doing

With an operator password set, the same port serves a web application at `/`: open stories and
who is online, every story with its plan and a timeline of what was done for it, every tool call
an agent made with its arguments and result, and the game's events, live. It is read-only.
Setting it up: [docs/mcp-server.md](docs/mcp-server.md#the-web-application).

## Roles

The main token opens every tool. On SWG Source, a second kind of token opens a narrower view for
an agent that should hold less:

| Role | For | Holds |
|---|---|---|
| `director` | Planning stories, writing quests | Reads, the story memory, chronicles, narration |
| `stage` | Playing a scene's NPCs from a director's plan | Scenes, actors, narration, the story memory |
| `storyteller` | Recaps and narration to players | Reads, the story memory, narration |
| `companion` | Answering a player about their own character and stories | Reads, the story memory, narration |

No role can grant, change a character, run code or stop the server. Setting them up:
[docs/mcp-server.md](docs/mcp-server.md#roles).

## What an agent gets

| | From | Written in |
|---|---|---|
| The rules that hold on this server | Server instructions, sent on connect | `drivers/<driver>/instructions.ts` |
| What each tool does, when to use it, worked examples | Each tool's description | `drivers/<driver>/tools.ts`, `tool-docs.ts`; printed in [docs/tools/](docs/tools/) |
| How-to guides for multi-step work | The guide tool (`nge_guide`, `precu_guide`) and MCP resources `swg://skills/<name>` | [skills/](skills/README.md) |
| A starting system prompt, for the game master or for a role | MCP prompt `system_prompt`, resource `swg://prompts/system` | [prompts/](prompts/README.md), `drivers/swg-source/roles.ts` |

## Where state lives

| State | Where |
|---|---|
| Quests the game master wrote, and a player's progress in them | In the game, as ordinary game objects the game saves |
| NPCs of a scene | In the game's memory only; they expire |
| The change journal, for undo | `journal.jsonl` in the state folder |
| Stories (the plan and the log), the activity log (every tool call) and the game's events as they were reported | The store: PostgreSQL when a database URL is set, otherwise `stories.db` (SQLite) in the state folder |
| The game's database | Read on request (`nge_sql`); never written |

## Safety

- **Protected characters** can be read, but changing them needs the owner's confirmation.
- **Journal and undo.** Every change is recorded on disk. Granted objects, spawned creatures and
  scripted changes can be undone.
- **Owner confirmation** for large grants, wide broadcasts, dangerous code, and stopping or
  restarting the server. A restart also needs nobody online and a fresh backup.
- **Validated before the game sees it.** Tools check names and values first; a typed tool cannot
  stop the game server. Running agent-written code in the game (`nge_eval`, `precu_eval`) can, so
  it is a last resort, and on SWG Source the server must switch it on.
- **Scenes are opt-in**, balanced to the player's level, and remove themselves.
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
packages/core/           MCP server, tool type, guides, tool documentation checks, guards, the store
packages/web/            the web application's API
web/                     the web application's pages (plain HTML, CSS and JavaScript)
packages/server-driver/  what every driver can be asked: status, logs, find, read, sql, backup, restart
packages/docker-engine/  Docker Engine socket client, and a fake engine for tests
drivers/swg-source/      SWG Source: bridge client, tools, roles, instructions, entry point
drivers/core3/           Core3: Lua, console, MariaDB, tools, instructions, entry point
plugins/                 OpenClaw adapters: in-game tells channels
skills/                  how-to guides for agents, baked into each driver
prompts/                 system prompt examples, one per kind of server
docs/                    how to run it, tool reference, design
docs/proposals/          designs for what is not built yet
docs/history/            decisions, earlier plans and release notes: the only place the past is kept
```

The game-side endpoint for SWG Source lives with the game's scripts
([protocol](docs/design/gm-bridge-protocol.md)), not in this repository.

## Proposed next

Not built; each is a design in [docs/proposals/](docs/README.md#proposals):

- **The rest of the platform around the server**: the web application in React, actions in it
  (edit a brief, abandon a quest, undo), more records, and one address for people and agents.
- **A studio**: admins write themes, server-wide events, characters and templates in a chat with
  an authoring AI, approve them, and the in-game AI uses them.
- **More of the game's own systems**: quest chains and rewards, things to find, a fuller picture
  of the player.
- **A living world**: story arcs with phases, towns that change.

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
schema, the pages in `docs/tools/` are generated from the tools (`UPDATE_DOCS=1 npm test`), every
link must resolve, and nothing outside `docs/history/` may tell how the repository got here.

Releases: a tag `v<version>` publishes the image `ghcr.io/magaoidh-swg/swg-gamemaster:<version>`; a tag
`<plugin id>-v<version>` publishes that plugin's tarball.

## License

[MIT](LICENSE)
