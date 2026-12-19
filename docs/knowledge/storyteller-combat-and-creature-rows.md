# Storyteller combat depends on ownership and the creature row

**The fact.** Storyteller deployment stamps `storytellerid`. Combat with a tagged NPC checks
matching session membership on the player, including the owner of a pet or beast when applicable.
The combat-results path returns before quest kill credit and combat XP. The loot path skips
cash for tagged NPCs and goes on to its item-loot checks.

**How it was found.** `script/library/storyteller.java:326–373,1145–1176,1178–1274`
assigns the tag, stores story membership as a script var and checks combat.
`script/ai/ai.java:500–516` gates aggro. `script/library/xp.java:728–749,835–842`
shows the early return and subsequent awards. `script/library/loot.java:136–147`
shows the separate cash and item paths. The 93 combat and flavor token rows in
`datatables/item/master_item/storyteller_item.tab:3–1739` resolve to 93 rows in
`datatables/mob/creatures.tab` (column names at :1, for example :5045, :5047, :5803–5809).
Their base levels are 1 except for the level-100 vendor. All 93 leave `lootTable`,
`lootList`, `collectionLoot` and `chronicleLootChance` empty. The `death_blow` column has
42 `yes` entries and four `instant` entries. For example, the two Tusken raiders differ in
level, social group and loot fields (`datatables/mob/creatures.tab:5045,5434`).

**What it means for us.** Choose ordinary mobiles for general scene fights and world NPCs.
The direct spawn path uses the mobile row without adding `storytellerid`. At level zero
`world` uses the row's base level, while `scene` defaults to the player's level
(`script/gm/gm_world.java:68–104`, `script/gm/gm_bridge_player.java:1031–1069`).
Scene toughness changes the difficulty objvar, health and weapon damage. The token also
reinitializes the creature and calls the native setter, which changes engine difficulty
(`script/gm/gm_bridge_player.java:1083–1116`,
`script/systems/storyteller/npc_difficulty_token.java:40–58`,
`src:engine/server/library/serverScript/src/shared/ScriptMethodsNpc.cpp:659–675`).
The exact loot, XP, deathblow and logout behavior in play is *unverified* for this study.
