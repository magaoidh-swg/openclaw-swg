# Pre-CU builds for the roster

One build per role, each inside the 250 skill point cap. Skill names are the
internal names Core3 grants. `Roster:apply` surrenders obsolete boxes first
(higher boxes before the boxes they require), then grants the build. It is
safe to run again.

## Where the numbers come from

The live server loads `datatables/skill/skills.iff`. In Tower's TRE list the
first archive that contains that file is `patch_14_00.tre`. That table is what
`SkillManager` keeps in memory: name, point cost, prerequisites, commands,
abilities and skill mods.

Every cost, prerequisite and mod below was read from that file. The same
numbers were then read back from the running process with
`LuaSkillManager:getSkill` (`getSkillPointsRequired`, `getSkillsRequired`) for
the novice and master boxes these builds depend on. They matched, including
`science_doctor_novice` requiring `science_medic_master` and
`combat_rifleman_novice` requiring only `combat_marksman_rifle_04`.

Skill mods on the characters were read with `getSkillMod` before the respec.
Varo's old totals (melee defense 115, saber block 10, one-hand saber speed 75,
Force pool 7150) matched the sum of his old boxes. Jorn's two-hand accuracy
135 and Neesh's rifle accuracy 170 matched too.

Combat rules cited below are from this Core3 branch (`origin/magaoidh`):

- Defense, before the cap, is player level plus the defense mod. The cap is
  125. `private_defense` and squad-leader group defense are added after the
  cap, and only matter against the attacks those paths cover.
- Hit chance starts at 75% when accuracy equals defense. Fifty points of
  advantage is already 100%. Further accuracy does nothing against that
  target.
- Attack speed is `(1 - speedMod/100) * speedMultiplier * weaponSpeed`, and
  the result cannot go below 1.0 second. At speed 100 the multiplier is zero,
  so more speed does not swing faster.
- `saber_block` is the percent chance to ricochet a ranged or heavy attack
  while a lightsaber is in hand. It is a separate roll from the defense cap.
- Force Armor reduces non-Force damage (`force_armor` 45 for Armor 2, 25 for
  Armor 1) and spends Force on the amount absorbed. Force Shield, Force
  Feedback and Force Absorb run only on Force attacks.
- Force regeneration is 5 Force per tick, and the tick is `50 / jedi_force_power_regen`
  seconds (three times that fast while meditating). The pool size is
  `jedi_force_power_max`.
- Doctor buff and wound power scale with `healing_wound_treatment` and are
  not capped in the heal command. `healing_ability` is the gate for which
  pack the doctor may use, not a multiplier.
- Mind buffs from a performance cap at 125. Wound and battle-fatigue heals
  scale with the wound and shock mods of the performance that is actually
  running. A musician's dance mods do nothing while they are playing.
- Structure experiment rolls use `structure_experimentation` and
  `structure_assembly`. Assembly above 100 only reduces failure, and that
  reduction caps at 5, which needs assembly 135. These trees stop at 100.
  `general_assembly` is a different mod and is not what a structure schematic
  asks for.

Player level is `min(25, private_<weapon>_combat_difficulty / 100 + 1)`,
plus `private_jedi_difficulty` when the equipped weapon is a lightsaber. It
is stored when a skill is granted. Equipping a weapon does not recalculate
it. Measured after this respec: Varo 25, Jorn 25, Neesh 25, Lyra 1, Shae 1,
Tolo 1, Rask 25, Mira 2. Varo was 1 before the lightsaber boxes were granted.
All eight are privileged, so learning a Force box skips
`VillageJediManager:canLearnSkill`. Surrender does not. The running
manager name is `VillageJediManager`.

`foo_line_01..04` means the four boxes in order, with the per-box costs in
that order.

| Tree | Novice | Each line, boxes 01-04 | Master | Full tree |
|---|---|---|---|---|
| Starting profession | 15 | 2+3+4+5 = 14 | 6 | 77 |
| Elite profession | 6 | 5+4+3+2 = 14 | 1 | 63 |
| Image Designer | 6 | 4+3+2+1 = 10 | 1 | 47 |
| Politician | 0 | 0 | 0 | 0 |
| Jedi discipline | 8 | 8+6+4+2 = 20 | 1 | 89 |
| Force Sensitive box | 0 for novice | 1 each |  |  |

---

## 1. Varo, Jedi tank: 250

The old build was Master Defender, Master Enhancements, lightsaber novice
plus the one-hand line, healing novice plus the damage line, and 16 Force
Sensitive boxes. That spent 250. It is a bad tank.

What was wasted:

- Saber block was 10. Master Lightsaber is 85. Most shots at a tank are
  ranged, and block is a percent roll that ignores the defense cap.
- One-hand speed was 75, so specials still took longer than the 1.0 second
  floor. Master Lightsaber puts one-hand, two-hand and polearm saber speed at
  100, which is the floor. The old Force Sensitive melee speed (+12) sits on
  top of that and cannot make a swing faster. Those four points stay, because
  the running Jedi manager will not give them back. See below.
- Master Enhancements bought Force Run, Force Speed, the resist toggles and
  Force Shield. Force Speed does not help once saber speed is 100. Force
  Shield, Feedback and Absorb do not reduce creature damage. The boxes that
  do are Enhancements novice (`forceAbsorb1` is unused against creatures, but
  the novice is the prerequisite) and the protection line, which ends at
  `forceArmor2` (45% of non-Force damage, 0.3 Force per point absorbed,
  against 0.5 and 25% for Armor 1).
- The Force pool did not justify the rest of Enhancements. Swapping those
  lines for the rest of Master Lightsaber leaves the pool at 7150 and
  regeneration at 65, the same as before.

Defender stays mastered. Granting the lightsaber boxes recalculated his
level to 25 (it was 1 before, with no lightsaber difficulty on the equipped
weapon). Defense is level plus the mod, capped at 125, so melee defense is
useful up to 100. Defender alone is 95. The first Force Sensitive melee
defense box adds the last 5. The other three (+15) are past the cap. They
stay for the same reason as the speed line: `VillageJediManager` refuses to
surrender a `force_sensitive` box while he holds `force_title_jedi_rank_02`
and knows 24 or fewer Force Sensitive boxes. He has 16. Rank 02 itself
cannot be surrendered under that manager either, so the seven points cannot
be moved. Ranged defense 95 plus level 25 is 120, still under the cap, so
that line is real. One-hand accuracy is 100 from the lightsaber tree, and
the four melee-accuracy boxes add 12 more, which still moves hit chance.
Healing is the damage line through `healAllSelf2`. Mira is the group
healer; this is the tank's own refill when Armor has spent the Force pool.

| Boxes | Cost |
|---|---|
| `force_title_jedi_novice`, `force_title_jedi_rank_01`, `force_title_jedi_rank_02` | 0 |
| Master Lightsaber (novice, one-hand, two-hand, polearm, technique, master) | 89 |
| Master Defender | 89 |
| `force_discipline_enhancements_novice` + protection `01..04` | 8+20 = 28 |
| `force_discipline_healing_novice` + damage `01..04` | 28 |
| Force Sensitive reflexes novice + melee defense `01..04` + ranged defense `01..04` | 8 |
| Force Sensitive prowess novice + melee accuracy `01..04` + melee speed `01..04` | 8 |
| **Total** | **250** |

Two-hand and polearm saber accuracy are unused while he holds the one-hand
saber. Those lines are the gate for Lightsaber master, and each box also
adds Force pool and regeneration. That is the same Force he used to buy with
the Enhancements lines that did not mitigate creature damage.

Resulting mods, read back after the grant: saber block 85, lightsaber
toughness 55, one-hand accuracy 100, one-hand speed 100, melee defense 115
(100 of it counts at level 25), ranged defense 95, Force defense 100, state
defense 65, Jedi toughness 45, melee accuracy 12, melee speed 12 (no effect
on top of saber speed 100), Force 7150, regeneration 65.

- **Keep up:** `forceArmor2`. `forceArmor1` is the weaker buff and Armor 2
  replaces it.
- **Attack:** `saber1hFlurry2`, `saber1hFlurry`, `saber1hComboHit3`,
  `saber1hHeadHit3`, `saber1hHit3`, `saber1hHit1`.
- **Self:** `healAllSelf2`, `healHealthSelf2`, `healActionSelf2`,
  `healMindSelf2`.
- **Not taken:** Force Shield, Force Speed, Force Run, the resist line,
  healing other people, and the Powers tree. The damage dealer is the
  owner's Jedi. `avoidIncapacitation` comes with Defender master.

The Enhancements lines that were not protection did surrender. The speed
line did not. A probe against the running state got
`jediManagerName=VillageJediManager` and `canSurrenderSkill` false for
`force_sensitive_combat_prowess_melee_speed_04`, with Force Sensitive count
16 and rank 02 present. Learning new boxes still worked because the
character is privileged. Surrender of Force Sensitive boxes does not use
that bypass.

## 2. Jorn, two-hand swordsman and fencer: 246 (4 free)

The second tree is Fencer, not Pikeman. Rask is already the pikeman. Fencer
is also the defense tree: it adds 74 melee defense and 69 ranged defense.
With Master Brawler (7) and Master Swordsman (20), melee defense is 101.
Jorn's level is 25, so 101 + 25 = 126, one point past the cap. Pikeman would
add 30 melee defense instead of 74 and would duplicate Rask.

Master Brawler stays. Swordsman needs `combat_brawler_2handmelee_04`, Fencer
needs `combat_brawler_1handmelee_04`, and Brawler master (berserk, warcry,
intimidate) needs all four lines. The unarmed and polearm accuracy on those
lines does not help a sword. They are the cost of the master box.

The injury lines are self-stims between Mira's heals. `healing_ability` from
Medic novice is 5, which is enough for stims whose `skillmodmin` is 5 (the
A and B templates) and not enough for a stim E (up to 50). Injury treatment
75 and injury speed 75 are the speed and the injury commands (`healDamage`,
`quickHeal`, `firstAid`), not a higher medicine gate.

| Boxes | Cost |
|---|---|
| Master Brawler | 77 |
| Master Swordsman | 63 |
| Master Fencer | 63 |
| Medic novice + injury `01..04` + injury speed `01..04` | 43 |
| **Total** | **246** |

Live before this pass: melee defense 101, two-hand accuracy 135. That is
Brawler 55 plus Swordsman 80. Two-hand speed is 80, under the floor, and no
other tree adds `twohandmelee_speed`.

- **Two-hand:** `melee2hLunge2`, `melee2hArea3`, `melee2hSweep2`,
  `melee2hSpinAttack2`, `melee2hHeadHit3`, `melee2hMindHit2`, `melee2hHit3`.
- **If he swaps to the one-hand sword:** `melee1hBlindHit2`,
  `melee1hDizzyHit2`, `melee1hHealthHit2`, `melee1hHit3`.
- **Buffs and heal:** `berserk2`, `warcry2`, `intimidate2`, `taunt`,
  `centerOfBeing`, `healDamage`, `quickHeal`.

## 3. Neesh, rifleman and squad leader: 246 (4 free)

Rifleman only needs `combat_marksman_rifle_04`. The pistol line, the carbine
line and Marksman master are still in the build. Pistol and carbine accuracy
do nothing for a rifle. Marksman master requires all four lines, and the
master box is +10 rifle accuracy, +5 rifle speed and +5 ranged defense. The
pistol and carbine `_04` boxes add 2 ranged defense each. Rifle speed ends
at 95. With the rifle specials' speed multiplier of 2.0, that is already
under the 1.0 second floor for a weapon of a few seconds, so the +5 speed
is the weak part. The +10 accuracy and +9 defense are under the caps
(accuracy has no hard cap; ranged defense 87 + level 25 = 112). Thirty-four
points with nowhere else to put them would buy less. There is no second
elite tree that raises `rifle_accuracy`.

Squad Leader stays. It is the group's only accuracy and defense buff, and
`private_group_` defense is applied after the 125 cap. The scout movement
and camp lines are the prerequisite (`outdoors_squadleader_novice` needs
both, plus `combat_marksman_support_04`). Camp's harvesting mods are unused.
They are the price of the buffs.

| Boxes | Cost |
|---|---|
| Master Marksman | 77 |
| Master Rifleman | 63 |
| Scout novice + movement `01..04` + camp `01..04` | 43 |
| Master Squad Leader | 63 |
| **Total** | **246** |

Live before this pass: rifle accuracy 170, rifle speed 95, ranged defense
87, level 25.

- **Damage:** `sniperShot`, `surpriseShot`, `headShot3`, `mindShot2`,
  `strafeShot2`, `flurryShot2`, `concealShot`.
- **States:** `startleShot2`, `flushingShot2`.
- **Group:** `volleyFire`, `steadyaim`, `formup`, `rally`, `boostmorale`,
  `retreat`.

## 4. Lyra, musician: 106 (144 free)

She only plays. Dance mods are not read while a song is running, and Image
Designer changes hair and body, which this bot does not do. The old shared
build spent the last 144 points on Master Dancer, the dance and hairstyle
lines, Entertainer master and Master Image Designer.

Musician novice needs `social_entertainer_music_04` and
`social_entertainer_healing_04`. It does not need the dance line. Entertainer
master adds 10 music wound and 10 music ability, but it requires the dance
and hairstyle lines as well (34 points for +10 wound). Music ability without
that master box is 90, and flourish cooldown is already at its 2 second
floor there (`5 - ability/30`). The extra ability does not shorten
flourishes. The dance line itself adds dance mods only.

| Boxes | Cost |
|---|---|
| Entertainer novice + music `01..04` + healing `01..04` | 15+14+14 = 43 |
| Master Musician | 63 |
| **Total** | **106** |

Mods from the build: music mind 100 (the cap is 125, and nothing else in
these trees grants it), music shock 100, music wound 85, music ability 90.
Lyra's Twi'lek species box adds 5 wound and 5 shock on top. That box costs
0 and is not surrendered.

Shae dances in the same room. A listener gets Lyra's music heal and Shae's
dance heal as two performances. Putting both trees on one character does not
let her do both, and it does not make Shae's dance stronger.

- **Perform:** `startMusic` with a granted song (`starwars1` through
  `starwars4`, `rock`, `folk`, `ballad`, `funk`, `waltz`, `jazz`,
  `virtuoso`). The profile uses `starwars1`, granted by the music line.
- **Flourish:** `flourish` 1 through 8.
- **Stop:** `stopMusic`.

## 5. Shae, dancer: 106 (144 free)

The mirror of Lyra. Dancer novice needs the dance line and the healing line.
The music tree does not add dance mind, shock or ability.

| Boxes | Cost |
|---|---|
| Entertainer novice + dance `01..04` + healing `01..04` | 43 |
| Master Dancer | 63 |
| **Total** | **106** |

Dance mind 100, shock 100, wound 85, ability 90. The same Twi'lek box adds
15 dance wound and 15 dance shock. Mind is still 100, under the 125 cap,
and there is no further dance-mind box.

The 144 free points are not spent on Image Designer or on Lyra's songs.
Doctor would fit and the bot would never cast it: the profile only performs.

- **Perform:** `startDance` with a granted dance (`basic`, `basic2`,
  `rhythmic`, `rhythmic2`, `formal`, `popular`, `poplock`, `lyrical`,
  `exotic`, `exotic4`, and the others on the dance line and the knowledge
  line). The profile uses `basic`.
- **Flourish:** `flourish` 1 through 8.

## 6. Tolo, architect: 183 (67 free)

Architect novice needs `crafting_artisan_engineering_04` only. Merchant
novice needs `crafting_artisan_business_04` only. Structure schematics use
`structure_assembly` and `structure_experimentation`, both 100 from Master
Architect. The domestic line and Artisan master add `general_assembly` and
clothing customization. Artisan master itself grants no mods. Domestic is
surrendered.

Survey stays at 100 so he can find resources. Merchant stays so the crates
have a vendor: hiring 100, vendor item limit 4000. Politician is 0 points
and is what places a city hall and the city terminals. An architect is who
can build those structures.

| Boxes | Cost |
|---|---|
| Artisan novice + engineering `01..04` + business `01..04` + survey `01..04` | 15+14+14+14 = 57 |
| Master Architect | 63 |
| Master Merchant | 63 |
| Master Politician | 0 |
| **Total** | **183** |

A fourth elite tree is 63 points and does not fit in the 67. Weaponsmith and
Armorsmith are the ninth character, not this one. `general_assembly` 60 from
the engineering line is the prerequisite's side effect. It is not the
structure roll.

- **Craft and place:** `survey`, `sample`, `placeStructure`.
- **City:** `grantZoningRights`, `place_cityhall`, `installMissionTerminal`,
  `recruitSkillTrainer`.
- **Vendor:** `place_merchant_tent`.

## 7. Rask, Teras Kasi and pikeman: 246 (4 free)

Both weapons stay. The polearm rotation is what he swings today; Teras Kasi
is the unarmed set (`meditate`, `powerBoost`, `forceOfWill`,
`unarmedKnockdown2`) when he is on knuckles. Unarmed accuracy from the Teras
Kasi tree does not add to polearm accuracy, and polearm accuracy does not
add to unarmed. Each tree is there for its own weapon.

Master Brawler is the same prerequisite shape as Jorn. Melee defense from
the three combat trees is 97. His level is 25. The live melee defense was
107, which is that 97 plus the Trandoshan species box (+10). 107 + 25 = 132,
so 7 points of defense sit past the cap. Removing a tree to claw those 7
back would drop either the pike or the Teras Kasi set. They stay.

The 43 points that used to sit empty are the same Medic injury lines as
Jorn, with the same limit: medicine use 5, so stim A and B, not stim E.

| Boxes | Cost |
|---|---|
| Master Brawler | 77 |
| Master Teras Kasi | 63 |
| Master Pikeman | 63 |
| Medic novice + injury `01..04` + injury speed `01..04` | 43 |
| **Total** | **246** |

- **Polearm:** `polearmLunge2`, `polearmArea2`, `polearmStun2`,
  `polearmSweep2`, `polearmHit3`.
- **Unarmed:** `unarmedKnockdown2`, `unarmedHit3`, `meditate`,
  `powerBoost`, `forceOfWill`.
- **Buffs and heal:** `taunt`, `berserk2`, `warcry2`, `centerOfBeing`,
  `healDamage`, `quickHeal`.

## 8. Mira, doctor and combat medic: 232 (18 free)

`healing_ability` from Master Medic and Master Doctor is 100. That is the
whole gate those two trees give, and it is enough for the packs she uses.
The D enhance pack's `skillmodmin` experiments from 100 down to 70, so the
hardest D pack still requires 100 and a better roll requires less. Stim E
experiments from 50 down to 35. Wound packs sit at 5. There is no pack in
these templates that asks for more than 100, and there is no other tree
that adds `healing_wound_treatment` past the 100 she already has. Buff and
wound power scale with that 100 and are not capped in the command.

Combat Medic stays. The doctor profile calls `healMind`, which is
`science_combatmedic_healing_range_speed_04`, and it throws damage grenades
with `healDamage`. Grenade range is the pack's range plus
`healing_range / 100 * 14`. At 100 that is +14 meters. Mind heal amount
uses `combat_medic_effectiveness`, also 100. `combat_healing_ability` is
100. Grenade A's `skillmodmin` is only 1 to 5, so the ability gate is not
why the tree is here. The medicine-crafting line's assembly mods are unused
(she does not craft) and are the prerequisite for Combat Medic master,
which is the last +25 effectiveness, range and combat healing ability.

Doctor novice on this server requires `science_medic_master`. Combat Medic
novice requires that and `combat_marksman_support_04`. Marksman novice plus
the support line is the whole ranged prerequisite. The pistol, rifle and
carbine lines are not taken.

| Boxes | Cost |
|---|---|
| Master Medic | 77 |
| Master Doctor | 63 |
| Marksman novice + support `01..04` | 29 |
| Master Combat Medic | 63 |
| **Total** | **232** |

The spare 18 points do not buy another point of `healing_ability` or
`healing_wound_treatment`. A pistol line would add pistol accuracy for the
basic attack in her rotation. Healing is the job, so those points stay free.

- **Buff:** `healEnhance` (health, strength, constitution, action,
  quickness, stamina).
- **Damage:** `healDamage` with a stim in melee, or a grenade inside the
  pack range plus 14 meters.
- **Wounds and states:** `healWound`, `healState`, `curePoison`,
  `cureDisease`.
- **Mind and revive:** `healMind`, `revivePlayer`.
- `applyPoison` and `applyDisease` come with the range line. The profile
  does not use them.

## 9. Not created yet: weaponsmith and armorsmith

Both novices require only `crafting_artisan_engineering_04`. The tight build
is Artisan novice, the engineering line, the survey line, Master Weaponsmith
and Master Armorsmith: 15+14+14+63+63 = 169. Domestic, Artisan master and
Merchant are not required for the weapon and armor rolls. Add Merchant (63)
if this character also sells, which fits in 232. That character is not in
`Roster.lua` until it exists.

## Unverified

- Swing timers were not measured in combat. The 1.0 second floor and the
  speed multipliers are the combat code and the command scripts.
- How Core3's AI picks a target. Jedi still have no taunt. `forceArmor2`
  does not generate threat by itself.
- `Roster:check` lists language and species boxes as extra. They cost 0
  and are not surrendered. Measured: Varo `species_human`, Jorn
  `species_zabrak`, Neesh `species_rodian`, Lyra and Shae `species_twilek`,
  Tolo `species_bothan`, Rask `species_trandoshan`, Mira `species_moncal`.
- Whether a listener in the cantina is in range of both performances at
  once. The heal itself is per performer. The entertainer profile does not
  form a band yet.
