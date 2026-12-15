# Architecture

Decision record: [ADR 0001](../adr/0001-mcp-server-and-gm-bridge.md). This document is the design
in full. Status on 2026-12-15: step 1 is merged; of step 2, the MCP server and the SWG Source driver
exist, are published as an image and serve tools, skills (`nge_guide`, resources) and a system
prompt (see [mcp-server.md](../mcp-server.md)). The layout in §6
is partly reached: `packages/core` and `drivers/swg-source` exist; `plugins/` has not yet become
`adapters/openclaw/`, and the Core3 tools are still inside their plugin.

## 1. Layers

```
 agent (OpenClaw, Codex, Claude Desktop, custom)        speaks MCP only
        |
        v
 MCP server  (this repository, one instance per game server)
   shared core:  transport, token, journal and undo, guards, crash handling, operations
   one driver:   swg-source  |  core3
        |
        |  console, database client, server files, logs   (all inside the server's containers)
        v
 game server
   SWG Source:  gm.gm_bridge (Java scripts)  ->  engine (C++)
   Core3:       Lua                          ->  engine (C++)
```

The MCP server never links against a game. It reaches the game the way an operator would: the
server console, a read-only database session, the script and data files, the logs.

## 2. The game servers differ, so the drivers do

| | SWG Source (NGE, CU hybrid) | Core3 (Pre-CU) |
|---|---|---|
| Origin | The original server code | An emulator written from scratch |
| Scripting | Java, 1,953 native functions, embedded in each game server process | Lua, per-thread states |
| World storage | Oracle, the whole world | MariaDB for accounts and characters; an object store for the world |
| Processes | One game server per planet, plus central, connection, database, chat | One process |
| GM toolkit in the game | About 100 GM commands, about 300 console commands, QA tools | Admin commands and Lua |
| Content | Ground quests, collections, GCW, instances, space | Pre-CU professions and systems |

Nothing in the shared core may assume any row of this table.

## 3. Shared core

- **MCP plumbing**: transport (HTTP with a bearer token; stdio for local use), tool registration,
  server instructions.
- **Operations** (the `ServerDriver` interface, already in `packages/server-driver`): status, who is
  online, logs, find and read the server's script and data files, read-only SQL, save, backup,
  guarded restart. Every method takes untyped arguments and returns the text the agent reads; each
  driver validates its own input.
- **Journal and undo**: every change is recorded with how to reverse it. Kept on disk, so it
  survives a restart of the MCP server.
- **Guards**: protected characters, owner confirmation for dangerous and destructive changes, a
  backup before them.
- **Crash handling**: when a game server process dies during a call, the tool returns an incident
  (not an error to retry), risky tools pause until a person clears it, and the owner is told.
- **Tells**: `tell` (send) and `tells_wait` (block until one arrives).

## 4. Drivers

A driver owns its whole game-master tool list, its tool descriptions and its server instructions.
Two drivers give a tool the same name only when it behaves the same.

### SWG Source driver

Reaches the game four ways, in order of preference:

1. **Bridge verbs** ([protocol](gm-bridge-protocol.md)) for every change to a player and for reading
   a player's live state.
2. **Console commands the game already has**, allow-listed one at a time after each has been tried.
3. **Read-only SQL** for what is stored and not live.
4. **Script and data source files on disk** for exploring: quest tables, item and mobile
   catalogues, the script API. Never opened inside the game process.

Capability check that set the verb plan (SWG Source, 2026-12-15):

| Domain | The game's GM toolkit | Bridge v1 | v2 |
|---|---|---|---|
| Items | create static and crafted items, wipe | grant, destroy | + list inventory (step 3) |
| Credits, XP | money, set experience | grant | read in `inspect` (step 1) |
| Skills | grant, revoke | grant, revoke by prefix | count in `inspect` |
| Health, buffs | kill, heal, invulnerable, freeze | heal, revive, buffs | + kill, freeze, invulnerable (step 3) |
| Movement | goto, warp | warp | |
| Quests | activate, complete, clear, list | none | `quest` (step 1) |
| Player state | dump information, show experience and faction | `whois` | `inspect` (step 1) |
| Faction, GCW | set faction, standing, rank | none | `faction` (step 3) |
| Badges, collections | grant, revoke | none | `badge`, `collection` (step 3) |
| Object variables | get, set, list, remove | none | `objvar` (step 3) |
| World | spawn, destroy, broadcast | spawn, destroy | + `broadcast` (step 3) |
| Names, lots, veteran rewards | set name, adjust lots, rewards | none | `account` (step 3) |
| Chat | tell | tell | |

A quest chain is walked by the driver: it reads the chain from the quest tables on disk and calls
`quest grant` / `quest complete` one quest at a time, reading `quest status` between steps, so each
quest's own scripts hand out rewards and start the next quest as they do in normal play.

The CU hybrid uses this driver with its own content profile.

### Core3 driver

Keeps what the Pre-CU plugin has today: Lua against Core3's object model, its console, MariaDB. It
is restructured to sit on the shared core but is not asked to match the SWG Source verbs.

## 5. Guidance for agents

Three places, all of which travel with the server to any client:

1. **Server instructions** (sent when a client connects): the rules that span tools. Explore with
   the file tools, not by running code in the game. Check that a player is online before acting.
   Treat `eval` as a last resort and never loop it. Never act on protected characters.
2. **Tool descriptions**: what each tool does, when to use it, what to call first.
3. **Tool results**: the next step, at the moment it matters ("player offline: ask them to log in").

Better than documenting an order of calls is a tool that needs none. The agent's persona and its
owner's preferences are the host's business and stay out of this repository.

## 6. Repository layout (target)

```
packages/
  core/             MCP server, journal, guards, crash handling, tells
  server-driver/    the operations interface
  docker-engine/    container exec
drivers/
  swg-source/       bridge client, console, Oracle, tools, instructions
  core3/            Lua, console, MariaDB, tools, instructions
adapters/
  openclaw/         in-game tells channels (the only code that imports a host SDK)
docs/
```

The game-side endpoints live with their servers, not here: `gm.gm_bridge` in the SWG Source script
repository (`dsrc`), the Lua side in the Core3 repository.

## 7. Deployment

- One container per game server, in that server's compose stack, from one image published by this
  repository's CI. The driver is chosen by configuration.
- It needs container exec into the game server and database containers (console, compiler,
  database client, logs). That is host-level access; scope it to the stack where possible.
- One HTTP port on the private network, a bearer token from a secret store.
- A volume for the journal.
- Starting or updating it never needs a game restart.

## 8. Order of work

1. **Game side (SWG Source)**: rename to `gm.gm_bridge`, add `inspect` and `quest`, gate `eval`.
2. **This repository**: restructure into core, drivers and adapters; the MCP server with the SWG
   Source driver; instructions; crash handling; journal on disk; container image. Switch the first
   client over.
3. **Game side**: the remaining verb domains of the table in §4.
4. **Core3 driver** on the shared core, deployed when that server is in use again.

**Cut-over rule:** the endpoint and its caller change names together. The renamed scripts are not
loaded on a running server until the caller uses `gm.gm_bridge`, the new events file and the new
eval package.

## 9. Open points

- (Settled.) OpenClaw works as an MCP client: remote Streamable HTTP servers with headers, a tool
  filter per server and per-agent allow-lists by `<server>__*`. Its adapter keeps only the tells
  channel.
- Whether to drop the `nge_` / `precu_` tool prefixes at cut-over (one instance serves one server,
  so they are redundant).
- There is no SWG Source test server yet: new verbs are first tried on a live server with no other
  players online.
