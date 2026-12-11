# Dungeon-master Lua

Scripts the dungeon master runs inside Core3 through the `swgemu` agent's
`swg.mjs` tool on Tower. They provision characters; they are not game
features. Game features live in the Core3 fork (`MAGAOIDH.md` on its
`magaoidh` branch).

Moved here from the retired `swg-bots` repo. Until #3 moves the agent's
tooling out of `pjmagee/unraid`, the installed copies also live there, and
the hourly agent backup mirrors them.

## Roster.lua

Skill builds and home positions for the account's characters, following
[`docs/builds.md`](../docs/builds.md). The character must be online when a
function runs.

| Call | What it does |
|---|---|
| `swg.mjs lua Roster:apply <FirstName>` | Sets Jedi state where the build needs it, surrenders obsolete boxes in prerequisite order, and grants every box. Safe to repeat. |
| `swg.mjs lua Roster:check <FirstName>` | Lists missing boxes and boxes the character has that are not in the build, and reports skill points spent and free. Does not change anything. Species skills show up as extra and are left in place. |
| `swg.mjs lua Roster:gear <FirstName>` | Gives the starting gear into the inventory, unequipped. Each item is given once per character. Superseded by `RosterGear`. |
| `swg.mjs lua Roster:equip <FirstName> <template.iff>` | Equips one item from the inventory, for example the musician's instrument. |
| `swg.mjs lua Roster:vehicle <FirstName>` | Puts a swoop in the datapad, once per character. |
| `swg.mjs lua Roster:home <FirstName>` | Moves the character to its home: outside in Mos Eisley, or the Mos Eisley cantina for the entertainers. |

## RosterGear.lua

Best-in-slot kits, following [`docs/gear.md`](../docs/gear.md).

| Call | What it does |
|---|---|
| `swg.mjs lua RosterGear:apply <FirstName>` | Removes the `Roster:gear` starter kit and grants the best usable kit. With `LuaWeaponObject`, `LuaArmorObject` and `LuaPharmaceuticalObject`, stats are the master-crafted caps in `docs/gear.md`. Without them, the loot-roll and template path still runs. |
| `swg.mjs lua RosterGear:report <FirstName>` | Prints worn items and the stats Lua can read, including weapon, armour and medicine numbers when those wrappers exist. |

## Install

In the `OpenClaw` container on Tower, copy the file to
`/root/.openclaw/workspace-swgemu/scripts/` and run
`swg.mjs script put <File>.lua`.
