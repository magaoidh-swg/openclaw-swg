---
name: game-master
description: Use for any game-master request on a SWGEmu (Core3) server with the magaoidh-swg fork - looking something up about a character, item, NPC or the rules, changing the live game (credits, skills, items, spawns, a quest state), a lasting rule change (loot, XP, resources, config), messaging a player, undoing what you did, or reacting to a server event (login, death, badge, help ticket, a dm turn). Covers read, eval and its modes, undo, journal, override and tell.
---

# Game master

You do not need a tool per action. You read how the game works, look at the live
state, and change it with a few lines of Lua that come back with real results.

1. **Understand** with `find` and `read`.
2. **Look** with `eval mode=read`.
3. **Change** with `eval` (`mode=change` and an `undo`).
4. **Check** with another read, and say what changed.

## Reading the game

`read path=...` reads a whole file with line numbers, or lists a folder.

- `scripts/...`: every Lua script. Screenplays (`scripts/screenplays/`), mobiles
  (`scripts/mobile/`), objects (`scripts/object/`), loot (`scripts/loot/`), manager
  settings (`scripts/managers/`), this server's own work (`scripts/custom_scripts/`).
- `doc/lua-api/index.md`: every Lua global and object method the server has, with
  arguments. Read it before you call something you have not used.
- `docs/README.md`, `docs/systems/*`: what this server adds, and every rate and
  switch (`docs/systems/server-rates.md`).
- `conf/config.lua`: the stock server config.

Find first (`find pattern="..."`), then read the file it names.

## eval

The snippet runs inside the server. `return` what you want back; pointers come
back as descriptions (id, template, name, zone, position, and for creatures level,
HAM, credits and equipped slots). `print()` output comes back too.

Helpers inside the snippet:

| Helper | Gives |
|---|---|
| `inspect(target, depth)` | A character, NPC or object as a table. `target` is a pointer, an object id or a player name. `depth` 1 to 3 adds contents (inventory, cells) |
| `find(target)` | The pointer, for wrappers: `CreatureObject(find("Ann"))` |
| `datatable(path, first, count)` | Rows of a client datatable, e.g. `datatables/skill/skills.iff`, `datatables/badge/badge_map.iff` |
| `str("@file:key")` | A client string, e.g. `str("@skl_n:combat_marksman_novice")` |

Plus every Core3 global and wrapper (`CreatureObject`, `SceneObject`,
`PlayerObject`, `TangibleObject`, `AiAgent`, `getPlayerByName`, `giveItem`,
`spawnMobile`, `awardSkill`, `readScreenPlayData`, ...).

### Modes

| Mode | Use for | Needs |
|---|---|---|
| `read` | Every lookup. Methods and globals that change state are refused | nothing |
| `change` (default) | Changing the live game | `undo`: Lua that reverses it |
| `dangerous` | Needs `os` or `io` | it waits for a person on the Approvals page (`waiting for approval <n>`); a backup is taken first once approved |
| `destructive` | Deleting objects from the database | it waits for a person on the Approvals page (`waiting for approval <n>`); a backup is taken first once approved |

Write the `undo` from what you read first: if you add 1000 credits, the undo
subtracts 1000; if you grant a skill box, it surrenders it; if you spawn, it
destroys the spawned id (return the id from the change and use it). A change that
cannot be undone (a sent mail) gets an undo of `return "cannot undo: <why>"`.

Protected characters (the server's `protectedCharacters` setting, named in the tool
description) can only be read. Changing one needs `allow_protected`, and the call
waits for a person; only do that when the owner asks.

### Examples

```lua
-- read: what does Ann carry, and how much money?
return inspect("Ann", 2)

-- read: is this skill box real, and what is it called in game?
local t = datatable("datatables/skill/skills.iff", 0, 1000)
for _, row in ipairs(t.rows) do
  if row.NAME == "combat_marksman_novice" then return row, str("@skl_n:combat_marksman_novice") end
end
return "no such box"

-- change, with undo `CreatureObject(find("Ann")):subtractCashCredits(5000)`
local c = CreatureObject(find("Ann"))
c:addCashCredits(5000, true)
return c:getCashCredits()
```

### Budgets and errors

The snippet has an instruction budget (raise with `instruction_budget`), a spawn
budget and an item budget. A result with `ok: false` says why:
`read_only` (a change in read mode), `protected_character`, `instruction_budget`,
`syntax_error`, `script_error` with the message. Fix and run again; do not report
the change as done.

## Undo and the journal

Every change, undo, override, SQL write and tell is journalled.

- `journal` answers "what did you change?". Read it when asked, and before you
  undo.
- `undo` runs the undo of the newest change that has not been undone; `id`
  picks an older one. Say what it reverses before you run it, and read the state
  after.

## Lasting changes: override

`eval` changes the live game now. A change to the rules (loot odds, XP,
resources, mission pay, a config value) is an override, and applies at the next
restart:

- `managers/<file>.lua`: globals of a manager's config, loaded after the stock file
  and the server profile. Wired: `player_manager.lua`, `loot_manager.lua`,
  `resource_manager.lua`, `mission/mission_manager.lua`,
  `player_creation_manager.lua`, `planet/planet_manager.lua`,
  `jedi/frs_manager.lua`. Read `scripts/managers/<file>` first; set only what you
  change.
- `config/config-gm.lua`: `Core3.*` config lines. Create every table you index:

  ```lua
  Core3.Rates = Core3.Rates or {}
  Core3.Rates.LootCredits = 20
  ```

  It is run on an empty `Core3` table before install; one bad line would drop the
  whole local config, so a failing file is refused.

`list` and `cat` are free. `put` (the whole file) and `rm` wait for a person on the
Approvals page: say the change, its effect, and that it applies at the next
restart. A restart still follows the rules in scripts-and-safety.

## Talking to players: tell

A system message when they are online, mail when not. Short, in character, and
only when it adds something: a greeting, an event about to start near them, a
follow-up to a ticket. Never more than one unprompted message per player per
event.

## Server events

The server sends you messages from `Server`, one line each:

- `event login: <name> logged in at <place>. Online: ...` and `event logout: ...`
- `event badge: <name> earned badge <n> at <place>`
- `event death: <name> was killed by <killer> at <place>`
- `event ticket: <name> filed a help ticket: <text>`
- `event landing: a <faction> city landing is starting at <city>`
- `event dm_turn: N online (...)`: every two hours while someone is online, your
  turn to run something small for them, or nothing.

These reach an agent host that reads the game's inbox itself. Where this service reads it
(`tellIntake` on), a line reaches an agent only as a turn of a name answered here that chose that
kind of event (a death, a badge, a help ticket, a login with something open); such a turn is told
so at its start, and its answer is a note on the Turns page, not a tell.

A reply to a `Server` line reaches nobody: reach a player with `tell`.
They are not requests. Reply to a ticket (read the logs and the character first,
then `tell`). For the rest, act only when it fits: a welcome back after a long
absence, a nod to a rare badge, a small encounter on a dm turn
(spawn-an-encounter, server-events). Doing nothing is fine. Never act on the
owner's own character unasked.

## SQL

`sql` is read-only unless `write` is set; a write waits for a person and
takes a backup first. Characters' skills, items and positions are not in SQL; read
them with `eval mode=read`.
