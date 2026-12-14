# swg-source-nge

OpenClaw plugin for the **pure NGE** era: a SWG Source server (`swg-main`: C++ server,
Java game scripts, Oracle world database) run in Docker, played with the NGE client.
One plugin per era, like [`swg-emu-precu`](../swg-emu-precu).

## Tools (0.1.0, read-only)

| Tool | What it does | How |
|------|--------------|-----|
| `nge_status` | Containers, readiness, CentralServer state with planet and game-server counts, who is online, last world save | Docker inspect + log, console `runState` / `getPlanetServersCount` / `game enumerate`, chat log, Oracle `clock` |
| `nge_online` | Characters in the world now | Replays stationchat's log (`LOGINAVATAR` / `LOGOUTAVATAR`) against its `avatar` table. Oracle has no online flag |
| `nge_logs` | `source=server`: the cluster's container log. `source=chat`: stationchat's log without its startup and polling noise | Docker logs / `tail` |
| `nge_console` | One read-only CentralServer console command: `runState`, `dbconnected`, `getPlanetServersCount`, `hasPlanetServer <scene>`, `game enumerate`, `game any info` | `ServerConsole` in the cluster container. Everything else is refused |
| `nge_sql` | One read-only Oracle query | `sqlplus` in the database container. One SELECT/WITH line; the transaction is `READ ONLY` |
| `nge_find` | grep the Java scripts, datatables, templates and configs | `grep -rnI` under `dsrc/`, `exe/`, `serverdata/` of the checkout |
| `nge_read` | Part of one file with line numbers | `awk` in the cluster container |

Nothing here changes the galaxy. `save`, `backup` and `restart` on the driver refuse for now:
the NGE console has no save (the cluster saves on its own; `nge_status` shows when), and a
guarded restart needs an Oracle Data Pump backup first (the second part of #28).

Who-is-online and readiness come from logs, so they reset with the container: a fresh
stationchat log means nobody is online yet.

## Config

`plugins.entries.swg-source-nge.config`, for the Tower stack (`pjmagee/unraid` `stacks/swgnge`):

```json
{
  "serverContainer": "swgnge",
  "databaseContainer": "swgnge-db",
  "dbConnect": "swg/swg@localhost/FREEPDB1"
}
```

Container names and `dbConnect` have no default; the tools that need them refuse until they
are set. Everything else defaults to upstream swg-main's Docker layout: `swgMainDir`
`/swg-main`, console `127.0.0.1:61000`, `readyLine` "Cluster swg is ready for players",
`chatLog` / `chatDb` under `chat/var/`, `readRoots` `dsrc`, `exe`, `serverdata`. The schema
in [`openclaw.plugin.json`](openclaw.plugin.json) describes each key.

The gateway needs the Docker socket, as `swg-emu-precu` does.

## Next

| Part | Issue |
|------|-------|
| `nge_backup` (Data Pump to a backups volume), guarded `nge_restart` | #28 |
| Agent bridge: `game any runScript` into a dsrc script for typed verbs (`nge_do`, `nge_tell`, `nge_events`) | #29 |
| QA tool and blue frog powers (`nge_catalog`, `nge_grant`, `nge_player`, `nge_spawn`, `nge_qatool`) | #34 |
| Channel `swg-source-nge`: staff talk to the agent in game | #31 |
| The NGE agent (`workspace-swgnge`) | #32 |

The design notes behind the bridge and the holocron `/tell` are in swg-ops
`docs/2026-12-14-nge-agent-integration.md`.
