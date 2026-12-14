# Three galaxies, one agent — NGE / CU-hybrid integration plan

2026-12-14. How openclaw-swg grows from one SWGEmu server to three galaxies —
Pre-CU (Core3), vanilla NGE (swgnge / SWG Source), and the CU hybrid (swgcu) —
as three vendored plugins, one per era (`swg-emu-precu`, `swg-source-nge`,
`swg-source-cuh`), over two engine drivers. Each era plugin carries both the
dungeon-master tools and the channel its agent uses to talk in game.

## Where we are

Until 0.7.0 two plugins spoke only **Core3**: `swg-dm` drove the server
through the Docker Engine socket (console FIFO + `runLuaFunction`, Lua
screenplay install + `reloadscreenplays`, `who.json`, MariaDB SQL, BerkeleyDB
backups, the fork's `DungeonMaster:eval` sandbox); `swg-chat` was a channel over
the fork's REST API (`Core3.AgentChat`, in-game `/tell` relay). Phase 1 merged
them into `swg-emu-precu`.

The new `swgnge` stack (SWG Source / swg-main, 64-bit, Oracle Free 23) has no
Lua, no REST, no console FIFO: a ~80-process cluster whose world lives in
Oracle, scripted in compiled Java, administered through in-game god commands.
The CU hybrid (`swgcu-*`) is the same engine family, heavily modified and ours
to extend.

## The three plugins

| Plugin | Era | Tools | Channel | Driver |
|---|---|---|---|---|
| `swg-emu-precu` (was `swg-dm` + `swg-chat`) | SWGEmu Pre-CU (Core3) | `precu_*` | `swg-emu-precu` | Core3 (`dm/server.ts`) |
| `swg-source-nge` | pure NGE (`swgnge`) | `nge_*` | `swg-source-nge` | SwgMainDriver, stock profile + bridge |
| `swg-source-cuh` | CU hybrid (`swgcu`, NGE client) | `cuh_*` | `swg-source-cuh` | SwgMainDriver, fork-extended profile |

Tool names are prefixed per plugin so one agent can hold all three galaxies
without collisions. Each plugin keeps the house rules: every deployment value
in config, no account/character-specific behaviour, tools registered
direct-only. Shared code becomes internal packages bundled at pack time
(tarballs stay self-contained): `packages/docker-engine` (the Docker socket
client), `packages/server-driver` (the `ServerDriver` interface) and, with phase 2,
`packages/engine-swgmain`.

## Capability map — Core3 → swg-main

| Capability | Core3 today | swg-main equivalent | How |
|---|---|---|---|
| status | `READY` line, who.json | ready line `Cluster swg is ready for players`; process census via exec | direct |
| logs | docker logs | identical (whole cluster in one container) | direct |
| sql | `mariadb` exec | `sqlplus swg/swg@localhost/FREEPDB1` exec in `swgnge-db`; same read-only guard | direct |
| backup | tar BDB + mariadb-dump | Oracle Data Pump (`expdp`) to a `/backups` volume | direct |
| restart | console `shutdown` | entrypoint maps SIGTERM → `.shutdown` → saved stop | direct |
| find/read | grep/cat over Lua scripts | same over `dsrc/.../script/` (Java) + `exe/linux/*.cfg` | direct |
| online | fork writes who.json | source TBD: Oracle tables vs LoginServer logs vs bridge heartbeat | investigate |
| save | console `save` | periodic + shutdown saves exist; on-demand command TBD | investigate |
| console | Core3 console FIFO | TaskManager accepts lifecycle commands only; acting in-world → bridge | bridge |
| script install | Lua put + reload | Java compiles via `ant compile_java`; hot-reload scope TBD; DM actions → bridge | bridge |
| eval sandbox | `DungeonMaster:eval` | no arbitrary-code equivalent; typed bridge command set | bridge |
| events → agent | `gm_events` → AgentChat | script trigger functions writing bridge event rows | bridge |
| chat channel | Core3 REST + /tell | bridge tell-relay, stationapi bot, or CU-fork REST shim | phase 5 |

## The agent bridge: Oracle as the command bus

swg-main has no console that reaches the game world and no scripting sandbox —
but every game server already polls Oracle constantly, and we own the fork. The
bridge is a small Java game script in `swgnge`'s dsrc (compiled in the normal
build) plus two tables:

- **`AGENT_COMMANDS`** — the plugin INSERTs typed rows via the same
  exec-sqlplus path as `nge_sql`: `spawn`, `teleport`, `grant_item`
  (`/createStaticItem` semantics), `credits`, `system_message`, `tell`,
  `broadcast`. The script polls on a dormant object's heartbeat, executes with
  god-level authority, writes status + result back to the row.
- **`AGENT_EVENTS`** — trigger functions append logins, logouts, deaths, help
  tickets, and player `/tell`s to a designated name; the plugin tails it and
  forwards to the agent, as `gm_events` does on Core3.

Trust model identical to `swg-emu-precu`: the Docker socket is the only ambient
authority, nothing new listens on the network, every write journalled on the
plugin side, destructive command types demand `confirmed_by_owner`. A typed
command set is deliberately narrower than Core3's Lua eval — that is the honest
shape of what NGE offers.

**CSR angle:** the leaked tools include SOE's real CS tool (`SwgCsTool.exe`
ships in NGE-Vanilla.zip) and the cluster runs a `CustomerServiceServer`.
Speaking its protocol would be the "native CSR" integration — undocumented, so
it is an exploration item, not the plan of record.

## Phases

1. **Per-era plugins and shared packages** (#27) — `swg-dm` + `swg-chat` become
   `swg-emu-precu` (tools renamed `precu_*`, channel `swg-emu-precu`) over
   `packages/docker-engine` and the `ServerDriver` interface, which the Core3
   server implements unchanged; `swg-source-nge` and `swg-source-cuh` start as
   scaffolds.
2. **SwgMainDriver, read-only first** — `swg-source-nge` with the direct rows
   (status/logs/sql/find/read/backup/restart) against the live `swgnge` stack;
   burn down the investigate list with real answers.
3. **The bridge** — `AGENT_COMMANDS`/`AGENT_EVENTS` dsrc script + plugin half:
   `nge_do`, `nge_tell`, `nge_events`, journal + undo where a command has an
   inverse; port the skills that translate; NGE god-command vocabulary becomes
   its own skill. Needs one swgnge image rebuild.
4. **swg-source-cuh** — same driver, fork-extended profile pointed at the swgcu
   containers; port the bridge script into swgcu-dsrc; fork-only command types
   for the hybrid's custom systems; skills rewritten for CU-hybrid rules
   (sources: swg-ops).
5. **Each era's channel** (#31) — bridge tell-relay (phase 3 already carries
   tells), a stationapi bot (we mirror the source), or a Core3-contract REST
   shim on the CU fork so the `swg-emu-precu` channel code is reused with a
   different base URL.

## Packaging

Per the [plugin authoring docs](https://docs.openclaw.ai/cli/plugins/authoring):
each plugin keeps its own `openclaw.plugin.json` (generated by `plugins build`
from `defineToolPlugin` metadata, synced with `package.json`
`openclaw.extensions`), then `plugins validate` + `plugins pack` produce the
installable `.tgz` + SHA-256 — matching the existing `scripts/release.sh` flow.
Tags become a family: `swg-emu-precu-v*`, `swg-source-nge-v*`, `swg-source-cuh-v*`; CI
packs per tag. One `openclaw.json` hosts three `plugins.entries`; each agent's
tool allow-list picks its galaxy by prefix.

Example `swg-source-nge` config against the NGE stack:

```json5
"swg-source-nge": {
  enabled: true,
  config: {
    serverContainer: "swgnge",
    databaseContainer: "swgnge-db",
    dbConnect: "swg/swg@localhost/FREEPDB1",
    readyLine: "Cluster swg is ready for players",
    backupsDir: "/backups",            // add the volume to the stack
    bridgeSchema: "swg",               // AGENT_COMMANDS / AGENT_EVENTS
    dsrcDir: "/swg-main/dsrc",
    configDir: "/swg-main/exe/linux",
  }
}
```

## Open questions (phase 2 exits with answers)

- Authoritative online-players source: Oracle table, LoginServer/Metrics, or
  bridge heartbeat?
- On-demand world save: which `/server` or TaskManager command, and its
  completion signal?
- How much of `compile_java` output hot-reloads (`reloadQuests` et al.) vs
  needs `restartPlanet`/full restart?
- `SwgCsTool`/`CustomerServiceServer` protocol — worth reverse-engineering, or
  does the bridge cover every CSR story we actually run?
- stationapi bot API feasibility for first-class chat.
