# swg-dm — dungeon master tools for a SWGEmu server

Gives the SWGEmu game-master agent three tools against the private Star Wars
Galaxies server:

| Tool | What it reports |
|------|-----------------|
| `swg_status` | Container state, image, restarts, whether the console has printed `READY`, and how many players are online |
| `swg_online` | Who is online, one player per line |
| `swg_lua` | One named Lua function on the server console, and the log lines it produced |

They are the same three reports as `swg.mjs status`, `swg.mjs online`, and
`swg.mjs lua`. The plugin talks to the Docker Engine socket itself. It does
not shell out to `swg.mjs` or to the `docker` CLI.

`swg_status` and `swg_online` are read-only. `swg_lua` sends one console line.
Nothing in this release installs scripts, runs SQL, saves, backs up, or
starts, stops, or restarts the server.

## Tools

`swg_status` prints the same lines as `swg.mjs status`:

```text
swgprecu: running since 2026-12-11T00:00:00.123456789Z, 2 restarts
  image ghcr.example/swgprecu:1
swgprecu-db: running
  console: READY
  online: 1 player(s), uptime 2 min
```

`swg_online` prints one line per player, the same fields as `swg.mjs online`.
An empty server is the single line `nobody online`.

```text
Dele  account=7 admin=15  tatooine x=1.5 y=-2  ip=10.0.0.8  session=42s
```

`swg_lua` takes `name` and optional `args` (strings). `ping` becomes the
console line `runLuaFunction SwgAgent:ping`. A name that already contains a
colon is used as-is (`Mod:fn` runs a function outside `SwgAgent`). Arguments
are joined with `:`.

```text
[SwgAgent] pong
runLuaFunction SwgAgent:ping result=ok
```

Limits, same as `swg.mjs lua`:

- An argument that contains `:` is rejected. The console uses `:` as the separator.
- The command is one line. Newlines are rejected.
- The plugin waits up to `luaWaitMs` (default 15 seconds), polling the container
  log every `pollIntervalMs` (default 500ms). It stops early when a line matches
  `runLuaFunction ... result=`, `Failed to runLuaFunction`,
  `Exception in runLuaFunction`, or `Usage: runLuaFunction`.
- It returns lines matching `[SwgAgent]`, `runLuaFunction`, `Lua`, `lua`,
  `ERROR`, or `error`. If none match, it returns every log line since the call.
  If nothing arrived, it says so.
- Lines containing `Failed to runLuaFunction`, `Exception in runLuaFunction`,
  or `[SwgAgent] ERROR` mean the call failed. The CLI would exit 1; the tool
  returns those lines as its text.

The tools are registered `direct-only`, so Tool Search does not hide them
behind `tool_search`. Give them only to the `swgemu` agent (see below).

## Config

`plugins.entries.swg-dm.config`. No secrets. The Docker socket is ambient
authority, the same one `swg.mjs` already uses; there is no password in config.

| Key | Default | |
|-----|---------|---|
| `serverContainer` | `swgprecu` | Core3 game server container |
| `databaseContainer` | `swgprecu-db` | Inspected by `swg_status` only. SQL is not implemented |
| `socketPath` | `/var/run/docker.sock` | Engine socket visible to the gateway process |
| `requestTimeoutMs` | `120000` | One Docker API call. Same budget `swg.mjs` gives the CLI |
| `luaWaitMs` | `15000` | How long `swg_lua` waits for a result line |
| `pollIntervalMs` | `500` | Pause between log polls. Same pause `swg.mjs` uses |

```json5
{
  plugins: {
    allow: ["swg-dm"],
    entries: {
      "swg-dm": {
        enabled: true,
        config: {
          serverContainer: "swgprecu",
          databaseContainer: "swgprecu-db",
        },
      },
    },
  },
}
```

## Install

From a tarball, the same way as the other fleet plugins:

```bash
openclaw plugins install ./openclaw-swg-dm-0.1.0.tgz
```

Once tag `swg-dm-v0.1.0` is published on `magaoidh-swg/openclaw-swg`:

```bash
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-dm-v0.1.0/openclaw-swg-dm-0.1.0.tgz
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-dm-v0.1.0/openclaw-swg-dm-0.1.0.tgz.sha256
sha256sum -c openclaw-swg-dm-0.1.0.tgz.sha256
openclaw plugins install ./openclaw-swg-dm-0.1.0.tgz
```

`scripts/release.sh` in this repo builds that tarball and checksum locally and
prints the `gh release create` command without running it. CI does run it, on
a tag `swg-dm-v*`.

The package name is `openclaw-swg-dm`, so the tarball is
`openclaw-swg-dm-<version>.tgz`. That is the name `deploy.sh` builds as
`openclaw-<id>-<version>.tgz` when the id is `swg-dm`.

## Pinning it from the fleet repository

Published plugins are pinned in `apps/OpenClaw/patches/MANIFEST.json` under
`publishedExtensions`. Each entry already has a `repo` field. `deploy.sh` does
not read it today: the download URL is hardcoded to
`https://github.com/pjmagee/openclaw-plugins/releases/download/<id>-v<version>/openclaw-<id>-<version>.tgz`.

A pin for this plugin has to point `repo` at
`https://github.com/magaoidh-swg/openclaw-swg`, and `deploy.sh` has to build
the release URL from that field:

```text
<repo>/releases/download/<id>-v<version>/openclaw-<id>-<version>.tgz
```

For 0.1.0 that is:

```text
https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-dm-v0.1.0/openclaw-swg-dm-0.1.0.tgz
```

Existing pins keep working when `repo` stays
`https://github.com/pjmagee/openclaw-plugins`, which is what every current
entry already says.

In `openclaw.json`:

- Add `swg-dm` to `plugins.allow`.
- Add `plugins.entries.swg-dm` with `enabled: true` and the container names.
- Add `swg_status`, `swg_online`, and `swg_lua` to `agents.entries.swgemu.tools.allow` only.
- Also add those three names to `agents.entries.main.tools.deny`. `main` has no
  allow list, so it inherits plugin tools. `ark_search` is denied there for
  the same reason. Every other agent already has an allow list that will not
  include these tools.

## What restarts

`deploy.sh` restarts the gateway when an installed extension version does not
match its pin. `plugins.allow` and `plugins.entries` do not hot-reload; they
need a gateway restart (see `SYNC.md` in the fleet repo). One restart after
the tarball is installed and the config is pushed covers both. The game
server is not restarted. A gateway restart drops the Discord voice bridge;
the existing deploy note still applies (`/vc leave`, then `/vc join`).

Changing only `swgemu`'s tool allow list, after the plugin is already loaded,
is ordinary config and hot-reloads.

## Not ported yet

These `swg.mjs` commands are the next steps. They are not in this release, and
the plugin does not shell out to them:

- script install (`script list`, `cat`, `put`, `sync`, `rm`)
- sql
- save
- backup
- stop, start, restart
- logs
- raw `console` (a free-form console line; `swg_lua` is the only console call)

## How the socket call maps onto swg.mjs

| swg.mjs | This plugin |
|---------|-------------|
| `docker inspect` of the game server and the database | `GET /v1.41/containers/<name>/json` |
| `docker logs --timestamps --since` | `GET /v1.41/containers/<name>/logs`, then the same timestamp filter |
| `docker exec <server> core3-console <line>` | exec create, hijacked exec start, exec inspect for the exit code |
| `docker exec <server> cat log/who.json` | the same exec path; `cat` runs in the container's working directory |

Assumptions, because this was not run against a live daemon: the daemon accepts
API v1.41; log and exec streams use the 8-byte multiplexed framing; stdout
frames are returned first and stderr frames second, matching `spawnSync`; the
container working directory is the core3 bin directory, so `log/who.json` is
the same relative path `swg.mjs` cats; `core3-console` takes the command as
one argument.
