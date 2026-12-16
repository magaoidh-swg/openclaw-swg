# What the game's database says about resources and the market

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [What the game database says about resources and the market](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/game-database-resources-and-market.md). Read it there. This note
keeps what is specific to this product.

**Not in the shared note.** Each of the schema files the shared note names
(`src:game/server/database/schema/*.tab`) ends with `grant select … to public`.

**What it means for us.**

- The resource report reads these tables with six constant queries
  (`packages/core/resources.ts`); [how it works](../design/game-master.md#the-resource-report).
  A reading is refused when the answer has no clock row.
- Never show days left as a date. Show them as an estimate, and say when two readings have the
  same clock: the game did not save between them.
- Never select `location_name`, an owner or a creator into the service. Count owners inside the
  database and send a number only when three stand behind it.
- A query for a person, with the `sql` tool, uses `bitand(active, 1) = 1` too.
- The `sql` tool's script is for a person: it prints headings every 200 rows and wraps at 400
  characters. Rows a program parses are asked for as the shared note says.
- Players' structures for one planet are the top-level objects (`contained_by` 0, `deleted` 0)
  with a row in `building_objects` or `installation_objects` (a harvester has both) and a non-zero
  `tangible_objects.owner_id`. The service selects only their points
  (`structureQuery` in `packages/core/ground.ts`) and uses them to keep a world change clear;
  it never tells where one stands. Read from the schema files. Run on the live game's Oracle, it
  completes and returns no rows where the database holds no building or installation at all; that
  it finds a player's structure is *unverified* until a game has one.
- With `spawnAllResources` on (the shipped configuration), `getResourceEfficiency`, and so the
  bridge verb `resource`, answers a density for any type on any planet. Which planets a type is
  on comes from `resource_types.fractal_seeds`, and the service refuses `richest` for a planet the
  report does not list the type on.
