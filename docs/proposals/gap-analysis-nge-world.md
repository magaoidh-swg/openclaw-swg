# Gap analysis: the NGE world and its content systems

**Status: a proposal for the owner to choose from.** Nothing here is filed as an issue. It assesses,
one system at a time, the systems of the SWG Source (NGE) game that make up its **world and
content**: objects, planets and regions, travel, cities, structures, resources, crafting, the
economy's places, spawning and creatures, conversations, dungeons and instances, space, weather and
time, holidays, collections, the planetary map, and the surfaces a player reads. For each it says
what the game has, what this product does with it, what a storyteller would want and cannot have,
and what closing that would take.

A second assessment covers the systems of the **player**: professions, combat, factions and the
Galactic Civil War, guilds, groups, quests and missions, chat, loot and rewards. They are named
here only where a world system touches them.

It deepens and corrects [game-systems.md](game-systems.md), which stays the index of every system
and what uses it. Where the two disagree, the file and line given here were read for this document.

Contents:

1. [How to read it](#how-to-read-it)
2. [What is already decided, and so not a gap](#what-is-already-decided-and-so-not-a-gap)
3. [The picture in one drawing](#the-picture-in-one-drawing)
4. [The systems, one by one](#the-systems-one-by-one) (17 sections)
5. [Across the systems: the ratings](#across-the-systems-the-ratings)
6. [The ten changes that raise the resolution most](#the-ten-changes-that-raise-the-resolution-most)
7. [What could follow, and what to leave alone](#what-could-follow-and-what-to-leave-alone)
8. [Questions for the owner](#questions-for-the-owner)
9. [What the existing documents state that is wrong](#what-the-existing-documents-state-that-is-wrong)

## How to read it

**Sources read.** The product at `origin/main` of this repository (`c0150d1`, after #191 slice 7).
The game at the `magaoidh` branch of [swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc)
(`f18664861`, bridge 6) and [swgsource-src](https://github.com/magaoidh-swg/swgsource-src)
(`4fe32183`), and the upstream server configuration (`swgsource-configs`, `920845a`). Paths are
shortened as in [game-systems.md](game-systems.md):

| Written as | Is |
|---|---|
| `script/…` | `sku.0/sys.server/compiled/game/script/…` in the game's `dsrc` |
| `datatables/…` | `sku.0/sys.server/compiled/game/datatables/…` (server only) |
| `shared/…` | `sku.0/sys.shared/compiled/game/datatables/…` (the client has these too) |
| `object/…` | `sku.0/sys.server/compiled/game/object/…`, a server object template (`.tpf`) |
| `base_class:1234` | `script/base_class.java`, line 1234: the natives a script can call |
| `src:…` | the game's C++ `src` repository; `serverGame/…` and `serverScript/…` are under `src:engine/server/library/` |
| `schema:…` | `src:game/server/database/schema/…`, the game's database tables |
| `configs:…` | the game's `configs` repository |

A native's C++ body was read before anything is said of what it does, and is cited. What was read
and not run in a game is marked *unverified*. What nobody could check is said so.

**Each system has the same five parts:** what the game has; what the product does with it today;
the gap, judged; what it would take; a rating.

**The rating** has two halves:

| Mapped today | Meaning |
|---|---|
| **unmapped** | Nothing in the product reads or changes it |
| **thin** | A name or a single use; a storyteller cannot shape it |
| **adequate** | The main uses are covered and checked against the game; parts are missing |
| **deep** | Read, changed with an undo, checked, and used by canon, arcs and agents |

| What a deeper mapping adds to stories | Meaning |
|---|---|
| **low** | Little a story would use, or what it would use is not ours to touch |
| **medium** | A kind of story becomes possible or truer |
| **high** | Canon, phases and arcs gain a field the game can check, or an event that ends guesswork |

**"Resolution"** in this document means how precisely a person can say, in a form the service can
check against the running game, what a piece of canon, a phase or an arc is about: where, who, what
is counted, when it ends. Today much of that is free text an agent is asked to respect.

## What is already decided, and so not a gap

Read on the issues before judging. None of this is proposed again below.

| Issue | What is decided | What it means for this document |
|---|---|---|
| [#197](https://github.com/magaoidh-swg/swg-gamemaster/issues/197) | "Where it applies": everywhere or a list of the game's ground planets on seven canon kinds; arcs' world changes and a cast's placements kept inside their planets; `canon planet=`; planets picked, not typed. Approved with all eight answers (2026-12-17). Faction, level band, city and war region "could follow" | The planet scope is not a gap. City and level band are, and proposals 5 and 7 are those follow-ups, built on reads the game has |
| [#191](https://github.com/magaoidh-swg/swg-gamemaster/issues/191) | Arcs over a year: a schedule (not before, start by, end by, at most days, players online, follows with outcomes, not with, during an event, hold), the roadmap, chains on outcomes, yearly arcs repeated as drafts. A `resource` condition built; a `war` condition "later" | The schedule's shape is not a gap. New conditions proposed here are added to its list of kinds |
| [#144](https://github.com/magaoidh-swg/swg-gamemaster/issues/144) | Autonomy by policy, feedback, lessons, prompts on a page, the review job | Typed counts (proposal 2) give a mode that acts alone evidence the service can check |
| [#211](https://github.com/magaoidh-swg/swg-gamemaster/issues/211), [#217](https://github.com/magaoidh-swg/swg-gamemaster/issues/217), [#229](https://github.com/magaoidh-swg/swg-gamemaster/issues/229) | Events start turns; a player's conversation kept in the application's own tables; every agent runs inside | New game events proposed here reach agents through the same reader and wake rules (`drivers/swg-source/wake.ts`) |
| [#155](https://github.com/magaoidh-swg/swg-gamemaster/issues/155), [#226](https://github.com/magaoidh-swg/swg-gamemaster/issues/226) | Timed spawn regions and theaters not used, by decision; a lair is a phase's hunting ground | Not reopened. A *notify* region without spawns (proposal 3) is a different use of the same engine call family |
| [#154](https://github.com/magaoidh-swg/swg-gamemaster/issues/154), [#213](https://github.com/magaoidh-swg/swg-gamemaster/issues/213), [#152](https://github.com/magaoidh-swg/swg-gamemaster/issues/152), [#131](https://github.com/magaoidh-swg/swg-gamemaster/issues/131) | Holidays (bridge 4, specified), weather, map places and waypoints, the news on NewsNet terminals | Built or specified; only what they leave out is assessed |
| [resources.md](resources.md) | The resource report, density and richest point, the `survey` event, a phase's `until` on a type; a survey step "not built" | Resources are the deepest mapped world system; only the step left is noted |

## The picture in one drawing

What a person writes, what the service holds and checks, what crosses the bridge, and which of the
game's world systems it reaches. Solid lines exist; dotted lines are what this document proposes.

```mermaid
flowchart LR
    subgraph canon["Canon and arcs (web application)"]
        kinds["setting, theme, event, cast,<br/>place, story, templates"]
        arc["arc: phases with days, count,<br/>until, rewards, world changes"]
    end
    subgraph service["Game master service"]
        checks["checks against the game:<br/>names, places, zones"]
        clock["arc clock and ledger"]
        report["resource report"]
    end
    subgraph bridge["GM bridge verbs"]
        world["world, lair, weather, map,<br/>waypoint, news, motd"]
        reads["situation, place, resource,<br/>hello"]
        newverbs["region, city, travel<br/>(proposed)"]
        newevents["entered, crafted, collection<br/>events (proposed)"]
    end
    subgraph game["The game's world systems"]
        spawn["creatures, lairs"]
        mapsys["planetary map, waypoints"]
        weather["weather"]
        res["resources"]
        regions["regions"]
        cities["cities"]
        travel["travel network"]
        craft["crafting"]
        coll["collections"]
    end
    kinds --> checks
    arc --> clock
    clock --> world
    checks --> reads
    world --> spawn
    world --> mapsys
    world --> weather
    reads --> res
    report --> res
    reads --> regions
    newverbs -.-> regions
    newverbs -.-> cities
    newverbs -.-> travel
    craft -.-> newevents
    coll -.-> newevents
    regions -.-> newevents
    newevents -.-> clock
```

## The systems, one by one

### 1. Objects and templates (tangibles, statics, containers)

**What the game has.**

- Every thing in the world is created from a server object template. `createObject(template,
  location)` makes one and attaches the scripts its template lists. The templates that are scenery
  carry none; many tangibles carry working scripts. Read in the templates:
  `object/tangible/terminal/terminal_bank.tpf:24` (`terminal.bank`),
  `terminal_bazaar.tpf:24` (`terminal.bazaar`), `terminal_mission.tpf:24`
  (`systems.missions.base.mission_terminal`), and
  `object/tangible/terminal/terminal_character_builder.tpf:10`
  (`terminal.terminal_character_builder`).
- The character-builder terminal hands out items, skills, credits, resources and ships to whoever
  uses it when the game's configuration allows it (`script/terminal/terminal_character_builder.java:2061-2193`:
  each menu is open to a god-mode player **or** when `[CharacterBuilder]` has its key set). The
  upstream configuration sets every one of those keys on (`configs:linux/localOptions.cfg:341-353`,
  `builderEnabled=1`, `creditsEnabled=1`, …).
- Containers hold objects; a placed container can be opened by players. Object names are free text
  (`setName`), which is how a sign or a named prop says something.
- Persistence: an object is saved only when it is created persisted or `persistObject` is called.
  What the bridge creates is not saved
  ([nothing placed is saved](../knowledge/nothing-placed-is-saved.md)).

**What the product does with it today.**

- `world kind=object`: any template matching `^object/(static|tangible)/…\.iff$`
  (`packages/core/world.ts:45`), checked to exist as a `.tpf` (`drivers/swg-source/names.ts:46`),
  placed by `script/gm/gm_bridge.java:971-987` with `createObject(template, center)`, a name and a
  yaw. A person approves it (by hand: `needsPerson`; inside a running phase: `needsApproval`,
  `drivers/swg-source/gm.ts:2868-2869`).
- `prop`: any template matching `^object/[a-z0-9_/]{1,150}\.iff$`
  (`drivers/swg-source/bridge.ts:319`; the game's side `script/gm/gm_bridge_player.java:956`),
  placed for one player with `gm.gm_prop` attached. No approval is asked for a prop.
- The comment on the rule says "scenery and things, never a building, a creature or a player"
  (`packages/core/world.ts:44`).

**The gap, judged.**

- **A working terminal passes every check.** `gm.gm_prop` returns `SCRIPT_CONTINUE` from
  `OnObjectMenuSelect` (`script/gm/gm_prop.java:49-55`), so the template's own script runs too:
  by reading, a prop or a world object made from a bank, bazaar, mission or character-builder
  terminal works as that terminal for anyone who reaches it, until it is removed. On a game started
  with the upstream configuration the last one hands out credits and items to every player near it.
  This breaks principle 6 (the economy is not ours to spend) without a single grant being recorded.
  *Unverified in a running game, and not to be tried on a live one.* The rule's comment says the
  opposite of what the rule does.
- **`prop` accepts a building.** The pattern takes any `object/…`, so `object/building/…` is a
  prop. A building placed by a script is not saved and has no owner, cells may not load as the
  client expects, and the place check does not apply to a prop's own footprint. *Unverified.*
- **No catalog of what can be placed.** An agent finds a template with `find` over paths. A person
  approving a phase reads `object/tangible/…/camp_tent_s01.iff`. Nothing says what an object is
  (scenery, a container, a terminal, a crafting station, a deed), how big it is, or whether it
  works.
- **Containers.** A world object cannot hold anything players can take; a prop holds text only
  (by decision: items come from `grant`, which is recorded). That is right and is not a gap.

**What it would take.**

- **Service (small, no new game image):** a template class read from the template's own file:
  the `scripts = +[…]` line and the `@base` chain of the `.tpf` (the same files `names.ts` already
  finds). A template is **scenery** when no script in the chain is on a short list of working
  scripts (`terminal.*`, `systems.missions.*`, `vendor`, `structure.*`, crafting stations,
  `systems.event_perk.*`, deeds, `item.travel_ticket.*`, loot containers). `world kind=object` and
  `prop` refuse anything else with one sentence that names the script. `prop` takes the same
  `object/(static|tangible)/` root as `world`. The rule's comment says what it does.
- **Game (optional, a new image, small):** `world` and `prop` call `detachAllScripts` on what they
  create before attaching their own, so even a template the list misses is inert. This changes what
  a placed crate does (nothing, as today) and keeps a working terminal from working, which is the
  point.
- **Form:** the world change editor shows the template's class beside its path ("scenery",
  "refused: a working bank terminal").
- **Not to build:** a "functional object" kind (a mission terminal at an arc's camp) until the owner
  asks for one: each working object is a door into a system with its own economy.

**Rating.** Mapped: **thin** (placed and checked to exist, not to be harmless). Adds to stories:
**medium**; as protection: the highest of this document.

### 2. Planets, zones and regions

**What the game has.**

- **Planets and zones.** One game server per planet, started when first visited
  ([planets start when first visited](../knowledge/planets-start-when-first-visited.md)); the
  planet object holds its name only in the database (`schema:planet_objects.tab:1-6`).
- **Regions** come from one table per planet, `datatables/region/region_<planet>.tab` (349 rows for
  Tatooine). Each row has a geometry and centre, and the game's own description of the ground:
  `pvpType`, `geographicalType` (desert, forest, jungle, … city), `minDifficultyType` and
  `maxDifficultyType` (the level band of that area: Tatooine's world spawner region is 10 to 30),
  `spawnableType`, `missionType`, `buildable`, `municipal`, `visible`, `notify`
  (`region_tatooine.tab:1-2`).
- **Dynamic regions.** `createCircleRegion(center, radius, name, pvp, buildable, municipal,
  geography, minDifficulty, maxDifficulty, spawnable, mission, visible, notify)`
  (`base_class:18529`; C++ `serverScript/…/ScriptMethodsRegion.cpp:190-215`). The region is held by
  a universe object that **is persisted** (`serverGame/…/region/RegionMaster.cpp:405-448`, `regionObject->persist()` at `:442`, the same
  as the rectangle at `:339-379`, persisted at `:374`); only the universe process
  makes it, another forwards the request (`:349-353`). `deleteRegion` removes it
  (`base_class:18556`).
- **Entering a region.** For a region with `notify` set, the game raises `OnEnterRegion(planet,
  region)` and `OnExitRegion` on every script of the player who walks in
  (`serverGame/…/object/CreatureObject.cpp:13185-13215`; `ScriptFunctionTable.cpp:331-332`). The
  shipped tables set `notify` on 26 regions in all, so the trigger is rare and quiet today.
  `base_player.OnEnterRegion` uses it for battlefields and the Restuss zone
  (`script/player/base/base_player.java:10120`). A script that returns `SCRIPT_OVERRIDE` pushes a
  non-god player back out, when the server's `allowRegionTriggerOverride` is set (`:13209-13215`).

**What the product does with it today.**

- Planets: the twelve ground planets of the driver, each zone's state (`packages/core/zones.ts`),
  and from #197 a planet scope on canon. `situation` reports the planet and the regions at a point.
- Regions: `catalog kind=place` reads the region tables by **name, centre and radius** only
  (`drivers/swg-source/bridge.ts:483-487`). `situation` names "the region and the city".
- Not used: a region's level band, ground type, mission or build flags; dynamic regions; region
  entry.

**The gap, judged.**

- **An agent places a level-12 story in a level-60 area and nothing says so.** The game states the
  difficulty band of every area. Neither the place check, nor `catalog kind=place`, nor
  `situation`, nor the world change editor reads it. A story step `hunt` or a lair at `level` 12
  inside a region whose band is 60 to 80 is checked for names and footing, not for fit.
- **A phase has points, not areas.** An arc's phase can say "on Tatooine at -1300 -3600". It
  cannot draw "the dune sea south of Anchorhead" as an area that the game knows, so the service
  cannot learn who went there. Today an agent's `count` and `credit` stand in for that, with an
  approval when the game saw nothing (`docs/tools/swg-source.md`, `arc`).
- **The game would tell us who entered an area.** A notify region raises a trigger on the player's
  scripts, and the bridge's player script is attached to every player. Nothing listens.
- **Built our own where the game has one:** places in the canon are points with a planet; the game
  has named areas with attributes.

**What it would take.**

- **Service only (small):** read `geographicalType`, `minDifficultyType`, `maxDifficultyType` and
  `municipal` from the region tables the catalog already reads. `catalog kind=place` and the place
  check name the smallest region at a point with its band ("eastern Dune Sea, desert, level 10 to 30", an example).
  A world change, a lair or a story step whose level lies outside the band of its point gets a
  warning on the form and in the approval's reason (a warning, not a refusal: the band is the
  game's own spawning guide, and a boss is meant to be above it).
- **Bridge verb `region` (medium, a new game image):** the phase's area as a world change of kind
  `area`.

  ```text
  game any runScript gm.gm_bridge region id=<id>&action=place&change=<change>&scene=<planet>&x=<x>&z=<z>&radius=<16..512>
    OK <id> region=gm_<change>
  game any runScript gm.gm_bridge region id=<id>&action=check&scene=<planet>&name=gm_<change>
    OK <id> on=1 x=<x> z=<z> radius=<r>      |   OK <id> on=0
  game any runScript gm.gm_bridge region id=<id>&action=remove&scene=<planet>&name=gm_<change>
    OK <id> removed=gm_<change>
  ```

  `place` calls `createCircleRegion` with the region's name `gm_<change>`, every rule flag neutral
  (pvp normal, buildable 1, municipal 0, geography and difficulty from the smallest shipped region
  at the centre, spawnable and mission as there, visible 0) and `notify` 1. The player script writes
  an event when its player enters such a region:

  ```json
  {"type":"entered","player":"Name","oid":"123","scene":"tatooine","region":"gm_w-k3f9a2bc"}
  ```

  only for names that start with `gm_`, at most once a player a region in ten minutes. It never
  returns `SCRIPT_OVERRIDE`.
- **Service (medium):** a world change kind `area` (`planet`, `x`, `z`, `radius`, optional
  `onMap`), checked inside the arc's planets (#197). Because **the game saves the region**, this is
  the one world change the service must not place again after a restart: it checks (`region
  check`) and places only what is missing, and its undo is `remove`. A region the service no longer
  knows (its store restored from an older backup) is found by its `gm_` prefix and listed on the
  World page to be removed by a person.
- **Form:** "Where it happens" on a phase: an area drawn as a centre and radius with the place
  picker, shown with its region's band and ground.
- **Risk:** a persisted object the game keeps after the service forgets it. Kept small by one name
  prefix, neutral flags, and a check on every start.
- **Not to build:** regions that change rules (no-build, PvP, no-spawn): each changes what players
  may do in a place without telling them, and a no-build region over a player's lot is a quarrel.

**Rating.** Mapped: **thin** (planets adequate since #197; regions as names only). Adds to stories:
**high**: an area with entry events is the missing link between a phase and what players did.

### 3. Travel (starports, shuttles, tickets, travel points, instant travel)

**What the game has.**

- **Travel points** are kept on each planet object in memory
  (`serverGame/…/object/PlanetObject.h:199`, an `AutoDeltaVector<TravelPoint>`; the planet's row in
  the database holds its name only, `schema:planet_objects.tab`). A starport or shuttleport adds its
  point when it initialises (`script/library/travel.java:70-217`, from
  `datatables/structure/municipal/starport.iff`, with arrival point, ground and air times), so
  the network is rebuilt at every start.
- **Natives:** `addPlanetTravelPoint(planet, name, location, cost, interplanetary, type)`,
  `removePlanetTravelPoint`, `getPlanetTravelPoints`, `getPlanetTravelPointLocation`,
  `getPlanetTravelPointCost`, `getPlanetTravelPointInterplanetary`, `getPlanetTravelCost(planet1,
  planet2)` (`base_class:19111-19173`). Read in C++: `addPlanetTravelPoint` takes any name and adds
  it on the planet's authoritative server (`serverScript/…/ScriptMethodsPlanet.cpp:84-128`,
  `serverGame/…/PlanetObject.cpp:357-390`). A player city's shuttleport adds one with the city's
  own name (`script/library/city.java:654`): free text reaches the travel window that way.
- **Tickets:** buying one raises `OnPurchaseTicket(player, departPlanet, departPoint, arrivePlanet,
  arrivePoint, roundTrip)` on the player (`serverGame/…/command/CommandCppFuncs.cpp:5675-5686`,
  handled by `script/player/player_travel.java:57`); instant travel vehicles raise
  `OnPurchaseTicketInstantTravel` (`:109`).
- **The war touches travel.** A declared character of rank 7 or higher pays a surcharge of 500
  credits for each point the opposing side's planet score is above 70, and loses some starports
  (`script/library/travel.java:497-556`). So a push on the war score has a cost for travellers.

**What the product does with it today.** Nothing reads the travel network. Starports and
shuttleports appear as map places (`catalog kind=place`). A story's `go` step and a chronicle's
travel task send a player to coordinates, however they get there. A `world kind=gcw` push is shown
as "war points for a side", with no word about the surcharge it can cause.

**The gap, judged.**

- **Agents say untrue things about getting there.** "Take the shuttle to the Dune Sea" names a
  travel point the game may not have. No tool lists the points of a planet or what a ticket costs.
- **A phase cannot know who travelled for it**: a ticket bought to the arc's planet is an event the
  game raises and nobody hears.
- **A push on the war score has a cost the approver is not shown**: up to 15,000 credits a ticket
  for a ranked traveller at 100%.
- **A front line without a shuttle.** The game can add a travel point by script (player cities do).
  An arc that opens a front could open a landing point there for its phases and close it after.
  This is the strongest kind of world change after a region, and the riskiest (section 7).

**What it would take.**

- **Bridge verb `travel` (small, a new image), read-only:**

  ```text
  game <pid> runScript gm.gm_bridge travel id=<id>&action=points&scene=<planet>
    OK <id> scene=<planet> n=<count>
    p|<name>|<x>|<z>|<cost>|<interplanetary 0/1>
    …
  game any runScript gm.gm_bridge travel id=<id>&action=cost&from=<planet>&to=<planet>
    OK <id> from=<planet> to=<planet> cost=<credits>
  ```

  On the planet's own server (the list is that planet object's). Kept by the service with the map,
  read again after the game starts.
- **Service:** `catalog kind=place` lists travel points with their cost; a story's `go` step and a
  world change name the nearest travel point and how far it is; the approval of a `gcw` change
  says "ranked travellers pay up to N credits a ticket while it stands".
- **Event `ticket` (small, with the same image):** `{"type":"ticket","player":…,"from":"tatooine:Mos
  Eisley","to":"naboo:Theed"}`, written by the bridge's player script from `OnPurchaseTicket`,
  usable as evidence for a phase ("travelled to Naboo during the blockade").
- **Not to build now:** closing a starport, changing a cost, or adding a travel point. Each moves
  credits or strands players. The temporary landing point is in section 7, for the owner.

**Rating.** Mapped: **unmapped**. Adds to stories: **medium**: true directions, and travel as
evidence of taking part.

### 4. Cities (player cities, and the NPC cities on the map)

**What the game has.**

- **Player cities** are city objects saved by the game (`schema:city_objects.tab`). Natives read a
  city's name, centre, radius, faction, war defender region, creation time, mayor, citizens (ids,
  names, professions, levels, titles, ranks), structures and their types, taxes (income, property,
  sales), travel point and cost, and cloning point (`base_class:21837-22090`, C++ in
  `serverScript/…/ScriptMethodsCity.cpp`). The library adds rank, specialisation (cloning,
  research, industry, entertainment, … as bits on the city hall's structure type,
  `script/library/city.java:35-49`, `:1367-1450`), militia and bans (`:473-780`).
- **Elections** run from the city's voting terminal (`script/terminal/city_vote.java`,
  `script/terminal/ballot_box.java`). *Unverified:* where the date of the next election is kept.
- **A citizen's city changes** raise `OnCityChanged(oldCity, newCity)` on the creature
  (`serverGame/…/object/CreatureObject.cpp:8786`).
- **NPC cities** are regions of `geographicalType` city in the region tables, their places on the
  planetary map, their own spawners (`script/city/city_spawner.java`, `guard_spawner.java`), and
  scripted events in a few (Bestine's politician event, `script/city/bestine/politician_event_master.java`;
  its raids, `city_raid_spawner.java`).

**What the product does with it today.** `situation` names the city a character stands in or the
nearest one, and a player city (`getCityAtLocation`, `cityGetName`). Player cities are among the
map's places. The canon cannot name a city as anything but text. #197 lists "city" as a scope that
could follow, waiting for a map kept between restarts.

**The gap, judged.**

- **A city is the natural stage of most stories, and the canon cannot hold one.** A setting "in
  Bestine the governor's election is rigged" or a cast entry "lives in Theed" is text. The service
  cannot tell an agent on Bestine's streets that it applies, nor refuse a cast entry placed in the
  wrong city.
- **Player cities are news the service never hears**: a city founded, a rank gained, a new mayor.
  The game has every fact (rank, citizens, mayor, creation time) behind read-only natives.
- **A story in a player's city needs that mayor's yes** (game-systems.md, section 2). Nothing asks.
- Taxes, bans and militia are the mayor's: never ours to change.

**What it would take.**

- **Bridge verb `city` (medium, a new image), read-only:**

  ```text
  game any runScript gm.gm_bridge city id=<id>&action=list
    OK <id> n=<count>
    c|<city id>|<name>|<planet>|<x>|<z>|<radius>|<rank>|<citizens>|<spec>|<faction>|<created>
  game any runScript gm.gm_bridge city id=<id>&action=read&city=<city id>
    OK <id> …the line above… mayor=<character name> structures=<count> income=<n> property=<n> sales=<n> travel=<cost>
  ```

  No citizen names, ever; the mayor's name only on `read` (a public office in the game; whether it
  is news is the owner's question).
- **Service:** player cities and NPC cities (the map's `city` category and the city regions) as one
  list of cities with planet, centre and radius, kept with the map and read again daily. A **city**
  in the "Where it applies" of #197 (setting, cast, scene template), checked against that list. A
  daily comparison writes headlines by rule: a city founded, a rank gained, a mayor changed (the
  last only with the owner's yes, below). A world change inside a player city's radius waits for a
  person with the city named in the reason.
- **Form:** "Where it applies" offers cities under each planet; a cast entry gets "Lives in" (a city
  or a place).
- **Not to build:** anything that writes to a city (taxes, bans, militia, mayor, specialisation),
  or a story set in a player city without a step that asks its mayor (`ask`) and waits.

**Rating.** Mapped: **thin**. Adds to stories: **high** for canon scope, **medium** for news.

### 5. Structures and housing (deeds, placement, permissions, maintenance, vendors inside)

**What the game has.** `script/library/player_structure.java` (6,938 lines): creation from a deed
(`createPlayerStructure` :227, `canPlaceStructure` :985), owner and permission lists (entry, ban,
admin, vendor, hopper: :1508-1710, :3367-3497), maintenance and decay (:1366-1452, `payMaintenance`
:3545, `damageStructure` :3662), pack-up and abandonment (:1927, :2581-2711), destruction (:3771).
Placement raises `OnPlaceStructure` (`CommandCppFuncs.cpp:5500`). Structures are saved:
`schema:building_objects.tab`, `installation_objects.tab`, `harvester_installation_objects.tab`,
`factory_objects.tab`, and the owner is a column of every tangible
(`schema:tangible_objects.tab:5`, `owner_id`, with an index at `:19`).

**What the product does with it today.** `lots` reads and adjusts a character's lot count (support).
The service reads the positions of players' structures from the database, without owners, to keep
a world change clear of them (`packages/core/ground.ts:66-110`).

**The gap, judged.** For stories, nothing should change: a player's house is theirs. Two gaps are
real and both are operations, not storytelling: support cannot answer "where is my house" (the
owner is a column, so a read-only query answers it), and a world change is kept clear of
structures but a story step's `go` point is not.

**What it would take.** Service only, small: keep a story step's point the same distance from
players' structures as a world change (`ground.ts` already has the reading). The support query
belongs to #136. **Not to build:** a structure placed by the game master (`createPlayerStructure`
makes an owned building that the game saves and charges maintenance for), anything on a player's
permission lists, and a story that uses a player's house as a place.

**Rating.** Mapped: **thin**. Adds to stories: **low** (on purpose).

### 6. Resources, surveying and harvesting

**What the game has, and what the product does with it,** are in [resources.md](resources.md) and
the design document's resource report: every live type, its planets, attributes and end, harvesters
in aggregate, asking prices; density and the richest point (`resource`, bridge 1); the `survey`
event (bridge 2); a phase that ends when a type ends (`until`), arc patterns drafted for a new type.

**The gap, judged.** Small and known: a story step that waits for a survey (resources.md, step 5,
not built). One trigger is unused: `OnRequestCoreSample` (`ScriptFunctionTable.cpp`, the sampling
a player does after a survey), which would let a phase count samples taken of a type, not only
surveys. Sampling is where a surveyor spends their time; a survey is a glance.

**What it would take.** The survey step (service, small, the event exists). A `sample` event beside
`survey` (bridge, small, rides on any new image). **Not to build:** any change to resources (the
product's own rule, resources.md section 9).

**Rating.** Mapped: **deep**. Adds to stories: **low** (what is left).

### 7. Crafting (schematics, experimentation, factories, stations)

**What the game has.**

- **Prototypes.** When a player finishes a prototype the game raises `OnCraftedPrototype(prototype,
  schematic)` on the player (`serverGame/…/object/PlayerObject.cpp:2945-2957`, only when the
  prototype is kept; `ScriptFunctionTable.cpp:329`). The game's own quests use it
  (`script/player/player_saga_quest.java:1091` for chronicles' craft tasks).
- **Factories** raise `OnManufactureObject` for each item made (`serverGame/…/object/FactoryObject.cpp:960`).
- **Community crafting**: a server-wide project that players feed with crafted parts, tracking
  quantity and quality by player and paying prizes from a table
  (`script/library/community_crafting.java:13-60`, 1,754 lines; used by the Force-sensitive
  village's phases, `script/conversation/qtqc_phase_2.java`, `quharek_phase_2.java`). It is the
  game's own "everyone builds the shield generator" event.
- **Schematics** are granted by skills and items (`OnGrantedSchematic`); draft schematics are
  object templates under `object/draft_schematic/`.

**What the product does with it today.** A chronicle can hold a craft task (`chronicle`, relic of
kind craft). The **playable story** cannot: its step kinds are `message`, `go`, `hunt`, `find`,
`scene`, `choice` (`packages/core/plan.ts:21`). No tool names a schematic; nothing hears a
prototype finished; the resource report knows what crafters need (resources.md section 4) but no
story asks them to make anything.

**The gap, judged.**

- **Crafters are left out of the living world.** Every typed thing a phase or a story step can wait
  for is combat, travel or finding. The game reports every prototype and every factory run.
- A playable story has no `craft` step although the chronicle under it has the task.
- An arc cannot say "the militia needs 200 medpacks": `counts` is free text and an agent's `count`
  is the only way to move it.
- **Built our own where the game has one:** a "supply drive" phase would be counted by hand; the
  game has community crafting, built for exactly that.

**What it would take.**

- **Event `crafted` (small, a new image):** the bridge's player script handles
  `OnCraftedPrototype` and writes `{"type":"crafted","player":…,"scene":…,"schematic":"object/draft_schematic/…/x.iff","item":"<template>"}`.
  No quality, no attributes: what was made, not how well.
- **Service:** `catalog kind=schematic` from the draft schematic templates (names checked like any
  template); a playable story step `craft` (schematic, count), built on the chronicle's craft task
  and checked against the catalog; a phase's typed count `crafted` (proposal 2).
- **Not to build now:** driving community crafting. Its tracker, schematics and prize tables are
  server data, it pays prizes outside the product's budget, and it is written around the village's
  phases. *Unverified:* whether a tracker can be set up by script for another schematic. Worth a
  spike when crafting stories exist.

**Rating.** Mapped: **thin**. Adds to stories: **high** (a whole profession group gains a way in).

### 8. The economy's places (bazaar, vendors, credits and their sinks)

**What the game has.** The commodities server and its tables (`schema:market_auctions.tab`,
`market_auction_bids.tab`, `auction_locations.tab`); vendors (`script/terminal/vendor.java`,
`script/library/vendor_lib.java`, the triggers `OnVendorStatusChange`, `OnVendorItemCountReply`,
`ScriptFunctionTable.cpp:337`); named money accounts (`script/library/money.java`); the game's
own sinks: tickets (section 3), structure maintenance and property tax (section 5), city taxes
(section 4), bazaar fees (`OnRequestAuctionFee`).

**What the product does with it today.** The resource report reads asking prices (a unit, by
planet, no seller). Credits held are readable with `sql` by hand. Every credit given is recorded
and held to budgets (`packages/core/budget.ts`); #137 asks for the reward table and a daily reading
of the economy.

**The gap, judged.** For stories, the market is a source of news and atmosphere, which the report
already gives for resources. What is missing is the other side of a budget: how much the game
itself takes out (sinks), so that "a reward is small" can be measured against what flows. That is
#137's daily reading, extended with sums of maintenance pools and city treasuries. Vendors as story
places (a "trader's row") would name players: no.

**What it would take.** Service only, read-only SQL, as part of #137: credits held, listings, and
the sinks' balances (maintenance pools, city treasuries), as totals. **Not to build:** listing,
buying, bidding, a vendor of the game master's, or any read that names a seller.

**Rating.** Mapped: **adequate** for what stories need. Adds to stories: **low**.

### 9. Spawning, creatures and NPC templates (static spawners, lairs, dynamic regions, buildouts)

**What the game has.**

- **The creature table** `datatables/mob/creatures.tab`: 6,749 creatures, each with `BaseLevel`,
  `difficultyClass`, `where` (the planet or place it belongs to: 753 Tatooine, 570 Naboo, 1,227
  "global"), `socialGroup`, `pvpFaction`, `niche`, `aggressive`, `assist`, `stalker`,
  `canOfferMission`, `clothesList`, `lootTable` (row 1 of the table).
- **Lairs**: 1,829 tables in `datatables/npc_lair/` (mobiles, spawn limit, buildings by difficulty).
- **The game's own spawning**: `datatables/spawning/` (ground spawning, static NPCs, patrols, theme
  parks, POIs, holidays, dungeons, heroics), spawners in `script/systems/spawning/`, and the
  objects of buildout areas (`shared/buildout/areas_<planet>.tab`), which the client holds too.
- Decided and documented: timed spawn regions spawn once; a lair respawns and is not saved
  ([spawn once](../knowledge/timed-spawn-regions-spawn-once.md),
  [a lair](../knowledge/a-lair-is-not-saved-and-takes-its-creatures.md)).

**What the product does with it today.** `spawn` and `scene` for one player; `world kind=npc` with
a keeper that respawns; `world kind=lair`. Names checked against `creatures.tab` and the lair tables.
`catalog kind=creature` matches text anywhere in a row (`drivers/swg-source/bridge.ts:466-497`).
The cast kind names a creature (`mobile`), a mood, and what the character knows.

**The gap, judged.**

- **A creature is chosen by text, with no fit.** An agent who wants "a bandit for a level 15
  character on Naboo" greps. The table says, per creature, which planet it belongs to, its level,
  its faction and social group, and whether it attacks on sight. A world change puts a Tatooine
  creature on Endor and nothing warns.
- **The cast has no appearance beyond the creature.** `clothesList` and the game's NPC
  customisation (`datatables/npc_customization/`) are unused. *Unverified:* whether a keeper's
  character can be dressed by script without a new template.
- **A lair cannot end a phase.** "The raiders' camp is destroyed" is the natural end of a hunting
  phase; the bridge can ask whether a lair still stands (`lair check`), but a phase has no such
  condition, and a lair that ends by itself (after many respawns, or unvisited for hours) cannot be
  told apart from one players destroyed.
- **Leave alone:** changing what the game's own town spawners spawn (living-world.md lists it; each
  change must be put back after every restart and touches places players rely on).

**What it would take.**

- **Service only (small to medium):** `catalog kind=creature` with filters `planet` (from `where`,
  planets and "global"/"anywhere"), `level` (a band, against `BaseLevel`), `faction`, `group`
  (`socialGroup`) and `aggressive`; each answer line shows them. The world change editor and the
  cast's "Appears as" use a picker on these. A world change or cast placement whose creature's
  `where` is another planet gets a warning (not a refusal: a smuggler travels).
- **A phase condition `lair_gone` (small service, plus a small bridge change for the cause):** the
  phase ends when its lair is gone. With bridge work, `lair` writes an event when its lair is
  destroyed by players (`script/systems/npc_lair/lair_destruct.java:29-55` is where that happens),
  so the outcome can be "destroyed" and not "faded".
- **Not to build:** dynamic spawn regions and theaters (decided), changes to the game's spawners.

**Rating.** Mapped: **adequate**. Adds to stories: **high** (the typed creature picker is the
single largest gain in accuracy for the least work).

### 10. Conversations

**What the game has.** 1,397 conversation scripts (`script/conversation/`) whose text is string
ids the client holds. The engine's conversation window accepts **prose packages** for the greeting
and for each response (`base_class:13313-13446`; read in C++,
`serverScript/…/ScriptMethodsNpc.cpp:132-147`: a response given as an out-of-band string is unpacked
as a prose package and added). A prose package can carry free text in a parameter, the way the
bridge's comm calls already do with `saga_system:holocron_string_message`
([client strings](../knowledge/client-strings-cannot-be-added.md)). **The catch:** when the player
picks a response, the NPC's script is told the response's string id, and for a prose response that
is the carrier's id (`serverGame/…/object/TangibleObject_Conversation.cpp:372-390`): two responses
that use the same carrier cannot be told apart.

**What the product does with it today.** Characters speak in spatial chat: an agent through
`actor say`, or a character that answers by itself (a model says one line back). A player's choice
is a list window (`ask kind=list`). The game's conversation window is not used.

**The gap, judged.** A player who clicks "Converse" on a character the game master placed gets
nothing; players of this game expect a window with choices. The product's choice window works and
branches stories; it does not look like talking to someone. This is immersion, not capability.

**What it would take.** A **spike** first (small, no change merged): find in the client's string
files how many distinct strings consist of a single parameter (`%TO` and the like). With one
carrier, a free-text greeting and one response ("Goodbye") work; with N carriers, N choices. If
enough exist: a `converse` action on `actor` (greeting, up to N responses) and an `answer` event
like `ask`'s. **Not to build** before the spike: anything that assumes free-text responses can be
told apart.

**Rating.** Mapped: **thin**. Adds to stories: **medium**, depending on the spike.

### 11. Dungeons, instances and heroics

**What the game has.** Fifteen instances in `datatables/instance/instance_datatable.tab` (the
heroics, Echo Base, the Mustafar areas, the droid factories), each with entry and exit points,
minimum and maximum players, a key, a time limit and a lockout (header, rows 3-17);
`script/library/instance.java` (`requestInstanceMovement` :235, players in an instance :118-145,
flags :196-231); dungeon spawns in `datatables/spawning/dungeon/`.

**What the product does with it today.** Nothing. game-systems.md proposes clearing a lockout for
support (#136).

**The gap, judged.** "A story's last act in a private copy of a place" sounds right and is not: an
instance's content is fixed and scripted, its lockouts are the game's pacing, and sending a player
in moves them out of the world where the arc is. What a storyteller can use is knowledge: an arc
whose phase says "the Axkva Min is stirring" should be able to name the heroic, and an agent
should know its group size.

**What it would take.** Service only, small: `catalog kind=instance` from the table (name, players,
time limit, lockout), and the names checked when canon text or a story step cites one. **Not to
build:** moving players into instances, lockout changes outside support.

**Rating.** Mapped: **unmapped**. Adds to stories: **low**.

### 12. Space (ships, space zones, stations)

**What the game has.** Space zones are game servers of their own (`space_<planet>`, the
`datatables/space_zones/` and `space_content` tables); ships are made by `space_create.createShip`
(`script/library/space_create.java:15-27`); space quests in `datatables/spacequest/` (assassinate,
convoy, escort, patrol, …); a family of ship triggers (`OnShipWasHit` … `OnSpaceUnitDocked`,
`ScriptFunctionTable.cpp`).

**What the product does with it today.** Nothing. #197 counts a planet's space zone as that
planet for what agents are told. `world` and `scene` run on ground scenes only.

**The gap, judged.** A space phase ("pirates over Naboo") would need ships placed and directed
in space: a second actor system (ship AI, not creature AI), on servers the bridge has never run
on, for a part of the game few players on this server use. Granting a shipped space quest is the
other assessment's (quests).

**What it would take.** Nothing now. **Not to build:** ships of the game master's, space world
changes. Revisit when players ask for space.

**Rating.** Mapped: **unmapped**. Adds to stories: **low** on this server.

### 13. Weather and time of day

**What the game has.** Weather: `setWeatherData(index, windX, windZ)` (`base_class:19048`), not
saved and not readable ([weather](../knowledge/weather-is-not-saved-or-read.md)). Time of day:
`getLocalTime()` is the game clock modulo the planet's environment cycle, as a fraction
(`serverScript/…/ScriptMethodsTerrain.cpp:548-565`), and `getLocalDayLength()` is a **stub that
always answers 0.5** (`:569-579`). `utils.isNightTime()` compares the two
(`script/library/utils.java:2496-2498`), so "night" is the second half of every cycle.

**What the product does with it today.** Weather: a world change of kind `weather`, set again after
a restart, undone to what was there (bridge 3). Time: `situation` says "day" or "night" from
`isNightTime` (`script/gm/gm_bridge_player.java:1152`).

**The gap, judged.** A scene or a phase cannot be timed to nightfall ("the raiders come after
dark"), and an agent cannot say when night falls. The game clock and the planet's cycle length are
enough to compute it, but the cycle length is in the planet's terrain file, not a native.
*Unverified:* that the client draws night over the same half of the cycle; the day length being a
stub says only that the server does not know better.

**What it would take.** Bridge (small, any new image): `hello` or `situation` adds
`cycle=<seconds> at=<0..1>` for the answering planet (from `getLocalTime` and the terrain's cycle,
*unverified* how a script reads the latter: a measured fallback is two readings a known time apart).
Service: "night falls on Tatooine in 12 minutes" in `situation`; a scene's optional "at night"
that waits. Add `getLocalDayLength` to [natives that are stubs](../knowledge/natives-that-are-stubs.md).
**Not to build:** wind (the client hears only the index), weather by region (the game has none).

**Rating.** Mapped: **adequate** (weather), **thin** (time). Adds to stories: **low to medium**.

### 14. Holidays and buildout events

**What the game has.** Four holidays switched by configuration and started universe-wide
([two switches](../knowledge/holidays-two-switches.md)). When an event starts, the buildout manager
loads every buildout area whose `eventRequired` names it, and unloads them when it stops
(`serverGame/…/core/ServerBuildoutManager.cpp:602-617`, `onEventStarted` :1204, `onEventStopped`
:1453). The areas are in `shared/buildout/areas_<planet>.tab`, column `eventRequired`: 24 areas,
for example Life Day at Mos Espa, Wayfar, Dearic and Doaba Guerfel; Halloween at Mos Eisley and
Moenia; Empire Day and Remembrance Day at Theed, Coronet, Tyrena, crash sites on Rori, Talus and
Yavin 4, and Nym's stronghold on Lok; Love Day at Tyrena, Kaadara and on Endor.

**What the product does with it today.** An event of the canon that names a holiday starts it on
its start and stops it on its end (#154; the bridge verb is bridge 4, specified, not in the game's
scripts yet). An event has no planets (#197: a holiday is everywhere).

**The gap, judged.** The canon says "Life Day" and nothing says where it appears. An agent writing
a Life Day story does not know that Wayfar is dressed and Theed is not, and the news cannot say
"the Life Day tree stands in Dearic". The data is a column of a table the service can read.

**What it would take.** Service only, small: read `eventRequired` from the areas tables once, name
each area's planet and the nearest map place; the event form shows "Where it shows: …" under the
holiday picker; `canon` and `situation` tell agents the places of a running holiday on the
character's planet. **Not to build:** events of our own (a new buildout area is client data),
city raids and invasions (the other assessment's, and configuration keys).

**Rating.** Mapped: **adequate**. Adds to stories: **medium**.

### 15. Collections

**What the game has.** `shared/collection/collection.tab`: 6,207 rows of books, pages,
collections and slots, with prerequisites, titles and a `trackServerFirst` column. Slots are filled
by clicking world objects (`script/systems/collections/consume_click.java` and its siblings), by
loot and by quests. Each change raises `OnCollectionSlotModified(book, page, collection, slot,
counter, previous, current, max, completed)` on the player (`serverGame/…/object/PlayerObject.cpp:7573`,
`:7618`, `:7686`; `ScriptFunctionTable.cpp:404`), and the first on the server to finish a tracked
collection raises `OnCollectionServerFirst` (`CreatureObject.cpp:9970`). The server firsts are
saved as an object variable on the planet object (`serverGame/…/object/PlanetObject.cpp:63-64`,
`collectionServerFirst`).

**What the product does with it today.** Support tools: `badge`, `collection` (status, slot, add).
A story's reward list takes an item, credits, experience or a buff, not a slot (game-systems.md
section 2).

**The gap, judged.**

- **"The first on the server to …" is the best news the game makes, and nobody hears it.**
- An existing collection is a ready-made progress bar for a hunt ("find the six lost relics"),
  shown in the player's own collection window. The product cannot place a clickable piece of one,
  nor wait for a slot.
- A new collection or slot is client data: not possible.

**What it would take.**

- **Events (small, a new image):** `collection` from `OnCollectionSlotModified` only when a
  collection completes, and `first` from `OnCollectionServerFirst`. Written with the collection's
  name, never the book's internals.
- **Service:** a headline by rule for a server first (naming the character: the owner's question,
  section 8); a phase's typed count `collection` (completions of a named collection); a story step
  that waits for a slot (*unverified* which slots can be given by a placed object without a new
  template: the click scripts read the slot from object variables, `consume_click.java:34-60`).
- **Not to build:** granting slots as rewards outside a story's budgeted rewards (the other
  assessment's), new collections.

**Rating.** Mapped: **thin**. Adds to stories: **medium**.

### 16. The planetary map and waypoints

**What the game has.** Static, dynamic and persisted map locations on each planet object, all in
memory (`PlanetObject.h:209-226`); `addPlanetaryMapLocation(object, name, x, z, category,
subCategory, type, flags)` (`base_class:18234`); datapad waypoints saved with the character
(`createWaypointInDatapad`, `base_class:5120`).

**What the product does with it today.** Reads every running planet's map
([the planets' own maps](../design/game-master.md#the-planets-own-maps)); `onMap` puts a world
change's place on the map under one of the game's categories and puts it back after a restart
(bridge 1 `map`); `player action=waypoint` gives a waypoint with an undo.

**The gap, judged.** Small. `onMap` has a name and a category; the verb takes a sub-category too
(`docs/design/gm-bridge-protocol.md`, `map`) and the world change cannot say one, so a camp is
"Camp", never "Camp: Rebel". A place of the canon (kind `place`) cannot be put on the map without
placing an object there. A waypoint cannot ride in a mail (game-systems.md).

**What it would take.** Service and form, small: `onMap.sub` checked against
`datatables/player/planet_map_cat` (the verb already refuses an unknown one). **Not to build:**
map places without an object in the world (the native takes an object; a hidden marker object is
possible but every one is one more thing to put back).

**Rating.** Mapped: **deep**. Adds to stories: **low**.

### 17. NewsNet and other readable surfaces (terminals, signs, holograms, comm messages)

**What the game has.** NewsNet terminals (`object/tangible/terminal/terminal_newsnet.tpf:23`, with
`gm.gm_news` listed last so it runs first); the login message; mail; comm calls with a face;
message windows; object names (a sign is a named object).

**What the product does with it today.** All of these, as channels: `news` (editions on the
terminals, bridge 1), `news action=login_set`, `narrate` (message, box, comm, mail), props that show
text to one player when found, named world objects.

**The gap, judged.** One surface is missing: **a notice anyone can read.** A prop shows its text to
the player it was placed for and removes itself; a world object shows a name of 40 characters.
"A wanted poster on the cantina wall" or "the governor's proclamation by the fountain" has no
channel that every passer-by can open and that stays for a phase.

**What it would take.** Bridge (small, a new image): `world kind=object` takes `text` (up to 1,000
characters); the bridge attaches a small script that shows it in a message window to whoever uses
the object, and never removes the object. Checked like a headline (it is read by everyone, so it
waits for a person when an agent writes it, as `news action=add` does). It rides on the template
class of section 1 (the object must be scenery). **Not to build:** holograms of characters (a
hologram is an appearance on a creature, *unverified* by script), anything on the terminals'
other menus.

**Rating.** Mapped: **adequate**. Adds to stories: **medium**.

## Across the systems: the ratings

| # | System | Mapped today | Adds to stories | The change that matters most |
|---|---|---|---|---|
| 1 | Objects and templates | thin | medium (protection: highest) | Refuse working objects (proposal 1) |
| 2 | Planets, zones and regions | thin | high | A phase's area with entry events (3); a place's level band (5) |
| 3 | Travel | unmapped | medium | The travel network read, a ticket event (8) |
| 4 | Cities | thin | high | Cities read, as scope and news (7) |
| 5 | Structures and housing | thin | low | Story points kept clear of structures |
| 6 | Resources, surveying, harvesting | deep | low | The survey step; a sample event |
| 7 | Crafting | thin | high | A crafted event, schematics, a craft step (6) |
| 8 | The economy's places | adequate | low | Sinks in #137's daily reading |
| 9 | Spawning, creatures, NPC templates | adequate | high | Creatures by planet, level and faction (4); `lair_gone` |
| 10 | Conversations | thin | medium | A spike on free-text responses |
| 11 | Dungeons, instances, heroics | unmapped | low | A catalog of instances |
| 12 | Space | unmapped | low | Nothing now |
| 13 | Weather and time of day | adequate, thin | low to medium | When night falls |
| 14 | Holidays and buildout events | adequate | medium | Where a holiday shows (9) |
| 15 | Collections | thin | medium | Server firsts and completions (10) |
| 16 | Planetary map and waypoints | deep | low | A sub-category on `onMap` |
| 17 | NewsNet and readable surfaces | adequate | medium | A notice anyone can read |

What the table says in one paragraph: the product is deep where it chose to go (resources, the map,
placing and putting back), and the world systems it has not touched are the ones that would let a
phase be **counted by the game** instead of by an agent (regions, crafting, collections, travel)
and let canon **name what the game names** (cities, creatures that fit, a place's level band,
where a holiday shows). Both raise resolution without spending anything.

## The ten changes that raise the resolution most

Ranked by what they protect first, then by how much they let canon, phases and arcs say in a form
the service checks against the game, then by cost. Each is written as an issue could be; none is
filed.

How the typed counts of proposal 2 work, once the events of proposals 3, 6, 8 and 10 exist:

```mermaid
sequenceDiagram
    participant P as Player
    participant G as Game (trigger)
    participant B as Bridge player script
    participant S as Service (event reader)
    participant A as Arc clock and ledger
    P->>G: walks into the phase's area
    G->>B: OnEnterRegion(tatooine, gm_w-k3f9)
    B->>S: event entered, region gm_w-k3f9
    S->>A: matches the running phase's counts
    A->>A: count plus one, the player in the ledger
    A-->>S: count reached
    S->>A: phase ends, outcome by rule
```

The phase's `counts` becomes typed, with the free line kept as its words:

```mermaid
classDiagram
    class ArcPhase {
        title
        text
        days
        count
        counts : words
        tally : Tally
        until : Condition
    }
    class Tally {
        kind : entered or crafted or survey or found or quest or collection or ticket
        target : area id, schematic, type, collection, planet
        per : each or players
    }
    ArcPhase --> Tally
```

### 1. Refuse working objects in `world` and `prop`

- **Why:** by reading, a bank, bazaar, mission or character-builder terminal placed as a prop or a
  world object works for anyone who reaches it, and the upstream configuration lets the character
  builder hand out credits and items. A prop needs no approval. This is principle 6 broken without a
  grant on record (section 1).
- **What:** a template class from the `.tpf` chain (scenery or working, by its scripts); `world
  kind=object` and `prop` refuse working templates with one sentence naming the script; `prop`
  limited to `object/(static|tangible)/`; the rule's comment corrected; optionally the bridge
  detaches scripts from what it creates (new image). A note in `docs/knowledge/`.
- **Done when, on the deployed server:** a `prop` and a `world place` of
  `object/tangible/terminal/terminal_bank.iff` are refused with the script named, seen in Agent
  activity; a tent and a crate still place, seen in game with the test character. Nobody tries a
  working terminal on the live game.

### 2. A phase counts what the game reports, not what an agent says

- **Why:** today a phase's `count` moves when an agent calls `arc action=count`, and `counts` is a
  line of words. The ledger asks for evidence and parks what has none. The game already reports
  quest tasks, finds, surveys and scene events, and will report more (proposals 3, 6, 8, 10).
- **What:** a phase's `tally` beside its words: `kind` (`entered`, `crafted`, `survey`, `found`,
  `quest`, `collection`, `ticket`), its target (checked against the game: an area of the phase, a
  schematic, a resource type, a collection, a planet), and `per` (each event, or each player once).
  The service's event reader counts matching events of a running phase and puts the player in the
  ledger, by rule, with no model and no approval (the event is the evidence). `arc action=count`
  stays for what the game cannot see. Kinds whose event the game does not send yet are refused on
  save with the bridge version they need (`BRIDGE_SINCE`).
- **Done when:** on the deployed server, an arc whose phase tallies `survey` of a live type counts
  the test character's survey within a minute, and the arc page shows the count and the character
  in the ledger; the phase ends on its count with its outcome. Screenshots of the arc page and the
  game.

### 3. A phase's area: a notify region and an `entered` event

- **Why:** a phase has points; players and stories have places. The game marks areas and tells a
  player's scripts on entry (section 2). With it, "anyone who reached the crash site" is a count,
  a credit and a news line the service can prove.
- **What:** bridge verb `region` (place, check, remove; the name prefixed `gm_`, neutral flags,
  `notify` on); the `entered` event; a world change kind `area` with the persistence rule drawn
  below (the game keeps it, so the service checks before it places, and removes on undo); the
  phase editor's "Where it happens"; the tally kind `entered`.
- **Done when:** on the deployed server, an approved test arc's phase draws an area; the test
  character walks in and the event is in the service's log; the phase's tally counts it; after the
  phase ends `region check` answers `on=0`; after a restart of the game during the phase the region
  is there once, not twice. Screenshots and the log lines on the issue.

```mermaid
stateDiagram-v2
    [*] --> Wanted : phase begins
    Wanted --> InGame : region place
    InGame --> InGame : game restarts, region check finds it
    InGame --> Wanted : region check finds none
    InGame --> Removing : phase ends or undo
    Removing --> [*] : region remove, check answers on=0
    Wanted --> [*] : phase ends before it was placed
```

### 4. Creatures by planet, level and faction

- **Why:** a creature is picked by text search; the game's table says where each creature belongs,
  its level, faction and group. A wrong creature is the most visible error a story makes.
- **What:** `catalog kind=creature` with `planet`, `level` (a band), `faction`, `group`,
  `aggressive`; each line shows them. The world change editor, a story's `hunt` step and the cast's
  "Appears as" use a picker on these filters. A warning (not a refusal) when a placed creature
  belongs to another planet, or its level is far from the change's.
- **Done when:** on the deployed web application, the cast picker filtered to Naboo, level 10 to 20,
  lists only such creatures; a world change of a Tatooine-only creature on Naboo shows the warning
  on the form and in the approval. Screenshots.

### 5. A place's ground and level band

- **Why:** the game states each area's level band and ground; the product checks footing, water and
  walls, not whether a level 12 story belongs there. #197 left a level band for later; this gives
  it the game's own numbers.
- **What:** the region tables' `geographicalType`, `minDifficultyType`, `maxDifficultyType`,
  `municipal` read with the names the catalog reads; the place check and `catalog kind=place` name
  the smallest region at a point with its band; a world change, lair or story step outside the band
  gets a warning on the form and in the approval's reason; `situation` WHERE adds the band.
- **Done when:** on the deployed server, `catalog kind=place` for a point in the eastern Dune Sea answers
  with its band; a lair at level 70 there shows the warning; `situation` for the test character
  shows the band (Agent activity). Screenshots.

### 6. Crafting in stories

- **Why:** crafters have no way into the living world; the game reports every prototype.
- **What:** the `crafted` event (bridge, new image); `catalog kind=schematic`; a playable story step
  `craft` on the chronicle's craft task; the tally kind `crafted`.
- **Done when:** on the deployed server, the test character crafts a prototype and the event is in
  the service's log; a test story with a `craft` step completes when the test character crafts it;
  a test phase tallying that schematic counts it. Screenshots of the game and the arc page.

### 7. Cities as places, scope and news

- **Why:** most stories happen in a city; the canon cannot name one, and the game's player cities
  make news nobody hears.
- **What:** bridge verb `city` (read only; section 4); the service's list of cities (player and
  NPC) per planet; a city in #197's "Where it applies" for setting, cast and scene template, and
  "Lives in" on a cast entry; headlines by rule for a city founded or ranked up; a world change
  inside a player city's radius waits for a person with the city named.
- **Done when:** on the deployed server, a setting scoped to one city is told to an agent whose
  character stands there and not to one in the next city (Agent activity); the city list on the
  Canon page shows the server's player cities with rank and citizens count, no citizen names.
  Screenshots.

### 8. The travel network, and a ticket as evidence

- **Why:** agents tell players to take shuttles that may not exist; a war push has a ticket cost
  the approver does not see; travel is evidence of taking part.
- **What:** bridge verb `travel` (points, cost); travel points in `catalog kind=place` with their
  cost; a story step's or world change's nearest travel point named; the surcharge sentence on a
  `gcw` change's approval; the `ticket` event and the tally kind `ticket`.
- **Done when:** on the deployed server, `catalog kind=place` lists Tatooine's travel points with
  their costs as the game's terminal shows them (a screenshot of both); the test character buys a
  ticket and the event is in the log. Screenshots.

### 9. Where a holiday shows

- **Why:** an event of the canon names a holiday; nobody can say where it appears, although a
  table of the game says so for 24 areas.
- **What:** service read of `eventRequired` in `shared/buildout/areas_<planet>.tab`; "Where it
  shows" under the holiday picker; the places of a running holiday on the character's planet in
  `situation` and `canon`.
- **Done when:** on the deployed web application, an event naming Life Day lists Mos Espa, Wayfar,
  Dearic and Doaba Guerfel; during a test holiday on a test server, `situation` on Tatooine names
  the two places. Screenshots.

### 10. Collections: server firsts and completions

- **Why:** "the first on the server to …" is news the game makes and saves; an existing collection
  is a progress bar players already read.
- **What:** the `collection` (a completion) and `first` events; a headline by rule for a server
  first (with or without the name, section 8); the tally kind `collection`.
- **Done when:** on a test server, completing a small tracked collection with a test character
  writes both events and the headline appears on the News page. Screenshots.

## What could follow, and what to leave alone

**Could follow**, each worth an issue when the ten above are done:

| What | Why it waits |
|---|---|
| A notice anyone can read (section 17) | Needs proposal 1's template class first |
| `lair_gone`, with players' destruction told apart (section 9) | Needs a small bridge change; useful once phases tally |
| The survey step and a `sample` event (section 6) | Planned in resources.md |
| When night falls (section 13) | How a script reads the planet's cycle is *unverified* |
| The conversation window spike (section 10) | Research before any build |
| A sub-category on `onMap` (section 16) | Small polish |
| A catalog of instances (section 11) | Knowledge only |
| A **temporary landing point** for an arc's front (section 3) | The owner's question: `addPlanetTravelPoint` is real and the city shuttleports prove free-text names reach the travel window, but a point moves players and credits, is lost at every restart, and a player who bought a ticket to it when the phase ends is stranded. *Unverified* how a point with no shuttle at the far end behaves |
| Community crafting for a phase (section 7) | A spike first: its tracker and prize tables are server data |

**Leave alone**, with the reason:

| What | Why |
|---|---|
| Space world changes | A second actor system for a part of the game little used here |
| Anything written to a player's structure, city, vendor, listing or harvester | It is theirs |
| Regions that change rules (no-build, PvP, no-spawn) | They change what players may do without telling them |
| The game's own spawners, timed spawn regions, theaters | Decided (#155); put back after every restart |
| New collections, events of our own, conversation text | Client data |
| Changing travel costs or closing starports | Strands players and moves credits |

## Questions for the owner

1. **Is `[CharacterBuilder]` switched on in the live game's configuration?** The upstream file
   switches every part of it on (`configs:linux/localOptions.cfg:341-353`). If yes, proposal 1 is
   urgent, and the live configuration should switch it off unless the owner wants the terminal.
2. **May a phase draw an area the game itself saves?** A notify region is the one world change the
   game keeps across restarts; the service must check before placing and remove on undo, and a
   store restored from an old backup can leave one behind (listed for a person to remove).
   Recommended: yes, with the `gm_` prefix and neutral flags only.
3. **Is a player city's mayor news?** The game shows the mayor to every visitor. Recommended: a
   city's founding and rank are news; a mayor's name only with the owner's yes (it joins the open
   question in AGENTS.md section 8 on naming characters).
4. **Is a collection's server first news with the character's name?** The game already announces
   nothing; the product would. Recommended: follow the answer to AGENTS.md section 8's naming
   question.
5. **Should the game master ever place a working object** (a mission terminal at an arc's camp, a
   crafting station at a workshop)? Recommended: not now; refuse all working templates first.
6. **A temporary landing point for an arc's front:** worth a spike? Recommended: only after
   proposals 1 to 3.
7. **Is a conversation window worth a spike** (finding carrier strings in the client's files)?
   Recommended: yes, small, after proposal 4.

## What the existing documents state that is wrong

Each is to be corrected where it stands, in its own pull request.

1. **game-systems.md, the index, row "Regions and cities"** (line 60) lists "a timed region that
   spawns from a table (`createCircleRegionWithSpawn`)" as not used yet. Section 2's "Regions" row
   (line 127) records it as **not used, by decision** (#155). The index is stale.
2. **game-systems.md, section 2, row "NewsNet terminals"** (line 123) says "Not used in the game
   yet" and calls the terminals' side "bridge work", and **section 5, item 5** (line 276) calls it
   step 2 still to do. The game's side is merged: `object/tangible/terminal/terminal_newsnet.tpf:23`
   lists `gm.gm_news`, the verb is in bridge 1, and news-terminals.md section 7 and the index's own
   row (line 73) say so. **game-master.md, section 11** (line 3266) lists it as not built in the
   same way.
3. **knowledge/planetary-map-in-memory.md** (line 19) says putting the game master's own places on
   a player's map "is not built". It is: the bridge verb `map` (bridge 1) and `onMap` on a world
   change.
4. **game-systems.md, section 1, row "Housing and structures"** (line 106) says a query "over the
   structures' saved variables may answer" who owns a structure, *unverified*. The owner is a
   column of every tangible, `owner_id` (`schema:tangible_objects.tab:5`, indexed at `:19`): no
   object variable is needed.
5. **living-world.md, section 5.3, the table** (lines 305 and 308) says named characters, props and
   a named region "survive restart: Yes" under "Available today". As built, nothing the bridge
   places is saved; the paragraph after the table says so, the table does not. (A region would be
   saved by the game, which is what proposal 3 must handle.)
6. **packages/core/world.ts:44** describes the object rule as "scenery and things, never a
   building": the rule admits any `object/tangible/` template, working terminals included, and
   `PROP_TEMPLATE_PATTERN` (`drivers/swg-source/bridge.ts:319`) admits buildings. The comment
   describes an intent the code does not hold (section 1).
7. **Missing from [natives that are stubs](../knowledge/natives-that-are-stubs.md):**
   `getLocalDayLength` always answers 0.5 (`serverScript/…/ScriptMethodsTerrain.cpp:569-579`), so
   the "day or night" in `situation` is the first or second half of the planet's cycle, not a
   length the game knows.
