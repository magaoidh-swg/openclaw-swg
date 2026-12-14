# swg-emu-precu — SWGEmu Pre-CU: dungeon-master tools and the /tell channel

One plugin per game era; this is the SWGEmu (Core3) Pre-CU one. It carries the
dungeon-master tools `precu_*` and skills described here, and the channel
`swg-emu-precu` that lets staff talk to the agent with an in-game `/tell`
(see [CHAT.md](CHAT.md); what staff can ask it: [EXAMPLES.md](EXAMPLES.md)). Until 0.7.0 these were two plugins, `swg-dm` and
`swg-chat`; see [Upgrading from swg-dm and swg-chat](#upgrading-from-swg-dm-060-and-swg-chat-012).

Gives an OpenClaw agent game-master hands on a SWGEmu (Core3) Star Wars
Galaxies server that runs in Docker. The plugin talks to the Docker Engine
socket itself. It does not shell out to the `docker` CLI.

The plugin is reusable by any Core3 operator. It has no account- or
character-specific behaviour: it never looks up, grants to or treats any
account or character differently, and every value that belongs to one
deployment (container names, paths inside the server image, the console
command, the Lua module) is config. Keys that name a deployment have no
default, and a tool that needs one refuses until it is set. The defaults that
remain are Core3 or upstream image conventions.

| Tool | What it does | Needs config |
|------|--------------|--------------|
| `precu_status` | Container state, image, restarts, whether the console has printed `READY`, and how many players are online. Read-only | nothing; reports what it can |
| `precu_find` | Search the server's Lua scripts (templates, mobiles, skills, planets) for a string or regex. Read-only | `serverContainer` |
| `precu_online` | Who is online, one player per line. Read-only | `serverContainer`, `onlineFile` |
| `precu_logs` | The game server's container log since a time or span, optionally filtered. Read-only | `serverContainer` |
| `precu_lua` | One named Lua function on the server console, and the log lines it produced | `serverContainer`, `consoleCommand` |
| `precu_console` | One raw console line, and the log lines from the next 5 seconds | `serverContainer`, `consoleCommand` |
| `precu_script` | The agent's own Lua modules: `list`, `cat`, `put`, `sync`, `rm` | `serverContainer`, `agentScriptsDir`; `put` and `sync` also `scriptsDir`; `put`, `sync` and `rm` also `consoleCommand` |
| `precu_sql` | One query against the Core3 MariaDB database. Read-only unless `write` and `confirmed_by_owner`; a write takes a backup first and is journalled | `databaseContainer`; a write also what `precu_backup` needs |
| `precu_read` | Read a server file with line numbers, or list a folder: `scripts/`, `doc/` (the Lua API reference), `conf/`, `docs/`. Secret files are refused. Read-only | `serverContainer` |
| `precu_eval` | Run a Lua snippet on the live server and get its return values as JSON. Modes `read`, `change` (needs an undo snippet), `dangerous` and `destructive` (need `confirmed_by_owner`, take a backup). Fork only | `serverContainer`, `consoleCommand`, `agentScriptsDir` |
| `precu_undo` | Run the undo snippet of the newest journalled change, or of one by id | as `precu_eval` |
| `precu_journal` | The newest entries of the change journal. Read-only | `serverContainer`, `agentScriptsDir` |
| `precu_override` | Lasting manager and config overrides on the agent volume (`managers/*.lua`, `config/config-gm.lua`): `list`, `cat`, `put`, `rm`. Checked before install; applied at the next restart | `serverContainer`, `agentScriptsDir` |
| `precu_tell` | A system message to an online player, mail to an offline one. Fork only | as `precu_eval` |
| `precu_save` | Console `save`, waiting for the backup-finished line | `serverContainer`, `consoleCommand` |
| `precu_backup` | Save, then tar the object databases and dump MariaDB into `<backupsDir>/<time>-<label>/` | `serverContainer`, `databaseContainer`, `consoleCommand`, `backupsDir` |
| `precu_restart` | The game server container, with a guard on stopping it | `serverContainer`; stopping a running server also `onlineFile` |

A missing key is refused before any Docker call, with the key named:

```text
error: swg-emu-precu config consoleCommand is not set (the command run in the server container to send one console line); set plugins.entries.swg-emu-precu.config.consoleCommand
```

The tools are registered `direct-only`, so Tool Search does not hide them
behind `tool_search`. Give them only to the agent that runs your server (see
[Enabling it for one agent](#enabling-it-for-one-agent)).

## Config

`plugins.entries.swg-emu-precu.config`. No secrets. The Docker socket is ambient
authority; there is no password in config.

| Key | Default | |
|-----|---------|---|
| `serverContainer` | none | Docker container of the Core3 game server |
| `databaseContainer` | none | MariaDB container. `precu_sql` and `precu_backup` run `mariadb` / `mariadb-dump` inside it |
| `consoleCommand` | none | Command run in the server container to send one line to the Core3 console. A string is one executable; an array is an argv. The console line is appended as the last argument |
| `onlineFile` | none | The online-players JSON file, relative to `coreDir` unless absolute. Core3 writes `log/who.json` |
| `agentScriptsDir` | none | Directory inside the server container that `precu_script` installs modules into |
| `backupsDir` | none | Directory inside the server container that `precu_backup` writes into |
| `scriptsDir` | none | Directory the gateway process reads the agent's modules from, usually `scripts/` in the agent's workspace |
| `defaultLuaModule` | none (optional) | Lua module a bare `precu_lua` name is prefixed with. Unset: `precu_lua` requires `Module:function` |
| `coreDir` | `/core3/bin` | Core3's run directory in the server container: `databases/`, `scripts/`, `log/` |
| `databaseName` | `swgemu` | Core3's MariaDB database |
| `dbPasswordEnv` | `MARIADB_ROOT_PASSWORD` | Variable in the database container holding the root password (the official `mariadb` image's) |
| `luaCheck` | `luac5.3` | Lua compiler in the server container, run with `-p` before a module is installed |
| `luaApiDir` | none (optional) | Directory of a generated Lua API reference in the server container (`globals.json`, `index.json`, `classes/`). Turns on the warnings of the [pre-install check](#pre-install-check) |
| `docsDir` | `/core3/docs` | The server's documentation in the server container, read by `precu_read docs/...` |
| `evalDir` | `/tmp/gm-eval` | Scratch directory in the server container for `precu_eval` snippets and results |
| `protectedCharacters` | none | Character first names `precu_eval` may only read unless `allow_protected` and `confirmed_by_owner` are set |
| `luaInterpreter` | `lua5.3` | Lua in the server container; `precu_override` runs `config/config-gm.lua` on an empty `Core3` table before installing it |
| `socketPath` | `/var/run/docker.sock` | Engine socket visible to the gateway process |
| `requestTimeoutMs` | `120000` | One Docker API call. Tar (900 s), the dump (300 s) and stop/restart (330 s) have their own |
| `luaWaitMs` | `15000` | How long `precu_lua` waits for a result line |
| `pollIntervalMs` | `500` | Pause between log polls |

A full example, with neutral names:

```json5
{
  plugins: {
    allow: ["swg-emu-precu"],
    entries: {
      "swg-emu-precu": {
        enabled: true,
        config: {
          serverContainer: "core3",
          databaseContainer: "core3-db",
          consoleCommand: "send-console",          // or ["sh", "/opt/core3/console.sh"]
          onlineFile: "log/who.json",
          agentScriptsDir: "/core3/bin/scripts/custom_scripts/agent",
          backupsDir: "/backups",
          scriptsDir: "/home/node/.openclaw/workspace-gm/scripts",
          defaultLuaModule: "GmAgent",             // optional
          // Core3 conventions; shown with their defaults
          coreDir: "/core3/bin",
          databaseName: "swgemu",
          dbPasswordEnv: "MARIADB_ROOT_PASSWORD",
          luaCheck: "luac5.3",
          luaApiDir: "/core3/bin/doc/lua-api",   // optional; only if the image has the reference
        },
      },
    },
  },
}
```

## What the server image must provide

The plugin only runs commands inside your containers (`docker exec`) and reads
their logs. Your server image and compose file supply the rest:

- **A console command** (`consoleCommand`). An executable in the server
  container that takes one console line as its last argument and writes it to
  the running Core3 console (for example through a FIFO the entrypoint feeds to
  core3's stdin), then exits 0. Output is not read from it: the plugin reads the
  container log afterwards, so the console's output must reach the container's
  stdout or stderr.
- **A `READY` line.** Core3 prints `READY` on its own line when the server is
  up; `precu_status` and `precu_restart` look for it in the container log.
- **The online file** (`onlineFile`). A JSON file the server rewrites
  periodically. Core3's `PlayerManager` writes `log/who.json`; make sure your
  build or a screenplay writes it regularly (every 15 s or so). The plugin
  reads:

  ```json
  {
    "countPlayers": 1,
    "uptime_secs": 90,
    "clients": [
      {
        "firstName": "Han",
        "accountID": 7,
        "admin_level": 15,
        "zone": "tatooine",
        "worldPositionX": 1.5,
        "worldPositionY": -2,
        "ip": "10.0.0.8",
        "sessionSeconds": 42
      }
    ]
  }
  ```

  `clients` must be an array; a file without it counts as unreadable. Only
  `firstName` is needed for the restart guard; the other fields are printed as
  they are.
- **The agent scripts dir** (`agentScriptsDir`). A writable directory inside
  the server container, normally under `<coreDir>/scripts/` and a volume or
  bind mount so it survives a rebuild. `precu_script` writes modules there and
  regenerates `init.lua`, which `includeFile`s every other module. The plugin
  computes the `includeFile` path relative to `<coreDir>/scripts/screenplays`,
  as Core3 does; for `/core3/bin/scripts/custom_scripts/agent` that is
  `../custom_scripts/agent/<file>`. Your screenplays must include that
  `init.lua` once, for example from `custom_scripts/screenplays/screenplays.lua`:

  ```lua
  includeFile("../custom_scripts/agent/init.lua")
  ```

  `precu_script` then runs the console `reloadscreenplays`; no restart.
- **The backups dir** (`backupsDir`). A writable directory inside the server
  container, mounted as a volume so backups outlive the container. The world
  is tarred from `<coreDir>/databases`, and the dump is piped in from the
  database container.
- **Shell tools in the server container:** `sh`, `cat`, `ls`, `mv`, `rm`,
  `mkdir`, GNU `tar` and `gzip`, `du`, `sort`, `head`, `xargs`, and `luac`
  (`luaCheck`, `luac5.3` by default) for the syntax check.
- **The database container** has `mariadb` and `mariadb-dump`, and the root
  password in `dbPasswordEnv`. The official `mariadb` image does.
- **A graceful stop.** `precu_restart` stops with a 300 s grace. The server
  image should turn the stop signal into a world save and clean shutdown (for
  example the console `shutdown 0`). Optionally, a log line containing
  `waiting for TRE files` makes `precu_restart` give up on `READY` after 90 s.

## Tools

### precu_status, precu_online

`precu_status`:

```text
core3: running since 2026-12-11T00:00:00.123456789Z, 2 restarts
  image ghcr.example/core3:1
core3-db: running
  console: READY
  online: 1 player(s), uptime 2 min
```

An unset container is shown as `game server: not configured (set config
serverContainer)` or `database: not configured (set config databaseContainer)`,
and an unset `onlineFile` as `online: unknown (set config onlineFile)`.

`precu_online` prints one line per player. An empty server is the single line
`nobody online`.

```text
Han  account=7 admin=15  tatooine x=1.5 y=-2  ip=10.0.0.8  session=42s
```

### precu_find

Searches `<coreDir>/scripts` inside the server container with
`grep -rnI`, run as an argument list (no shell). `pattern` is a fixed string,
or a POSIX extended regex with `regex: true`. `path` narrows it to a file or
folder under `scripts/` (relative, no `..`). Returns at most `max` lines
(default 50), each `<file under scripts/>:<line>: <trimmed text>`, then how
many more there were. A pattern or path with a newline is refused.

```text
object/weapon/ranged/rifle/rifle_t21.lua:136: ObjectTemplates:addTemplate(object_weapon_ranged_rifle_rifle_t21, "object/weapon/ranged/rifle/rifle_t21.iff")
```

No match is `(no match for "<pattern>" under scripts/<path>)`.

### precu_logs

`since` is a duration (`10m`, `1h30m`, `45s`), a Unix time, or an ISO time;
default `10m`. `tail` keeps the last N lines (default 200). `grep` is a
case-insensitive regular expression. An empty result is `(nothing)`.

The Engine API takes only a Unix time for `since`, so the plugin turns a
duration into a time itself, as the `docker` CLI does.

### precu_lua

`name` and optional `args` (strings). The console line is
`runLuaFunction <Module:function>:<arg>:<arg>...`.

- With `defaultLuaModule` set (say `GmAgent`), `ping` becomes
  `runLuaFunction GmAgent:ping`, and a name with a colon is used as-is.
- Without it, `name` must be `Module:function`; a bare name is refused before
  any Docker call.

```text
[GmAgent] pong
runLuaFunction GmAgent:ping result=ok
```

Limits:

- An argument that contains `:` is rejected. The console uses `:` as the separator.
- The command is one line. Newlines are rejected.
- The plugin waits up to `luaWaitMs` (default 15 seconds), polling the container
  log every `pollIntervalMs` (default 500ms). It stops early when a line matches
  `runLuaFunction ... result=`, `Failed to runLuaFunction`,
  `Exception in runLuaFunction`, or `Usage: runLuaFunction`.
- It returns lines matching `[<defaultLuaModule>]` (when set), `runLuaFunction`,
  `Lua`, `lua`, `ERROR`, or `error`. If none match, it returns every log line
  since the call. If nothing arrived, it says so.
- Lines containing `Failed to runLuaFunction` or `Exception in runLuaFunction`
  mean the call failed.

### precu_console

`command` is the console line (it may contain spaces); optional `args` are
appended with spaces. Returns every log line printed within 5 seconds. Try
`help`.

- One line: newlines are rejected, as in `precu_lua`.
- An argument containing whitespace is rejected, because the console splits on
  spaces.
- `shutdown` is refused. Stopping the server goes through `precu_restart`, which
  has the guard.

### precu_script

The agent's own Lua lives in `scriptsDir` (read by the gateway process) and is
installed into the server at `agentScriptsDir`.

- `list`: the `.lua` files installed on the server.
- `cat <name.lua>`: one installed file.
- `put <name.lua>`: install `scripts/<name.lua>`. The [pre-install
  check](#pre-install-check) runs first, then `<luaCheck> -p` inside the
  server; a refusal or a syntax error installs nothing. Then
  `init.lua` is regenerated to include every other module, and the console
  runs `reloadscreenplays`. No restart.
- `sync`: make the server match `scripts/`. Installs every module, removes any
  that `scripts/` no longer has, regenerates `init.lua`, reloads. Modules the
  check refuses or that fail the syntax check are skipped (the copy already on
  the server stays), reported, and listed as `NOT installed`; the others
  install.
- `rm <name.lua>`: remove one from the server and reload. It warns if
  `scripts/<name.lua>` still exists, since the next `sync` would reinstall it.

Names are letters, digits, `_` and `-`, ending `.lua`. `init.lua` is generated
and cannot be put or removed.

### Pre-install check

`put` and `sync` scan each module before anything is written to the server.
The scan drops comments and strings (including long strings `[[...]]`) and
then looks at calls. It is a token scan, not a Lua parser.

- **Destructive calls are refused.** A method call `:destroyObjectFromDatabase(`
  or `:destroyBuilding(`, and with `luaApiDir` set any class method the
  reference marks `destroys_database_rows` and any marked global whose name is a
  delete (`destroy…` or `delete…`), stops the install unless the module has a
  line of its own reading `-- precu: allow-destructive`. Other marked globals,
  such as `giveItem`, which only deletes the new item when a transfer fails, get
  a warning instead. The refusal names each call with its line:

  ```text
  error: Wipe.lua: destroys database rows (line 3 :destroyObjectFromDatabase()), NOT installed. If that is intended, add the line "-- precu: allow-destructive" to the script and put it again.
  ```

  The reference marks some functions that only destroy rows on a failure path
  (`giveItem` deletes the new item when the transfer fails), so modules that
  hand out items need the line too.
- **Warnings, with `luaApiDir` set.** The install goes ahead; the warnings come
  before the install line in the tool's output:

  ```text
  Ev.lua:3: warning: spawnMobile() takes 8 or 9 arguments; this call passes 2 arguments
  Ev.lua:4: warning: helperFromElsewhere() is not a server global; fine if another screenplay defines it
  installed Ev.lua (101 bytes, syntax OK)
  ```

  - *Not a server global:* a bare call `name(` to something the module does
    not define (`function name`, `local function name`, `local name`,
    `name = ...`, parameters and loop variables), that is not a Lua builtin,
    not a wrapper constructor (`CreatureObject`, `LuaCreatureObject`, one per
    class in `index.json`), and not in `globals.json`. Helpers that other
    screenplays define are the expected false positive.
  - *Argument count:* a call to a reference global whose number of top-level
    arguments is not one of its `signatures[].count`, unless the reference
    says `arguments_uncertain`. When the last argument is a call or `...`,
    Lua may pass more, so only a count below every signature is reported.

The reference is read from the server container with `docker exec cat`
(`globals.json`, `index.json`, and the `classes/*.json` that mark a method
destructive), cached in the gateway process, and read again after 10 minutes.
If it cannot be read, the output says so and only the destructive-method scan
runs. Upstream Core3 does not generate a reference; the magaoidh-swg Core3
image has one at `/core3/bin/doc/lua-api`.

### precu_sql

Read-only by default: one `SELECT`, `SHOW`, `DESCRIBE`, `EXPLAIN` or `WITH`
statement, with no second statement. Anything else is refused unless the call
sets `write: true` and `confirmed_by_owner: true`; then a full `precu_backup` runs
first (refused if incomplete) and the query is journalled.

Runs `mariadb -u root -p"$<dbPasswordEnv>" --table <databaseName>` inside the
database container, with the query on stdin (a trailing `;` is added). The
password is the container's own environment variable; the plugin never holds
it. Returns the table output, `(ok, no rows)`, or MariaDB's error followed by
`(mariadb exited N)`.

### Game master: precu_read, precu_eval, precu_undo, precu_journal, precu_override, precu_tell

The agent reads the game instead of being given a tool per action, and changes it
with Lua that comes back with real results.

- `precu_read` runs `cat` or `ls` in the server container on a path under `scripts/`,
  `doc/` or `conf/` (in `coreDir`) or `docs/` (`docsDir`). `..`, absolute paths,
  `config-local.lua`, `rest/`, keys and `.env` are refused. At most 400 numbered
  lines a call.
- `precu_eval` writes the snippet to `<evalDir>/<id>.lua` and sends
  `runLuaFunction DungeonMaster:eval:<id>:<options>` on the console. The fork's
  `DungeonMaster:eval` runs it in the DungeonMaster sandbox (budgets, checked
  wrappers, no `os`, `io` or `debug`, an instruction limit) and writes
  `<id>.json`: `{ok, mode, results, output}`. Pointers come back as object
  descriptions. Helpers in the snippet: `inspect`, `find`, `datatable`, `str`.
  - `read` refuses every state-changing method and global.
  - `change` needs an `undo` snippet.
  - `dangerous` (adds `os`, `io`) and `destructive` (database deletes) need
    `confirmed_by_owner` and take a full backup first.
  - `protectedCharacters` can only be read unless `allow_protected` and
    `confirmed_by_owner` are set.
- Every non-read eval, undo, override, SQL write and tell is appended to
  `<agentScriptsDir>/journal/journal.jsonl`. `precu_journal` reads it; `precu_undo`
  runs the undo snippet of the newest change that has not been undone.
- `precu_override` keeps lasting files on the agent volume:
  `managers/<file>.lua` (loaded by the fork after the stock manager config and the
  server profile) and `config/config-gm.lua` (appended to `config-local.lua` by the
  magaoidh-swg image). Each is syntax-checked with `luaCheck`; the config file is
  also run on an empty `Core3` table with `luaInterpreter`, since one bad line
  drops the whole of `config-local.lua`. They apply at the next restart.
- `precu_tell` calls `DungeonMaster:_tell` through `precu_eval`.

The server also reports events to the agent (logins, logouts, badges, deaths,
help tickets, city landings, and a turn every two hours) as AgentChat messages
from `Server`. That is the fork's `gm_events` screenplay, not this plugin.

### precu_save

Console `save`, then waits up to 120 seconds for `backup finished` or
`master transaction commited`. Returns the last `ObjectManager` /
`ObjectBroker` lines, or says no completion line arrived.

### precu_backup

Optional `label` (letters, digits, `_`, `-`, up to 40). Takes one backup into
`<backupsDir>/<ISO time>-<label>/`:

1. Console `save`, as `precu_save`.
2. `world.tgz`: `tar czf` of `<coreDir>/databases`, leaving out `__db.*`
   (the Berkeley DB region files, rewritten constantly while core3 runs and
   rebuilt on start). Tar exit 1 ("file changed as we read it") is a warning
   as long as `gzip -t` reads the archive to the end; otherwise, or on any
   other exit, the part is `FAILED`.
3. `<databaseName>.sql`: `mariadb-dump --single-transaction <databaseName>`,
   run inside the database container. Always taken, whatever step 2 did.

Each part is reported on its own line. A backup with no failed part is
complete: older backups are pruned to the newest 10, and it satisfies
`precu_restart`. An incomplete backup prunes nothing and does not count.

```text
backup /backups/2026-12-12T10-00-00-before-patch
  save: [ObjectManager] backup finished
  world.tgz: ok, with a warning (tar exit 1, files changed while read): tar: databases/x.db: file changed as we read it
  swgemu.sql: ok (183402 bytes)

1.2G	/backups/2026-12-12T10-00-00-before-patch
...
backup complete; newest 10 kept
```

### precu_restart

`action` is `stop`, `start`, or `restart`. Stop is graceful, with a 300 second
grace (see [What the server image must provide](#what-the-server-image-must-provide)).
`start` and `restart` wait up to 10 minutes for the `READY` line, and give up
early if the server is still waiting for TRE files after 90 seconds.

Stopping or restarting a **running** server is refused unless:

- `onlineFile` is set, readable, and lists nobody online, and
- `precu_backup` took a complete backup less than 15 minutes ago.

The backup record is held in memory by the gateway process, so after a
gateway restart a fresh `precu_backup` is needed. `start`, and any action on a
server that is not running, has no guard.

## Skills

The plugin ships skills (`skills/<name>/SKILL.md`, declared in the manifest as
`"skills": ["./skills"]`). An agent with the plugin loads one only when a
request calls for it. They use only `swg-emu-precu` tools, and each says which
server-side Lua it relies on: Core3 itself, the `DungeonMaster` module (in the
magaoidh-swg Core3 fork only), the fork's companions, or an optional operator
GM library. None names an account, character, server or deployment.

| Skill | Covers | Relies on |
|---|---|---|
| `find-a-template` | Finding object, weapon, armour, deed and creature templates with `precu_find`, and checking a name before use | Core3 scripts |
| `grant-skills` | Skill box names, prerequisites, skill points, the Force-sensitive and Jedi trees; granting with `awardSkill` and checking with `hasSkill` | Core3 |
| `gear-a-character` | `giveItem` into an inventory, credits, exact weapon and armour stats, equipping, certifications | Core3; stat setters from the fork |
| `teleport-and-locations` | `switchZone` / `teleport`, coordinates, travel points and regions from the planet scripts, cells | Core3 |
| `spawn-an-encounter` | Spawning, moving, patrol, attack, speech, timed steps and cleanup | `DungeonMaster` when loaded; Core3 `spawnMobile` otherwise |
| `companions` | Calling, radial, voice orders, mounts, equipping and training companions; inspecting them | The fork's companion system only |
| `scripts-and-safety` | Writing, installing and calling the agent's own Lua module; backups, restarts, and not acting on players unasked | Core3 |
| `server-events` | The GCW city landing (Darth Vader or Leia Organa): cities, starting one, the schedule | Core3; `ServerProfile:cityLanding` in the fork |
| `game-master` | Reading the game with `precu_read` and `precu_eval` read mode; changing it with undo, overrides and the journal; tiers and confirmations; server events | The fork: `DungeonMaster:eval`, `gm_events` |

## Install

From a tarball:

```bash
openclaw plugins install ./openclaw-swg-emu-precu-0.7.0.tgz
```

Once tag `swg-emu-precu-v0.7.0` is published on `magaoidh-swg/openclaw-swg`:

```bash
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-emu-precu-v0.7.0/openclaw-swg-emu-precu-0.7.0.tgz
curl -LO https://github.com/magaoidh-swg/openclaw-swg/releases/download/swg-emu-precu-v0.7.0/openclaw-swg-emu-precu-0.7.0.tgz.sha256
sha256sum -c openclaw-swg-emu-precu-0.7.0.tgz.sha256
openclaw plugins install ./openclaw-swg-emu-precu-0.7.0.tgz
```

`scripts/release.sh` in this repo builds that tarball and checksum locally and
prints the `gh release create` command without running it. CI runs it on a
tag `swg-emu-precu-v*`.

The package name is `openclaw-swg-emu-precu`, so the tarball is
`openclaw-swg-emu-precu-<version>.tgz`, which is also `openclaw-<id>-<version>.tgz`
for the plugin id `swg-emu-precu`.

## Enabling it for one agent

In `openclaw.json`:

- Add `swg-emu-precu` to `plugins.allow`.
- For the channel: add `channels.swg-emu-precu` and a binding that routes it to the
  same agent ([CHAT.md](CHAT.md#config)).
- Add `plugins.entries.swg-emu-precu` with `enabled: true` and the config above.
- Add the seventeen tool names to the tools allow list of the one agent that runs
  your server: `precu_status`, `precu_find`, `precu_online`, `precu_logs`, `precu_lua`,
  `precu_console`, `precu_script`, `precu_sql`, `precu_read`, `precu_eval`, `precu_undo`,
  `precu_journal`, `precu_override`, `precu_tell`, `precu_save`, `precu_backup`, `precu_restart`.
- Deny them on any agent without an allow list, since such an agent inherits
  plugin tools.

`plugins.allow` and `plugins.entries` do not hot-reload; they need a gateway
restart. The game server is not restarted. Changing an agent's tool allow list
after the plugin is loaded is ordinary config and hot-reloads.

## Upgrading from swg-dm 0.6.0 and swg-chat 0.1.2

0.7.0 merges the two plugins into one per game era. Nothing changes in what the
tools do; names do:

| Before | Now |
|--------|-----|
| plugins `swg-dm`, `swg-chat` | one plugin `swg-emu-precu` (tarball `openclaw-swg-emu-precu-<version>.tgz`) |
| tools `swg_status` ... `swg_restart` | `precu_status` ... `precu_restart` (the same seventeen) |
| `plugins.entries.swg-dm.config` | `plugins.entries.swg-emu-precu.config` (same keys) |
| `channels.swg`, target `swg:<Name>` | `channels.swg-emu-precu`, target `swg-emu-precu:<Name>` |
| binding `match: { channel: "swg" }` | `match: { channel: "swg-emu-precu" }` |
| script marker `-- swg-dm: allow-destructive` | `-- precu: allow-destructive` (the old marker is still accepted) |

In `openclaw.json`: uninstall `swg-dm` and `swg-chat`, install this tarball, replace
both ids in `plugins.allow` with `swg-emu-precu`, move `plugins.entries.swg-dm` to
`plugins.entries.swg-emu-precu` and `channels.swg` to `channels.swg-emu-precu`, fix the
binding, and rename `swg_*` to `precu_*` in the agent's tool allow-list and in any
workspace notes that name the tools. Restart the gateway.

## Upgrading from 0.5.2

0.6.0 adds the game-master tools `precu_read`, `precu_eval`, `precu_undo`, `precu_journal`,
`precu_override` and `precu_tell`, and the `game-master` skill. Add them to the agent's
tool allow list. `precu_eval` and `precu_tell` need the magaoidh-swg Core3 fork
(`DungeonMaster:eval`); `precu_override` managers need the fork's
`custom_scripts/agent/managers` hook, and `config/config-gm.lua` needs the image's
entrypoint to append it to `config-local.lua`.

**`precu_sql` is now read-only by default.** A write needs `write: true` and
`confirmed_by_owner: true`, and takes a backup first (so it also needs the
`precu_backup` config). Optionally set `protectedCharacters`.

## Upgrading from 0.5.1

0.5.2 adds the `server-events` skill: the GCW city landing (Darth Vader or Leia
Organa) and how to start one. Nothing to change in config.

## Upgrading from 0.5.0

0.5.1 changes the `scripts-and-safety` skill only: rules for diagnosing a
player's problem (read the logs first, a failed probe is no result, a restart
is not a diagnosis). Nothing to change in config.

## Upgrading from 0.4.0

0.5.0 adds the [pre-install check](#pre-install-check) to `precu_script put` and
`sync`, and the optional `luaApiDir` key. Modules that call
`:destroyObjectFromDatabase` or `:destroyBuilding` (or, with `luaApiDir`,
anything the reference marks destructive, such as `giveItem`) now need the
line `-- precu: allow-destructive` before `put` or `sync` installs them.

## Upgrading from 0.3.0

0.4.0 adds the read-only `precu_find` tool and the [skills](#skills). No config
changes. Add `precu_find` to the agent's tool allow list.

## Upgrading from 0.2.0

0.2.0 had defaults for one deployment. 0.3.0 has none, so set these keys to
keep the old behaviour: `serverContainer`, `databaseContainer`, `scriptsDir`,
`consoleCommand`, `onlineFile` (0.2.0 read `log/who.json`),
`agentScriptsDir`, `backupsDir`, and `defaultLuaModule` if `precu_lua` was
called with bare names. Other changes:

- The generated `init.lua` header says `Generated by swg-emu-precu`.
- The online file is read by absolute path (`<coreDir>/<onlineFile>`), not
  relative to the container's working directory.
- `precu_restart` reports a stop as `stopped (graceful stop, up to 300 s)`.

## How the socket calls map onto the docker CLI

| docker CLI | This plugin |
|------------|-------------|
| `docker inspect` | `GET /v1.41/containers/<name>/json` |
| `docker logs --timestamps --since` | `GET /v1.41/containers/<name>/logs`, then a timestamp filter |
| `docker exec [-i] <container> <cmd>` | exec create, hijacked exec start (stdin written, then half-closed, for `-i`), exec inspect for the exit code |
| `docker start` / `stop -t 300` / `restart -t 300` | `POST /v1.41/containers/<name>/start`, `stop?t=300`, `restart?t=300`; 304 means already in that state |

Assumptions: the daemon accepts API v1.41; log and exec streams use the 8-byte
multiplexed framing; the daemon closes an exec's stdin when the client
half-closes the hijacked connection.
