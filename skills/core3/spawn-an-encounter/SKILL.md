---
name: spawn-an-encounter
description: Use when asked to run an encounter or event on a SWGEmu (Core3) server - spawn creatures, NPCs or objects, move them, make them patrol, attack or speak, run timed steps, then clean up. Uses the GameMaster module when the server has it, and plain Core3 spawnMobile otherwise.
---

# Spawn an encounter

Before you start:

1. `online`: who is on, and where. Say who will see it.
2. Pick templates with find-a-template. Read the creature's level and whether it
   is aggressive; a high-level aggressive creature in a city kills players.
3. Pick coordinates with teleport-and-locations (`x, z, y`, `z` is height). Near
   a player: read the player's position first.

## Is the GameMaster module there?

`GameMaster` is a screenplay from the **magaoidh-swg Core3 fork**
(`custom_scripts/screenplays/game_master/`), not upstream Core3. Check:

```text
lua name="GameMaster:list"
```

- A line `DM {"ok":true,...}` means it is loaded. Use the workflow below.
- `Failed to runLuaFunction GameMaster:list: not defined`: try
  `lua name="DungeonMaster:list"`. A server built before the module took its
  present name has it under that older global, with the same functions: use
  that name in every call below. `eval` and `tell` find this out by
  themselves.
- Both not defined means it is not there. Use
  [Without the module](#without-the-module). Do not install a copy of it
  yourself unless the operator asks.

Every GameMaster call prints one result line starting `DM ` with JSON:
`ok`, and `error` on failure (`bad_argument`, `object_not_found`,
`player_not_loaded`, `spawn_failed`, `budget_exceeded`, `destructive_refused`,
...). `lua` may not return that line when `GameMaster` is not your
`defaultLuaModule`; read it with `logs since=1m grep="DM \{"`.

## With GameMaster

The console form is `GameMaster:<function>` with string arguments, so in
`lua` the arguments go in `args`. An argument cannot contain `:`. Write a
colon in text as `%3A`, a `%` as `%25`, a `|` as `%7C` and a `;` as `%3B`.

**References** to things: `tag=<tag>` (or a bare tag this module recorded),
`id=<object id>` (or bare digits), `player=<first name>` (or a bare name that is
not a tag; online players only).

| Function | `args` after the name |
|---|---|
| `spawn` | kind (`mobile` or `object`), zone, template, x, z, y, heading, parent cell (0 outdoors), tag, event, respawn. Outdoors, leave z empty or write `auto` to put it on the ground; inside a cell z is required |
| `despawn` | ref, database (`1`), destructive (`1`) |
| `move` | ref, x, z, y, parent, dry (`1`), undo (`1`). z as for `spawn` |
| `follow` | ref, target ref |
| `patrol` | ref, points `x,z,y;x,z,y;...` |
| `attack` | ref, target ref. An NPC attacker starts fighting the target |
| `say` | ref, text |
| `give` / `take` | ref, template or `credits=N` (give also an item tag) |
| `kill` / `revive` | ref. `revive` is for players: an NPC answers `players_only` (spawn it again instead) |
| `buff` / `clearBuff` | ref, `<stat>[=<amount>][@<seconds>]` |
| `group` / `ungroup` | leader, member / member |
| `tell` | player name, text (system message if online, mail otherwise) |
| `weather` | zone, `0` to `4`, or `auto` |
| `list` | event name (optional) |
| `sweep` | event name, destructive (`1`) |
| `eventStart` | id, anchor ref, steps |
| `eventStop` | id |
| `undo` | none: reverts the last move, give or take |
| `setBudget` | spawn limit, item limit (only raises them; default 50 each) |

`kill`, `revive`, `buff`, `clearBuff`, `weather` and the `tell` name check use
the fork's `dm*` bindings; a server without them answers `not_available`.

### A worked encounter

Tag everything with one event name, so it can be listed and swept together.

```text
lua name="GameMaster:spawn" args=["mobile","dathomir","rancor","100","50","200","90","0","beast1","pit"]
lua name="GameMaster:spawn" args=["mobile","dathomir","rancor","110","50","205","270","0","beast2","pit"]
lua name="GameMaster:say" args=["beast1","The ground shakes."]
lua name="GameMaster:patrol" args=["beast2","110,50,205;130,50,220;110,50,240"]
lua name="GameMaster:attack" args=["beast1","player=Han"]
lua name="GameMaster:list" args=["pit"]
```

Check each `DM` line is `"ok":true` before the next call. A `spawn_failed` is
usually a wrong template name or a zone that is not loaded.

### Timed steps

`eventStart` runs steps one after another. Each step is
`delay|action|ref|text`, steps separated by `;`. The delay is in
**milliseconds**, counted from the previous step (Core3's `createEvent`). The
anchor must be a live object (a tagged spawn or `player=<name>`).

```text
lua name="GameMaster:eventStart" args=["wave1","beast1","0|say|beast1|It wakes.;10000|attack|beast1|player=Han;60000|despawn|beast1|"]
lua name="GameMaster:eventStop" args=["wave1"]
```

Events survive a screenplay reload but not a server restart.

### Clean up

```text
lua name="GameMaster:sweep" args=["pit"]
lua name="GameMaster:list"
```

`sweep` despawns every record of that event (every record the module holds
when no event name is given) and drops the records. Spawns are not saved to the database, so a
restart also clears them, but sweep when the encounter is over rather than
leaving them. `despawn` with database or destructive set, and `sweep` with
destructive, delete database rows: only for objects you created.

### Free-form scripts

`GameMaster:call` runs a function from your own module with an instruction
budget, spawn and item budgets, and checked wrappers:

```text
lua name="GameMaster:call" args=["MyGm","ambush","spawn_budget=6"]
```

## Without the module

Plain Core3, from your own module (scripts-and-safety):

- `spawnMobile(zone, template, respawnSeconds, x, z, y, heading, parentId)`
  returns the creature or nil. Use respawn `0` for a one-off. A creature with a
  respawn time comes back after it dies.
- `spawnSceneObject(zone, templatePath, x, z, y, parentId, heading)` for a
  static object.
- `spatialChat(pMobile, text)` to make it speak.
- `AiAgent(p):setFollowObject(pTarget)`, `AiAgent(p):addPatrolPoint(x, z, y, nil)`
  and `AiAgent(p):setDefender(pTarget)` for movement and combat.
- Despawn: `AiAgent(p):doDespawn()` for a creature,
  `SceneObject(p):destroyObjectFromWorld()` for an object. The pointer is dead
  afterwards; do not use it again.

Keep the ids you spawn, so you can clean up from a later call: a Lua table
does not survive between calls. Store them in Core3 shared memory:

```lua
function MyGm:spawnOne(zone, template, x, z, y, key)
	local p = spawnMobile(zone, template, 0, tonumber(x), tonumber(z), tonumber(y), 0, 0)
	if p == nil then return print("[MyGm] ERROR spawn failed: " .. template) end
	local id = tostring(SceneObject(p):getObjectID())
	local list = readStringSharedMemory("mygm:" .. key)
	writeStringSharedMemory("mygm:" .. key, list == "" and id or (list .. "," .. id))
	print("[MyGm] spawned " .. template .. " id=" .. id)
end

function MyGm:sweep(key)
	for id in string.gmatch(readStringSharedMemory("mygm:" .. key), "[^,]+") do
		local p = getSceneObject(tonumber(id))
		if p ~= nil then
			if SceneObject(p):isAiAgent() then AiAgent(p):doDespawn() else SceneObject(p):destroyObjectFromWorld() end
		end
	end
	deleteStringSharedMemory("mygm:" .. key)
	print("[MyGm] swept " .. key)
end
```

`spawnMobile` and `spawnSceneObject` spawn without saving to the database, so
anything left over is gone at the next restart; sweep anyway.
