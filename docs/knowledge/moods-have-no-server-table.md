# The game's server data has no table of every animation mood, and its names are in binary files

**The fact.** A character's animation mood (`npc_sitting_chair`, `nervous`) is a name of the client's
animation data. The server's data tables use moods and do not list them. Two places name some:

- the building spawn tables, columns `mood` and `animation_mood`
  (`sku.0/sys.server/compiled/game/datatables/spawning/building_spawns/` in
  [swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc)): how a placed character stands or sits;
- the moods a storyteller's actor offers
  (`sku.0/sys.server/compiled/game/datatables/event_perk/npc_actor_moods.tab`).

Read at commit `447020a49bcc0bfa3fe21046c97511975ee06449` of the fork, the two give 56 moods: 8 poses
and 48 moods of an actor.

The player-facing name of a creature, a buff, an experience type or a lair is in the game's string
files (`.stf`), which are binary; this service reads none of them for these names (it reads two others: a
quest's title and a war region's name, with `parseStf`). An item is the exception: its name is
the `string_name` column of `datatables/item/master_item/master_item.tab`.

**What it means for us.**

- The Bearing select of a character entry offers the 56 moods, shipped with the service in
  `packages/core/game-lists.generated.ts` (made by `scripts/game-lists.mjs`). A mood outside the list is
  not refused: it is saved and said to be not checked, because the list is not the whole set.
- A select shows an item under the game's own name, and every other kind under its id made readable
  (`tusken_raider` as "Tusken raider"), with the id on a second line (`readable` in
  `packages/core/catalog.ts`).
- A full list of moods, or a creature's real name, would need a bridge verb or the client's files.
  Neither is in this product.

**How it was found.** For issue #432 the fork was read with `gh api`: GitHub's code search does not
index it, so `gh search code` answers nothing. List the tree
(`gh api "repos/magaoidh-swg/swgsource-dsrc/git/trees/magaoidh?recursive=1"`, which is cut short: ask a
folder's own tree for the rest) and fetch a file by its path with `?ref=magaoidh`.
