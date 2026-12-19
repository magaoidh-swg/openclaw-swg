# Loot rolls follow more than one table

**The fact.** The game uses a loot type table to choose an item table, then picks a row from that table.
An entry in the item table can point to another item table and column. Required drops in
the outer table are made in addition to the rolls. Vendor junk and coins can be objects.
The result of the native gameplay roll is a boolean.

**How it was found.** `library/loot.java`, `makeLootInContainer` (1131–1182) and `createLootItem` (1219–1287),
show the two random choices, nested references, required items and the no-op resource case.
`datatables/loot/loot_types/creature/creature_21_30.tab` has 18 vendor-junk choices in 24
outer rows. `creature/krayt_dragon_high.tab` has five in ten, with saber crystals and pearls
in the other rows. `treasure/treasure_21_30.tab` reaches collectible rows. The same-band map
uses that treasure table when the player opens its drum
(`systems/treasure_map/base/dummy_treasure_drum.java`, 240).

**What it means for us.** Direct grants use a reviewed set of tables and columns. The service checks every reachable
outcome with the gift rules and reserves the largest value for each roll. The bridge must
return the inventory difference even if a roll fails partway. Dev-stack delivery and the
distribution of drops in play are unverified.
