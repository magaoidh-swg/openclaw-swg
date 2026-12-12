# swg-dm — dungeon master tools for a SWGEmu server

Gives the SWGEmu game-master agent its hands on the private Star Wars Galaxies
server. Every tool is one `swg.mjs` command, with the same name and the same
output, but the plugin talks to the Docker Engine socket itself. It does not
shell out to `swg.mjs` or to the `docker` CLI.

| Tool | `swg.mjs` | What it does |
|------|-----------|--------------|
| `swg_status` | `status` | Container state, image, restarts, whether the console has printed `READY`, and how many players are online. Read-only |
| `swg_online` | `online` | Who is online, one player per line. Read-only |
| `swg_logs` | `logs` | The game server's container log since a time or span, optionally filtered. Read-only |
| `swg_lua` | `lua` | One named Lua function on the server console, and the log lines it produced |
| `swg_console` | `console` | One raw console line, and the log lines from the next 5 seconds |
| `swg_script` | `script` | The agent's own Lua modules: `list`, `cat`, `put`, `sync`, `rm` |
| `swg_sql` | `sql` | One query against the MariaDB `swgemu` database, as root |
| `swg_save` | `save` | Console `save`, waiting for the backup-finished line |
| `swg_backup` | `backup` | Save, then tar the object databases and dump MariaDB into `/backups/<time>-<label>/` |
| `swg_restart` | `stop`, `start`, `restart` | The game server container, with a guard on stopping it |

The tools are registered `direct-only`, so Tool Search does not hide them
behind `tool_search`. Give them only to the `swgemu` agent (see below).

## Tools

### swg_status, swg_online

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

### swg_logs

`since` is a duration (`10m`, `1h30m`, `45s`), a Unix time, or an ISO time;
default `10m`. `tail` keeps the last N lines (default 200). `grep` is a
case-insensitive regular expression. An empty result is `(nothing)`.

The Engine API takes only a Unix time for `since`, so the plugin turns a
duration into a time itself, as the `docker` CLI does for `swg.mjs`.

### swg_lua

`name` and optional `args` (strings). `ping` becomes the console line
`runLuaFunction SwgAgent:ping`. A name that already contains a colon is used
as-is (`Mod:fn` runs a function outside `SwgAgent`). Arguments are joined with
`:`.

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

### swg_console

`command` is the console line (it may contain spaces); optional `args` are
appended with spaces. Returns every log line printed within 5 seconds. Try
`help`.

- One line: newlines are rejected, as in `swg_lua`.
- An argument containing whitespace is rejected, because the console splits on
  spaces (the equivalent of `swg_lua`'s `:` check).
- `shutdown` is refused. Stopping the server goes through `swg_restart`, which
  has the guard.

### swg_script

The agent's own Lua lives in its workspace `scripts/` (config `scriptsDir`,
default `/root/.openclaw/workspace-swgemu/scripts`, read by the gateway
process) and is installed into the server at
`/core3/bin/scripts/custom_scripts/agent`.

- `list`: the `.lua` files installed on the server.
- `cat <name.lua>`: one installed file.
- `put <name.lua>`: install `scripts/<name.lua>`. The file is checked with
  `luac5.3 -p` inside the server first; a syntax error installs nothing. Then
  `init.lua` is regenerated to include every other module, and the console
  runs `reloadscreenplays`. No restart.
- `sync`: make the server match `scripts/`. Installs every module, removes any
  that `scripts/` no longer has, regenerates `init.lua`, reloads. Modules that
  fail the syntax check are listed as `NOT installed`.
- `rm <name.lua>`: remove one from the server and reload. It warns if
  `scripts/<name.lua>` still exists, since the next `sync` would reinstall it.

Names are letters, digits, `_` and `-`, ending `.lua`. `init.lua` is generated
and cannot be put or removed.

### swg_sql

Runs `mariadb -u root -p"$MARIADB_ROOT_PASSWORD" --table swgemu` inside the
database container, with the query on stdin (a trailing `;` is added). The
password is the container's own environment variable; the plugin never holds
it. Returns the table output, `(ok, no rows)`, or MariaDB's error followed by
`(mariadb exited N)`.

### swg_save

Console `save`, then waits up to 120 seconds for `backup finished` or
`master transaction commited`. Returns the last `ObjectManager` /
`ObjectBroker` lines, or says no completion line arrived.

### swg_backup

Optional `label` (letters, digits, `_`, `-`, up to 40). Takes one backup into
`/backups/<ISO time>-<label>/`, the same naming as `swg.mjs`, so old and new
backups sort together:

1. Console `save`, as `swg_save`.
2. `world.tgz`: `tar czf` of `/core3/bin/databases`, leaving out `__db.*`
   (the Berkeley DB region files, rewritten constantly while core3 runs and
   rebuilt on start). Tar exit 1 ("file changed as we read it") is a warning
   as long as `gzip -t` reads the archive to the end; otherwise, or on any
   other exit, the part is `FAILED`.
3. `swgemu.sql`: `mariadb-dump --single-transaction swgemu`, run inside the
   database container. Always taken, whatever step 2 did.

Each part is reported on its own line. A backup with no failed part is
complete: older backups are pruned to the newest 10, and it satisfies
`swg_restart`. An incomplete backup prunes nothing and does not count.

```text
backup /backups/2026-12-12T10-00-00-before-patch
  save: [ObjectManager] backup finished
  world.tgz: ok, with a warning (tar exit 1, files changed while read): tar: databases/x.db: file changed as we read it
  swgemu.sql: ok (183402 bytes)

1.2G	/backups/2026-12-12T10-00-00-before-patch
...
backup complete; newest 10 kept
```

### swg_restart

`action` is `stop`, `start`, or `restart`. Stop is graceful: a 300 second
grace, which the entrypoint turns into the console `shutdown 0` (a world
save). `start` and `restart` wait up to 10 minutes for the `READY` line, and
give up early if the server is still waiting for TRE files after 90 seconds.

Stopping or restarting a **running** server is refused unless:

- `log/who.json` is readable and lists nobody online, and
- `swg_backup` took a complete backup less than 15 minutes ago.

The backup record is held in memory by the gateway process, so after a
gateway restart a fresh `swg_backup` is needed. `start`, and any action on a
server that is not running, has no guard.

## Config

`plugins.entries.swg-dm.config`. No secrets. The Docker socket is ambient
authority, the same one `swg.mjs` already uses; there is no password in config.

| Key | Default | |
|-----|---------|---|
| `serverContainer` | `swgprecu` | Core3 game server container |
| `databaseContainer` | `swgprecu-db` | MariaDB container. `swg_sql` and `swg_backup` run `mariadb` / `mariadb-dump` inside it |
| `socketPath` | `/var/run/docker.sock` | Engine socket visible to the gateway process |
| `requestTimeoutMs` | `120000` | One Docker API call. Same budget `swg.mjs` gives the CLI. Tar (900 s), the dump (300 s) and stop/restart (330 s) have their own, as in `swg.mjs` |
| `scriptsDir` | `/root/.openclaw/workspace-swgemu/scripts` | Where `swg_script put` and `sync` read the agent's modules from |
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
openclaw plugins install ./openclaw-swg-dm-0.2.0.tgz
```

Once tag `swg-dm-v0.2.0` is published on `magaoidh-swg/openclaw-swg`:

```bash
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-dm-v0.2.0/openclaw-swg-dm-0.2.0.tgz
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-dm-v0.2.0/openclaw-swg-dm-0.2.0.tgz.sha256
sha256sum -c openclaw-swg-dm-0.2.0.tgz.sha256
openclaw plugins install ./openclaw-swg-dm-0.2.0.tgz
```

`scripts/release.sh` in this repo builds that tarball and checksum locally and
prints the `gh release create` command without running it. CI does run it, on
a tag `swg-dm-v*`.

The package name is `openclaw-swg-dm`, so the tarball is
`openclaw-swg-dm-<version>.tgz`. That is the name `deploy.sh` builds as
`openclaw-<id>-<version>.tgz` when the id is `swg-dm`.

## Pinning it from the fleet repository

Published plugins are pinned in `apps/OpenClaw/patches/MANIFEST.json` under
`publishedExtensions`. Each entry has a `repo` field; the pin for this plugin
points it at `https://github.com/magaoidh-swg/openclaw-swg`, and the release
URL is:

```text
<repo>/releases/download/<id>-v<version>/openclaw-<id>-<version>.tgz
```

In `openclaw.json`:

- Add `swg-dm` to `plugins.allow`.
- Add `plugins.entries.swg-dm` with `enabled: true` and the container names.
- Add all ten tool names to `agents.entries.swgemu.tools.allow` only:
  `swg_status`, `swg_online`, `swg_logs`, `swg_lua`, `swg_console`,
  `swg_script`, `swg_sql`, `swg_save`, `swg_backup`, `swg_restart`.
- Also add those names to `agents.entries.main.tools.deny`. `main` has no
  allow list, so it inherits plugin tools. Every other agent already has an
  allow list that will not include these tools.

## What restarts

`deploy.sh` restarts the gateway when an installed extension version does not
match its pin. `plugins.allow` and `plugins.entries` do not hot-reload; they
need a gateway restart (see `SYNC.md` in the fleet repo). One restart after
the tarball is installed and the config is pushed covers both. The game
server is not restarted. A gateway restart drops the Discord voice bridge;
the existing deploy note still applies (`/vc leave`, then `/vc join`).

Changing only `swgemu`'s tool allow list, after the plugin is already loaded,
is ordinary config and hot-reloads.

## Changes from swg.mjs

- `swg_backup` follows #8: `__db.*` is left out, tar exit 1 is a warning when
  the archive reads back, the dump is always taken, and each part is reported.
  `swg.mjs` aborted the whole backup on tar exit 1 and never took the dump.
  Restoring from these backups has not been tested yet (#23).
- `swg_backup` prunes old backups only after a complete backup, so a run of
  failures cannot rotate the last good one away.
- `swg_restart` refuses to stop a running server with players online or
  without a fresh backup. `swg.mjs` had no guard; the agent's instructions
  asked for both checks.
- `swg_console` refuses `shutdown` (use `swg_restart`) and arguments with
  whitespace.
- `swg_sql` appends `(mariadb exited N)` on failure, where `swg.mjs` set its
  exit code.

## How the socket call maps onto swg.mjs

| swg.mjs | This plugin |
|---------|-------------|
| `docker inspect` | `GET /v1.41/containers/<name>/json` |
| `docker logs --timestamps --since` | `GET /v1.41/containers/<name>/logs`, then the same timestamp filter |
| `docker exec [-i] <container> <cmd>` | exec create, hijacked exec start (stdin written, then half-closed, for `-i`), exec inspect for the exit code |
| `docker start` / `stop -t 300` / `restart -t 300` | `POST /v1.41/containers/<name>/start`, `stop?t=300`, `restart?t=300`; 304 means already in that state |

Assumptions, because this was not run against a live daemon: the daemon accepts
API v1.41; log and exec streams use the 8-byte multiplexed framing; stdout
frames are returned first and stderr frames second, matching `spawnSync`; the
daemon closes an exec's stdin when the client half-closes the hijacked
connection; the container working directory is the core3 bin directory, so
`log/who.json` is the same relative path `swg.mjs` cats; `core3-console` takes
the command as one argument.
