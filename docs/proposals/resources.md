# Resources, harvesting and the market: can the game master tell stories from them?

An assessment for issue #167. It asks whether the game's own resources, which come and go by
themselves, can drive stories: a rush on a rare vein, a gang on a deposit, news of prices, with
players' harvesters, the bazaar and the factions taken into account.

Short answer: yes, and most of it by reading. The game writes every resource it spawns, with its
planets, its attributes and the moment it will be gone, into a database table the product can
already read. Harvesters and bazaar listings are in tables beside it. One thing needs a small
read-only bridge verb: where on a planet a resource is richest. Nothing needs a change to the
client, a table in the game's database, or a single resource given, spawned, removed, bought or
sold by the game master.

**How far this was checked.** Everything below was read in the game's files. The queries of
section 5.3 are written from the schema files and run on the live game's Oracle (below). A claim
that could not be settled by reading is marked *unverified*.

**What is built.** Step 1 of section 12, the report from the database, is built (issue #170):
[how it works](../design/game-master.md#the-resource-report). Its queries are the ones of section
5.3. On the live game's Oracle they complete and the types come back with plausible classes,
attributes and days; the harvester and market queries return no rows on a server where nobody has
a harvester or a listing, so their counts and prices are *unverified*. Steps 2 to 5 are proposals.

## How to read the file references

As in [game-systems.md](game-systems.md):

| Written as | Is |
|---|---|
| `script/…` | `sku.0/sys.server/compiled/game/script/…` in the game's `dsrc` repository |
| `datatables/…` | `sku.0/sys.server/compiled/game/datatables/…` (server only) |
| `shared/…` | `sku.0/sys.shared/compiled/game/datatables/…` (the client has these too) |
| `base_class:1234` | `script/base_class.java`, line 1234 |
| `serverGame/…` | `engine/server/library/serverGame/src/shared/…` in the game's C++ `src` repository |
| `src:…` | Any other path in the `src` repository |
| `schema/…` | `game/server/database/schema/…` in the `src` repository |
| `configs:…` | The game's `configs` repository |

Line numbers are those of the checkout that was read; they move when the game's files change.
Tools are named without a prefix (`sql`, `arc`, `world`, `news`).

## 1. What the game has

### 1.1 Classes and types

The game keeps two things apart, and a story must too.

- A **resource class** is a kind of material: "Iron", "Kammris Iron", "Corellia Fiberplast". The
  classes are a tree in one table, `shared/resource/resource_tree.tab`: 845 rows, 738 of them
  leaves. A class never changes. The client has the table, so a class name is a string a player
  sees.
- A **resource type** is one named deposit that exists for a while: the game makes up its name
  (`serverGame/core/ServerUniverse.cpp:517`, from the name table of its class), rolls its
  attributes and decides when it will be gone. Players survey, harvest and trade types. This is
  what shifts.

What the tree says for each class (`resource_tree.tab`, row 1 is the header):

| Column | Meaning | Read in |
|---|---|---|
| `Minimum # types`, `Maximum # types` | How many types of this class (or of the classes under it) are alive at once | `serverGame/object/ServerResourceClassObject.cpp:151`, `:219`, `:460` |
| `Minimum # Pools`, `Maximum # Pools` | On how many planets a new type appears | `serverGame/object/ResourceTypeObject.cpp:55` |
| `Attribute 1`..`11`, `Att n min`, `Att n max` | Which attributes a type of this class has, and the range each is rolled in | `ResourceTypeObject.cpp:534-545` |
| `Recycled`, `Permanent` | A class with one type that never ends: 31 recycled classes (what a recycler makes) and 13 permanent ones (the space resources) | `ResourceTypeObject.cpp:38`, `:43` |
| `Resource Container Type` | The crate a stack of it is held in | `ResourceTypeObject.cpp:224` |

There are eleven attributes (`resource_tree.tab`, the `Attribute` columns): quality, decay
resistance, flavor, potential energy, malleability, toughness, shock resistance, cold resistance,
heat resistance, conductivity and entangle resistance. Each is a whole number from 1 to 1000
(`ServerResourceClassObject.cpp:434-443`). A class narrows the range: a new type rolls each of its
attributes evenly between its class's minimum and maximum (`ResourceTypeObject.cpp:543`).

### 1.2 Where a type appears, and for how long

`datatables/resource/resource_distribution.tab` (694 rows, one for each class that rotates) says
for a class which planets it may appear on, how long a type lives, and the shape of its density
map (`ServerResourceClassObject.cpp:477-515`).

| Fact | Numbers (counted over the table) |
|---|---|
| Planets a class may appear on | 504 classes name exactly one planet (the "Corellia Fiberplast" kind, for example row 580). 144 name the ten original planets, one names nine of them, and 45 name the seven Kashyyyk zones. Mustafar has classes of its own among the 504 |
| How many planets a new type takes | Between the class's pool minimum and maximum, picked without repeating a planet (`ResourceTypeObject.cpp:55-76`). 461 leaf classes say one type on one planet |
| How long a type lives | `Pool Size Min` to `Pool Size Max` units, picked once at spawn: 7 to 21 for 456 classes, 7 to 10 for 230, 14 to 21 for 8 (`ResourceTypeObject.cpp:43`) |
| How long a unit is | `resourceTimeScale` seconds, 86,400 unless the configuration says otherwise: one day (`serverGame/core/ConfigServerGame.cpp:203`) |

So a type lives one to three weeks, and the moment it ends is fixed when it spawns. It is not
used up: harvesting does not shorten it. `ResourceTypeObject::isDepleted` only compares that
moment with the game's clock (`ResourceTypeObject.cpp:194-197`).

**The clock is the game's own.** The moment is in "game time seconds", which the game loads from
its database at start (`src:engine/server/library/serverDatabase/src/shared/TaskLoadClock.cpp:44`)
and then counts in real seconds (`src:engine/server/library/serverUtility/src/shared/ServerClock.cpp:34`).
A day the cluster is switched off is therefore not a day of a resource's life. *Unverified in a
running game.*

### 1.3 When one goes and another comes

```mermaid
stateDiagram-v2
    [*] --> Alive: the class has fewer types than its minimum, so the game spawns one<br/>(a name, attributes, planets, a density map for each planet, the moment it ends)
    Alive --> Depleted: the game's clock passes that moment.<br/>Nothing is announced, to a player or to a script
    Depleted --> [*]: its row stays in the database, so that old crates keep their name and attributes
    Depleted --> Successor: at the next check of the universe, at most an hour later
    Successor --> [*]: a new type of the same class, with a new name and new attributes
```

- The check is `ServerUniverse::updateAndValidateData`, which calls `spawnAsNeeded` on the tree
  (`serverGame/core/ServerUniverse.cpp:617-625`). It runs on one game server, the one that owns the
  universe, every `universeCheckFrequencySeconds`, 3,600 by default (`ServerUniverse.cpp:66`,
  `:791-798`; `ConfigServerGame.cpp:316`).
- A class under its minimum gets new types (`ServerResourceClassObject.cpp:471`). A parent class
  under its own minimum hands the missing ones to its children, by chance weighted with the room
  each child has left (`:93-141`).
- A person at the server's console can end a type at once (`resource deplete <id>`,
  `serverGame/console/ConsoleCommandParserResource.cpp:350`; `ServerUniverse.cpp:1005-1016`). No
  script native does that: the list of resource natives has none
  (`src:engine/server/library/serverScript/src/shared/ScriptMethodsResource.cpp:87-122`).
- The game writes two lines to its own log when a type spawns: the type and its class, and each
  planet it took (`ResourceTypeObject.cpp:47`, `:71`).

### 1.4 The configuration that changes all of this

| Key (section `GameServer`) | Default | What it does | Read in |
|---|---|---|---|
| `spawnAllResources` | true, and set to true again in `configs:linux/localOptions.cfg:232` | Every leaf class always has at least one live type (`ServerResourceClassObject.cpp:309-310`). A type also answers with a pool on **every** planet, not only its own (`ResourceTypeObject.cpp:164-169`) | `ConfigServerGame.cpp:294` |
| `resourceTimeScale` | 86,400 | Seconds in one unit of a type's life | `:203` |
| `secondsPerResourceTick` | 60 | The tick a harvester's rate is counted in (`serverGame/object/ResourcePoolObject.cpp:55-66`) | `:202` |
| `universeCheckFrequencySeconds` | 3,600 | How often a missing type is spawned | `:316` |
| `harvesterExtractionRateMultiplier` | 1.0 | Multiplies every harvester's rate | `:258` |
| `disableResources` | false | *Unverified*: read as a key only | `:182` |

`spawnAllResources` matters most for a story. With it on, as the shipped configuration has it:

- **No class is ever absent.** 134 leaf classes have a minimum of zero in the tree (Polysteel
  Copper, row 652; Kammris Iron, row 627): they were meant to come and go. With the key on, each
  always has a type. "A rare ore has appeared" is then never true of a class. What is still true:
  a *named type* arrives, has its one to three weeks, and is replaced by another with different
  attributes.
- **A planet's list stays honest, a planet's ground does not.** The survey tool's list and the
  console's `resource pools <planet>` use the planets a type was given
  (`serverGame/object/PlanetObject.cpp:982-1005`, `ResourceTypeObject.cpp:179-183`). The density
  natives ask for a pool, and with the key on they get one on any planet, built from seed zero.
  So `requestResourceList` for a point on Tatooine names every live type in the galaxy.
  *Unverified in a running game*; it follows from the code. A report must take "which planet"
  from the database, never from that native.

### 1.5 What is rare

The game has no flag for rare. Three things can be computed, each from data the game holds:

| Meaning of rare | From |
|---|---|
| Found on one planet only | The class's row in `resource_distribution.tab` names one planet |
| Good for its class | An attribute of the type in the top tenth of its class's range (`resource_tree.tab`). The roll is even, so one type in ten has that for a given attribute |
| The best this server has had | The same attribute compared with every earlier type of the class. Rows of ended types stay in `resource_types`. *Unverified*: that nothing ever clears them |

## 2. What a script can read, and what it can change

All of these are natives of `base_class.java`, with their C++ in `ScriptMethodsResource.cpp`.

### 2.1 Reads

| What | Native | Notes |
|---|---|---|
| A type by its name | `getResourceTypeByName` (`base_class:14083`) | Returns the type's id |
| A type's name, class | `getResourceName` (`:14103`), `getResourceClass` (`:14160`) | |
| A type's attributes | `getResourceAttributes` (`:14232`) | All of them, as name and value |
| The types of a class | `getResourceTypes(class)` (`:14142`) | The class's own types only, and ended ones too (`ScriptMethodsResource.cpp:570-608`) |
| The tree | `getResourceParentClass`, `getResourceChildClasses` (`:14176`), `getLeafResourceChildClasses` (`:14188`), `isResourceDerivedFrom` (`:14067`) | |
| Density at a point, for one type | `getResourceEfficiency(type, location)` (`:14057`) | 0 to 1. Uses the planet of the game server it runs on (`ScriptMethodsResource.cpp:365-391`) |
| Every type at a point, with density | `requestResourceList(location, min, max, class)` (`:14225`) | Takes any planet by name, from any game server (`ScriptMethodsResource.cpp:992-1094`): the game's interplanetary survey droid uses it so (`script/systems/crafting/droid/modules/interplanetary_survey.java:241`). See 1.4 for what it lists with `spawnAllResources` |
| A random live type of a class on this planet | `pickRandomNonDepeletedResource` (`:13947`) | |
| What a crate holds | `getResourceContainerResourceType` (`:14011`), `getResourceContainerQuantity` (`:14022`) | |

**What no script can read: how long a type has left.** No native returns the moment a type ends.
The console prints it (`resource tree`, `ResourceTypeObject.cpp:106-109`) and the database has it
(section 5). The product's `console` tool allows neither `resource tree` nor `resource pools`, and
should stay as it is: the same parser holds `deplete`, `name` and the harvester commands
(`ConsoleCommandParserResource.cpp:33-47`).

**What no script is told: that a type ended or began.** There is no trigger for either. A watcher
must compare readings.

### 2.2 Changes

They exist, and section 8 says why the game master holds none of them.

| What | Native or command |
|---|---|
| Make a crate of a live type | `createResourceCrate` (`base_class:14204`), `resource.create` (`script/library/resource.java:185`), `resource.createRandom` (`:241`) |
| Make a stack of a class with chosen attributes | `grantQaResource` (`base_class:14213`): the QA tool's |
| Add to or take from a crate | `addResourceToContainer`, `removeResourceFromContainer` (`ScriptMethodsResource.cpp:314`, `:331`), `resource.consumeResource` (`resource.java:1072`) |
| End a type, rename a type | Console only: `resource deplete`, `resource name` |
| Spawn a type of a chosen class | Not possible directly. Ending a type makes the game spawn a successor of its choosing |

## 3. Harvesting

| Way | How it works | Read in |
|---|---|---|
| **Survey tool** | The tool asks for the planet's live types of its class, the player picks one, and the game answers with a grid of densities around the player. The script on the player then gets `OnSurveyDataReceived` with the grid | `script/item/survey_tool/survey_tool_script.java:190`, `:205`, `:334`; `serverGame/resource/SurveySystem.cpp:71-97`, `:130-173`; trigger `TRIG_SURVEY_DATA_RECEIVED` (`base_class:346`) |
| **Sampling by hand** | Density at the player's feet must be over 0.1, and over a threshold of 0.3 that the surveying skill lowers; the amount grows with the density above it | `script/library/resource.java:380-420`, constants `:115`, `:119` |
| **Harvester** | An installation placed from a deed. On activation it fixes its rate: its own extraction rate times the density at its spot. It then collects by the minute into its hopper, stops when the hopper is full, and switches itself off when the type ends | `serverGame/object/HarvesterInstallationObject.cpp:107-162`, `:185-245`; `ResourcePoolObject.cpp:55-66` |
| **Creatures** | Meat, hide, bone and milk are classes too; which a creature gives is in `datatables/mob/creatures.tab` (columns `meatType`, `hideType`, `boneType`, `milkType`) | `script/library/corpse.java` |

A harvester costs its owner credits and power for as long as it runs: `MAINT_RATE` and `POWER_RATE`
in `datatables/structure/player_structure.tab` (8 and 25 for the smallest of each kind, 63 and 206
for the elite ones, rows 68-83), taken by `OnMaintenanceLoop`
(`script/structure/permanent_structure.java:295`). Seven kinds of deed exist
(`script/item/structure_deed/harvester_installation/`): ore (two styles), gas, liquid, moisture,
flora and creature.

### What can be known about harvesters in the world

| | |
|---|---|
| From a script, about one harvester whose id is known | Its rates, its hopper size, whether it runs, whether it is empty (`base_class:13734`-`13813`), its power (`:13865`), its owner (`player_structure.getStructureOwnerObjId`, `script/library/player_structure.java:1362`) |
| From a script, "every harvester on this planet" | **Not available.** The game keeps no list. A script could only look around a point |
| From the database | Everything that is saved, for every harvester, on a planet that is running or not: section 5 |

Natives that change a harvester exist (`activate` `:13832`, `deactivate` `:13842`,
`setMaxExtractionRate` `:13780`, `setPowerValue` `:13876`). The game master holds none of them.

## 4. Crafting: who needs what

Only what a story needs. A draft schematic asks for a class, not for a type: any type under the
class fits, and the type's attributes decide how good the result is. Counted over the schematic
templates (`sku.0/sys.server/compiled/game/object/draft_schematic/`, the lines with
`IT_resourceClass`; 303 different classes are asked for):

| Family of schematics | Templates | The classes most asked for |
|---|---|---|
| Weapons | 654 | Metal, inert polymer, steel, ferrous metal, Polysteel Copper, iron, copper |
| Armor | 529 | Inert polymer, steel, metal, wooly, scaley and leathery hide |
| Clothing | 574 | Hide, inert petrochemical, metal, fiberplast |
| Ship parts | 422 | Steel, ore, aluminum, radioactive, fiberplast, copper |
| Furniture | 291 | Metal, hide, wood, and Dathomir's own water vapor and wood |
| Chemistry | 230 | Non-ferrous metal, organic, inorganic, insect meat, radioactive |
| Droids | 203 | Metal, chemical, steel, inert gas, copper |
| Structures | 122 | Ore, metal, steel, chemical |
| Food | 137 | Water, meat, berries, cereal, fruit |

290 templates ask for a class that belongs to one planet (`water_vapor_dathomir` 43 times,
`fiberplast_naboo` 27, `hide_leathery_lok` 26, `fiberplast_corellia` 22). Those are the classes
where "the new Naboo fiberplast is a good one" matters to a tailor.

*Not read:* which attribute weighs how much in each schematic. A story may say "armorsmiths want
it" from the table above. It may not say "it makes the best armor" without that.

## 5. The market and the database

### 5.1 The market

Bazaar terminals and players' vendors are one system. A separate process, the commodities
server, holds every listing in memory and writes them to the game's database
(`src:engine/server/application/CommoditiesServer/`; started by `configs:linux/taskmanager.rc:9`).

- A listing is an auction or an instant sale. A bazaar listing lasts 7 days, a vendor's 30, and a
  player may have 25 on the bazaar
  (`src:engine/server/application/CommoditiesServer/src/shared/ConfigCommodityServer.cpp:61-66`).
- Its place is written as text: `planet.region.name of the terminal or vendor.id#x,z`
  (`serverGame/commoditiesMarket/CommoditiesMarket.cpp:692-750`).
- A crate of a resource is listed under its crate's name with the type's name and the amount
  added: ` (<type>) <amount>` (`CommoditiesMarket.cpp:1219-1237`).
- When a listing sells, its row stays, marked not active and with the buyer as its owner, until
  the buyer collects the item (`…/CommoditiesServer/src/shared/Auction.cpp:875-911`;
  `…/database/sp_swg_auctions.sql:305-316`). Then it is deleted (`:211-218`). *Unverified in a
  running game.*

**What a script can read about the market: nothing.** There is no native that lists or searches
listings. A script can ask whether the commodities server is up (`isCommoditiesServerAvailable`,
`base_class:18170`) and count a vendor's items (`:18188`). It can also create a listing
(`auctionCreatePermanent`, `:22418`) and remove a vendor's (`removeAllAuctions`, `:22424`): the
game master holds neither.

**What cannot be known at all: what things sold for, over time.** The game keeps no history of
sales. There is the asking price of what is on offer now, and, for a while, the rows of sold
listings nobody has collected yet. The credits of a sale are lines in the game's customer service
log (`CommoditiesMarket.cpp:636-666`); nothing reads them.

### 5.2 The tables

All in `schema/`, all with `grant select … to public`.

| Table | Holds | Columns that matter |
|---|---|---|
| `resource_types` | Every type the galaxy has had | `resource_id`, `resource_name`, `resource_class`, `attributes` (`name value:name value:`), `fractal_seeds` (`planet id seed:planet id seed:`, the planets it is on), `depleted_timestamp` (game time seconds). Packed in `src:game/server/application/SwgDatabaseServer/src/shared/buffers/ResourceTypeBuffer.cpp:59-87` |
| `clock` | The game time of the last save | `last_save_time`, `last_save_timestamp` |
| `planet_objects` | The id of each planet | `object_id`, `planet_name` |
| `active_resources_data` (a view the game ships) | One row for each attribute of each live type | `schema/active_resources_data_view.view` |
| `harvester_installation_objects` | Each harvester | `resource_type` (what it extracts), `hopper_amount`, `installed_efficiency`, `current_extraction_rate`, `max_hopper_amount` |
| `installation_objects` | | `activated`, `power`, `power_rate` |
| `tangible_objects` | | `owner_id` |
| `objects` | Every object | `scene_id`, `x`, `z`, `deleted`, `cash_balance`, `bank_balance` |
| `resource_container_objects` | Each crate | `resource_type`, `quantity` |
| `market_auctions` | Each listing | `item_id` (the object), `location_id`, `creator_id` (who listed it), `owner_id`, `min_bid`, `buy_now_price`, `item_name`, `category` (the object's kind), `active` (a set of flags, not a yes or no: see 5.3) |
| `market_auction_bids` | The high bid of an auction | `item_id`, `bid` |
| `auction_locations` | Each bazaar terminal and vendor | `location_id`, `owner_id`, `location_name` |

The database is as fresh as the game's last save. *Unverified*: how often a default game saves,
and how soon a new type is written.

### 5.3 Queries

These are the queries the service runs (`RESOURCE_QUERIES` in `packages/core/resources.ts`, which
is where they are kept; a test there holds what they may select). They read the whole galaxy at
once, and each row is one line of text with its fields joined by `|`, so nothing depends on how
`sqlplus` lays out columns. The planet of a type is worked out by the service from
`fractal_seeds` and the planets' ids.

The game's clock at its last save, and how long ago that was by the database's clock:

```sql
select 'C|' || to_char(c.last_save_time) || '|' || to_char(round((sysdate - c.last_save_timestamp) * 86400)) from clock c
```

The planets' ids:

```sql
select 'P|' || to_char(p.object_id) || '|' || p.planet_name from planet_objects p
```

What is live, and the moment each ends. The `@` leaves out the recycled and permanent types
(`ResourceTypeObject.cpp:38`); the service divides what is left by the server's
`resourceTimeScale`.

```sql
select 'R|' || to_char(r.resource_id) || '|' || r.resource_name || '|' || r.resource_class || '|' || to_char(r.depleted_timestamp) || '|' || r.attributes || '|' || r.fractal_seeds
from resource_types r cross join clock c
where r.depleted_timestamp > c.last_save_time and r.resource_name not like '@%'
order by r.depleted_timestamp
```

Who extracts what, as a count. The count is empty when fewer than three owners stand behind it:
that is the privacy rule of section 9, kept in the query so that a small group's number never
leaves the database. The row itself still arrives, so the report can say "a few".

```sql
select 'H|' || o.scene_id || '|' || to_char(h.resource_type) || '|' || to_char(case when count(distinct t.owner_id) >= 3 then count(*) end)
from harvester_installation_objects h
join objects o on o.object_id = h.object_id
join installation_objects i on i.object_id = h.object_id
join tangible_objects t on t.object_id = h.object_id
where o.deleted = 0 and i.activated = 'Y'
group by o.scene_id, h.resource_type
```

Read in the game's files: `deleted` is 0 for an object that exists and a reason code otherwise
(`src:game/server/database/packages/persister.plsql:36-40`), and a yes or no is stored as `'Y'` or
`'N'` (`src:engine/shared/library/sharedDatabaseInterface/src/shared/core/DbBindableBool.cpp:29`).
*Unverified* against a real database: that `installation_objects.activated` is bound that way,
and what `resource_type` holds for a harvester with nothing selected (such a row names no live
type, and the service leaves it out).

What is on offer for instant sale, and for how much a unit, across the galaxy. It goes through
the crate, not through `item_name`: the name is written with a zero character in it, and what the
database keeps after that is *unverified*. Listings and prices are empty when fewer than three
sellers stand behind them.

```sql
select 'M|' || to_char(c.resource_type)
  || '|' || to_char(case when count(distinct a.creator_id) >= 3 then count(*) end)
  || '|' || to_char(case when count(distinct a.creator_id) >= 3 then round(min(a.buy_now_price / c.quantity), 2) end)
  || '|' || to_char(case when count(distinct a.creator_id) >= 3 then round(median(a.buy_now_price / c.quantity), 2) end)
  || '|' || to_char(case when count(distinct a.creator_id) >= 3 then round(max(a.buy_now_price / c.quantity), 2) end)
from market_auctions a
join resource_container_objects c on c.object_id = a.item_id
where bitand(a.active, 1) = 1 and a.buy_now_price > 0 and c.quantity > 0
group by c.resource_type
```

`active` is not a yes or no. A listing is written with `1 | flags`, where the flags mark such
things as a premium listing (1,024) or an item offered to a vendor (16,384), and a listing that
has ended is written with both low bits cleared
(`…/CommoditiesServer/src/shared/AuctionMarket.cpp:950-967`, `:4051-4055`; the flags are in
`src:engine/server/library/serverNetworkMessages/src/shared/gameCommoditiesServer/AuctionBase.h:9-13`).
So a live listing is one whose first bit is set, and `active = 1` would miss every premium
listing. *Unverified* against a real database: that a crate on offer keeps its row in
`resource_container_objects`; whether an item a player has offered to a vendor should count as on
offer (it does here); whether a vendor that is packed up still has live listings. No seller, no
vendor's name and no place is selected: the report is of the galaxy, not of a planet's terminals.

The end of the answer, without which a reading is not kept:

```sql
select 'E|' from dual
```

## 6. The war and the factions

Brief, because little touches resources.

- **City invasions** (Bestine, Dearic, Keren, when switched on) have a building phase in which
  traders repair and build with resources: ore for barricades, metal for turrets, patrols and
  vehicles (`script/library/gcw.java:186-190`, counts at `:224-228`), and 10,000 metal for a
  vehicle at a pylon (`script/systems/gcw/gcw_city_pylon_vehicle_boss.java:23-31`). An invasion
  is the one moment the war itself asks for a common resource in bulk. *Unverified*: how much one
  trader spends in practice.
- **Bases** keep a resource count (`script/library/hq.java:28`). *Unverified*: what it is for.
- **Regions.** A resource's density map knows nothing of the war's regions. The product can
  already push a region's score for a phase (`world` kind `gcw`), so an arc can make "the side
  that holds the region" part of a story about a deposit there. The game makes no such link.

## 7. What the game master could know: the resource report

A report for one planet, made by the service and kept in its own database. The game master's role
has no `sql` and no `console` and gets neither: it reads the report.

| Line of the report | How it is obtained | Status |
|---|---|---|
| The types live on the planet now: name, class, the class's name as players see it | `resource_types`, `planet_objects`, `clock` (5.3). The class's name from `resource_tree.tab` | **In the report** |
| Each type's attributes | `resource_types.attributes` | **In the report** |
| How long each has left; what leaves within two days | `depleted_timestamp` less `clock.last_save_time`, in the server's time scale | **In the report**, as an estimate. No script can read it |
| What arrived since the last reading, and what it replaced | The service compares two readings | **In the report**, for a successor that arrives in the same reading. The game announces neither |
| What is rare (one planet only; top tenth of its class; best this server has had) | 1.5: the two tables and `resource_types` | The first two are **in the report**. "The best this server has had" is not built |
| Where a type is richest on the planet | A grid of `getResourceEfficiency` or `requestResourceList` over the map, then a finer grid around the best cell | **Needs a bridge verb** (read-only). The map does not change while the type lives, so it is asked once for each type |
| The density at one point | The same natives | **Needs a bridge verb** |
| Who is extracting it, in aggregate: how many harvesters | `harvester_installation_objects` and three joins (5.3) | **In the report**, as a count by planet. How many owners and how much is held are not read |
| Where players' harvesters stand | The same tables have `x` and `z` | Readable, and **not put in the report** (section 9) |
| What is on offer: listings, and the lowest, median and highest asking price a unit | `market_auctions` and the crate's row (5.3) | **In the report**, for the galaxy as a whole, not by planet. *Unverified* values |
| What it sold for; whether the price rose | | **Not available** from the game. The service keeps its own readings for 30 days, and reports a lowest asking price that moved by more than a third |
| Who sells it | `market_auctions.creator_id` | Readable, and **not put in the report** |
| What crafters want it for | The count of section 4, once, from the schematic templates | **Readable now** with `find` and `read`; service work to count |
| That a player surveyed or sampled it | `OnSurveyDataReceived` on the player | **Needs bridge work**: a handler in the script the bridge already attaches to players |
| A resource "used up" by players | | **Not available**: a type is not used up. It ends on its day |

## 8. Stories that grow from it

Each in the product's own forms. The names in the examples are placeholders in angle brackets:
on a server they are what the report read from the game.

### 8.1 An arc that follows a type's life

```mermaid
stateDiagram-v2
    [*] --> Watching: a person approved the arc's pattern,<br/>a class to watch, and how good a type must be
    Watching --> Drafted: the report shows a new type that fits.<br/>The service fills the pattern with its name, its planet, its richest point
    Drafted --> Rush: a person approves and starts it
    Drafted --> Watching: a person declines, or the type ends first
    Rush --> Squeeze: its days are over, or its count is reached
    Squeeze --> RunsDry: the report says the type has two days left
    RunsDry --> Ended: the game ends the type.<br/>The headline names its successor
    Rush --> Ended: the type ended early (a person at the console, a wipe)
    Squeeze --> Ended: the same
    Ended --> Watching
```

| Phase | What it is | Carried by | Missing |
|---|---|---|---|
| **The rush.** "A vein of `<type>` has been found on `<planet>`" | A headline, a waypoint to the richest point, quests for traders and for those who guard them | `arc`, `news`, `chronicle` | The report. A phase that begins on a fact of the game |
| **The squeeze.** Someone has moved in on the richest ground | A world change at the richest point (8.2); a count of the gang defeated | `world` in the phase's list, `arc action=count` | The richest point (bridge verb) |
| **The vein runs dry.** Last days; then gone | The phase ends when the game ends the type, not on a day. The last headline is by rule: "The `<type>` vein on `<planet>` has run dry. Surveyors now speak of `<successor>`." | `arc`, `news` | **A phase that ends on a fact of the game.** Today a phase ends by days, by a count or by a call (`packages/core/arc.ts`). It needs a third end: "until this type is gone", checked by the clock against the report |

What else is missing: an arc is approved with its words, and the type's name is not known until
the game rolls it. So the approved thing is a **pattern** with slots (`{type}`, `{planet}`,
`{place}`), and each run is a draft filled from the report, which a person approves as today. An
owner who wants it to start by itself is asking for the autonomous mode of issue #144, not for
something this proposal adds.

### 8.2 A gang that "controls" a deposit

A world change of kind `npc` at the richest point: named, attackable, respawning, with a leader
who answers. It is theatre. The gang gates nothing: the resource is as open as the game made it,
and a player who avoids the camp harvests as before. That is deliberate. A gang that truly kept
players from a resource would be the game master spending the economy.

| Carried by | Missing |
|---|---|
| `world` (`place`, kind `npc`, `attackable`, `respawn`, `answers`), the place check | The richest point. And a rule the place check does not have: **not near a player's structure.** The richest ground is where players put harvesters. The service asks the database for structures within, say, 150 m of the point and moves the camp to the nearest free spot. Creatures a gang attacks with must never be able to damage an installation. *Unverified*: that they cannot |

### 8.3 News from the market

By rule, with no model, from two readings of the report:

- "`<type>`, a `<class name>` of rare quality, has been found on `<planet>`."
- "`<type>` leaves `<planet>` within two days."
- "`<class name>` is on offer on `<planet>` from `<n>` credits a unit; `<k>` lots."
- "Nobody is selling `<class name>` on `<planet>` today."
- "`<n>` harvesters are working the `<type>` fields of `<planet>`."

| Carried by | Missing |
|---|---|
| The news of the service (`packages/core/news.ts`): a rule-made headline, a planet, a source, an end date, written once for each fact. From there it reaches agents, characters that answer and, with issue #131, the terminals | The report as a source of headlines; a limit, because a planet has dozens of live types and an edition has six lines: only rare types, only a price that moved, at most two resource headlines in an edition. A number in a headline is a reading with a date, and stops being news after a day |

### 8.4 A playable story for a trader

"The broker's contract": a broker (a cast entry) wants proof that the new vein is worth a claim.

| Step | Carried by | Missing |
|---|---|---|
| Meet the broker | A scene or a character that answers | |
| Go to the richest ground | A chronicle travel task with a waypoint | The richest point |
| Survey `<type>` there | | **A survey step.** The game tells the player's scripts when a survey comes back (`OnSurveyDataReceived`); the bridge's player script can report it as an event, and a story step can wait for it. Bridge work |
| Craft something from it | A chronicle craft task | The craft task counts a prototype of the relic's item, not what it was made from. "From `<type>`" cannot be checked. *Unverified* |
| Return; the broker pays | A reward inside the reward table and the budgets | Nothing. The reward is never a resource (section 9) |

A step that takes resources from the player ("deliver 500 units") is not proposed. It would
destroy goods, which moves prices as surely as making them.

### 8.5 A character who answers with today's prices

A world change with `answers`: "the commodities clerk" beside the bazaar terminals of a starport.
A character that answers is already told what is true now: its cast entry, its `about` and the
planet's edition of the news. The report's lines for its planet are added to that. Asked "what is
fiberplast going for?", it answers from them, and says it does not know when the report has no
line.

| Carried by | Missing |
|---|---|
| `world` with `answers` and `about`; the voice's "what is true now" | The report in what the voice is told, cut to what fits (the ten lines that matter: the rare types, what leaves soon, the five classes most on offer). The voice gets no tools, as today |

## 9. The rules it must keep

| Rule (`AGENTS.md`) | What it means here |
|---|---|
| **Nothing is invented** (5) | A type's name, its class, its planet, a price and a place are read from the game at the moment of use, and a headline or a character's fact carries only what the report holds. An arc's pattern has slots; a person never types a type's name. The class names a story uses are checked against `resource_tree.tab` like any other name (`TOOL_NAMES`). A type the report no longer lists is not spoken of as present |
| **Use the game's own systems** (4) | The story follows the game's rotation. The game master does not run a rotation of its own, and does not add a "story resource" |
| **The economy is not ours to spend** (6) | See below |
| **Players' property is not touched** | No verb activates, stops, empties, powers, repairs, moves or reads the inside of a harvester, a vendor or a house. The report counts them from the database and nothing more |
| **A person approves** (2) | The arc's pattern, each run of it, a hand-placed gang. Rule-made headlines publish at once like the others; a headline an agent writes about the market waits for a person, as any agent's headline does |
| **The service decides** (1) | The report is made by the service. The game master's agent gets no `sql`. The privacy floor is in the query, not in a prompt |

### Where the line is, and why

The game master **reads** the market and the ground. It never does one of these:

| Never | Why |
|---|---|
| Give a resource: `createResourceCrate`, `resource.create`, `grantQaResource`, or a `grant` of a template under `object/resource_container/` | A crate of a good type is worth what crafters will pay, which the budget cannot see: it counts every object as 1,000 credits. Giving one undercuts everyone who harvested it |
| End or rename a type (`resource deplete`, `resource name`), or change the configuration to move the rotation | Every crafter's plans rest on the day a type ends. A story that ends a type to make its last act is the game master deciding who had time to stock up |
| List, bid on, buy or remove anything on the market (`auctionCreatePermanent`, `removeAllAuctions`) | A listing by the game master is a price set by the game master |
| Take resources as a step of a story | Destroying goods moves a price as making them does |
| Touch a harvester | It is a player's property, and its output is their income |

What it **may** do, and this is the "mood" the issue asks for: tell everyone what a survey tool
would tell anyone (a type is here, it is good, it leaves soon), place danger and people beside
it, and write quests that send players to it. Those change what players choose to do. They add
no goods and no credits, and what a quest pays is held to the reward table and the budgets as
before.

One step of code keeps the first line of the table: `grant` refuses a template under
`object/resource_container/` in the role's `refusal`, for every mode but the developer's, tested
in code. *Unverified*: what such a grant makes when the developer sends one.

### Privacy

A harvester, a vendor and a listing belong to a named player. Proposed, aggregate by default:

- **Counts, never names.** "Fourteen harvesters", "six lots from 4 credits a unit". No owner, no
  seller, no vendor's name (a vendor's name is chosen by its owner and is part of
  `location_name`): only the planet and the region.
- **A floor of three.** A number about harvesters or listings is shown only when at least three
  owners stand behind it; below that the report says "a few", and shows no price. "One harvester
  on Lok" names its owner to everyone who knows them. The floor is in the query.
- **No positions of players' things.** The richest point of a type is the game's fact and may be
  told. Where harvesters stand is not told, in the news, by a character or to an agent.
- **A name only by the player's own act**, as the news already has it: a character who took part
  in the arc or finished the trader's story is named for that, and the News page's switch turns
  even that off.
- **The Resources page shows what the report holds**, the same aggregates. A developer who needs
  a single harvester for a support ticket uses `sql`, as today.

## 10. The flow

```mermaid
flowchart TD
    subgraph game["The game (nothing is changed here)"]
        tree["Resource tree and distribution tables"] --> universe["The universe's check, hourly:<br/>a type ends, a successor is spawned"]
        universe --> rt[("resource_types, clock")]
        harv["Players' harvesters"] --> ht[("harvester_installation_objects")]
        market["Bazaar terminals and vendors<br/>(the commodities server)"] --> mt[("market_auctions, auction_locations")]
        fractal["Each type's density map"]
    end
    rt -->|"read-only SQL, every 15 minutes"| reading
    ht -->|"aggregates, floor of three owners"| reading
    mt -->|"asking prices, no sellers"| reading
    fractal -->|"bridge verb resource, once for each type"| reading
    reading["A reading for each planet"] --> report[("The resource report, in the service's database:<br/>readings with their time, so two can be compared")]
    report --> rules{"What changed since the last reading?"}
    rules -->|"a rare type arrived, one leaves in two days,<br/>a price moved"| headline["A rule-made headline,<br/>in the planet's edition"]
    rules -->|"the type an arc's phase waits on is gone"| phase["The arc's clock ends the phase;<br/>its world changes are taken out"]
    rules -->|"a new type fits an approved pattern"| draft["A draft run of the arc,<br/>waiting for a person"]
    report --> voice["What a character that answers is told:<br/>its planet's lines"]
    report --> situation["The situation report an agent reads"]
    report --> page["Resources page"]
    headline --> voice
    voice --> answer["'Fiberplast? From four credits a unit this morning.'"]
```

## 11. Questions

| Question | Answer |
|---|---|
| What if the planet's game server is not running? | The report still has the planet: resources, harvesters and listings come from the database, which holds the whole galaxy. The density map can be asked of any running game server, because `requestResourceList` takes a planet by name. A world change on that planet waits, as today, and is tried again |
| What if the game is down? | The report keeps its last reading and says how old it is. No headline is written from an old reading. An arc's phase that waits on a type does not end: the game's clock stands still too (1.2) |
| How fresh is the report? | As fresh as the game's last save plus the reading's interval, 15 minutes. Every line carries the time of its reading (`clock.last_save_timestamp`). The day a type ends is known from its first reading, so "leaves in two days" needs no fresh reading. A new type is seen up to an hour after the old one ended (the game's own check) plus that |
| What does it cost? | No model. Three queries each interval; each is one `sqlplus` run in the database's container, as the `sql` tool does. One bridge call for each new type, a few hundred density reads inside it. A headline by rule costs nothing |
| What survives a restart of the service? | The readings: they are rows in its store. The first tick after the start makes a new reading and compares it with the last stored one, so a type that ended while the service was down still ends its phase, once |
| What survives a restart of the game? | Everything: the game holds none of it, and its types are in its database |
| What if a person ends a type at the console? | The next reading shows it ended. A phase that waited on it ends, and the headline says the vein ran dry. The game master cannot tell an early end from a natural one, and need not |
| What if the server runs with `spawnAllResources` off? | Classes can then be absent, and "a rare class has appeared" becomes true and worth a headline. The report reads what is there in both cases; only the rule for "rare" gains a line |
| Can the same thing be reported twice? | No. A headline carries what it is about (a type and "arrived", "leaving", "gone"; a class, a planet and a day for a price), and is written once, as the news does today |
| Can a headline move a price? | Yes, as any player's shout in a cantina can. It tells nothing a survey tool or a bazaar terminal does not show. It never tells what only the database knows about a player |
| What if two game servers run one planet? | The density map is the same on each: it is computed from the type's seed |
| What about space resources? | They are permanent and never rotate (13 classes). Nothing to report |
| What is still unverified in step 1, now that it is built? | Settled by reading the game's files: `active` is a set of flags whose first bit means live, `deleted` is 0 for an object that exists, a yes is stored as `'Y'` (5.3). Still to be checked against a real database: that each of the six queries runs on the server's Oracle at all, and in what time; that `installation_objects.activated` holds `'Y'`; that a listed crate keeps its row in `resource_container_objects`; that `objects.scene_id` of a harvester is the planet's name as `planet_objects` has it; how soon a new type is saved; that ended rows stay in `resource_types`. To be checked in a running game: that game time stands still while the cluster is down |

## 12. Steps

Smallest first. Each is useful by itself.

| # | Step | Gives | Needs | Rides on |
|---|---|---|---|---|
| 1 | **The report, from the database.** **Built** (#170). The service reads the queries of 5.3 every 15 minutes and keeps readings: live types by planet with attributes and days left, what is rare, harvesters in aggregate, asking prices. A read tool `resources` (a planet, one type, what changed), two lines in `situation`, a Resources page. The guard that refuses a resource crate in `grant` | An agent and a person can see what the ground and the market hold today. Nothing else changes | Still open: the checks of section 11 against a real database and a running game | #170 |
| 2 | **News and voices.** **Built** (#171). Rule-made headlines from two readings (a type of rare quality found or leaving, a worked type gone and what came, a price), two at most in an edition. The planet's report lines, and the type a player named, in what a character that answers is told. "Rare" for a headline is a top-tenth attribute: a class found on one planet only is not news by itself, since every planet has several | Players hear of the rotation from the world itself, and a clerk can quote prices | Service work: `packages/core/resource-news.ts`, `voiceLines` in `packages/core/resources.ts` | #171; shown on the terminals by #131 |
| 3 | **A phase that ends on a fact of the game.** **Built** (#172): `until` and arc patterns ([how it works](../design/game-master.md#an-arc)). A third end for an arc's phase: until a type is gone, or until it has so many days left. An arc's pattern with slots, and a drafted run when a new type fits | The arc of 8.1 | Service work; a design diagram for the new end and for the pattern | new; starting a run by itself is #144 |
| 4 | **The bridge verb `resource`.** **Built** (#173): the game's side in bridge 1, the service's `resources action=density` and `action=richest`, and the place rule in `drivers/swg-source/ground.ts` ([how it works](../design/game-master.md#the-ground-how-rich-a-point-is-the-richest-point-and-players-structures)). Read-only: the density of a type at a point, and the richest point of a planet. The place check's new rule: not near a player's structure | The gang of 8.2, the waypoint of the rush, the travel task of the trader's story | A change to the game's scripts, so a new image and a restart | new; the waypoint and the map marker are #152; a gang as a timed spawn region is #155 |
| 5 | **A survey step.** The bridge reports `OnSurveyDataReceived` as an event (**built**: bridge 2's `survey` event, kept in the game log, #173); a story step waits for it (not built) | The trader's story of 8.4 | Bridge work, with step 4's image | #112 |

## 13. What a design must not assume

- A resource is used up by harvesting. It is not; it ends on a day fixed at spawn.
- A rare class appears and disappears. Not with `spawnAllResources` on, which is the default.
- `requestResourceList` says which types are on a planet. With that key on it names every type.
- A script can read how long a type has left. It cannot; the database can.
- The game tells anyone that a type ended. It does not.
- The game knows what a resource sold for. It keeps asking prices, and no history.
- A day of a resource's life is a calendar day. It is a day of the game's clock.
- A script can list the harvesters of a planet. It cannot; the database can.
- A draft schematic asks for a named type. It asks for a class.
