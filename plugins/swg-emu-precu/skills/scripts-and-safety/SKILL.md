---
name: scripts-and-safety
description: Use before writing, installing or calling your own Lua on a SWGEmu (Core3) server, and before anything destructive, wide or that touches players - backups, restarts, and acting on characters. Covers precu_script, precu_lua, precu_logs, precu_sql, precu_backup and precu_restart.
---

# Your own Lua, and staying safe

For a one-off lookup or change, use `precu_eval` (see game-master): it returns
real results and is journalled with an undo. Write a module only for something
you will call again, or that registers events or observers. You write it in your
workspace, install it with `precu_script`, call it with `precu_lua`, and read what it
printed with `precu_lua`'s output or `precu_logs`.

## Rules first

- **Never act on a player or character nobody asked you to act on.** Not to
  test, not to check something works. Ask the operator for a character to test
  on, or use a test character they name.
- **Check who is online** with `precu_online` before anything players would notice
  (spawns near them, teleports, weather, restarts), and say who is on.
- **Back up before anything destructive or wide:** deleting objects, changing
  many characters, SQL `UPDATE`/`DELETE`, a restart. `precu_backup label="before-<what>"`.
- **Look before you change.** Read the value (`hasSkill`, `getCashCredits`,
  position, a `SELECT`) first, and print it, so the change can be undone.

## The module

One global table, methods with `:`, arguments as strings, results printed.

```lua
-- scripts/MyGm.lua in your workspace
MyGm = {}

local function say(text) print("[MyGm] " .. text) end

-- runLuaFunction MyGm:skill:Han:combat_brawler_novice
function MyGm:skill(name, box)
	local pPlayer = getPlayerByName(name)
	if pPlayer == nil then return say("ERROR no character " .. tostring(name)) end
	local creature = CreatureObject(pPlayer)
	say(name .. " " .. box .. " before=" .. tostring(creature:hasSkill(box)))
	awardSkill(pPlayer, box)
	say(name .. " " .. box .. " after=" .. tostring(creature:hasSkill(box)))
end
```

- **A global table.** `runLuaFunction` looks the module up by name, and calls
  `Module:function`, so define methods with `:` (the first parameter is the
  table).
- **String arguments.** The console splits on `:` and every argument arrives as
  a string. Convert with `tonumber`, and an argument cannot contain `:`.
- **Print the result.** The console drops the return value. Print one line per
  result, prefixed `[<Module>]`, and `ERROR` on failure.
- **Check every pointer.** `getPlayerByName`, `giveItem`, `spawnMobile` and
  `getSlottedObject` return nil on failure. Wrapping nil (`CreatureObject(nil)`)
  and calling a method crashes the server process.
- **Nothing at file load.** Install runs the file on every Lua thread on
  `reloadscreenplays`. Do not spawn, register observers or start events at the
  top level; do it inside a function you call.
- **State.** A Lua table does not survive between calls (the next call may run in
  another Lua state). Use Core3's shared memory (`writeStringSharedMemory`,
  `readStringSharedMemory`, `writeSharedMemory`, `readSharedMemory`) or
  `writeScreenPlayData` on an object.
- **No endless loops.** Core3 has no instruction limit; `while true do end`
  hangs a server thread. On servers with the `DungeonMaster` module,
  `DungeonMaster:call` runs a function with an instruction budget (see
  spawn-an-encounter).

Core3 globals used across these skills, all registered in Core3's
`DirectorManager.cpp`: `getPlayerByName`, `awardSkill`, `giveItem`,
`spawnMobile`, `spawnSceneObject`, `getSceneObject`, `getCreatureObject`,
`creatureTemplateExists`, `isZoneEnabled`, `getWorldFloor`, `getCityRegionAt`,
`sendMail`, `broadcastToGalaxy`, `logLua`. Object methods come through the
wrappers `SceneObject(p)`, `CreatureObject(p)`, `TangibleObject(p)`,
`PlayerObject(p)` and `AiAgent(p)` (`managers/object/object_manager.lua`).

If your server has its own GM library (an operator module, perhaps set as
`defaultLuaModule`), prefer its functions where they exist. Nothing here needs
one.

## Install, call, read

1. Write `scripts/MyGm.lua` in your workspace.
2. `precu_script action=put name=MyGm.lua`. A pre-install check runs first,
   then a syntax check inside the server (a syntax error installs nothing),
   then `init.lua` is regenerated and the console runs `reloadscreenplays`. No
   restart.
   - A call that destroys database rows (`:destroyObjectFromDatabase`,
     `:destroyBuilding`, and with a Lua API reference the methods it marks so
     and marked globals named `destroy…`/`delete…`) is refused, with its line,
     unless the module has the line
     `-- precu: allow-destructive`. Add it only when the module is meant to
     delete or create persistent objects, and back up first.
   - Warnings (`MyGm.lua:12: warning: ...`) name calls to functions that are
     not server globals, argument counts no signature accepts, and calls such
     as `giveItem` that delete rows only to clean up a failure. The module
     is still installed. A function another screenplay defines is a known
     false positive; anything else, fix before you call it.
3. `precu_lua name="MyGm:skill" args=["Han","combat_brawler_novice"]`.
   With `defaultLuaModule` set to `MyGm`, `name="skill"` is enough.
4. Read the output. `precu_lua` returns the `[MyGm]` lines when `MyGm` is the
   `defaultLuaModule`. Otherwise it returns only lines with `Lua`, `lua`,
   `ERROR`, `error` or `runLuaFunction`, so read your own lines with
   `precu_logs since=2m grep="\[MyGm\]"`.
5. `Failed to runLuaFunction` or `Exception in runLuaFunction` in the output
   means the call failed: a Lua error, a module that is not loaded, or a
   function that is not defined. `precu_logs since=5m grep="MyGm|lua"` shows the
   error from the reload or the call.

Other `precu_script` actions: `list` (installed modules), `cat <name.lua>`,
`sync` (make the server match `scripts/`, after a rebuild or restore) and
`rm <name.lua>` (also delete it from `scripts/`, or `sync` reinstalls it).

## Looking things up

- `precu_find` searches the server's scripts (templates, mobiles, skills,
  planets); see find-a-template.
- `precu_read` reads any script, the Lua API reference (`doc/lua-api/index.md`)
  and this server's docs (`docs/`).
- `precu_sql` queries the Core3 MariaDB database. It is read-only unless you pass
  `write` and `confirmed_by_owner`. Accounts and the
  character list live there; skills, items and positions do not (they are in
  the object database, read them from Lua). Useful reads:

  ```sql
  SELECT character_oid, account_id, firstname, surname FROM characters WHERE firstname = 'Han';
  SELECT account_id, username, admin_level FROM accounts WHERE account_id = 7;
  ```

  A write needs the owner's yes; it takes a backup first and is journalled.
  Writes take effect at once; `admin_level` changes apply at next login.
- `precu_console help` lists the console commands.

## Diagnosing a player's problem

- Read `precu_logs` for the minutes around the problem before you name a cause.
  Quote the lines you rely on.
- A character's object being loaded proves nothing: the server keeps every
  character it has loaded in memory, online or not. Being in a zone, having a
  client, or being link dead are the facts that matter.
- Install a probe with `precu_script put` before you call it with `precu_lua`. A
  result of `Failed to runLuaFunction ...: not defined`, `Exception in
  runLuaFunction` or a Lua error means the probe did not run: say so, and do
  not report what it would have found.
- Say what the evidence shows and what it does not. "I could not find a cause"
  is a valid answer.
- A restart is not a diagnosis. Propose one only with evidence that a restart
  fixes the problem, and still under the rules below.

## Backups and restarts

- `precu_backup` saves the world, tars the object databases and dumps MariaDB into
  a timestamped folder, keeping the newest 10. A part marked `FAILED` makes the
  backup incomplete. Read the report.
- `precu_save` only writes the world to disk; it is not a backup.
- `precu_restart` `stop` or `restart` on a running server is refused unless
  nobody is online and a complete `precu_backup` was taken less than 15 minutes
  ago in this gateway session. That is deliberate: a restart kicks everyone and
  loses anything since the last save. Do not try to work around it. If it
  refuses, say why (who is online, or no fresh backup) and ask the operator.
- Script changes do not need a restart: `precu_script put` reloads screenplays.
  Changes to the server binary, `config.lua` or object templates do.
- Spawned creatures and objects (`spawnMobile`, `spawnSceneObject`) are gone after
  a restart. Items given into an inventory, skills and credits persist.
