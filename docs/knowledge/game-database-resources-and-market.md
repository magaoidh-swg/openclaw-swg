# What the game's database says about resources and the market

**The fact.** The game's own database holds what no script can read: every resource type with the
moment it ends, every harvester, every listing. Seven things about those tables are easy to get
wrong.

1. **A type's planets and attributes are packed text.** `resource_types.fractal_seeds` is
   `planet id seed:planet id seed:` and `attributes` is `name value:name value:`. A type with
   none has a single space, not an empty value. The planet ids are `planet_objects.object_id`, so
   "which types are on Naboo" needs that table.
2. **The moment a type ends is on the game's clock, not the calendar.** `depleted_timestamp` is in
   "game time seconds". The table `clock` has one row: `last_save_time` (that clock at the last
   save) and `last_save_timestamp` (the database's `sysdate` then). The game loads the clock from
   there when it starts and counts real seconds while it runs, so it stands still while the game
   is down. A type's life in days is the difference divided by `resourceTimeScale`.
3. **Recycled and permanent types never end.** Their name starts with `@` and their moment is the
   end of time. `resource_name not like '@%'` leaves them out.
4. **`market_auctions.active` is a set of flags.** A listing is written with `1 | flags`; the
   flags mark a premium listing (1,024), a vendor transfer (4,096), an item offered to a vendor
   (16,384) and others. When a listing ends it is written again with both low bits cleared. A
   live listing is `bitand(active, 1) = 1`; `active = 1` misses every listing with a flag.
5. **A listing is an auction or an instant sale.** `buy_now_price > 0` is an instant sale, and
   only that has a price a unit. The item's name is in `item_name` with a zero character inside,
   so a crate's resource is read from `resource_container_objects` by the listing's `item_id`.
6. **A listing's place is one text column that holds a player's words.**
   `auction_locations.location_name` is `planet.region.name of the terminal or vendor.id#x,z`,
   and a vendor's name is chosen by its owner.
7. **`deleted` is 0 for an object that exists**, and a reason code otherwise. A yes or no column
   is a `char(1)` holding `'Y'` or `'N'`.

**How it was found.** By reading; nothing here was run against a database.

- Schema: `src:game/server/database/schema/resource_types.tab`, `clock.tab`,
  `planet_objects.tab`, `harvester_installation_objects.tab`, `installation_objects.tab`,
  `tangible_objects.tab`, `objects.tab`, `resource_container_objects.tab`, `market_auctions.tab`,
  `auction_locations.tab`. Each ends with `grant select … to public`.
- Packing: `ResourceTypeBuffer::handleAddResourceTypeMessage`,
  `src:game/server/application/SwgDatabaseServer/src/shared/buffers/ResourceTypeBuffer.cpp:59-87`.
- The clock: `persister.set_clock`, `src:game/server/database/packages/persister.plsql:7`;
  `src:engine/server/library/serverDatabase/src/shared/TaskLoadClock.cpp:44`.
- `@` and the end of time: the constructor of `ResourceTypeObject`,
  `src:engine/server/library/serverGame/src/shared/object/ResourceTypeObject.cpp:36-44`.
- The flags: `AuctionMarket::AddAuction` sends `(1 | auction->GetFlags())`
  (`src:engine/server/application/CommoditiesServer/src/shared/AuctionMarket.cpp:950-967`), the
  update after an auction ends sends `(flags & (~3))` (`:4051-4055`), and loading reads
  `(active & 1)` as active and `(active & 2)` as sold (`:4403-4404`). The flag values:
  `src:engine/server/library/serverNetworkMessages/src/shared/gameCommoditiesServer/AuctionBase.h:9-13`.
- Instant sale: `Auction::IsImmediate`, `…/CommoditiesServer/src/shared/Auction.h:133`.
- `deleted`: `src:game/server/database/packages/persister.plsql:36-40`. `'Y'`:
  `src:engine/shared/library/sharedDatabaseInterface/src/shared/core/DbBindableBool.cpp:29`.

*Unverified*, because no query was run: that `installation_objects.activated` is written through
that yes-or-no binding; that a crate on offer keeps its row in `resource_container_objects`; that
a harvester's `objects.scene_id` is the planet's name as `planet_objects` has it; what
`harvester_installation_objects.resource_type` holds when nothing is selected; that ended types
stay in `resource_types` for good.

**What it means for us.**

- The resource report reads these tables with six constant queries
  (`packages/core/resources.ts`); [how it works](../design/game-master.md#the-resource-report).
  A reading is refused when the answer has no clock row.
- Never show days left as a date. Show them as an estimate, and say when two readings have the
  same clock: the game did not save between them.
- Never select `location_name`, an owner or a creator into the service. Count owners inside the
  database and send a number only when three stand behind it.
- A query for a person, with the `sql` tool, uses `bitand(active, 1) = 1` too.
- Asking `sqlplus` for rows a program will parse: set `heading off`, `feedback off`,
  `pagesize 0` and a `linesize` longer than the longest row (two packed columns of 1,024
  characters each), and make each row one text column with a separator of your own. The `sql`
  tool's script is for a person: it prints headings every 200 rows and wraps at 400 characters.
