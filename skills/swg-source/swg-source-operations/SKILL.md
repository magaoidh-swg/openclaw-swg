---
name: swg-source-operations
description: Running a SWG Source (NGE) server through the swg-gamemaster tools - reading status, taking Oracle backups, and the rules for stopping, starting and restarting the galaxy. Use when asked about server health, backups, saves, or a restart.
---

# Operations

## Health

`nge_status` in one call: both containers, readiness, the planet and game server counts, who is
online and the last save. `nge_console` answers narrower questions (`runState`, `dbconnected`,
`hasPlanetServer <scene>`, `game enumerate`). Scenes may start on demand: a scene with no game
server is normal until a player travels there.

## Backups

`nge_backup [label=<tag>]` runs an Oracle Data Pump export of the world schema. It takes a few
minutes, does not stop the server, and its result names the dump file. The whole world lives in
Oracle, so this is the backup that matters. Tools that need a backup take one themselves.

## Restart

`nge_restart action=stop|start|restart` stops the **whole galaxy**. `stop` and `restart` happen
only when:

1. a person approved the call. Yours is parked: it answers `waiting for approval <n>`, and a
   person approves or refuses it on the Approvals page of the web application
   (`nge_approval action=read id=<n>` shows how it stands; it runs by itself when approved),
2. nobody is online (`nge_online` is empty), and
3. a backup newer than the limit exists and completed.

Points 2 and 3 are conditions, not permission, and they are checked when the approved call runs:
take the backup and see that nobody is online before you ask, and say so, or the approved call
is refused. Being asked to test or demonstrate the tool is not a reason to ask; describe what it
would do.

The stop is graceful: players are warned, the world is saved, then the servers stop. Wait for
the ready line it reports before telling anyone to log in. Never restart to fix one character or
one planet (skill `swg-source-incident`).

## What needs a restart and what does not

- Changing a server rule in `exe/linux/localOptions.cfg`: restart.
- A stopped planet: nothing, the cluster brings it back.
- A script change: handled by whoever deploys the server, not through these tools.
