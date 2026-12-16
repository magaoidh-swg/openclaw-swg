# Architecture

## Layers

```
 agent (OpenClaw, Claude, Codex, custom)                speaks MCP only
        |
        v
 MCP server  (this repository, one instance per game server)
   shared core:  transport, token, tool and guide serving, documentation checks, stop guard
   one driver:   swg-source  |  core3
        |
        |  console, database client, server files, logs   (inside the server's containers)
        v
 game server
   SWG Source:  gm.gm_bridge (Java scripts)  ->  engine (C++)
   Core3:       Lua                          ->  engine (C++)
```

The MCP server never links against a game. It reaches the game the way an operator would: the
server console, a database session, the script and data files, the logs, all through the Docker
Engine socket.

MCP stays outside the game process for two reasons. A cluster runs one game server process per
planet and a console call lands on any of them, so no single process could host it. And an
endpoint inside the game would stop with the planet it is reporting on.

## The servers differ, so the drivers do

| | SWG Source (NGE, CU hybrid) | Core3 (Pre-CU) |
|---|---|---|
| Origin | The original server code | An emulator written from scratch |
| Scripting | Java, 1,953 native functions, embedded in each game server process | Lua |
| World storage | Oracle, the whole world | MariaDB for accounts and characters; an object database for the world |
| Processes | One game server per planet, plus central, connection, database, chat | One process |
| Game-master toolkit in the game | About 100 GM commands, about 300 console commands, QA tools | Admin commands and Lua |
| Content | Ground quests, collections, GCW, instances, space | Pre-CU professions and systems |

Nothing in the shared core assumes any row of this table.

## Shared core (`packages/`)

| Part | What it does |
|---|---|
| `core/mcp.ts` | Serves a driver's tools, resources and prompts over stdio or stateless Streamable HTTP with a bearer token; sends the driver's instructions on connect; marks `error:` results as errors |
| `core/tool.ts` | The tool, resource and prompt types every driver uses. A refusal is text starting `error: `, never a throw the client sees |
| `core/guides.ts` | Serves a driver's skills and system prompt as a guide tool, MCP resources and an MCP prompt |
| `core/tool-docs.ts` | A use case and examples per tool, appended to each description; the check that every example fits its schema; the generated reference page |
| `core/approvals.ts` | A risky action waits for a person: who a call stops for, and parking, approving, refusing and expiring it ([design](game-master.md#an-approval)) |
| `core/guards.ts` | Core3 only, which has no store: stopping or restarting a server needs the owner's confirmation as an argument |
| `server-driver/` | The operations every driver offers: status, who is online, logs, find and read server files, SQL, save, backup, guarded restart |
| `docker-engine/` | The Docker Engine socket client (inspect, exec, logs, lifecycle), and a fake engine for tests |

The test for the core: one driver can be deleted without editing the other, and a tool can be
added to one driver without asking what the other engine would do.

## Drivers (`drivers/`)

A driver owns its whole game-master tool list, its tool descriptions and examples, its
instructions, and the meaning of its database tool. Two drivers give a tool the same name only
when it behaves the same.

### `swg-source`

Reaches the game four ways, in order of preference:

1. **Bridge verbs** ([protocol](gm-bridge-protocol.md)) for every change to a character and for
   reading a character's live state. Each verb reuses the call the game's own GM command or QA tool
   makes, and validates its arguments before the first call into the engine.
2. **Console commands the game already has**, a short read-only list.
3. **Read-only SQL** for what is stored and not live.
4. **Script and data source files on disk** for exploring: quest tables, item and creature
   catalogues, the script API. These are never opened inside the game process.

What the typed tools cover, against the game's own toolkit:

| Domain | Tools |
|---|---|
| A character's state | `nge_inspect`, `nge_inventory` |
| Items, credits, skills, experience, buffs | `nge_grant`, `nge_catalog`, `nge_undo` |
| Health, movement, state | `nge_player` (heal, revive, warp, clear buffs, revoke skills, kill, freeze, invulnerable) |
| Ground quests | `nge_quest` |
| Faction and standing | `nge_faction` |
| Badges and collections | `nge_badge`, `nge_collection` |
| Script variables on a character | `nge_objvar` |
| Housing lots | `nge_lots` |
| Creatures and NPCs | `nge_spawn`, `nge_undo` |
| Messages | `nge_tell`, `nge_broadcast` |
| Anything else, as a last resort | `nge_eval` (the server must switch it on), `nge_qatool` |
| Operations | `nge_status`, `nge_online`, `nge_logs`, `nge_console`, `nge_sql`, `nge_find`, `nge_read`, `nge_events`, `nge_journal`, `nge_backup`, `nge_restart` |

Not covered: space quests, GCW rank, character names and veteran rewards.

A CU-hybrid server on the SWG Source engine uses this driver with its own configuration.

### `core3`

Lua against Core3's object model (`precu_eval` for a snippet with its undo, `precu_lua` for a
named function), its console, MariaDB, the agent's own Lua modules (`precu_script`) and lasting
rule overrides (`precu_override`). It has no typed tool per job: on Core3, Lua is the tool.

## Safety

- **Validation first.** A typed tool refuses a bad name or value before anything reaches the game.
  Many engine calls stop the whole process on bad input, which script code cannot catch; that is
  why typed tools exist and why running agent-written code is a last resort.
- **Journal on disk**, with what each change did and how to undo it.
- **Protected characters**, large grants, wide broadcasts, dangerous code, and stopping the server
  wait for a person. On `swg-source` the call is parked by the service and runs when a person
  approves it in the web application; no tool takes anyone's yes as an argument. `core3` has no
  store and still takes `confirmed_by_owner`.
- **Code that would stop a server is refused where it can be recognised**, for example a datatable
  call next to a file that is not a datatable.

## Guidance for agents

Three places, all of which travel with the server to any client:

1. **Server instructions**: the rules that span tools, sent when a client connects.
2. **Tool descriptions**: what each tool does, when to use it, worked examples.
3. **Tool results**: the next step, at the moment it matters ("player offline").

Skills cover what no single tool can say: the order of work across tools, how the game's data is
laid out, what to do when something breaks. A persona and an owner's preferences belong to the
host, not here; `prompts/` holds a starting point for each kind of server.

## Adapters (`plugins/`)

MCP is pull-only, so a tell from a player cannot wake an agent. The OpenClaw plugins add an
in-game `/tell` channel per server. They are the only code that imports a host's SDK. On SWG Source
the channel can restrict who may talk to the agent (`access`: all, admins, or god mode), by asking
the game who the sender is.

## Deployment

One container per game server, in that server's compose stack, from one image; the driver is
chosen with `SWG_MCP_DRIVER`. It needs the Docker socket, one HTTP port on a private network, a
bearer token, and a volume for the journal. Starting or updating it never needs a game restart.
