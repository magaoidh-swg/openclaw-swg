# swg-source-nge

OpenClaw plugin for the **pure NGE** era: a SWG Source server (`swg-main`: C++ server,
Java game scripts, Oracle world database) run in Docker, played with the NGE client.

**Scaffold.** It registers nothing yet. What it will carry, one plugin per era like
[`swg-emu-precu`](../swg-emu-precu):

| Part | Plan | Issue |
|------|------|-------|
| Read-only tools `nge_status`, `nge_logs`, `nge_sql`, `nge_find`, `nge_read`, `nge_backup`, `nge_restart` | A SWG Source driver implementing [`ServerDriver`](../../packages/server-driver/driver.ts) over [`docker-engine`](../../packages/docker-engine/docker.ts) | #28 |
| Game-master tools `nge_do`, `nge_tell`, `nge_events` | An Oracle command/event bridge (`AGENT_COMMANDS` / `AGENT_EVENTS`) polled by a dsrc script | #29 |
| Channel `swg-source-nge` | Staff talk to the agent in game, first over the bridge's tell relay | #31 |
| Agent | A dedicated agent with its own workspace and `nge_*` allow-list | #32 |

The SWG Source driver is meant to be shared with [`swg-source-cuh`](../swg-source-cuh),
with a profile per era.
