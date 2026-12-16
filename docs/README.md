# Documentation

Everything here describes the repository as it is now. The past (decisions, earlier plans, release
notes) is kept only in [history/](history/README.md).

| Document | What it covers |
|---|---|
| [mcp-server.md](mcp-server.md) | Running the server for either driver, every setting, connecting a client |
| [tools/swg-source.md](tools/swg-source.md) | Every SWG Source tool as an agent reads it: description, use case, examples, parameters (generated) |
| [tools/core3.md](tools/core3.md) | The same for Core3 (generated) |
| [design/architecture.md](design/architecture.md) | The layers, what is shared and what belongs to a driver, how guidance reaches an agent |
| [design/dungeon-master.md](design/dungeon-master.md) | How the storytelling side works on SWG Source: layers, technology choices, what the AI decides live and what it writes once, where every piece of state lives, flows and lifecycles as diagrams, and what happens across restarts and absences |
| [design/gm-bridge-protocol.md](design/gm-bridge-protocol.md) | The SWG Source game-master endpoint: wire format, verbs, events, rules for adding a verb |
| [../skills/](../skills/README.md) | How-to guides for agents, per driver |
| [../prompts/](../prompts/README.md) | System prompt examples, one per kind of server |

## Proposals

Designs for work that is not built yet. A proposal is removed from here once it is built and its
content has moved into the documents above.

| Document | What it covers |
|---|---|
| [proposals/living-world.md](proposals/living-world.md) | AI-directed scenes, AI-written Chronicles quests, towns that change, and story arcs that run for weeks: what the game offers today, the design, and the order of building |
