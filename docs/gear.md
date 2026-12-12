# Companion gear

`RosterGear` supersedes `Roster:gear`. `RosterGear:apply <FirstName>` deletes
only the starter templates listed in `Roster.lua`'s `GEAR` table, from that
character's inventory and paper-doll slots, then builds the best kit this
process can actually create and equips what should be worn.
`RosterGear:report <FirstName>` prints worn items and the stats Lua can read.
Running apply twice does not add a second copy: each granted object is tagged
`rostergear=bis`, and counted packs also store how many were created.

The character must be online. `Dele` is refused. The weaponsmith has no
character yet, so her kit is specified below and not applied.

## With the stat bindings

`RosterGear:apply` feature-detects `LuaWeaponObject`, `LuaArmorObject` and
`LuaPharmaceuticalObject`. When all three exist it pins stats. When any is
missing it keeps the loot-roll and template path described under "Applied
live".

Numbers are the finished item's `experimentalMax` (100% experimentation,
including stats whose max is the lower number) plus each component slot's
own `experimentalMax`, multiplied by that slot's contribution. Component
slots are `LINEARCOMBINE` (`AttributesMap` value 1) in
`ResourceLabratory::applyComponentStats`. `OVERRIDECOMBINE` (4) does not
take the component. Quantity on a slot does not multiply: the lab reads one
prototype. The composite segment named by the armor schematics is
`armor_segment_composite.iff`, not the advanced or krayt segment.

A gen-4 one-hand saber (`sword_lightsaber_one_handed_gen4.lua`) is
160–270 damage, speed 4.2, wounds 50, force cost 48, attack costs 40/45/65
before crystals. The refined crystal packs on that schematic have no
experimental stats. Three krayt pearls are then pinned to
`jediCrystalStats` in `bin/scripts/managers/loot_manager.lua`: damage 50,
speed -0.6, force cost -9.9, wound chance 4, HAM sac -9, hitpoints 1400,
quality flawless. `tuneCrystal` still runs first (it spends force and calls
`validateCrystalStats`); `setDamage` and the other crystal setters write the
caps afterwards. A colour crystal (index 1) sets the blade and does not add
damage. `createChildObjects` builds the crystal inventory `giveItem` skips.
`setCraftersID` / `setCraftersName` stamp the wearer so a non-admin Jedi can
equip a coloured blade.

Composite armour is effectiveness 50 (schematic 40 + segment 10) with
per-type fields cleared, special resists 0 (the schematic's special type is
an override and stays 0; stun and lightsaber stay the template
vulnerabilities), rating light, integrity 51000. Encumbrance at that cap,
health/action/mind:

| Piece | Health | Action | Mind |
|---|---|---|---|
| Chest | 151 | 40 | 16 |
| Leggings | 46 | 106 | 16 |
| Helmet | 16 | 14 | 181 |
| Each bicep, each bracer, gloves | 16 | 14 | 16 |
| Boots | 16 | 27 | 16 |

Nine pieces sum to 309 health and 309 mind. `checkEncumbrancies` compares
each new piece with the secondaries after the pieces already worn, and the
test is strict. A character whose strength, constitution or focus is 300
cannot wear every piece. Apply still tries the whole set, chest and helmet
and legs first, and leaves a piece in the bag when the equip is rejected.
Trandoshans are still not offered boots or gloves; that seven-piece set is
277 health and 277 mind, which fits Rask.

Medicine uses the same combine. Stim E is power 1090, 70 charges, medicine
use 35. Each enhance D is power 850, 35 charges, duration 14200, medicine
use 70. Each wound E is power 450, 70 charges, medicine use 60. Cure disease
A is power 100, 30 charges, use 51. Cure poison A is power 160, 30 charges,
use 51. The ranged stim E is power 1090, 70 charges, range 40, use 70.
Revive has no power attribute on `medpack_revive.lua`, so the heal fields
stay at the `RevivePack` constructor value of 100; charges are 20 and
medicine use is 30. Mira's skills are inside those use values. Jorn's stim A
stays power 100, 20 charges, use 5, which matches his `healing_ability` of 5.

Weapons other than the saber include their component core or barrel the same
way. The katana is 40–228 at speed 2.6 (schematic 20–208 at 3.1 plus
`sword_core.iff`). The T21 is 135–405 at speed 5.5. The vibrolance is
98–316 at speed 3.5. The fencing sword, vibroknuckler and CDEF pistol use
the same rule. Attack costs, wound chance, accuracy mods and condition are
the combined experimental maxima. Damage type and armour piercing stay the
template constants (`SharedWeaponObjectTemplate`).

## What Lua can and cannot set

This section is the server before the stat bindings, verified against Core3
`origin/magaoidh` and the live galaxy (`403893d9`, an ancestor of that
branch). The section above is what apply does once those bindings are loaded.

`giveItem` creates the template and copies the template's own numbers. It does
not call `createChildObjects` and it does not call `updateCraftingValues`.
`createLoot(container, name, level, true)` does both. The name may be a loot
group or a single loot item (`rifle_t21`, `composite_armor_chest_plate`,
`krayt_dragon_pearl`). Level is clamped to `LootValues::LEVELMAX` (350). At
350 a dynamic attribute is pushed to the top of that loot item's min/max band,
still with a roll inside the top of the band. There is no Lua getter for
weapon damage or armour encumbrance (`LuaWeaponObject` and `LuaArmorObject`
do not exist), so a loot roll cannot be read back and a min=max loot item
cannot be registered without restarting: `LootGroupMap::initialize` runs the
loot scripts once at process start and returns immediately if it has already
run.

`LightsaberCrystalComponent.idl` is `@lua`, so a crystal can be tuned from
Lua. `setItemLevel(500)` then `generateCrystalStats()` collapses
`getRandomizedStat` onto the cap in `jediCrystalStats` (damage 50, speed
-0.6, force cost -9.9, wound chance 4, HAM sac -9, and the level-500
overshoot sometimes writes sac -10). `tuneCrystal(player)` sets `ownerID`,
the owner's name and the green "(tuned)" name, and spends
`100 + quality * 75` force on a power crystal (550 at flawless). It also
calls `validateCrystalStats`, which treats an inverted min/max (speed, force
cost, sac) as out of range and rerolls it. Apply therefore generates the
stats again after the tune. A colour crystal (`color` other than 31) only
sets the blade colour on insert; damage is added only for colour 31.

Gen4 hilts do not set `minDamage` / `maxDamage`, so `giveItem` creates a
0–0 weapon. Gen1–3 do. A crystal inventory is not created by `giveItem`;
apply creates `lightsaber_inventory_N` and
`transferObject(pack, 4)` into the hilt. The gen3 pack has volume 4, so the
hilt holds one colour crystal and three pearls.

Equipping uses containment 4, which is arrangement group 0. If any slot in
that arrangement is already filled, the transfer removes the item from the
bag and then returns false. Apply moves untagged items out of those slots
first, and if the transfer still fails it puts the object back in the bag.

Armour encumbrance is not a health-pool tax. `checkEncumbrancies` requires
health encumbrance `<` strength and `<` constitution (action encumbrance
against quickness and stamina, mind encumbrance against focus and
willpower). On success the same numbers are subtracted from those secondary
maxima. The frog composite chest is health encumbrance 300 and 75%
resists. That 75% is above the schematic: composite experimental max
effectiveness is 40, and the chest's experimental health encumbrance runs
from 250 down to 150. The loot item is the same ceiling the crafter can
hit: effectiveness 8–39, health encumbrance 280–140. Apply rolls each piece
at level 350 and keeps it only when every secondary stays at least half of
its pre-armour maximum (and at least 100 when that baseline was at least
100). A bad roll is destroyed and tried again, up to eight times. Pieces
that cannot pass are skipped rather than gutting the character.

Trandoshan templates omit boots and gloves. Rask is not offered either.

## Applied live

All eight existing companions were online. Numbers are maxima unless noted.
"Before" is immediately before apply, including whatever the starter kit had
already equipped.

### Varo — human male, one-hand Jedi

Before: health 1100, strength 600, constitution 500, action 900, quickness
450, stamina 450, mind 600, focus 400, willpower 400. Jedi state 2. Force
7150/7150, which is the skill-box pool. He has
`cert_onehandlightsaber_gen1` through `gen3`, and only gen1 for two-hand and
polearm sabers. He does not have `cert_onehandlightsaber_gen4`. One-hand
lightsaber accuracy is 75.

Worn after apply:

- One-hand gen3 lightsaber in the right hand. Template base 130–220 damage,
  speed 4.5, wounds 25, force cost 36, medium armour piercing. Crystal
  inventory 4/4: colour index 1, plus three tuned krayt pearls. Each pearl
  read back as damage 50, speed -0.6, force cost -9.9, wounds 4, sac -9 or
  -10, quality flawless, owner Varo's object id. Inserted, that is about
  280–370 damage, speed 2.7, wounds 37, force cost about 6. The blade
  equipped, which the server rejects while blade colour is 31.
- Padawan robe (`force_title_jedi_rank_02`). Skill mods
  `jedi_force_power_max` 250 and `jedi_force_power_regen` 10. Force maximum
  moved from 7150 to 7400 once it was worn, which is that 250.

The robe's arrangement also claims the shoes slot. A pair of boots already
there made the first equip fail; apply now moves that untagged item into
the bag first. Higher light robes need `force_rank_light_*`, which this
build does not grant, and their force mods are the same 250/10.

Three flawless pearls cost 1650 force (550 each). Colour crystals do not
spend force. Current force was refilled to his existing maximum between
pearls so the third tune could be paid; the maximum was not raised to do it.
After the robe, force was 7290/7400.

A two-hand or polearm saber would be a gen1 hilt today (one crystal slot,
template damage 70–160 or the polearm's own template numbers) because those
are the certs he has. Re-running apply after Master Lightsaber grants
`cert_onehandlightsaber_gen4` still keeps the gen3 hilt: a gen4 `giveItem`
is 0–0 damage, and three pearls on zero is worse than three pearls on
130–220. The gen4 experimental max, 160–270 before crystals, needs a weapon
setter or a min=max loot hilt.

### Jorn — Zabrak male, two-hand sword and fencer

Before, with the frog composite chest already on: strength 200 (base 500),
constitution 100 (base 400). That is the 300 health encumbrance of the frog
chest. After it was removed: strength 500, constitution 400, quickness 350,
stamina 350, focus 300, willpower 700, health 1200.

Worn after apply: katana, template 35–220 damage, speed 3, wounds 30, medium
armour piercing. The schematic ceiling is 20–208 at speed 3.1, and the loot
item stops at that ceiling, so the template is the higher deterministic
damage. `sword_02` (25–100, speed 3.1, no armour piercing) is in the bag for
fencing. Four stim A packs (power 100, 10 charges, medicine use 5). His
`healing_ability` is 5, so stim E (medicine use 40) is not usable.

Composite loot kept: chest, leggings, helmet, both biceps, left bracer.
Right bracer, boots and gloves had no roll that left every secondary at
half or more. Final secondaries: strength 343, constitution 243, quickness
213, stamina 213, focus 150, willpower 550. Health encumbrance of the kept
set is 157, action 137, mind 150. He can still wear it, and he is not back
at constitution 100.

### Neesh — Rodian male, rifleman

Before: health 1000, strength 450, constitution 300, quickness 650, stamina
750, focus 300, willpower 350. He has `cert_rifle_t21`.

Worn: T21, template 135–400 damage, speed 7, wounds 28, heavy armour
piercing. Schematic experimental max is 115–375, speed 6.5, wounds 29. Loot
ceiling is 110–360. Template damage is the best deterministic number.
Composite chest, leggings, helmet and left bicep. Final strength 306,
constitution 156, quickness 536, stamina 636, focus 170, willpower 220.
The other pieces failed the half-baseline test against constitution 300.

### Lyra — Twi'lek female, musician

Before: health 500, strength 300, constitution 550, action 1250, quickness
700, stamina 400, mind 900, focus 400, willpower 400.
`healing_music_mind` 100 from the skill boxes. An instrument has no quality
field, so nothing on the object raises that.

Worn: `dress_s05` and a slitherhorn in the right hand (`instrumentType` 2).
`getPlayableInstrument` reads `hold_r`. Nalargon (`instrumentType` 9) is in
the bag; it is a floor instrument, used by placing it and targeting it, and
it does not slot into the hand. `shoes_s01` is in the bag. The dress's
arrangement includes the shoes slot, so the shoes cannot be worn at the same
time. No armour: it would spend the secondaries she uses to perform.

### Shae — Twi'lek female, dancer

Same body pool as Lyra. `healing_dance_mind` 100. Worn: `dress_s05`. Shoes
are in the bag for the same arrangement clash. No instrument.

### Tolo — Bothan male, architect and merchant

No armour. In the bag: generic tool (complexity 15), structure tool
(complexity 20), the six survey tools (mineral, flora, gas, chemical,
solar, wind), and a structure station (complexity 100). The station's
ingredient hopper was created with `giveItem` and moved in with containment
4; it is no longer a loose bag item. `giveItem` on the station alone does
not create that child. The station stays in the inventory. Experimentation
uses a station the crafting session was given; placing this one in the
world is still a manual use of the item. Handheld tools work immediately and
are capped at complexity 15 or 20.

### Rask — Trandoshan male, Teras Kasi and pikeman

Before: health 1250, strength 800, constitution 800, quickness 350, stamina
350, focus 300, willpower 400. He has the vibrolance and vibroknuckler certs.

Worn: vibrolance, template 90–295 damage, speed 4, wounds 27, light armour
piercing, electricity. Vibroknuckler (30–130, speed 2.3, wounds 25) is in
the bag. Composite chest, leggings, helmet, left bicep, left bracer. No
boots or gloves. Final strength and constitution 588, quickness and stamina
232, focus 150, willpower 250.

### Mira — Mon Calamari female, doctor and combat medic

Before: health 600, strength 300, constitution 300, action 700, quickness
300, stamina 450, mind 1300, focus 800, willpower 650. `healing_ability` 100
and `combat_healing_ability` 100, so every pack below is inside her skill.

Her bag was one slot from full of the earlier starter stacks. Those starter
templates were removed first. She now carries:

| Pack | Count | Template power | Charges | Medicine use |
|---|---|---|---|---|
| Stim E, health and action | 2 | 1000 (schematic max) | 45 | 40, `healing_ability` |
| Enhance D: health, action | 2 each | 600 (schematic max 800) | 21 | 30 and 25 |
| Enhance D: constitution | 2 | 600 (schematic max 800) | 21 | 30 |
| Enhance D: strength, quickness, stamina | 2 each | 100 (schematic max 800) | 21 | 5 |
| Wound E, all six of those stats | 1 each | 100 (schematic max 400) | 10 | 5 |
| Cure disease A, cure poison A | 1 each | 200 | 10 | 55 |
| Revive | 1 | charges only; template sets no medicine use | 25 | schematic ease-of-use is 60 down to 30 |
| Ranged stim E, health and action | 2 | 900 (schematic max 1000) | 25 | 95, `combat_healing_ability` |

Worn: CDEF pistol, template 25–50, speed 3.5. That is the pistol her
marksman certs allow. Composite chest and leggings. Final strength and
constitution 152, quickness 164, stamina 314, focus 778, willpower 628.
The rest of the set had no roll that left strength and constitution at
half of 300.

`giveItem` uses the template `effectiveness` field. It does not apply
`experimentalMax`. Health, action and constitution D are 600 against a
schematic cap of 800. Strength, quickness and stamina D are still 100 in
the template even though the schematic cap is also 800. Wound E is 100
against a cap of 400. There is no medicine loot item to roll, and
`PharmaceuticalObject` is not `@lua`.

## Not created — human female weaponsmith and armorsmith

When she exists, the same pattern as Tolo: generic tool, weapon tool
(`toolType` 7, complexity 20), clothing tool (`toolType` 1, "Clothing and
Armor", complexity 20), weapon station and clothing station at complexity
100 with the hopper attached the same way, and the six survey tools. No
armour. She is the one who makes it.

## Still not a pure binding

The setters, `createChildObjects`, crystal `setDamage`, crafter id and name,
`forceGroupJoin` and `forceGroupLeave` are in the server change. These are
not:

1. **Applying a power-up.** `ApplyPowerupCommand` is the game path. It checks
   that the power-up is in the player's inventory, that the weapon matches
   the power-up's weapon class, and that the weapon is not a lightsaber.
   `WeaponObject::applyPowerup` only stores the pointer and removes the
   power-up from the world. Binding that method would skip the checks, so
   it is not exposed. `PowerupObject` is already `@lua` and still has
   `addPowerupStat`.
2. **Running a slice.** `SlicingSession` is the minigame and the skill check.
   `setDamageSlice`, `setSpeedSlice`, `setEffectivenessSlice` and
   `setEncumbranceSlice` are exposed and keep their existing clamps (the
   argument is a 0–0.5 bonus). `setSliced` sets the flag. RosterGear does
   not call them: the kit is the crafted cap, not a sliced weapon or the
   80-to-90 armour slice.
3. **Clearing weapon DoTs.** `addDot(type, attribute, strength, duration,
   potency, uses)` appends one DoT using the existing `addDot*` methods.
   There is no clear. A second apply would stack another copy, so RosterGear
   does not add DoTs.
4. **Chosen clothing or armour attachments as their own objects.**
   `addSkillMod(name, value)` calls `addSkillMod(SkillModManager::WEARABLE,
   ...)`. That writes a mod onto the weapon or armour piece. It does not
   create a socketed attachment item, and armour still stops at six mods.
   RosterGear does not pick mods; the kit does not name any. Random loot
   attachments are still rolled only inside `createLoot` at process start.
5. **`validateCrystalStats`.** An inverted min/max (speed, force cost, HAM
   sac) still fails the range check and can be rerolled. Apply writes the
   caps after `tuneCrystal`, so the reroll does not stick. The comparison
   itself is unchanged.
6. **A nine-piece composite set on a 300 secondary.** The legitimate
   encumbrance sum is 309 health and 309 mind. Equip stops at the piece the
   game rejects. That is the crafted ceiling, not a missing setter.
