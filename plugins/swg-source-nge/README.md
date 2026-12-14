# swg-source-nge

OpenClaw plugin for the **pure NGE** era: a SWG Source server (`swg-main`: C++ server,
Java game scripts, Oracle world database) run in Docker, played with the NGE client.
One plugin per era, like [`swg-emu-precu`](../swg-emu-precu).

## Tools (0.2.0)

### Read-only

| Tool | What it does | How |
|------|--------------|-----|
| `nge_status` | Containers, readiness, CentralServer state with planet and game-server counts, who is online, last world save | Docker inspect + log, console `runState` / `getPlanetServersCount` / `game enumerate`, chat log, Oracle `clock` |
| `nge_online` | Characters in the world now | Replays stationchat's log (`LOGINAVATAR` / `LOGOUTAVATAR`) against its `avatar` table. Oracle has no online flag |
| `nge_logs` | `source=server`: the cluster's container log. `source=chat`: stationchat's log without its startup and polling noise | Docker logs / `tail` |
| `nge_console` | One read-only CentralServer console command: `runState`, `dbconnected`, `getPlanetServersCount`, `hasPlanetServer <scene>`, `game enumerate`, `game any info` | `ServerConsole` in the cluster container. Everything else is refused |
| `nge_sql` | One read-only Oracle query | `sqlplus` in the database container. One SELECT/WITH line; the transaction is `READ ONLY` |
| `nge_find` | grep the Java scripts, datatables, templates and configs | `grep -rnI` under `dsrc/`, `exe/`, `serverdata/` of the checkout |
| `nge_read` | Part of one file with line numbers | `awk` in the cluster container |
| `nge_catalog` | Names for `nge_grant` / `nge_spawn`: static items (`master_item.tab`), creatures (`creatures.tab`), skills (`skills.tab`), buffs (`buff.tab`) | `grep -i -F` on the datatables |
| `nge_events` | The bridge's events: `result`, `login`, `logout`; filter by `types`, `since`, `tail` | `tail` of `eventsFile` |
| `nge_journal` | The game-master changes of this gateway session, with request ids, object ids and whether each is undoable | In memory |

### Game master (agent bridge)

These go through the agent bridge, `script.magaoidh.agent` in the magaoidh dsrc fork
(contract: swg-ops `docs/nge-agent-bridge-protocol.md`). The plugin sends
`game any runScript magaoidh.agent <method> <query>` to CentralServer's console (the line is
one exec argument, never shell text; the query is percent-encoded, with a request id). The
script answers one line, `OK <id> …` or `ERROR <id> …`; a reply for another id is refused.
Async verbs then write a `result` event with the same id to `agent-events.jsonl`, which the
plugin follows by byte offset (missing file and rotation tolerated) and waits on for up to
`resultWaitMs`.

| Tool | What it does | Guards |
|------|--------------|--------|
| `nge_grant` | `{player, kind, name, count}`, kind `static_item`, `template`, `credits` (count = amount), `skill`, `xp` (name = type, count = amount), `buff`, `frog` (blue frog terminal) | `protectedCharacters` refused without `confirmed_by_owner`; more than `bulkCount` objects or `creditsCap` credits needs `confirmed_by_owner`; at most 100 objects. Journalled; objects are undoable, credits/skills/xp/buffs are not |
| `nge_player` | `heal`, `revive`, `warp` (`scene`, `x`, `y` = height, default 0, `z`), `clearbuffs` | `protectedCharacters`. Journalled, not undoable |
| `nge_spawn` | 1–20 creatures around a character, `radius` (default 15 m), optional `level` | `protectedCharacters`; count cap 20. Journalled; `nge_undo` despawns |
| `nge_undo` | Destroy what a grant or spawn made: the newest not undone, or `id` | A result that came after the wait is looked up in the events file |
| `nge_tell` | A /tell from `agentChatName`, split at 512 characters | Journalled |
| `nge_qatool` | A `/qatool` subcommand run as a staff character | Only characters in `staffCharacters`; off when it is empty. The QA tool's own checks apply |

The journal lives in memory: it starts empty when the gateway restarts.

### Backup and restart

| Tool | What it does |
|------|--------------|
| `nge_backup` | Oracle Data Pump inside the database container: `expdp <dbConnect> schemas=SWG directory=SWG_BACKUPS dumpfile=swgnge-<time>-<label>.dmp logfile=….log flashback_time=systimestamp`. Refused while the directory object is missing. Old dumps are not pruned |
| `nge_restart` | `stop` / `start` / `restart` of the cluster container. Stopping or restarting a running cluster is refused unless nobody is online (`nge_online`) and `nge_backup` completed under 15 minutes ago in this gateway session. Stop and restart give Docker a 300 s grace (the entrypoint saves on SIGTERM); start and restart wait up to 10 minutes for the ready line |

The Data Pump directory is the operator's to create, on a volume mounted in the database
container, once:

```sql
-- as SYSDBA in the PDB
create directory SWG_BACKUPS as '/opt/oracle/backups';
grant read, write on directory SWG_BACKUPS to swg;
```

The NGE console has no save command; the cluster saves to Oracle on its own schedule, so a
dump holds the world as of the last save (`nge_status` shows when).

## Channel `swg-source-nge`

Staff talk to the agent with an in-game `/tell <agentChatName> …`. The server's ChatServer
(guarded by `[ChatServer] agentChatName`) appends each such tell to
`exe/linux/logs/agent-inbox.jsonl` as `{"ts","type":"tell","from","to","text"}` and tells the
sender it was delivered. The channel follows that file through the Docker socket (every
`pollIntervalMs`, by byte offset; on start it also reads the last 64 KB, and the ingress
queue drops tells it has already handled), admits tells from `allowFrom` into OpenClaw's
durable ingress queue (one session per character), and sends the agent's replies back with
the bridge's `tell` verb, from `agentChatName`, split at 512 characters. Text only.

```json5
{
  channels: {
    "swg-source-nge": {
      allowFrom: ["kira"],      // character first names, or "*"; empty drops every tell
      agentId: "swgnge",        // optional: only this agent gets and sends tells
      pollIntervalMs: 2000,
    },
  },
}
```

The ChatServer does not check admin levels, so `allowFrom` is the only gate. The channel
uses the plugin's own config (`serverContainer`, `inboxFile`, `agentChatName`); it needs no
token.

## Config

`plugins.entries.swg-source-nge.config`, for the Tower stack (`pjmagee/unraid` `stacks/swgnge`):

```json
{
  "serverContainer": "swgnge",
  "databaseContainer": "swgnge-db",
  "dbConnect": "swg/swg@localhost/FREEPDB1",
  "staffCharacters": ["<staff first name>"],
  "protectedCharacters": ["<owner's character>"]
}
```

| Key | Default | What |
|-----|---------|------|
| `serverContainer`, `databaseContainer`, `dbConnect` | none | Container names and the sqlplus/expdp connect string. Tools that need them refuse until set |
| `socketPath` | `/var/run/docker.sock` | Docker Engine socket |
| `requestTimeoutMs` | `120000` | One Docker call |
| `swgMainDir` | `/swg-main` | The swg-main checkout in the cluster container |
| `consoleAddress`, `consolePort` | `127.0.0.1`, `61000` | CentralServer console |
| `readyLine` | `Cluster swg is ready for players` | Readiness line |
| `chatLog`, `chatDb` | `chat/var/log/swgchat.log`, `chat/var/stationapi/stationchat.db` | stationchat's log and database |
| `readRoots`, `findDefaultPath` | `dsrc`, `exe`, `serverdata`; `dsrc/sku.0/sys.server/compiled/game` | Where `nge_find` / `nge_read` look |
| `eventsFile` | `exe/linux/logs/agent-events.jsonl` | The bridge's event log |
| `inboxFile` | `exe/linux/logs/agent-inbox.jsonl` | Tells to the agent (the channel) |
| `agentChatName` | `Holocron` | The agent's in-game name, sender of its tells |
| `protectedCharacters` | none | Refused by grant/player/spawn without `confirmed_by_owner` |
| `staffCharacters` | none | Who `nge_qatool` may run as (empty: off) |
| `bulkCount` | `10` | Object grants above this need `confirmed_by_owner` |
| `creditsCap` | `1000000` | Credit grants above this need `confirmed_by_owner` |
| `resultWaitMs`, `pollIntervalMs` | `15000`, `500` | Waiting for a result event |
| `expdpPath` | `/opt/oracle/product/26ai/dbhomeFree/bin/expdp` | Data Pump in the database container |
| `dataPumpDirectory` | `SWG_BACKUPS` | Oracle directory object for dumps |
| `backupSchema` | `SWG` | Schema exported |

The schema in [`openclaw.plugin.json`](openclaw.plugin.json) describes each key. The gateway
needs the Docker socket, as `swg-emu-precu` does.

## Server side

The game-master tools and the channel need the magaoidh forks deployed: `swgsource-dsrc`
(`script.magaoidh.agent`, `script.magaoidh.agent_player`, the `chatSendInstantMessage(from, …)`
overload, the reserved name) and `swgsource-src` (the guarded ChatServer inbox hook). Until
then they answer `no bridge reply … Is the magaoidh dsrc bridge deployed?`, and the read-only
tools work as before.

## Next

| Part | Issue |
|------|-------|
| More grant kinds (armor sets, weapons, resources, mounts, ships, schematics, level to 90) | #34 |
| The NGE agent (`workspace-swgnge`) | #32 |

The design notes behind the bridge and the holocron `/tell` are in swg-ops
`docs/2026-12-14-nge-agent-integration.md`.
