# openclaw-swg

OpenClaw plugins for the private Star Wars Galaxies server. This repository is
separate from [pjmagee/openclaw-plugins](https://github.com/pjmagee/openclaw-plugins)
on purpose: Star Wars Galaxies work lives under the `magaoidh-swg` organisation.

There are no secrets in this repo. Tool plugins read settings from
`plugins.entries.<id>.config`; the `swg-chat` channel reads `channels.swg`, with
its token as a SecretRef.

## Plugins

| Plugin | What it does |
|--------|----------------|
| [`swg-dm`](plugins/swg-dm) | Dungeon-master tools for the SWGEmu server: `swg_status`, `swg_online`, `swg_lua`, `swg_console`, `swg_logs`, `swg_script`, `swg_sql`, `swg_save`, `swg_backup`, `swg_restart` |
| [`swg-chat`](plugins/swg-chat) | Channel `swg`: staff talk to the agent with an in-game `/tell`, through the Core3 REST API |

`swg-dm` 0.2.0 covers every `workspace-swgemu/bin/swg.mjs` command. It talks to
the Docker socket from inside the OpenClaw gateway and does not shell out to
`swg.mjs` or the `docker` CLI.

## Dungeon-master Lua and research

| Path | What it is |
|------|------------|
| [`lua/`](lua) | `Roster.lua` (skill builds, homes) and `RosterGear.lua` (best-in-slot kits), run in Core3 by the agent |
| [`docs/builds.md`](docs/builds.md) | Pre-CU skill builds for the account's characters, checked against the live skill table |
| [`docs/gear.md`](docs/gear.md) | Best-in-slot gear: stat caps and what Lua can set |

Issues are tracked here and in the Core3 fork, on the org board
[SWG](https://github.com/orgs/magaoidh-swg/projects/1).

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
`swg-dm`; `scripts/release.sh swg-chat` for the channel).
It prints the `gh release create` command and does not run it.

CI (`.github/workflows/ci.yml`) runs the same check on every push and pull
request. A tag `<id>-v*` (`swg-dm-v*`, `swg-chat-v*`) packs that version and attaches the tarball and
checksum to a GitHub release.

## Layout

```text
plugins/<id>/
  openclaw.plugin.json   # manifest: id, name, version, configSchema
  package.json           # openclaw.extensions -> entry file(s)
  index.ts               # the source of truth — read this
  dist/index.js          # transpiled at pack time (not committed)
  README.md
types/                   # plugin-sdk type shim so CI can typecheck
                         # without installing the full openclaw package
```

Tarball installs need `dist/index.js`. OpenClaw loads TypeScript entries
directly only for source checkouts and link-installs.

## License

[MIT](LICENSE)

## Continuous integration

`docs/ci-workflow.yml` is the intended GitHub Actions workflow (check on push and pull
request, release on a `swg-dm-v*` or `swg-chat-v*` tag). It is not active yet: move it to
`.github/workflows/ci.yml` once it can be pushed with a token that has the `workflow`
scope. Until then releases are made with `scripts/release.sh`.
