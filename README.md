# swg-mcp

> **This repository is becoming an MCP server** that any agent can connect to (OpenClaw, Codex,
> Claude, a custom client), with one driver per game engine. It was `openclaw-swg`. The decision is
> in [docs/adr/0001](docs/adr/0001-mcp-server-and-gm-bridge.md) and the design in
> [docs/design/architecture.md](docs/design/architecture.md).
>
> | | |
> |---|---|
> | Run the server, connect a client | [docs/mcp-server.md](docs/mcp-server.md) (image: `ghcr.io/magaoidh-swg/swg-mcp`) |
> | Every tool, with use case and examples | [docs/tools/swg-source.md](docs/tools/swg-source.md) |
> | Skills (how-to guides for agents) | [skills/](skills/README.md), also served by the server's `nge_guide` tool |
> | System prompt examples per kind of server | [prompts/](prompts/README.md) |
>
> SWG Source (NGE) is served over MCP today. Core3 (Pre-CU) still runs as the OpenClaw plugin
> below. The OpenClaw plugins remain the way in-game tells reach an agent.

An AI dungeon master for Star Wars Galaxies servers, built as OpenClaw
plugins. Staff send a `/tell` to the agent from inside the game, and it reads the server,
changes the live world, and answers in tells:

```text
/tell Holocron spawn three womp rats behind me, level 5, for the new player tutorial
Holocron tells you: Done. Three womp rats (level 5) 10 m behind you. Say "undo" when you are finished and I will remove them.
```

It spawns creatures and NPCs, grants items, credits and skills, runs events and scenes,
fixes stuck or broken characters, and looks things up in the server's own scripts and
database. Every change is journalled, most can be undone, and anything risky needs the
server owner's confirmation and takes a backup first.

## What it can do

Each era's server works differently, so each has its own plugin and its own page of
examples:

| Server | Plugin | `/tell` examples |
|--------|--------|------------------|
| **SWGEmu Pre-CU** (Core3: C++ engine, Lua scripts, MariaDB) | [`swg-emu-precu`](plugins/swg-emu-precu) | [EXAMPLES.md](plugins/swg-emu-precu/EXAMPLES.md) |
| **SWG Source NGE** (`swg-main`: C++ engine, Java scripts, Oracle) | [`swg-source-nge`](plugins/swg-source-nge) | [EXAMPLES.md](plugins/swg-source-nge/EXAMPLES.md) |
| **CU hybrid** (original professions, CU-like, on the NGE client) | [`swg-source-cuh`](plugins/swg-source-cuh) | Not yet: scaffold |

How the two working servers differ for the agent:

| | Pre-CU (Core3) | NGE (SWG Source) |
|---|---|---|
| How a `/tell` reaches the agent | Core3 REST API (agent chat), long-polled | ChatServer writes tells to an inbox file the plugin follows |
| How the agent changes the game | Lua snippets run on the live server (`precu_eval`), with an undo snippet for each change; the DungeonMaster screenplay for scenes | Typed verbs over a Java agent bridge (`nge_grant`, `nge_player`, `nge_spawn`, `nge_qatool`); when none fits, Java compiled and run on the live server (`nge_eval`), with an undo body |
| Lasting rule changes (loot, XP, config) | `precu_override`, applied at the next restart | Not yet |
| Lookups | Lua scripts, Lua API reference, MariaDB | Java scripts, datatables, Oracle |
| Offline players | Messages arrive as mail | Tells need the player online |

## How it fits together

```text
 player in game                 OpenClaw gateway                       game server (Docker)
 /tell Holocron ...  ──chat──►  channel  ──►  agent  ──tools──►  Docker socket ──► console, scripts, database
                     ◄─tells──  channel  ◄──  agent
```

- **Channel:** carries `/tell`s between the game and the agent. Only characters on the
  channel's `allowFrom` list reach it; each character gets their own conversation.
- **Tools:** each era's tools carry its prefix (`precu_*`, `nge_*`, `cuh_*`). They talk to
  the Docker Engine socket from inside the gateway; they never shell out to the `docker` CLI.
- **Skills:** how-to guides shipped with the plugin (spawning an encounter, gearing a
  character, granting skills, server events), so the agent reads the game before it changes it.

Each agent allows only its own era's tools and binds only its own era's channel, so one
gateway can host several galaxies.

## Safety

- **Protected characters:** the server owner's characters can be read but not changed
  without the owner's confirmation.
- **Journal and undo:** every change is recorded with what it did; object grants, spawns and
  scripted changes can be undone.
- **Limits:** large grants (many objects, large credit amounts) need confirmation.
- **Backups:** destructive or dangerous changes take a backup first. A restart is refused
  while anyone is online or without a fresh backup.
- **No secrets in this repo:** plugins read settings from `plugins.entries.<id>.config`;
  a channel reads `channels.<id>`, with any token as a SecretRef.

The plugins are reusable by any operator of that era's server. Nothing here is specific to
one account, server or set of characters: deployment values are plugin config, and an
operator's own scripts and character data stay in their own agent workspace.

## Develop

Node 22.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

`scripts/release.sh [id]` typechecks, tests, builds, and writes `openclaw-<id>-<version>.tgz`
plus its `.sha256` for one plugin (default `swg-emu-precu`). It refuses a scaffold
(`"private": true` in its package.json). It prints the `gh release create` command and does
not run it.

`.github/workflows/ci.yml` is the GitHub Actions workflow (check on push and pull
request; on a tag `<id>-v*`, pack that plugin and attach the tarball and checksum to a
release). It becomes active once moved to `.github/workflows/ci.yml`.

`tests/eras.test.ts` holds the naming rules: plugin id = folder = channel id, package
`openclaw-<id>`, every tool starts with the era's prefix.

### Layout

```text
plugins/<id>/            # one per era: swg-emu-precu, swg-source-nge, swg-source-cuh
  openclaw.plugin.json   # manifest: id, name, version, configSchema, channel, tools
  package.json           # openclaw.extensions -> index.ts
  index.ts               # entry: registers the channel and the tools
  dm/                    # the era's dungeon-master tools (driver + tool definitions)
  chat/                  # the era's channel
  skills/                # agent skills shipped with the plugin
  EXAMPLES.md            # what staff can ask it in game
  README.md              # tools, config, install
packages/<name>/         # shared code, bundled into each plugin's dist/index.js
tests/                   # repo-level rules (eras.test.ts)
types/                   # plugin-sdk type shim so CI can typecheck
                         # without installing the full openclaw package
```

| Package | What |
|---------|------|
| [`docker-engine`](packages/docker-engine) | Docker Engine socket client (inspect, exec, logs, lifecycle) and a fake engine for tests |
| [`server-driver`](packages/server-driver) | `ServerDriver`, what every era's dungeon master asks of its server (status, online, logs, find, read, sql, save, backup, restart) |

Shared packages are bundled at build time and never published on their own. Tarball installs
need `dist/index.js`; OpenClaw loads TypeScript entries directly only for source checkouts and
link-installs.

## Issues

Issues are tracked in this repository and on the org boards
[SWG NGE Customised](https://github.com/orgs/magaoidh-swg/projects/3) and
[SWGEmu PreCU Customised](https://github.com/orgs/magaoidh-swg/projects/1).

## License

[MIT](LICENSE)
