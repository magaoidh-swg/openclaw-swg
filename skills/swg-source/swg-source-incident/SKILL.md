---
name: swg-source-incident
description: What to do on a SWG Source (NGE) server when a game server stops, the GM bridge stops answering, a tool reports no result, or a character is stuck after a crash. Use when a tool fails in a way that suggests the server itself is in trouble, or a player reports being stuck, frozen or disconnected.
---

# When something breaks

## Stop first

If a tool result says the bridge does not answer, a game server stopped, or the cluster is not
ready: **make no more changes**. Do not retry the call that preceded it.

## Find out what happened

1. `nge_status`: are the containers up, is the cluster ready, when did it last save.
2. `nge_logs since=15m grep="FATAL|SIGSEGV|not ready|ready for players"`: a stopped game server
   leaves a `FATAL` line with the reason, then the cluster restarts that planet by itself.
3. `nge_console command="game enumerate"`: which scenes have a game server now.
4. `nge_journal`: your own last changes, with ids and times, to match against the log.

## Tell people

- **The owner**: what you ran (tool and arguments), the `FATAL` line, which planet, and whether
  it came back. Say it plainly even when it was your call that caused it.
- **Players on that planet**: they must log out and in again. A character that was on a stopped
  game server is left in a state where heals and quest calls do not land until they relog.

## Afterwards

- Changes made shortly before a crash may be lost: the world is saved on an interval. Check the
  state again before redoing anything.
- A bridge verb that answers "eval is off" is not a fault: the server has eval disabled.
- "no such player" for someone who exists usually means a misspelt first name; "player offline"
  means exactly that.

## What not to do

- Do not restart the server to fix one character or one planet. The cluster restarts a stopped
  planet itself; `nge_restart` stops the whole galaxy and has its own rules (skill
  `swg-source-operations`).
- Do not use `nge_eval` to investigate a crash.
