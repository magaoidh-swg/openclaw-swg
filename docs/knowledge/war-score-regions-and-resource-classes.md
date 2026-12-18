# Which war regions and which resource classes the game really has

Two lists a form must not ask a person to type, and where the game keeps them. Read in the fork
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc); neither was tried in game for
this note.

## War score: `gcw_score_category.tab`

`sku.0/sys.server/compiled/game/datatables/gcw/gcw_score_category.tab`, one row a category. Its
columns: `CategoryName`, `CategoryScoreWeight`, `RegionPlanet`, `GcwRegionDefender`,
`NotifyOnPercentileChange`, `GcwGroup1` to `GcwGroup5`, `Comment`. The file has Windows line endings.

- **A region of a planet is a row with `GcwRegionDefender` 1**, named `<planet>_<number>`
  (`tatooine_12`). Its planet is `RegionPlanet`.
- **`RegionPlanet` is empty on some region rows** (seen: `tatooine_12`, `tatooine_13`). Their planet
  is then only in a `GcwGroup` column, written `<planet>:<weight>`; `galaxy:<weight>` stands beside it.
  Code that reads only `RegionPlanet` loses those regions.
- **Other rows are not regions**: `<planet>_pve`, `<planet>_pvp`, the `space_*` rows. They are score
  categories and have `GcwRegionDefender` 0.
- **The names players see are not in this table.** They are client strings (`.stf`, binary), which
  the service does not read: a list made from this table shows `tatooine_12`. *Unverified*: which
  string file holds them.

## Resource classes: `resource_tree.tab`

`sku.0/sys.shared/compiled/game/datatables/resource/resource_tree.tab`, one row a class, the tree
drawn by which of the `CLASS 1` to `CLASS 8` columns holds the name.

- **The game makes resource types only of the leaves**: a row whose next row is not deeper. `iron`
  is a heading; `iron_kammris` is a class a type can be of.
- **A leaf marked `Recycled` is what a recycler makes**, not something that spawns.
- That leaves about 700 classes of the table's 847 rows, most of them a class of one planet
  (`fiberplast_tatooine`).

## What it means for us

- `parseWarRegions` (`packages/core/world.ts`) and `parseClasses` (`packages/core/resources.ts`)
  read the two tables; `GET /api/war-regions` and `GET /api/resources/classes` give them to the
  pages. Both answer an empty list with `problem`, in words, on a server with no game.
- **The service checks a war region by its shape only** (`checkWorldSpec`): a region that is not in
  the table is accepted on save, and found wrong when the phase begins. The arc form is stricter
  while it has the list.
- **No list exists yet** for experience types, buffs, items, creatures, object templates and lair
  types: the names check answers for one name on save (`drivers/swg-source/names.ts`), and nothing
  lists them. A form can only check their shape (#432).
