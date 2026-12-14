---
name: grant-skills
description: Use when asked to grant, check or explain skill boxes for a character on a SWGEmu (Core3) Pre-CU server - box names, prerequisites, skill points, the Force-sensitive and Jedi trees - using Core3's awardSkill and hasSkill from your own Lua module.
---

# Grant skills

Only for a character the operator named. Grant to that character, nobody else.

## Skill box names

Core3 reads the skill table from the client's `datatables/skill/skills.iff`
(TRE), not from the scripts, so `precu_find` cannot list every box. It can find
the names trainers teach, which cover every profession box:

```text
precu_find pattern="trainer_rifleman = {" path="screenplays/trainers/trainerData.lua"
precu_find pattern="combat_brawler_" path="screenplays/trainers/trainerData.lua" max=30
```

`screenplays/trainers/trainerData.lua` has one list per trainer
(`trainer_artisan`, `trainer_brawler`, ... `trainer_fs`, `trainer_jedi`). The
pattern:

| Box | Name |
|---|---|
| Novice | `<category>_<profession>_novice`, e.g. `combat_marksman_novice`, `crafting_artisan_novice`, `science_medic_novice`, `social_entertainer_novice`, `outdoors_scout_novice` |
| A box in a line | `<category>_<profession>_<line>_01` to `_04`, e.g. `combat_brawler_unarmed_03` |
| Master | `<category>_<profession>_master` |

## Rules Core3 applies

From Core3's `SkillManager`:

- **Prerequisites.** Each box requires the boxes before it (a `_02` needs the
  `_01`; elite professions need boxes of their starter professions). Core3's
  Lua `awardSkill(pCreature, name)` awards missing prerequisites first, then the
  box. It stops at the first box that cannot be learned.
- **Skill points.** A Pre-CU character has 250. Each box costs its points, and
  `awardSkill` fails (silently) when the character has too few. Surrender boxes
  first to make room.
- **Experience.** `awardSkill` from Lua does not need or take experience.
- **Species.** Some boxes need a species; they fail for others.
- **`admin_` boxes** need an admin account.
- **Jedi state.** Jedi boxes need the character's Jedi state (below).

`awardSkill` returns nothing. Check with `hasSkill` afterwards.

## Grant and check

From your own module (see scripts-and-safety for installing it):

```lua
-- runLuaFunction MyGm:grant:Han:combat_marksman_master
function MyGm:grant(name, box)
	local pPlayer = getPlayerByName(name)
	if pPlayer == nil then return print("[MyGm] ERROR no character " .. tostring(name)) end
	local creature = CreatureObject(pPlayer)
	if creature:hasSkill(box) then return print("[MyGm] " .. name .. " already has " .. box) end
	awardSkill(pPlayer, box)
	print("[MyGm] " .. name .. " " .. box .. " " .. (creature:hasSkill(box) and "granted" or "NOT granted (prerequisite, skill points, species or Jedi state)"))
end

-- runLuaFunction MyGm:has:Han:combat_marksman_novice,combat_marksman_master
function MyGm:has(name, list)
	local pPlayer = getPlayerByName(name)
	if pPlayer == nil then return print("[MyGm] ERROR no character " .. tostring(name)) end
	for box in string.gmatch(list, "[^,]+") do
		print("[MyGm] " .. name .. " " .. box .. "=" .. tostring(CreatureObject(pPlayer):hasSkill(box)))
	end
end
```

```text
precu_lua name="MyGm:grant" args=["Han","combat_marksman_master"]
precu_lua name="MyGm:has" args=["Han","combat_marksman_novice,combat_marksman_master"]
```

Other Core3 methods on `CreatureObject(p)`: `surrenderSkill(name)` drops a box
through the skill manager and refunds its points (use it rather than
`removeSkill(name)`, which removes the box alone); `getSkillMod(name)` reads a
skill mod. On
`PlayerObject(CreatureObject(p):getPlayerObject())`: `hasAbility(name)`,
`getExperience(type)`, `isOnline()`.

`getPlayerByName` also loads a character that is offline. Skills granted to an
offline character are kept, but say so to the operator; the player sees them
at next login.

## The Force-sensitive and Jedi trees

- **Force-sensitive** (`trainer_fs` in `trainerData.lua`): four branches,
  `force_sensitive_combat_prowess_*`, `force_sensitive_enhanced_reflexes_*`,
  `force_sensitive_crafting_mastery_*`, `force_sensitive_heightened_senses_*`,
  each `_novice`, `_01` ... `_04` per line, and `_master`. The village Jedi
  progression gives `force_title_jedi_novice` to an eligible character at login.
- **Jedi** (`trainer_jedi`): `force_discipline_light_saber_*`,
  `force_discipline_powers_*`, `force_discipline_healing_*`,
  `force_discipline_enhancements_*`, `force_discipline_defender_*`, each with
  `_novice`, lines `_01` to `_04`, and `_master`.
- **Titles and Jedi state.** Core3's own scripts unlock a Jedi this way
  (`managers/jedi/`, `screenplays/jedi/jedi_trials.lua`):

  | Step | Skill | `PlayerObject:setJediState` |
  |---|---|---|
  | Unlocked | `force_title_jedi_novice` | 1 (the hologrind progression sets it; the village one only awards the box) |
  | Padawan | `force_title_jedi_rank_01`, `force_title_jedi_rank_02` | 2 |
  | Knight | `force_title_jedi_rank_03` | 4 light, 8 dark |

  A `force_discipline_*` box fails unless the Jedi state is high enough, and
  Core3's Jedi manager adds its own checks for `force_` boxes on non-admin
  characters. Making someone a Jedi is a big change: only on an explicit
  request, after `precu_backup`, and confirm what the operator wants (light or
  dark, padawan or knight).

The Jedi progression a server uses is set by `jediProgressionType` in
`managers/jedi/jedi_manager.lua`, and an operator may have changed it. Read it
with `precu_find pattern="jediProgressionType" path="managers/jedi"`.
