# Which war regions and which resource classes the game really has

**The fact.** Two lists a form must not ask a person to type are kept in tables the game ships.

- **War score: `gcw_score_category.tab`**, one row a category (186 rows). A region a side holds is
  a row with `GcwRegionDefender` 1 (148 rows), named `gcw_region_<planet>_<number>`
  (`gcw_region_tatooine_9`); its planet is `RegionPlanet`. The other rows are not regions:
  `<planet>_pve`, `<planet>_pvp` and the `space_*` rows are score categories with
  `GcwRegionDefender` 0.
- **`RegionPlanet` is empty on 18 region rows**, one or two a planet: the planet's "Uncontested
  Region" (`gcw_region_tatooine_13`), which is the category the game counts a planet's ground under
  when no region covers the spot, and its "System" (`gcw_region_tatooine_12`, "Tatoo System"), the
  same for its space zone. Their planet is only in a `GcwGroup` column, written `<planet>` or
  `<planet>:<weight>`, beside `galaxy`. They are not on the planetary map and have no place on the
  ground: each of the other 130 regions is a circle (centre and radius) in
  `datatables/region/region_<planet>.tab`, and these 18 have no row there.
- **The game has a name for every category, in its string file `gcw_regions`**: the server's copy
  is `serverdata/string/en/gcw_regions.stf` (binary, 235 strings). `gcw_region_tatooine_9` is
  "Tatooine Bestine", `gcw_region_naboo_1` "Naboo Theed", `tatooine_pvp` "Tatooine Player vs.
  Player". All 186 rows of the table are named there. **A name is not unique**: three regions of
  Dantooine (3, 9 and 12) are each "Dantooine Dantari Village".
- **Resource classes: `resource_tree.tab`**, one row a class, the tree drawn by which of the
  `CLASS 1` to `CLASS 8` columns holds the name. The game makes resource types only of the leaves (a
  row whose next row is not deeper): `iron` is a heading, `iron_kammris` is a class a type can be
  of. A leaf marked `Recycled` is what a recycler makes and does not spawn. That leaves about 700
  classes of the table's 847 rows, most of them a class of one planet (`fiberplast_tatooine`).

**How it was found.** Read in the fork
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc) at commit `447020a49`:
`sku.0/sys.server/compiled/game/datatables/gcw/gcw_score_category.tab` (columns `CategoryName`,
`CategoryScoreWeight`, `RegionPlanet`, `GcwRegionDefender`, `NotifyOnPercentileChange`, `GcwGroup1`
to `GcwGroup5`, `Comment`; Windows line endings) and
`sku.0/sys.shared/compiled/game/datatables/resource/resource_tree.tab`. Neither was tried in game
for this note: that a type is made only of a leaf is read from the table's shape and from the
classes the resource report has shown, *unverified* in the engine's source.

The names: the table's own comment, on its first data row, says "CategoryName is used as the name
in the stf file and as part of the objvar name"; the game's scripts print a region with
`localize(new string_id("gcw_regions", <category>))` (`script/library/guild.java:1668`,
`script/terminal/terminal_city.java:1024`, `script/player/player_utility.java:3339`); and the file
is `string/en/gcw_regions.stf` in the fork
[swgsource-serverdata](https://github.com/magaoidh-swg/swgsource-serverdata) at commit `954507006`,
decoded with `parseStf` and compared with the table row by row. The two rows without a planet: the
engine sets them as each planet's default category (`Pvp.cpp:1346` to `:1363` in
[swgsource-src](https://github.com/magaoidh-swg/swgsource-src),
`engine/server/library/serverGame/src/shared/pvp/`; the same lists in `script/library/gcw.java:93`).
The circles: `datatables/region/region_tatooine.tab:341` to `:351`. *Unverified*: that a running
game's main folder holds `serverdata/string/en/gcw_regions.stf` as the fork does; a quest's title is
read from the same folder ([the note on quest items](a-quest-item-is-what-a-task-gives.md)).

**What it means for us.**

- `parseWarRegions` (`packages/core/world.ts`) and `parseClasses` (`packages/core/resources.ts`)
  read the two tables; `GET /api/war-regions` and `GET /api/resources/classes` give them to the
  pages. Both answer an empty list with `problem`, in words, on a server with no game.
- Code that reads only `RegionPlanet` loses regions: take the planet from the `GcwGroup` columns
  when it is empty.
- **A region is shown by the game's own name, and saved by its id.** `warRegions`
  (`drivers/swg-source/server.ts`) reads the string file where it reads the table (as base64,
  parsed by `parseStf` in `drivers/swg-source/quest-items.ts`) and gives each row its `label`. The
  arc form's select shows the name with the id as its second line, because a name can stand for
  three regions; a line about a world change reads "Tatooine Bestine (gcw_region_tatooine_9)"
  (`regionWords`). A game whose string file cannot be read lists its regions by id, and is asked for
  the names again after five minutes. No name is made up or derived.
- A name of the game's that seems to be "only in the client" may be in the server's copy of the
  string files: look in `serverdata/string/en/` before saying it cannot be read.
- **The service checks a war region by its shape only** (`checkWorldSpec`): a region that is not in
  the table is accepted on save, and found wrong when the phase begins. The arc form is stricter
  while it has the list.
- **No list exists yet** for experience types, buffs, items, creatures, object templates and lair
  types: the names check answers for one name on save (`drivers/swg-source/names.ts`), and nothing
  lists them. A form can only check their shape (#432).
