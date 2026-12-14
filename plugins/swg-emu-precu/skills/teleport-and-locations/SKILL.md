---
name: teleport-and-locations
description: Use when asked to move a character to a planet, city, starport, point of interest or building interior on a SWGEmu (Core3) server, or to find the coordinates of a place. Covers Core3's switchZone and teleport, the coordinate order, cells, and finding places in the planet scripts.
---

# Teleport and locations

Only move a character the operator named, and tell them the player is moving.
A player who is online sees the load screen.

## Coordinates in Core3

Core3 positions are `x, z, y`: `x` east-west, `z` **height**, `y` north-south.
The in-game `/loc` shows the same three numbers. A parent (cell) id of `0`
means outdoors.

## Planets

Zone names are lower case: `corellia`, `dantooine`, `dathomir`, `endor`, `lok`,
`naboo`, `rori`, `talus`, `tatooine`, `yavin4`, plus `tutorial`, `dungeon1`
(instanced dungeons) and the space zones. A server loads only the zones in
`ZonesEnabled` in its `conf/config.lua`; check one live with Core3's
`isZoneEnabled("naboo")` from your module. Moving someone to a zone that is not
loaded fails.

## Finding a place

- **Starports and shuttleports**, with exact coordinates:
  `managers/planet/planet_manager.lua`, `planetTravelPoints` per planet.

  ```text
  precu_find pattern="Starport" path="managers/planet/planet_manager.lua" max=80
  precu_find pattern="Mos Eisley" path="managers/planet/planet_manager.lua"
  ```

  Each line is `{name = "...", x = ..., z = ..., y = ...}`. These are the
  safest arrival points.
- **Cities, named regions and points of interest**:
  `managers/planet/<planet>_regions.lua`. Each entry is
  `{"<name>", x, y, {shape, size}, flags}`; note it has **no height**, only
  `x` and `y` (the centre of a circle, the corner of a rectangle). Cities have
  the `CITY` flag.

  ```text
  precu_find pattern="theed" path="managers/planet/naboo_regions.lua"
  precu_find pattern="CITY" path="managers/planet/tatooine_regions.lua"
  ```

- **Height** for a region point: Core3's `getWorldFloor(x, y, zoneName)`
  returns the ground (or floor) height to use as `z`.
- **Which city is here**: Core3's `getCityRegionAt(zoneName, x, y)` returns the
  city region or nil.
- **Where a character is now**: `SceneObject(p):getZoneName()`,
  `getPositionX()`, `getPositionZ()`, `getPositionY()`, `getParentID()` (the
  cell, 0 outdoors), and `getWorldPositionX()` / `getWorldPositionY()` for the
  outdoor position of someone inside a building.

## Moving a character

From your own module (scripts-and-safety). Core3 has two calls on
`SceneObject(p)`:

| Call | Use |
|---|---|
| `switchZone(zoneName, x, z, y, parentId)` | another planet, or anywhere (it also works within the same planet) |
| `teleport(x, z, y, parentId)` | the same planet |

```lua
-- runLuaFunction MyGm:go:Han:tatooine:3599.9:5:-4780.4
function MyGm:go(name, zone, x, z, y, cell)
	local pPlayer = getPlayerByName(name)
	if pPlayer == nil then return print("[MyGm] ERROR no character " .. tostring(name)) end
	if not isZoneEnabled(zone) then return print("[MyGm] ERROR zone not loaded: " .. zone) end
	local obj = SceneObject(pPlayer)
	print("[MyGm] " .. name .. " was " .. obj:getZoneName() .. " " .. obj:getPositionX() .. " " .. obj:getPositionZ() .. " " .. obj:getPositionY() .. " cell " .. obj:getParentID())
	obj:switchZone(zone, tonumber(x), tonumber(z), tonumber(y), tonumber(cell) or 0)
end
```

```text
precu_lua name="MyGm:go" args=["Han","tatooine","3599.9","5","-4780.4"]
```

- Print the old position first, so the move can be undone.
- Use the height from a travel point or `getWorldFloor`, not a guess: too low
  and the character falls through the ground; too high and they drop.
- Check it worked a few seconds later with a second call that prints
  `getZoneName()` and the position, or with `precu_online`, which lists each
  player's zone and x/y.
- `getPlayerByName` also finds offline characters. Do not move an offline
  character unless asked; the move happens when they next log in, if at all.

On servers with the `DungeonMaster` module, `DungeonMaster:move` moves a tagged
object, an object id or a player on the same planet, with a dry run and undo:
`precu_lua name="DungeonMaster:move" args=["player=Han","30","4","40","0"]`.

## Indoors (cells)

Inside a building, the position is relative to a **cell**, and `parentId` is
that cell's object id. Cell ids belong to one server's world; they differ
between servers and are not in the scripts in general.

- **Get a cell id**: stand a willing character (the operator's, with their
  permission) in the room, then print `SceneObject(p):getParentID()` and the
  position. Core3's own screenplays hard-code cell ids for their static
  buildings, which hold on servers built from the same world data:
  `precu_find pattern="switchZone\(|teleport\(" regex=true path="screenplays/dungeon"`.
- **Use it**: `switchZone(zone, x, z, y, cellId)` with the in-cell position.
- `CreatureObject(p):getInCellNumber()` gives the cell's number within its
  building, and `getBuildingParentID()` the building, for describing where
  someone is.
