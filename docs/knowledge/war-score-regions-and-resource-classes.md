# Which war regions and which resource classes the game really has

**The fact.** Two lists a form must not ask a person to type are kept in tables the game ships.

- **War score: `gcw_score_category.tab`**, one row a category. A region of a planet is a row with
  `GcwRegionDefender` 1, named `<planet>_<number>` (`tatooine_12`); its planet is `RegionPlanet`.
  **`RegionPlanet` is empty on some region rows** (seen: `tatooine_12`, `tatooine_13`): their planet
  is then only in a `GcwGroup` column, written `<planet>:<weight>`, beside `galaxy:<weight>`. The
  other rows are not regions: `<planet>_pve`, `<planet>_pvp` and the `space_*` rows are score
  categories with `GcwRegionDefender` 0.
- **The names players see for a region are not in that table.** They are client strings (`.stf`,
  binary). *Unverified*: which string file holds them.
- **Resource classes: `resource_tree.tab`**, one row a class, the tree drawn by which of the
  `CLASS 1` to `CLASS 8` columns holds the name. The game makes resource types only of the leaves (a
  row whose next row is not deeper): `iron` is a heading, `iron_kammris` is a class a type can be
  of. A leaf marked `Recycled` is what a recycler makes and does not spawn. That leaves about 700
  classes of the table's 847 rows, most of them a class of one planet (`fiberplast_tatooine`).

**How it was found.** Read in the fork
[swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc):
`sku.0/sys.server/compiled/game/datatables/gcw/gcw_score_category.tab` (columns `CategoryName`,
`CategoryScoreWeight`, `RegionPlanet`, `GcwRegionDefender`, `NotifyOnPercentileChange`, `GcwGroup1`
to `GcwGroup5`, `Comment`; Windows line endings) and
`sku.0/sys.shared/compiled/game/datatables/resource/resource_tree.tab`. Neither was tried in game
for this note: that a type is made only of a leaf is read from the table's shape and from the
classes the resource report has shown, *unverified* in the engine's source.

**What it means for us.**

- `parseWarRegions` (`packages/core/world.ts`) and `parseClasses` (`packages/core/resources.ts`)
  read the two tables; `GET /api/war-regions` and `GET /api/resources/classes` give them to the
  pages. Both answer an empty list with `problem`, in words, on a server with no game.
- Code that reads only `RegionPlanet` loses regions: take the planet from the `GcwGroup` columns
  when it is empty.
- A list made from the table shows a region as `tatooine_12`, because the service does not read
  client strings.
- **The service checks a war region by its shape only** (`checkWorldSpec`): a region that is not in
  the table is accepted on save, and found wrong when the phase begins. The arc form is stricter
  while it has the list.
- **No list exists yet** for experience types, buffs, items, creatures, object templates and lair
  types: the names check answers for one name on save (`drivers/swg-source/names.ts`), and nothing
  lists them. A form can only check their shape (#432).
