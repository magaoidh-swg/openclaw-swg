# openclaw-swg

OpenClaw plugins for SWGEmu (Core3) Star Wars Galaxies servers. This repository is
separate from [pjmagee/openclaw-plugins](https://github.com/pjmagee/openclaw-plugins)
on purpose: Star Wars Galaxies work lives under the `magaoidh-swg` organisation.

There are no secrets in this repo. Tool plugins read settings from
`plugins.entries.<id>.config`; the `swg-chat` channel reads `channels.swg`, with
its token as a SecretRef.

## Plugins

| Plugin | What it does |
|--------|----------------|
| [`swg-dm`](plugins/swg-dm) | Dungeon-master tools and skills for any SWGEmu (Core3) server run in Docker, with every deployment value in config: `swg_status`, `swg_find`, `swg_online`, `swg_lua`, `swg_console`, `swg_logs`, `swg_script`, `swg_sql`, `swg_save`, `swg_backup`, `swg_restart`, and the game-master tools `swg_read`, `swg_eval`, `swg_undo`, `swg_journal`, `swg_override`, `swg_tell` |
| [`swg-chat`](plugins/swg-chat) | Channel `swg`: staff talk to the agent with an in-game `/tell`, through the Core3 REST API |

`swg-dm` covers what an operator's console and Docker helper scripts usually do. It
talks to the Docker Engine socket from inside the OpenClaw gateway and does not shell
out to the `docker` CLI.

## Scope

The plugins are reusable by any SWGEmu (Core3) server operator. Nothing here is
specific to one account, server or set of characters: deployment values are
plugin config, and an operator's own Lua and character data stay in their own
agent workspace.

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
