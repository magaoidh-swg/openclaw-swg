# ADR 0001: An MCP server over a thin game-master endpoint, one driver per engine

- Status: accepted
- Date: 2026-12-15
- Tracking issue: #41

## Context

This repository began as OpenClaw plugins that let an AI agent act as a game master on Star Wars
Galaxies servers: one plugin for Core3 (SWGEmu, Pre-CU) and one for SWG Source (NGE), with a third
planned for a CU hybrid on the SWG Source engine.

Three things forced a decision:

1. **A crash.** An agent was asked to complete a player's quests. There was no quest tool, so it
   explored with the `eval` tool (agent-written Java, compiled and run in the game server). One
   read-only eval opened a file as a datatable that was not one. The engine's C++ loader called
   `FATAL` and the planet's game server stopped. Script code cannot catch that: the script runtime is
   embedded in the game server process and most script functions are native calls into the engine.
2. **Coverage.** Measured against the SWG Source server, the bridge exposed nine verbs. The game's
   own game-master toolkit has about 100 commands, the console about 300, and the script API 1,953
   native functions. Whole domains (quests, reading a player's state, faction, badges, collections,
   object variables) had no typed verb, which is why `eval` was used for ordinary requests.
3. **Coupling.** The tools only worked inside OpenClaw, and the game-side code was named after its
   caller (`magaoidh.agent`). The owner wants any agent (Codex, Claude Desktop, a custom client) to
   plug in, and the game-side part to be something an upstream server project could accept.

## Decision

1. **Two layers.** A thin game-master endpoint inside each game server, and an MCP server outside
   it. The MCP server is the only thing agents talk to.
2. **MCP stays out of the game process.** A cluster runs one game server process per planet and a
   console call lands on any of them, so no single process could host it; an endpoint inside the
   game would also die with the planet it is reporting on.
3. **The SWG Source endpoint is `gm.gm_bridge`** (renamed from `magaoidh.agent`). It knows nothing
   about agents or MCP: a console line in, one reply line and one event out.
4. **Verbs map to the game's own game-master toolkit, not to raw script functions.** Each verb
   reuses the call the game's GM command or QA tool already makes, validates its arguments with a
   lookup that is safe on bad input before the first native call, and never passes a caller-supplied
   path to a file loader. Reads are verbs too, so looking never needs `eval`.
5. **`eval` is off by default.** A server opts in with `[GameServer] gmBridgeEval=true`. It remains
   a last resort on servers that accept the risk.
6. **One repository, a small shared core, one self-contained driver per engine.** This repository
   is renamed `swg-mcp`. The shared core covers running a server, never the game itself. Each
   driver owns its entire game-master tool list.
7. **One MCP server instance per game server**, same image, driver chosen by configuration.
8. **Host-specific code is an adapter.** The OpenClaw in-game tells channels stay, as adapters;
   nothing else may import a host's SDK.

## What is shared and what is not

| Shared core | Per driver (engine) |
|---|---|
| MCP transport, authentication, tool registration | Every game-master tool |
| Undo journal, protected-character checks, backup-before-danger, crash handling | The meaning and guidance of the database tool (Oracle holds the whole SWG Source world; Core3 keeps accounts and characters in MariaDB and world objects in an object store) |
| Operations: status, who is online, logs, find and read server files, backup, guarded restart | The game-side endpoint (Java `gm.gm_bridge`; Lua for Core3) |
| Tells: a message in, a message out | Server instructions for agents |

NGE and the CU hybrid run the same engine and share one driver; they differ in content, which is
data the driver loads.

**The test for the shared core:** one driver can be deleted without editing another, and a tool can
be added to one driver without asking what the other engines would do. When either stops being
true, the core has grown too far.

## Alternatives considered

- **Keep the OpenClaw plugins and add tools.** Fixes coverage, not coupling.
- **Implement MCP inside the game scripts.** Rejected: decision 2.
- **A new repository for the MCP server, leaving this one as it was.** Most of this repository is
  already the engine-neutral driver layer; moving it would split history, tests and issues and leave
  only the tells channels behind. Renamed instead.
- **One game-master vocabulary across all eras.** Rejected: the eras differ too much. A common verb
  set would cut SWG Source down to what Core3 offers, or force Core3 into shapes it does not have.
- **A sandbox for `eval`.** Not possible at the script level: the danger is in the native engine
  calls, which stop the process on bad input by design. Typed verbs remove the need instead.
- **Making the engine's `FATAL` paths non-fatal.** Hundreds of sites in upstream C++; against the
  rule of keeping the server forks close to upstream.

## Consequences

- Any MCP client can run a server; OpenClaw becomes one client among others.
- The game-side change is small, neutral in name and off-by-default where risky, so it can be
  proposed upstream.
- Over MCP every holder of the token is trusted alike. Guards apply to the target character, not to
  the caller.
- MCP is pull-only: a server cannot wake an agent when a player sends a tell. A blocking
  `tells_wait` tool covers looping agents; hosts with a channel concept keep an adapter.
- Each driver needs its own game-master tools written and maintained. That is the price of not
  flattening the games into one model.
- Existing tool names (`nge_*`, `precu_*`) and the plugin packaging change at cut-over.
- The game-side endpoint and its caller must be switched together (see the architecture document).
