# openclaw-swg

OpenClaw plugins for Star Wars Galaxies servers, one plugin per game era. Each era's
plugin carries everything one agent needs for that galaxy: the dungeon-master tools
and skills, and the channel the agent uses to talk with staff in game. This
repository is separate from [pjmagee/openclaw-plugins](https://github.com/pjmagee/openclaw-plugins)
on purpose: Star Wars Galaxies work lives under the `magaoidh-swg` organisation.

There are no secrets in this repo. Plugins read settings from
`plugins.entries.<id>.config`; a channel reads `channels.<id>`, with its token as a
SecretRef.

## Eras

| Plugin | Era | Server | Tools | Channel | State |
|--------|-----|--------|-------|---------|-------|
| [`swg-emu-precu`](plugins/swg-emu-precu) | SWGEmu Pre-CU | Core3 (Lua, MariaDB) | `precu_*`: status, find, online, lua, console, logs, script, sql, save, backup, restart, and the game-master tools read, eval, undo, journal, override, tell | `swg-emu-precu`: `/tell` through the Core3 REST API | Released (was `swg-dm` + `swg-chat`) |
| [`swg-source-nge`](plugins/swg-source-nge) | Pure NGE | SWG Source `swg-main` (Java scripts, Oracle) | `nge_*` | `swg-source-nge` | 0.3.0: read-only tools, game master over the agent bridge (grant, player, spawn, undo, journal, tell, events, qatool, catalog, `nge_eval` Java escape hatch), Data Pump backup, guarded restart; the /tell channel. Needs the magaoidh dsrc/src bridge on the server |
| [`swg-source-cuh`](plugins/swg-source-cuh) | CU hybrid (original professions, CU-like, on the NGE client) | The `swgcu-*` fork of SWG Source | `cuh_*` | `swg-source-cuh` | Scaffold |

Each agent allows only its own era's tool prefix and binds only its own era's
channel, so one gateway can host all three galaxies. `tests/eras.test.ts` holds the
naming rules: plugin id = folder = channel id, package `openclaw-<id>`, every tool
starts with the era's prefix.

Shared code lives in `packages/` and is bundled into each plugin's `dist/index.js`
at build time; it is never published on its own:

| Package | What |
|---------|------|
| [`docker-engine`](packages/docker-engine) | Docker Engine socket client (inspect, exec, logs, lifecycle) and a fake engine for tests |
| [`server-driver`](packages/server-driver) | `ServerDriver`, what every era's dungeon master asks of its server (status, online, logs, find, read, sql, save, backup, restart) |

The plugins talk to the Docker Engine socket from inside the OpenClaw gateway and do
not shell out to the `docker` CLI.

## Scope

The plugins are reusable by any operator of that era's server. Nothing here is
specific to one account, server or set of characters: deployment values are
plugin config, and an operator's own scripts and character data stay in their own
agent workspace.

Issues are tracked here. The per-era breakdown is on the org board
[SWG NGE Customised](https://github.com/orgs/magaoidh-swg/projects/3); Pre-CU work
also on [SWGEmu PreCU Customised](https://github.com/orgs/magaoidh-swg/projects/1).

## Develop

Node 22.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

`scripts/release.sh [id]` typechecks, tests, builds, and writes
`openclaw-<id>-<version>.tgz` plus its `.sha256` for one plugin (default
`swg-emu-precu`). It refuses a scaffold (`"private": true` in its package.json).
It prints the `gh release create` command and does not run it.

CI (`.github/workflows/ci.yml`) runs the same check on every push and pull
request. A tag `<id>-v*` (`swg-emu-precu-v*`, ...) packs that version and attaches the tarball and
checksum to a GitHub release.

## Layout

```text
plugins/<id>/            # one per era: swg-emu-precu, swg-source-nge, swg-source-cuh
  openclaw.plugin.json   # manifest: id, name, version, configSchema, channel, tools
  package.json           # openclaw.extensions -> index.ts
  index.ts               # entry: registers the channel and the tools
  dm/                    # the era's dungeon-master tools (driver + tool definitions)
  chat/                  # the era's channel
  skills/                # agent skills shipped with the plugin
  dist/index.js          # bundled at pack time, packages/ included (not committed)
  README.md
packages/<name>/         # shared code, bundled into each plugin
tests/                   # repo-level rules (eras.test.ts)
types/                   # plugin-sdk type shim so CI can typecheck
                         # without installing the full openclaw package
```

Tarball installs need `dist/index.js`. OpenClaw loads TypeScript entries
directly only for source checkouts and link-installs.

## License

[MIT](LICENSE)

## Continuous integration

`docs/ci-workflow.yml` is the intended GitHub Actions workflow (check on push and pull
request, release on a `<id>-v*` tag). It is not active yet: move it to
`.github/workflows/ci.yml` once it can be pushed with a token that has the `workflow`
scope. Until then releases are made with `scripts/release.sh`.
