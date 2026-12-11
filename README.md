# openclaw-swg

OpenClaw plugins for the private Star Wars Galaxies server. This repository is
separate from [pjmagee/openclaw-plugins](https://github.com/pjmagee/openclaw-plugins)
on purpose: Star Wars Galaxies work lives under the `magaoidh-swg` organisation.

There are no secrets in this repo. Plugins read settings from
`plugins.entries.<id>.config`.

## Plugins

| Plugin | What it does |
|--------|----------------|
| [`swg-dm`](plugins/swg-dm) | Dungeon-master tools for the SWGEmu server: `swg_status`, `swg_online`, `swg_lua` |

`swg-dm` 0.1.0 is the first seam. It talks to the Docker socket from inside the
OpenClaw gateway and does not shell out to `workspace-swgemu/bin/swg.mjs`.

## Develop

Node 22.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

`scripts/release.sh` typechecks, tests, builds, and writes
`openclaw-swg-dm-<version>.tgz` plus `openclaw-swg-dm-<version>.tgz.sha256`.
It prints the `gh release create` command and does not run it.

CI (`.github/workflows/ci.yml`) runs the same check on every push and pull
request. A tag `swg-dm-v*` packs that version and attaches the tarball and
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
request, release on a `swg-dm-v*` tag). It is not active yet: move it to
`.github/workflows/ci.yml` once it can be pushed with a token that has the `workflow`
scope. Until then releases are made with `scripts/release.sh`.
