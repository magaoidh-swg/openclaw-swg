# swg-source-nge

OpenClaw plugin for the **pure NGE** era: a SWG Source server (`swg-main`: C++ server,
Java game scripts, Oracle world database) run in Docker, played with the NGE client.
One plugin per era, like [`swg-emu-precu`](../swg-emu-precu). What staff can ask it in game: [EXAMPLES.md](EXAMPLES.md).

## Since 0.4.0: the channel only

This plugin is the in-game `/tell` channel. It registers **no tools**. The `nge_*` tools come from
the [swg-mcp server](../../docs/mcp-server.md), which any MCP client can use; in OpenClaw add it
under `mcp.servers` and allow `<server name>__*` for the agent. Every tool is documented in
[docs/tools/swg-source.md](../../docs/tools/swg-source.md).

Upgrading from 0.3.x: install 0.4.0, add the MCP server, replace the agent's `nge_*` allow-list
entries with `<server name>__*`, and load the renamed GM bridge scripts (`gm.gm_bridge`) on the
game server. The plugin config is unchanged: the channel still needs the container names and
`agentChatName`.

The rest of this page describes the tools as they were in the plugin and how the bridge works;
the tool reference above is the current one.

## Tools (as of 0.3.x, now served by swg-mcp)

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
| `nge_catalog` | Names for `nge_grant` / `nge_spawn`: static items (`master_item.tab`), creatures (`creatures.tab`), skills (`skills.tab`), buffs (`buff.tab`) | `grep -i -F` on the datatables; with no hit it retries without spaces (`womp rat` → `womprat`) |
| `nge_events` | The bridge's events: `result`, `login`, `logout`; filter by `types`, `since`, `tail` | `tail` of `eventsFile` |
| `nge_journal` | The game-master changes of this gateway session, with request ids, object ids and whether each is undoable | In memory |

### Game master (agent bridge)

These go through the agent bridge, `script.gm.gm_bridge` in the magaoidh dsrc fork
(contract: swg-ops `docs/nge-agent-bridge-protocol.md`). The plugin sends
`game any runScript gm.gm_bridge <method> <query>` to CentralServer's console (the line is
one exec argument, never shell text; the query is percent-encoded, with a request id). The
script answers one line, `OK <id> …` or `ERROR <id> …`; a reply for another id is refused.
Async verbs then write a `result` event with the same id to `gm-bridge-events.jsonl`, which the
plugin follows by byte offset (missing file and rotation tolerated) and waits on for up to
`resultWaitMs`.

| Tool | What it does | Guards |
|------|--------------|--------|
| `nge_grant` | `{player, kind, name, count}`, kind `static_item`, `template`, `credits` (count = amount), `skill`, `xp` (name = type, count = amount), `buff`, `frog` (blue frog terminal) | `protectedCharacters` refused without `confirmed_by_owner`; more than `bulkCount` objects or `creditsCap` credits needs `confirmed_by_owner`; at most 100 objects. Journalled; objects are undoable, credits/skills/xp/buffs are not |
| `nge_player` | `heal`, `revive`, `warp` (`scene`, `x`, `y` = height, default 0, `z`), `clearbuffs`, `revoke_skills` (`prefixes`: comma list, each 6–60 of `a-z0-9_`; every skill starting with one goes) | `protectedCharacters`. Journalled, not undoable |
| `nge_spawn` | 1–20 creatures around a character, `radius` (default 15 m), optional `level` | `protectedCharacters`; count cap 20. Journalled; `nge_undo` despawns |
| `nge_undo` | Destroy what a grant or spawn made, or run an `nge_eval`'s undo body: the newest not undone, or `id` | A result that came after the wait is looked up in the events file |
| `nge_tell` | A /tell from `agentChatName`, split at 512 characters | Journalled |
| `nge_qatool` | A `/qatool` subcommand run as a staff character | Only characters in `staffCharacters`; off when it is empty. The QA tool's own checks apply |

The journal lives in memory: it starts empty when the gateway restarts.

### `nge_eval`: Java on the live server

The escape hatch, the NGE counterpart of `precu_eval`. When no typed tool fits a player's
problem, the agent writes the **body** of a Java method. The plugin wraps it in a fresh class:

```java
package script.gm.eval;

import script.*;
import script.library.*;
import java.util.*;

// nge_eval <id> mode=<mode> player=<name> | console context
public class e_<id> extends script.base_script
{
    public e_<id>()
    {
    }

    public static String run(obj_id self, dictionary args) throws Exception
    {
<code>
    }
}
```

The plugin writes it into the cluster container as
`dsrc/sku.0/sys.server/compiled/game/script/gm/eval/e_<id>.java`. The source goes over
`docker exec` stdin, never in a shell string. javac compiles it into the data dir:

```
$JAVA_HOME/bin/javac -encoding utf8 -g -nowarn -Xlint:-options -Xmaxerrs 20 -implicit:none \
  -classpath <data>/compiled/game -sourcepath <dsrc>/compiled/game -d <data>/compiled/game e_<id>.java
```

Then the bridge's `eval` method runs it. A compiler error comes back verbatim with body line
numbers, and nothing runs. An exception comes back as its type, message and first stack frames.
The returned String is the result.

- **`player` set:** the code runs on that character's game server with `self` = the player, and
  the outcome arrives as a `result` event.
- **No `player`:** the code runs in console context on a random game server, with `self` =
  `null`, and the console reply carries the result. Here `messageTo`, `LOG` and every other
  helper that calls `getSelf()` throw.

Every eval gets a new class name, `e_<request id>`, because the script loader caches classes by
name. The bridge drops each class after running it. The last `evalKeep` sources and classes
stay in the container; older ones are deleted. Do not declare inner or anonymous classes.

| Mode | Use for | Needs |
|------|---------|-------|
| `read` | Lookups. The agent promises it only reads. Calls that change the game (`set*`, `add*`, `remove*`, `grant*`, `revoke*`, `create*`, `destroy*`, `modify*`, `messageTo`, …) are refused by a static check that ignores strings and comments | nothing; reading a protected character is allowed |
| `change` (default) | Changing the live game | `undo`: another body that reverses it. `nge_undo` runs it the same way, with the same player and args |
| `dangerous` | Process, file, network, threads, reflection, the script loader | `confirmed_by_owner`. A Data Pump backup is taken first, and the eval is refused if the backup fails |
| `destructive` | `destroyObject` / `delete*` | `confirmed_by_owner`, and a backup first |

Other guards:

- **Protected characters:** a protected character as `player`, or named in the code, needs
  `allow_protected` and `confirmed_by_owner` for anything but `read`.
- **Size:** `code` and `undo` are at most 20 KB each.
- **`args`:** string values, read with `args.getString("key")`. The bridge's own keys (`id`,
  `class`, `player`, `verb`) cannot be set.
- **Journal:** every eval is journalled with its mode, summary, code and undo.

Examples:

```jsonc
// 1. Read a player's skills (runs on the player's server)
{ "mode": "read", "player": "kira", "code": "StringBuilder sb = new StringBuilder();\nString[] skills = getSkillListingForPlayer(self);\nif (skills != null) for (String s : skills) sb.append(s).append('\n');\nreturn sb.length() == 0 ? \"no skills\" : sb.toString();" }

// 2. Set something, with an undo (nge_undo id=<id> runs the undo body)
{ "player": "kira", "summary": "flag kira for the holocron event",
  "code": "setObjVar(self, \"magaoidh.event.holocron\", args.getString(\"stage\"));\nreturn \"stage \" + getStringObjVar(self, \"magaoidh.event.holocron\");",
  "undo": "removeObjVar(self, \"magaoidh.event.holocron\");\nreturn \"removed\";",
  "args": { "stage": "2" } }

// 3. Console context, no player: self is null; find objects yourself
{ "mode": "read", "code": "obj_id p = getPlayerIdFromFirstName(\"tobin\");\nif (!isIdValid(p)) return \"no such player\";\nreturn \"oid=\" + p + \" online=\" + isPlayerConnected(p);" }
```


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

### Working notices

The agent's reply only goes out when its run ends, which can take a minute or more (many
lookups, an eval). So that the player is not left in silence, the channel sends short notices
while it works:

| Setting (`channels.swg-source-nge`) | Default | What |
|---|---|---|
| `access` | `all` | Who may talk to the agent, on top of `allowFrom`: `all`, `admins` (the account is in the server's admin table) or `godmode` (god mode is on now). The channel asks the game through the GM bridge and remembers the answer for a minute; what it cannot confirm is refused |
| `accessDeniedText` | `I only answer staff on this server.` | Sent to a refused sender, at most once every five minutes |
| `ackAfterMs` | `6000` | After this long with nothing sent to the player yet, send `ackText` once. `0` = off |
| `ackText` | `On it, give me a moment...` | |
| `stillWorkingMs` | `45000` | Then, whenever this long passes with no tell to the player, send `stillWorkingText` (at most 5 per request). `0` = off |
| `stillWorkingText` | `Still working on it...` | |

Any tell to that character counts, including the agent's own `nge_tell` progress lines, so an
agent that keeps the player informed never triggers the automatic ones.

## Config

`plugins.entries.swg-source-nge.config`, for example:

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
| `eventsFile` | `exe/linux/logs/gm-bridge-events.jsonl` | The bridge's event log |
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
| `evalKeep` | `50` | `nge_eval` sources and classes kept in the container |

The schema in [`openclaw.plugin.json`](openclaw.plugin.json) describes each key. The gateway
needs the Docker socket, as `swg-emu-precu` does.

## Server side

The game-master tools and the channel need the magaoidh forks deployed: `swgsource-dsrc`
(`script.gm.gm_bridge`, `script.gm.gm_bridge_player`, the `chatSendInstantMessage(from, …)`
overload, the reserved name; `nge_eval` needs the bridge's `eval` method, swgsource-dsrc#4) and `swgsource-src` (the guarded ChatServer inbox hook). Until
then they answer `no bridge reply … Is the GM bridge (dsrc script gm/gm_bridge.java) deployed on this server?`, and the read-only
tools work as before.

## Next

| Part | Issue |
|------|-------|
| More grant kinds (armor sets, weapons, resources, mounts, ships, schematics, level to 90) | #34 |
| The NGE agent (`workspace-swgnge`) | #32 |

The design notes behind the bridge and the holocron `/tell` are in swg-ops
`docs/2026-12-14-nge-agent-integration.md`.
