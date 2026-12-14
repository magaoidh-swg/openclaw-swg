---
name: companions
description: Use only on a SWGEmu server running the magaoidh-swg Core3 fork's companion system, when a player asks how companions work (calling, radial, voice orders, mounts, equipping, training) or you need to inspect a called companion. Does not apply to plain Core3.
---

# Companions

Server-driven companions are a feature of the **magaoidh-swg Core3 fork**
(`managers/companion/` and `screenplays/companions/`). Upstream Core3 and other
forks do not have them. Check both halves before saying anything about them:

1. The screenplay is included:
   `precu_find pattern="companions/companions.lua" path="custom_scripts/screenplays"`
   finds the `includeFile` line.
2. The server binary has the bindings. From your own module:

   ```lua
   print("[MyGm] companions=" .. tostring(type(spawnCompanion) == "function" and type(getCompanions) == "function"))
   ```

No include line, or `false`: this server has no companions. Say so, and stop
here.

## What a companion is

A player calls **another character of their own account**. The server puts
that real character in the world with no client and drives it: it follows,
fights or heals, performs, trades with its owner only, and is dismissed and
saved when the owner logs out, disconnects or changes planet. The cap per owner
is `Core3.CompanionManager.MaxCompanionsPerOwner` in the server config
(default 3).

## What players do

- **Call and dismiss**: the datapad has an entry for every other character on
  the account, with Call and Dismiss.
- **Radial on the companion** (owner only): Follow, Stay, Dismiss; Assist and
  Passive for combat; Dance, Play music, Stop performing for entertainers;
  Open inventory (within 16 m); Equip...; Buff me (doctors); Revive when it is
  down. A dead companion does not clone; its owner revives it.
- **Voice orders**: saying the word aloud orders the owner's companions within
  40 m, no training needed. The whole line must be the word.

  | Say | Order |
  |---|---|
  | `follow`, `follow me`, `heel`, `come` | Follow |
  | `stay`, `wait`, `hold`, `hold position` | Stay |
  | `attack`, `guard`, `guard me`, `assist`, `defend` | Assist |
  | `stop`, `passive`, `stand down`, `stop attacking` | Passive |

- **What it does** follows the item in its hand: a weapon makes it fight with
  that weapon line's specials, an instrument makes it an entertainer, and
  otherwise its Force attacks, dances or heals decide.
- **Equipping**: put weapons, armour or clothing in its inventory, then
  Equip... on its radial. The game's own rules apply (certifications, species,
  faction), as for the character itself.
- **Mounts**: `Core3.CompanionManager.MountMode`. `immersive` (the default):
  companions ride beside a mounted owner on their own vehicle, or a loaner swoop
  that is destroyed on dismount. `simple`: they vanish while the owner rides and
  come back on dismount.
- **Training**: a profession trainer offers "Train <name>" for a called
  companion in the player's group within 5 m. The box is checked against the
  companion's own prerequisites, experience and skill points; the player pays
  the credits.

## What you can inspect

From your own module (scripts-and-safety), with the fork's Lua bindings:

| Call | Returns |
|---|---|
| `getCompanions(pOwner)` | a list of the owner's companions in the world |
| `getCompanionOwner(pCompanion)` | the owner, or nil when it is not a companion |
| `getCompanionState(pCompanion)` | a table: `mode` (`follow`, `stay`), `stance` (`assist`, `passive`), `ownerOid`, `dead`, `inCombat`, `range`, `rotationSize`, `healSize`, `attackResult`, `targetDistance`, `queueSize`, `nextActionPast` |
| `getAccountCharacters(accountId)` | a list of `{oid, firstName}` for the account on this galaxy |

```lua
-- runLuaFunction MyGm:companions:Han
function MyGm:companions(name)
	local pOwner = getPlayerByName(name)
	if pOwner == nil then return print("[MyGm] ERROR no character " .. tostring(name)) end
	for _, pCompanion in ipairs(getCompanions(pOwner)) do
		local s = getCompanionState(pCompanion) or {}
		print("[MyGm] " .. CreatureObject(pCompanion):getFirstName() .. " mode=" .. tostring(s.mode) .. " stance=" .. tostring(s.stance) .. " dead=" .. tostring(s.dead) .. " combat=" .. tostring(s.inCombat) .. " rotation=" .. tostring(s.rotationSize) .. " heals=" .. tostring(s.healSize))
	end
end
```

The account id is `PlayerObject(CreatureObject(p):getPlayerObject()):getAccountID()`,
or from `precu_sql`: `SELECT account_id FROM characters WHERE firstname = 'Han'`.

Companion log lines start `[Companions]`; read them with
`precu_logs since=10m grep="Companions|CompanionManager"`.

The other bindings (`spawnCompanion`, `dismissCompanion`, `setCompanionMode`,
`setCompanionStance`, `companionEquip`, ...) act for the player. Do not call
them unless the operator asks for that player; the datapad and radial are the
player's way to do it.
