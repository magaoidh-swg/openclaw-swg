---
name: find-a-template
description: Use when you need the exact name of an object, item, weapon, armour, deed, creature or NPC template on a SWGEmu (Core3) server, or must check a name exists before giving, spawning or granting it. Searches the server's own scripts with precu_find.
---

# Find a template

Core3 defines every server object and every creature in Lua under
`<coreDir>/scripts` (`bin/scripts` in the source tree). `precu_find` searches
that tree read-only. Never guess a template: a wrong name makes `giveItem`
return nil and `spawnMobile` spawn nothing.

## Two kinds of name

| Kind | Used by | Looks like | Defined by |
|---|---|---|---|
| Object template path | `giveItem`, `spawnSceneObject`, `DungeonMaster` `spawn` with kind `object`, `give` | `object/weapon/ranged/rifle/rifle_t21.iff` | `ObjectTemplates:addTemplate(<lua name>, "<path>")` in a `serverobjects.lua` or the item's own file |
| Creature (mobile) template name | `spawnMobile`, `DungeonMaster` `spawn` with kind `mobile` | `rancor`, `alkhara_bandit` | `CreatureTemplates:addCreatureTemplate(<lua name>, "<name>")` in `mobile/<planet>/<name>.lua` |

Object paths:

- The server path has no `shared_` prefix: `object/tangible/.../foo.iff`. The
  `shared_foo.iff` path is the client template (`clientTemplateFileName`); do
  not give that one.
- The path mirrors the folder: the template registered in
  `object/weapon/ranged/rifle/rifle_t21.lua` is
  `object/weapon/ranged/rifle/rifle_t21.iff`.

## Where things live under scripts/

| What | Folder |
|---|---|
| Weapons | `object/weapon/` (`melee/`, `ranged/`, `ranged/rifle/`, ...) |
| Armour | `object/tangible/wearables/armor/<set>/` |
| Clothing, jewellery | `object/tangible/wearables/` |
| Deeds (houses, vehicles, pets, factories) | `object/tangible/deed/` |
| Medicine | `object/tangible/medicine/` |
| Instruments | `object/tangible/instrument/` |
| Loot items and their stat ranges | `loot/items/` |
| Creatures and NPCs | `mobile/<planet>/`, also `mobile/dungeon/`, `mobile/event/` and others |
| Skill names (as trainers list them) | `screenplays/trainers/trainerData.lua` (see the grant-skills skill) |
| Cities, travel points, regions | `managers/planet/` (see the teleport-and-locations skill) |

## Steps

1. Search by a word from the item or creature, narrowed to its folder:

   ```text
   precu_find pattern="t21" path="object/weapon"
   precu_find pattern="addCreatureTemplate(rancor" path="mobile"
   ```

   Each line is `<file under scripts/>:<line>: <text>`. At most `max` lines
   (default 50) come back, with a count of the rest. Narrow `path`, or make
   the pattern more specific, rather than raising `max` a long way.
2. For an object, take the path from the `ObjectTemplates:addTemplate(...)`
   line, not from `clientTemplateFileName`:

   ```text
   precu_find pattern="addTemplate(object_weapon_ranged_rifle_rifle_t21," path="object/weapon/ranged/rifle"
   ```

3. For a creature, the name is the second argument of
   `CreatureTemplates:addCreatureTemplate`. Read the file's `level`, `faction`,
   `pvpBitmask` and `creatureBitmask` (for example `AGGRESSIVE`) before
   spawning it near players.
4. Use `regex=true` for an extended regular expression:

   ```text
   precu_find pattern="addTemplate\(.*(composite|bone)_chest" regex=true path="object/tangible/wearables/armor"
   ```

## Checking a name before you use it

- An object path is real when exactly one `ObjectTemplates:addTemplate(...)`
  line names it. `precu_find pattern="\"object/.../name.iff\""` should return that
  line.
- A creature name can also be checked live, from your own Lua module (see
  scripts-and-safety): Core3's `creatureTemplateExists("rancor")` returns
  true or false.
- `giveItem` returns nil, and `spawnMobile` / `spawnSceneObject` return nil,
  when the template does not exist. Check the return value and print it.

## Notes

- Templates in `custom_scripts/` are the operator's own additions and are
  searched too.
- Display names (`@mob/creature_names:...`, `@weapon_name:...`) are string
  ids for the client, not template names. Search by the file or Lua name.
