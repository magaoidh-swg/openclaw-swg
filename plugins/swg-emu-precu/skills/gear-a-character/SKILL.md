---
name: gear-a-character
description: Use when asked to give a character items, weapons, armour or credits on a SWGEmu (Core3) server, or to issue gear with exact stats (damage, speed, resists, slicing). Covers giveItem into the inventory, the stat setters this fork's Core3 adds, equipping, and certification limits.
---

# Gear a character

Only for a character the operator named. Look the template up first
(find-a-template), then give it from your own module (scripts-and-safety).

## Give an item (plain Core3)

Core3's `giveItem(pContainer, templatePath, slot[, overload])` creates the
item and puts it in a container. Use the inventory and slot `-1`:

```lua
-- runLuaFunction MyGm:give:Han:object/weapon/ranged/rifle/rifle_t21.iff
function MyGm:give(name, template)
	local pPlayer = getPlayerByName(name)
	if pPlayer == nil then return print("[MyGm] ERROR no character " .. tostring(name)) end
	local pInventory = CreatureObject(pPlayer):getSlottedObject("inventory")
	if pInventory == nil then return print("[MyGm] ERROR no inventory") end
	local pItem = giveItem(pInventory, template, -1)
	if pItem == nil then return print("[MyGm] ERROR giveItem failed for " .. template .. " (bad template or full inventory)") end
	print("[MyGm] gave " .. template .. " to " .. name .. " id=" .. tostring(SceneObject(pItem):getObjectID()))
end
```

```text
precu_lua name="MyGm:give" args=["Han","object/weapon/ranged/rifle/rifle_t21.iff"]
```

- `template` is the server path (no `shared_`). A path with `:` cannot be a
  console argument; template paths have none.
- `giveItem` returns nil when the template does not exist or the inventory
  refuses it (full). Pass `true` as the fourth argument (`overload`) to allow
  over the inventory's limit.
- Items given this way persist (they are saved with the character).
- Check the result with
  `CreatureObject(p):getSlottedObject("inventory")` and
  `SceneObject(pInventory):getContainerObjectsSize()`, or Core3's
  `getContainerObjectByTemplate(pInventory, template, true)`, which returns the
  item or nil.
- Credits: `CreatureObject(p):addCashCredits(n, true)` or `addBankCredits(n, true)`;
  read with `getCashCredits()` / `getBankCredits()` first.

On servers with the `DungeonMaster` module, `DungeonMaster:give` does the same
and records it for undo:
`precu_lua name="DungeonMaster:give" args=["Han","object/weapon/ranged/rifle/rifle_t21.iff"]`
(or `credits=500` in place of the template). See spawn-an-encounter.

## Set exact stats (this fork only)

Weapon and armour setters are **not in upstream Core3**. They are added by the
magaoidh-swg Core3 fork (`LuaWeaponObject`, `LuaArmorObject`,
`LuaPharmaceuticalObject`, and extra `LuaTangibleObject` setters). Check first:

```lua
print("[MyGm] setters=" .. tostring(type(LuaWeaponObject) == "function" and type(LuaArmorObject) == "function"))
```

When false, give the stock item and say exact stats are not possible on this
server.

There is no short wrapper function for these classes. Wrap a pointer like this,
and only a pointer you know is a weapon (or armour); a wrong type is an
unchecked cast:

```lua
local weapon = LuaWeaponObject(nil)
weapon:_setObject(pItem)
weapon:setMinDamage(400)
weapon:setMaxDamage(800)
weapon:setAttackSpeed(3.5)
print("[MyGm] damage " .. weapon:getMinDamage() .. "-" .. weapon:getMaxDamage() .. " speed " .. weapon:getAttackSpeed())
```

Weapon (`LuaWeaponObject`), each with a matching getter:

| Setter | Value |
|---|---|
| `setMinDamage`, `setMaxDamage` | number |
| `setAttackSpeed` | seconds |
| `setWoundsRatio` | number |
| `setHealthAttackCost`, `setActionAttackCost`, `setMindAttackCost` | number |
| `setForceCost` | number |
| `setArmorPiercing` | integer, 0 none to 3 heavy |
| `setDamageType` | 1 kinetic, 2 energy, 4 blast, 8 stun, 16 lightsaber, 32 heat, 64 cold, 128 acid, 256 electricity |
| `setPointBlankRange`, `setPointBlankAccuracy`, `setIdealRange`, `setIdealAccuracy`, `setMaxRange`, `setMaxRangeAccuracy` | numbers (accuracies are integers) |
| `setDamageSlice`, `setSpeedSlice` | slice multipliers; with `setSliced(true)` |
| `setBladeColor` | lightsaber colour index |
| `setMaxCondition`, `setConditionDamage`, `setUseCount` | integers |
| `setCraftersName`, `setCraftersID` | string, object id |
| `addSkillMod(name, value)` | a skill mod while equipped |
| `addDot(type, attribute, strength, duration, potency, uses)` | a damage-over-time effect |
| `createChildObjects()` | builds a lightsaber's crystal slot after `giveItem` |

Armour (`LuaArmorObject`), each with a getter:

| Setter | Value |
|---|---|
| `setKinetic`, `setEnergy`, `setElectricity`, `setStun`, `setBlast`, `setHeat`, `setCold`, `setAcid`, `setLightSaber` | resist, number (percent) |
| `setRating` | 1 light, 2 medium, 3 heavy |
| `setHealthEncumbrance`, `setActionEncumbrance`, `setMindEncumbrance` | integers |
| `setBaseProtection`, `setSpecialProtection` | numbers |
| `setSpecialResists`, `setVulnerabilities` | bitmasks, damage-type values as above |
| `setEffectivenessSlice`, `setEncumbranceSlice` | slice multipliers; with `setSliced(true)` |
| `setMaxCondition`, `setConditionDamage`, `setCraftersName`, `setCraftersID`, `addSkillMod(name, value)` | as for weapons |

Medicine (`LuaPharmaceuticalObject`): `setEffectiveness`, `setUseCount`,
`setRange`, `setArea`, `setMedicineUseRequired`, `setDuration`, and the
healed-amount setters, each with a getter.

Read the item back with the getters and print them. The player sees the new
values when they next examine the item.

## Equipping

- Give into the inventory and let the player equip it. The game's own transfer
  applies the rules below; Core3 has no Lua call that equips an item on a
  player through those rules.
- On a server with this fork's companions, a companion equips through
  `companionEquip` (see companions).

## Certifications and other limits

From Core3's `WeaponObjectImplementation` and `PlayerContainerComponent`:

- **Weapons** list `certificationsRequired` in their template (for example
  `cert_rifle_t21`). A character without the certification (a skill or ability
  of that name) can still equip it, but is told they lack the proficiency and
  deals greatly reduced damage. Grant the box that gives it, or pick a weapon
  they are certified for. Read the requirement:
  `precu_find pattern="certificationsRequired" path="object/weapon/ranged/rifle/rifle_t21.lua"`.
- **Wearables and armour** with `certificationsRequired` cannot be equipped
  without one of them ("You lack the skill to use this item").
- **Armour encumbrance**: a character without enough secondary stats cannot
  equip it.
- **Faction**: Imperial or Rebel gear needs a character of that faction, not on
  leave.
- **Species**: some wearables do not fit some species (Wookiee, Ithorian).
