# The game's own systems, and what the game master does with them

**Status: the current map.** The product has two uses (see `AGENTS.md`, section 1): **operations**
(developer, QA, support) and the **living world** (game master, author, a character's voice). For
each, this document lists the systems the SWG Source game already has, what the product does with
each today, what it could do, and what that would need. It then says where the product built
something the game already had, and what is worth building next.

Each row has a status:

| Status | Meaning |
|---|---|
| **used** | A tool or the service drives it today |
| **bridge work** | The game allows it; it needs work in the bridge scripts (and the service) only |
| **client data** | It needs strings, table rows or templates that a client patch would carry |
| **not possible** | The game as it is shipped and run cannot do it |
| *unverified* | Not confirmed in the files, or confirmed in the files and not tried in a running game |

The rule for all of it is principle 4 of `AGENTS.md`: use the game's own systems, add nothing the
client must be patched for, and keep what is added to the game as small as
[the bridge](../design/gm-bridge-protocol.md).

The world and content systems (objects, regions, travel, cities, crafting, spawning, collections and
the rest) are assessed in more depth, each with a rating and what it would take, in
[gap-analysis-nge-world.md](gap-analysis-nge-world.md).

## How to read the file references

Everything was read in the SWG Source scripts, tables and C++ source. Paths are shortened:

| Written as | Is |
|---|---|
| `script/…` | `sku.0/sys.server/compiled/game/script/…` in the game's `dsrc` repository |
| `datatables/…` | `sku.0/sys.server/compiled/game/datatables/…` (server only) |
| `shared/…` | `sku.0/sys.shared/compiled/game/datatables/…` (the client has these too) |
| `base_class:1234` | `script/base_class.java`, line 1234: the list of every native a script can call |
| `src:…` | The game's C++ `src` repository |
| `configs:…` | The game's `configs` repository |
| the bridge | `script/gm/gm_bridge*.java`, `gm_actor`, `gm_chronicle`, `gm_prop`, `gm_world`, kept with the game's scripts |

Line numbers are those of the checkout that was read; they move when the game's files change.

A native in `base_class.java` is a promise, not a fact. `isValidLocation` always answers true and
`getCollidesWithObject` always false (see the place check in the
[design document](../design/game-master.md)). The natives this document proposes to build on were
read in C++ and are named where that was done. The rest are marked *unverified*.

## The index: each system, what uses it, what does not yet

Before adding a feature, look here for the system the game already has. When you find and use a
new one, add a row, and change the section below that covers it in the same pull request.

| In the game | Used for | Not used yet |
|---|---|---|
| Regions (`datatables/region/region_<planet>.tab`: municipal, buildable, `storytellerblocked`), player cities' reach (`datatables/city/city_rank.tab`), templates' `moveFlags` and `noTrade`, the static item factory's no-trade tables | Whether an object may be placed or given, and where (`catalog kind=fit`, #557) | The city and blocked region at a point read from the planet's game server (`getCityAtLocation`; a bridge verb) |
| Chronicles (player-made quests): tasks, waypoints, relics, the journal | Quests the game master writes; the steps of a playable story | A perform task |
| Ground quests the game ships (1,699), space quests | Support: list, grant, complete, clear a ground quest; which items a quest gives, asks for or pays, from its tables, and a lost quest item given back (`catalog kind=quest_item`) | Restoring one step; a shipped quest as a step of a story; space quests |
| What the game pays: quest experience by level and tier, mission pay by level, each quest's own credits | A chronicle's experience | The reward table a budget needs (issue #137) |
| Named money accounts (48: `customerService`, `groundQuest`, ...) | Every credit is paid from `betaTest` | The account that fits the use (issue #137) |
| Comm messages with a speaker's face | A story's calls | |
| Spatial chat, speech bubbles, moods, animations | Scenes; characters who answer | |
| Creature and NPC spawning, the game's own combat AI | Scenes, hunts, patrols of an arc; a lair as a phase's hunting ground (bridge 5, issue #226) | Theaters (a camp from one table), and spawners that respawn by themselves |
| The planetary map (banks, cantinas, starports, trainers, points of interest, player cities) | Picking a place; `catalog kind=place`; a world change's own place on every player's map while it is in the game (`onMap`, the bridge verb `map`, bridge 1) | A sub-category for such a place |
| A player's waypoints (`createWaypointInDatapad`) | A chronicle task's waypoint; a waypoint without a quest (`player action=waypoint`, with undo; bridge 1) | A waypoint in a mail |
| Regions and cities | Names of places | News of player cities. (A timed region that spawns from a table, `createCircleRegionWithSpawn`, is not used by decision: section 2, #155) |
| Terrain: `getHeightAtLocation`, `isBelowWater`, `getWaterTableHeight` (exact) | Checking a place: height, water, slope (heights 3 m around) | |
| Collision: `getCoverAtLocation` is the only script native that runs a real collision query (a 4 m sphere at ground level; 100 when it hits). `isValidLocation` always answers true and `getCollidesWithObject` always false: do not use them | Checking a place: is something solid on every side | A query with a radius of our choosing needs a change to the game |
| Objects near a point: `getNonCreaturesInRange` (by bounding sphere), `getObjectCollisionRadius`, `getGameObjectType` with `GOT_building` | Checking a place: which building's bounds reach it, and how near its centre | |
| `getGoodLocation`, `getGoodLocationAvoidCollidables`, `locations.getGoodLocationAroundLocation` (no water, no slope, a free building lot; a random cell of a rectangle) | | Not for towns: they also refuse every point inside a building's no-build radius (`noBuildRadius` in its shared template, 64 m and more for some), so a plaza beside a palace fails. Good for the wilderness (camps, treasure) |
| The Galactic Civil War score by region | An arc's push on the war; who holds a region now, read from the raw score (`world action=gcw_status`, bridge 9, not in a game yet; issue #499) | Bases; the schedule of city invasions; a phase that ends by a region's share (#499) |
| A planet's weather: `setWeatherData` (real; not saved, no native reads it) | A world change of kind `weather`, set again after a restart and undone to what the verb said was there (the bridge verb `weather`, bridge 3; issue #213) | Wind on its own (the game sends players a change of index only) |
| Shipped events: four holidays, city raids, city invasions | The four holidays: an event of the canon that names one starts it on its start and stops it on its end, when the game was started with its key (the bridge verb `holiday`, bridge 4, not in a game yet; issue #154) | City raids and invasions |
| Event perks (lottery, scavenger hunt, race, flag game) | | A fair's games |
| [Storyteller tokens](#21-storyteller-tokens) | Scenery templates through the existing world and prop tools | Player-owned deployment stays with Storyteller. Immediate effects are a bridge candidate |
| [Dungeon sequencer](#22-dungeon-sequencer) | Scene waves use cast groups and ordered beats | The sequencer stays with its authored encounters |
| Collections, badges, factions, experience, buffs, static items | Rewards (items, credits, experience, buffs); support fixes; an event's attendance token (a live-event badge, or a holiday's currency while it runs: `packages/core/tokens.ts`) | A badge or standing as a story's reward; collections as a story's progress |
| The game's reward tables: what a mission pays by level (`missions/destroy/destroy_rewards.tab`), what a quest pays in experience by level and tier (`quest/quest_experience.tab`), what each quest pays in credits (`QUEST_REWARD_BANK_CREDITS` in `questlist/quest/`) | The reward table by level that every gift is held to; the defaults of the caps and budgets | The game's money accounts (every credit is paid from `betaTest`: a story reward and a support compensation look the same in the game's economy log) |
| Loot tables (`loot.makeLootInContainer`) | | A cache filled by the game at the character's level |
| Treasure maps: nine static items `item_treasure_map_<tier>` whose own scripts choose the planet and the point, give the waypoint, bring the guards and the chest and clean up (`script/systems/treasure_map/base/`, `datatables/treasure_map/treasure_map.tab`) | A hunt the game runs by itself, given with `grant kind=static_item`: the same `static_item.createNewItemFunction` foraging calls (the guide `swg-source-game-master`, "Treasure maps"; issue #400). Confirmed in a running game for the item: a map given to a character online holds its levels, its guard, its planet and its row of the table (`min=1`, `max=10`, `mob=treasure_guard_adventurer`, `planet=tatooine`, `dataTableIdx=0` for `item_treasure_map_1_10`), and `undo` removes it. The hunt after it (the waypoint, the guards, the chest) is read from the scripts, *unverified* in a running game: it needs a player acting | A treasure at a place a story chooses: the map picks its own planet and point |
| Message windows (SUI): OK, yes/no, a list, text input, a transfer box | A letter that is found (OK only); a question whose answer is heard (the bridge verb `ask`, bridge 1): a choice in a playable story, an agent's question (`ask`), a ticket's "is it fixed?"; a playable story's plain message that is done when the player presses OK (`ask kind=ok`, bridge 8); a reward with a choice, the list of a chronicle's or a story quest's `choose` when it completes, the pick paid through `grant` (issue #402) | A player's yes before a story is started for them; a transfer box |
| The game's quest reward window (pick one of a ground quest's exclusive rewards: `QUEST_REWARD_EXCLUSIVE_LOOT_NAME…_10`, `groundquests.java:112-131`; opened only for a quest of the game's quest tables, `PlayerObject.cpp:5629-5638`) | | Not possible for a quest of ours: it needs the quest's own tables on the server and the client. A reward with a choice is asked in the list window instead (issue #402) |
| NewsNet terminals in starports | The server's own news: the service keeps it and sends each planet its edition (`news`, the News page; the game's side is in bridge 1) | |
| Mail | Narration worth keeping | A ticket's outcome for an offline player; a waypoint in a mail |
| The galaxy's login message (`cmdSetGalaxyMessage`) | A notice everyone reads at login, set by a person or parked for one (`news action=login_set`, the News page); the running arc's phase, when the owner switches that on (the bridge verb `motd`, bridge 1) | Setting it by itself before a planned restart |
| Mission terminals, bounty and delivery missions | | Missions that belong to an arc |
| Player cities, structures, vendors; credits held (the game's database) | By hand, with `sql` | A daily reading of the economy for budgets (issue #137) |
| Resources: the class tree (`resource_tree.tab`), and the named types the game spawns for one to three weeks and replaces by itself. Every type, its planets, attributes and the moment it ends are in the database table `resource_types`; no script can read how long one has left, and nothing announces that one ended | The resource report: the service reads `resource_types`, the harvester tables and the market's listings on a timer, read only, and keeps readings; the tool `resources`, two lines of `situation`, the Resources page; headlines by rule when a type of rare quality arrives or leaves, a worked type ends or a price moves; the asking prices in what a character that answers is told; the density at a point and the richest point of a type (`resources`, the bridge verb `resource`), and a world change kept clear of players' structures; a player's survey as an event; an arc's phase that ends when the game ends a type, and an arc pattern drafted for each new type that fits | Never given, spawned, ended or renamed by the game master. See `docs/proposals/resources.md` |
| Harvesting: survey tools, sampling, players' harvesters (`harvester_installation_objects`) | | Harvesters counted in aggregate from the database, never fewer than three owners in a line, never a position or a name; a survey as a step of a story (`OnSurveyDataReceived`). A harvester is a player's property: no verb touches one |
| The bazaar and vendors: the commodities server, `market_auctions`, `auction_locations`. Asking prices only; the game keeps no history of sales, and no script can list a listing | By hand, with `sql` | Asking prices a unit by planet, in the report, the news and a character's answers, with no seller named. The game master never lists, bids, buys or removes |
| Groups, instances | A group's kill counts for a quest | A story for a group; a private place for a last act |
| Space zones | | Everything |
| The client's ticket and knowledge base window | | Not possible: it needs an external service the game does not ship. Support tickets are the service's own (`ticket`, the Tickets page): the game has nothing to hold one |
| `/report` (raises `OnPlayerReportedChat` with the chat log) | A report opens a support ticket for the reporter, with the chat the game attached; with no reason typed, the reporter is asked once in a text window (bridge 3's `report` event, issue #210) | Anything done to the reported player: a person decides |
| The game's GM commands (`gm/cmd.java`), the QA tool | Kill, freeze, invulnerable, faction, lots, as the bridge's own verbs; `qatool` | Regrant a quest, lift a city ban, clear an instance lockout |
| The customer service and god mode logs (`CustomerServiceLog`, the engine's `CustomerService` and `GodMode` channels) | The audit report reads the team's lines when the game writes them to a file: admin commands with their targets and arguments, god mode, trades and credits (#333) | A line for each change the bridge makes |

## 1. Operations: developer, QA, support

| The game's system | Where it is | What the product does with it today | What it could do | What it would need | Issue |
|---|---|---|---|---|---|
| **Ground quests** (the main journal) | `script/library/groundquests.java` (`grantQuest` :402, `completeTask` :582, `clearTask` :598, `sendSignal` :464); 1,699 quest tables in `shared/questlist/quest/` with their tasks in `shared/questtask/quest/`; task scripts in `script/quest/task/ground/` | **used**: `quest` lists, reads, grants, completes and clears a quest; `catalog kind=quest_item` reads which items a quest's tasks give, ask for, count or pay, and its journal title from `serverdata/string/en/quest/ground/` ([note](../knowledge/a-quest-item-is-what-a-task-gives.md)) | Restore one step of a quest (complete or clear a single task, send the signal a stuck task waits for) as a typed fix for support, in place of clearing the whole quest | **bridge work**: three verbs | #136 |
| **Space quests** | `script/library/space_quest.java` (`grantQuest` :160, `hasWonQuest` :388); tables in `datatables/spacequest/<type>/` and `shared/questlist/spacequest/` | Not used. `quest` is for ground quests | Read a pilot's quests and grant one again for support | **bridge work**. *Unverified* in game | #136 |
| **The game's GM commands** | `script/gm/cmd.java` (83 command handlers), `script/library/gm.java` | **used** in part: the bridge does what `cmdKillPlayer`, `cmdFreezePlayer`, `cmdInvulnerable`, `cmdSetFaction`, `cmdSetFactionStanding` and `cmdAdjustLotCount` do, with no staff character logged in (`gm_bridge_player.java`) | The support fixes the game's own staff had and the product lacks: `cmdGmRegrantQuest` (:3951), `cmdUnCityBan` (:1665), `cmdSetInstanceAuthorized` (:3983), `cmdDumpTargetInformation` (:3673), `cmdEditBankAccount` (:1429) | **bridge work**, one verb each. Which mode may hold which is the question | #135 |
| **The QA tool** | `script/test/qatool.java` | **used**: `qatool` queues `/qatool` for a staff character in god mode that has the script | Nothing more. It belongs to the QA and developer modes only | | #135 |
| **Customer service tickets and the knowledge base** (the client's help window) | Commands `csCreateTicket`, `csGetTickets`, `csAppendComment`, `csCancelTicket`, `csSearchKnowledgeBase`, `csGetArticle` in `shared/command/command_table.tab`; `src:engine/server/application/CustomerServiceServer/` | Not used | Nothing, as the game is run. The window talks to a `CustomerServiceServer` process, which is a client of an external ticket service (`CustomerServiceInterface.h:24`, address and port in `ConfigCustomerServiceServer.cpp:51`). That service is not in the source, and `configs:linux/taskmanager.rc` does not start the process | **not possible** without writing a stand-in for the external service. *Unverified*: what the client's window shows with no server behind it | #136 |
| **`/report`** (a player reports another, with the chat they saw) | Command `report` in `shared/command/command_table.tab`; `src:…/serverGame/src/shared/command/CommandCppFuncs.cpp:6822`; `src:…/serverGame/src/shared/core/ReportManager.cpp:348` raises the script trigger `OnPlayerReportedChat` (`src:…/serverScript/src/shared/ScriptFunctionTable.cpp:333`) on the reporting player, with the reported character and the recent chat log | **used** (bridge 3): `gm_bridge_player` handles the trigger and writes a `report` event; the service opens a ticket for the reporter with the chat attached, and asks for a reason in a text window when none was typed ([a player's report](../design/game-master.md#a-players-report)) | Nothing more | None. *Unverified* until a game runs bridge 3: that the trigger fires, what the chat server attaches, whether a player can type `\|` after the name | #136, #210 |
| **The galaxy's login message** | `script/gm/cmd.java:4153` (`cmdSetGalaxyMessage`) stores the text on the Tatooine planet object; `script/player/base/base_player.java:1362` shows it at login and `:12047` on `/motd` | **used** (bridge 1): `news action=login_set` and the News page set and clear it; a switch shows the running arc's phase. The game saves it itself | Setting it by itself before a planned restart | none: the bridge verb `motd` | #153 |
| **The customer service log** | `CustomerServiceLog(channel, text)` (`base_class:1720`); the handlers in `script/gm/cmd.java` write to it (22 calls); the engine writes every admin command a character runs to the same channel, and god mode to `GodMode` ([note](../knowledge/the-game-keeps-no-customer-service-log.md)) | Read, never written: the audit report reads the team's lines from the file the game writes them to, once three cfg lines turn it on (it lands nowhere as the game ships). The bridge writes nothing to it; the product keeps its own activity log and journal | One line for each change the bridge makes, so the game's own log, where a GM command would be, has it too | **bridge work**, small | none |
| **Named money accounts** (where credits come from and go to) | `script/library/money.java`: 48 accounts, among them `customerService` (:92), `missionSystemDynamic` (:93), `groundQuest` (:114), `betaTest` (:128); `transferBankCreditsFromNamedAccount` (`base_class:18046`) | **used**, with the wrong label: every credit the product gives is paid from `betaTest` (`gm_bridge_player.java:205`), the account of the character-builder terminal | A support refund paid from `customerService`, a story's reward from an account of the game master's own, so a reading of the game's money says which is which | **bridge work**: the account as an argument, chosen by the service from the role. *Unverified*: where the game reports transfers by account | #137 |
| **Credits in circulation, the bazaar** | `src:game/server/database/schema/objects.tab:25` (`cash_balance`, `bank_balance`), `market_auctions.tab` (every listing: owner, price, item, active); the commodities server is started by `configs:linux/taskmanager.rc` | **used** by hand: `sql` can read both. No tool or page reads them by itself | A reading once a day: credits held by players, listings and their prices. A budget can then be a share of what exists, and a lost-item claim can be checked against what the player sold | Service work only (read-only SQL) | #137 |
| **Mail** | `chatSendPersistentMessage` (`base_class:3817`); a waypoint can ride in a mail (`_packOutOfBandWaypointData`, `base_class:4141`) | **used** for narration (`narrate how=mail`) | The outcome of a ticket for a player who is offline when it is fixed | Service work; the waypoint attachment is **bridge work** | #136 |
| **Message windows (SUI)** | `script/library/sui.java`: message box :179 with OK, yes/no, yes/no/cancel (:128-:144); input box :712 (127 characters, :12); list box :1003; transfer box :1444; table :1906; countdown bar :202 | **used**: a message box with OK only for narration; and (bridge 1) the verb `ask`, which opens a yes/no, a list or a text window and reports the answer as an event; from bridge 8 also a message with OK only whose OK is reported (`kind=ok`), for a story's plain message. A ticket's "is it fixed?" is a yes/no window. From bridge 9 (not in a game yet; #396) the countdown bar with a prompt of ours, `narrate how=timer` and `how=timer_close`, closed by the bridge at zero | Ask a player to agree before a fix changes their character | none for that: the verb is there | #136, #151 |
| **Faction, badges, collections, buffs, experience, skills, lots** | `script/library/factions.java`, `badge.java`, `collection.java`, `buff.java`, `xp.java`, `skill.java`; `shared/collection/collection.tab`, `shared/buff/buff.tab`, `datatables/faction/faction.tab` | **used**: `faction`, `badge`, `collection`, `grant`, `player`, `lots`, `objvar`; a character's side (`factions.getFaction`, on leave counts as neutral) and level, as `situation` and `inspect` report them, decide who a theme, an event or an arc is for (#496, [the note](../knowledge/a-character-on-leave-has-no-faction.md)) | The event team's area tool: a badge for everyone in an area (`grantCommunityBadgeArea`, `script/event/event_tool.java:121`; `script/event/area_badge.java:85`) | **bridge work** | none |
| **Items and creatures by name** | `datatables/item/master_item/master_item.tab`, `datatables/mob/creatures.tab`, `script/library/static_item.java`, `script/library/create.java` | **used**: `catalog`, `grant`, `spawn`, with undo | Nothing more | | #139 |
| **Housing and structures** | `script/library/player_structure.java`, `script/structure/`, `datatables/structure/player_structure.tab` | **used** for lots only (`lots`) | Find a player's structures for a ticket ("my house is gone"). The game keeps ownership on each structure and only a lot count on the player | The owner is a column of every tangible object, `owner_id` (`schema:tangible_objects.tab:5`, indexed at `:19`): a read-only SQL query over it answers, with no object variable; not written | #136 |
| **Vendors** | `script/terminal/vendor.java`, `script/library/vendor_lib.java`, natives at `base_class:18172`-`18209` | Not used | Read a vendor's state for a ticket | *unverified* | #136 |
| **Instances** | `script/library/instance.java` (`requestInstanceMovement` :235), `script/systems/instance/instance_manager.java`, `datatables/instance/instance_datatable.tab` | Not used | Clear a lockout for support (`cmdSetInstanceAuthorized`) | **bridge work**. *Unverified* in game | #136 |
| **Wardens** (players who moderate chat) | Commands `grantWarden`, `deputizeWarden`, `setWardenLoginMessage` in `shared/command/command_table.tab` | Not used | Not proposed. Named here so nobody builds a second kind of moderator | | none |
| **Console, logs, database, script reload** | The CentralServer console; the bridge's file of events | **used**: `status`, `console`, `logs`, `sql`, `events`, `eval` | Nothing more | | #122 |

## 2. Living world: game master, author, a character's voice

| The game's system | Where it is | What the product does with it today | What it could do | What it would need | Issue |
|---|---|---|---|---|---|
| **Chronicles** (player-made quests) | `script/library/pgc_quests.java`, `script/systems/player_quest/`, natives from `base_class:26598`; the bridge's `gm_chronicle.java` | **used**: `chronicle` and the steps of a playable story: tasks in order or open together, waypoints, events as a quest moves on, rewards on completion, the quest that follows, things to find (section 6) | A perform task (one override away, section 6.2) | **bridge work** | #112 |
| **Ground quests the game ships** | As in section 1. A new one needs journal text the client holds | **used** for support only | A step of a story that hands out a shipped quest and waits for it: the game pays its own reward, at its own level, and nothing is counted against a budget | Service work (the bridge can already grant one and read its state). A quest of our own writing is **client data** | #112 |
| **What the game pays for a quest** | `shared/quest/quest_experience.tab` (experience by level 1-90 and tier 1-6), `groundquests.getQuestExperienceReward` (:1379), `getQuestXpCap` (:1410: never more than half of the character's current level); the reward columns of each `shared/questlist/quest/*.tab` (credits, faction, items, a badge); `datatables/missions/destroy/destroy_rewards.tab` (a destroy mission's pay by level) | **used** for experience: a chronicle pays through the game's own formula. Not used for credits or items: the only limit is a cap for one call, one million credits by default | The reward table by level that a budget needs (section 3 has the numbers) | Service work: the tables are read with the tools that read names today | #137 |
| **Loot tables** | `script/library/loot.java` (`makeLootInContainer(container, table, count, level)` :1131), `datatables/loot/` | Not used. A prop holds the items the agent named | A cache filled from one of the game's tables at the character's level: the game picks, at its own drop rates | **bridge work**. *Unverified* in game | #137 |
| **Comm calls, spatial chat, moods, animations** | `commPlayers`, `script/library/chat.java`, `script/library/ai_lib.java` | **used**: `narrate how=comm`, `actor`, a character that answers | Nothing more | | |
| **Mail** | As in section 1 | **used**: narration a player keeps | A mail that carries the waypoint of the place it speaks of | **bridge work** | none |
| **Message windows (SUI)** | As in section 1 | **used**: the letter of a story, shown with an OK button; a `choice` step of a playable story (a list of two to eight lines, and the story takes the branch the player picked, with no model); an agent's own question (`ask`); a reward with a choice (`choose` of a chronicle or a story's quest: a list of two to eight rewards when it completes, the one picked paid, [how it works](../design/game-master.md#a-reward-with-a-choice)) | "Do you want this story?" before it starts | none for that: the verb is there | #151, #402 |
| **NewsNet terminals** | `script/systems/gcw/newsnet_terminal.java`; 23 terminals in the buildout tables; `object/tangible/terminal/terminal_newsnet.tpf:23` lists `gm.gm_news` | **used**: the service keeps the news and sends each planet its edition, which its terminals show (`news`, the News page; the bridge verb `news`, bridge 1; [the design](news-terminals.md), steps 1 to 3) | | Built | #131 |
| **The planetary map** | `getPlanetaryMapLocations` (`base_class:18286`), `script/library/planetary_map.java`, `datatables/planet_map/map_locations.tab` | **used** to read: the place picker and `catalog kind=place` (`packages/core/places.ts`) | Put a place of the game master's on every player's map while a phase runs: `addPlanetaryMapLocation` (`base_class:18234`, read in `src:…/serverScript/src/shared/ScriptMethodsMap.cpp:61`) takes an object, a free-text name, a point and a category that must exist in `shared/player/planet_map_cat.tab`. Vendors and war bases do this (`script/terminal/vendor.java:128`, `script/library/hq.java:952`). `MLT_DYNAMIC` (:18220) is not saved by the game | none: the bridge verb `map` (bridge 1) lists a world change's object when the change says `onMap`, and the service puts the place back after a restart. *Unverified*: how the client draws a free-text name | #152 |
| **A player's waypoints** | `createWaypointInDatapad` (`base_class:5120`), `setWaypointName` (:5303), colour (:5239), `destroyWaypointInDatapad` (:5175) | **used**: a chronicle task's waypoint, and a waypoint with no quest (`player action=waypoint`, journalled with undo; the bridge verb `waypoint`, bridge 1) | A waypoint that rides in a mail | none | #152 |
| **Terrain, collision, objects near a point** | `getHeightAtLocation`, `isBelowWater`, `getWaterTableHeight`, `getCoverAtLocation`, `getNonCreaturesInRange` | **used**: the place check (`packages/core/placecheck.ts`). What it cannot see is in the design document | `requestLocation` (`base_class:17562`), the search the game's own missions use to find a free spot with water and slope checked | *unverified*: read as a signature only | #138 |
| **Regions** | `getRegionsAtPoint` (`base_class:18538`), `script/library/regions.java` | **used**: the situation report names the region and the city | A timed spawn region (`createCircleRegionWithSpawn`, `base_class:18531`) is **not used, by decision** (#155): it creates its table's creatures once and never again, so a hunting ground runs dry; its two shipped tables are a test and April Fools'; a new one is a file in the game's image; and on a game server other than the universe's it returns no id ([spawn once](../knowledge/timed-spawn-regions-spawn-once.md)) | None | #155 |
| **Spawning** | `script/library/create.java`; spawners in `script/systems/spawning/` (`spawner_area`, `spawner_patrol`, `datatables/spawning/patrol_spawner.tab`); lairs in `script/systems/npc_lair/`; theaters (a set of objects from a table) in `script/library/theater.java`; `script/library/poi.java` | **used**: `create.object` and the game's combat AI for scenes, spawns and the characters and patrols of `world`; a **lair** for a phase's hunting ground (a world change of kind `lair`, the bridge verb `lair`, bridge 5): one of the 1,829 shipped lair types, which spawns its creatures at a level and respawns them. The service keeps the list of what it placed and puts it back after a restart ([a lair](../knowledge/a-lair-is-not-saved-and-takes-its-creatures.md)) | A theater is not used: it is a camp's objects, which `world` already places and checks one by one | None. *Unverified in game* until bridge 5 runs: that a lair's creatures spawn, respawn and count for a kill task | #155, #226 |
| **Cities and player cities** | `getCityAtLocation`, `getAllCityIds`, `cityGetName`, `cityGetLeader`, taxes and travel (`base_class:21837`-`21882`, in `src:…/ScriptMethodsCity.cpp`); `script/library/city.java` | **used**: the city a character stands in (situation report); player cities among the map's places | News of the cities (a new mayor, a city founded). A story set in a player city | **bridge work** for the read. A story in someone's city needs that mayor's yes: no such step exists | #131 |
| **The Galactic Civil War: score by region** | `adjustGcwImperialScore`, `adjustGcwRebelScore` (`base_class:21115`), `script/library/gcw.java`; the regions in `datatables/gcw/gcw_score_category.tab`, their names in the string file `gcw_regions` (`serverdata/string/en/gcw_regions.stf`) | **used**: `world kind=gcw` pushes a region's score for a phase and takes the push out; `world action=gcw_status` (bridge 9) reads who holds a region, or each of a planet's, from the raw score; the situation report reads region, planet and galaxy; the arc form lists a planet's regions by the game's own names | Nothing more | | |
| **The war: city invasions** | `script/library/gcw.java`: `INVASION_CITIES` Bestine, Dearic, Keren (:247); switched on by a `gcwcity<name>` key in the game's configuration (:2709); cycle length `gcwInvasionCycleTime` (:2677); `script/systems/gcw/gcw_city.java` | Not used | Read when the next invasion of a city is (`gcwGetNextInvasionTime`, :2915), so an arc's phase and the news can be set to it | The read is **bridge work**. Switching one on is a configuration key and a restart: an operator's decision, not an agent's | none |
| **The war: bases** | `script/library/hq.java`, `datatables/faction_perk/hq/`, static bases in `datatables/gcw/static_base/` | Not used | Read who holds a static base | *unverified* | none |
| **City raids, the event team's invasion tool** | `script/event/generic_raid/generic_raid.java` (key `genericRaids` in section `EventTeam`, :19; cities in `datatables/event/generic_raid/`); `script/event/gcwraids/gcwraid.java:32`; `script/event/invasion/invasion_setup.java` (a tool a staff character holds; it asks its questions in windows) | Not used. An arc's raid is a patrol the game master places | A phase that starts a raid the game ships, with its waves and its end | Configuration, then **bridge work**. *Unverified* in game | none |
| **Holidays the game ships** | `script/event/holiday_controller.java`: Halloween, Life Day, Love Day, Empire Day, each switched by a key in the game's configuration (:41-:44) and started with `startUniverseWideEvent` (`base_class:26332`, read in `src:…/ScriptMethodsWorldInfo.cpp:1741`); `getCurrentUniverseWideEvents` (:26344) | **used** (service side, #154): an event's `data.holiday`; the clock starts and stops it each minute; Settings shows the keys ([two switches](../knowledge/holidays-two-switches.md)) | Raids and invasions | The key must be in the configuration when the game starts. The bridge verb `holiday` (bridge 4) is specified on #154 and not in the game yet. *Unverified* in game | #154 |
| **Event perks** (pieces placed from a deed for an event players run) | `script/systems/event_perk/`: a lottery droid, a scavenger hunt droid, a race droid, a flag game, a jukebox, a shuttle beacon; `datatables/event_perk/perk_data.tab` | Not used | The games of a fair in an arc's phase. A lottery pays out what players paid in, so it moves credits and makes none | **bridge work**. *Unverified*: each expects to come from a deed and to have an owner | none |
| **Storyteller** | See [§2.1](#21-storyteller-tokens) | Scenery via `world` and `prop` | Immediate effects | **bridge work** for effects | none |
| **Collections and badges** | As in section 1 | **used** as tools, and a badge as an event's attendance reward (`grant kind=badge`, the live-event badges of `collection.tab`, #325). A story's reward list takes an item, credits, experience or a buff, not a badge or a collection slot | A badge as the reward of an arc; an existing collection as the visible progress of a hunt | Service work. A new slot or badge is **client data** | #137 |
| **Faction standing** | `script/library/factions.java`; a shipped quest can pay it (`QUEST_REWARD_FACTION_AMOUNT`) | **used** as a support tool | Standing as a story's reward: it buys things, and it is not credits | Service work | #137 |
| **Buffs** | `script/library/buff.java`, `shared/buff/buff.tab` | **used**: a reward, a grant | Nothing more | | |
| **Missions and mission terminals** | `script/terminal/mission.java`, `script/systems/missions/base/mission_terminal.java`, `script/systems/missions/dynamic/`, `datatables/missions/`; `createMissionObjectInCreatureMissionBag` (`base_class:5412`) | Not used | A mission that belongs to an arc. Title and description must be strings the client has; the target's name and the place are free | **bridge work**, limited. *Unverified*: a mission put straight into a player's list | none |
| **Entertainers and crafters** | `script/library/performance.java`, `script/library/craftinglib.java`, `script/quest/crafting_contract/` | **used**: a chronicle's craft task | A perform task (section 6.2); a phase that counts items crafted | **bridge work** | none |
| **Groups** | `script/library/group.java` (`getPCMembersInRange` :237, `systemPayoutToGroup` :640) | A kill by the group counts for a chronicle (the game's rule). A story belongs to one character | A story for a group: each member has the quest, a scene waits for all | Service work mostly. *Unverified* | none |
| **Instances** | As in section 1 | Not used | A story's last act in a private copy of a place | *unverified* | none |
| **Space** | `script/space/`, `script/library/space_quest.java`, `space_create.java`, `datatables/space_zones/` | Not used at all | A shipped space quest as a step of a story | **bridge work** for the grant. Everything else *unverified* | none |
| **Housing** | As in section 1 | Not used | Nothing proposed: a player's house is theirs | | |
| **Resources** (the types that come and go) | `shared/resource/resource_tree.tab`, `datatables/resource/resource_distribution.tab`; `src:engine/server/library/serverGame/src/shared/object/ResourceTypeObject.cpp`, `ServerResourceClassObject.cpp`; natives from `base_class:13922`; the table `resource_types` (`src:game/server/database/schema/resource_types.tab`) | **used**: the resource report reads every live type, its planets, attributes and the moment it ends, with harvesters and asking prices as aggregates ([how it works](../design/game-master.md#the-resource-report)); headlines by rule and a character's answers from it; the density and the richest point of a type through the bridge verb `resource` (`getResourceEfficiency`), and players' structures from the database so a world change keeps clear of them ([the ground](../design/game-master.md#the-ground-how-rich-a-point-is-the-richest-point-and-players-structures)) | A story step that waits on a player's survey. All in [resources.md](resources.md) | The verb `resource` is in bridge 1 and the `survey` event in bridge 2, neither in a running game yet. Nothing is given, spawned or ended. The report's queries are *unverified* against a real database | #167, #170, #171, #172, #173 |
| **Harvesters** | `src:…/serverGame/src/shared/object/HarvesterInstallationObject.cpp`; natives at `base_class:13734`-`13910`; the table `harvester_installation_objects` | Not used | A count in aggregate for the report (how many, how many owners, how much held) | Service work (read-only SQL). No verb touches one: it is a player's property | #167 |
| **The bazaar and vendors** | `src:engine/server/application/CommoditiesServer/`; `market_auctions`, `auction_locations` (section 1) | **used** by hand, as in section 1 | Asking prices a unit by planet, for the report, the news and a character that answers. The game keeps no history of sales | Service work (read-only SQL). **not possible** from a script: no native lists a listing | #167 |
| **Scheduled drops** | `script/library/scheduled_drop.java:21`, `datatables/scheduled_drop/` | Not used | Not proposed. It adds items to loot on dates, from server tables | A change to the game's image | none |
| **Script triggers** | Section 7 | **used**: speech heard, players near, damage, death, gifts, a quest's progress | The same for `OnPlayerReportedChat` (section 1) | | |

### 2.1 Storyteller tokens

Keep the game master's placement, combat and speech tools. Reuse Storyteller scenery through the
ordinary template check. The token helpers take a player even when called without an inventory
token. They stamp the player or the storyteller they assist as owner and attach the corresponding
controller. Placement is subject to zoning, region and building rules, and qualified player-city
locations can extend the lifetime. See [Storyteller ownership and lifetime](../knowledge/storyteller-ownership-and-lifetime.md).

| Storyteller piece | Game master tool | Decision | Reason and source |
|---|---|---|---|
| Prop tokens | `world kind=object`, `prop` | **Keep ours** | The torch token maps to a tangible template (`datatables/item/master_item/storyteller_item.tab:8`). The local classifier accepts 159 of the 165 prop rows as scenery and identifies six scripted event templates as working (`drivers/swg-source/templates.ts:83–122,174–192`). `world` and `prop` create the template directly and strip scripts by default (`script/gm/gm_bridge.java:984–1012`, `script/gm/gm_bridge_player.java:949–1009`). |
| Combat and flavor NPC tokens | `scene`, `world kind=npc` | **Keep ours** | Use ordinary creatures for general encounters. The token helper attaches Storyteller ownership and combat restrictions, and makes flavor NPCs invulnerable (`script/library/storyteller.java:326–373,1178–1274`). Direct spawn skips that helper but retains the chosen mobile's row. See [Storyteller combat and creature rows](../knowledge/storyteller-combat-and-creature-rows.md). |
| NPC difficulty token | `scene toughness` | **Keep ours** | `toughen` changes the difficulty objvar and combat stats (`script/gm/gm_bridge_player.java:1083–1116`). The token reinitializes the creature and calls `setNpcDifficulty` (`script/systems/storyteller/npc_difficulty_token.java:40–58`), which sets engine difficulty (`src:engine/server/library/serverScript/src/shared/ScriptMethodsNpc.cpp:659–675`). |
| Immediate effects | No existing effect tool | **Combine in a follow-up** | Reuse the `immediate_effect` rows and location native, with an explicit audience. The artillery effect is one example (`datatables/item/master_item/storyteller_item.tab:6`, `script/systems/storyteller/effect_controller.java:35–55`). |
| Static effects | No existing effect tool | **Defer** | The effect takes a host, an active-effect objvar and a trigger volume that replays it to arriving players (`script/systems/storyteller/effect_controller.java:57–89`). |
| Theater tokens and blueprints | Individual `world` placements | **Keep ours** | A theater deploys a token's building from a player's inventory. A blueprint loads and deploys saved pieces through player inventory checks (`script/library/storyteller.java:127–167,953–1013`, `script/systems/storyteller/blueprint.java:64–72,245–255`). |
| Invitations and membership | No equivalent membership tool | **Defer** | Acceptance stores session membership on the player. That membership is part of the token NPC's combat gate (`script/library/storyteller.java:1145–1176,1257–1274`). |
| Ventriloquism | `actor do=say` | **Keep ours** | Both paths use filtered spatial speech on their respective actors (`script/systems/storyteller/storyteller_commands.java:873–890`, `script/gm/gm_actor.java:253–258`). |
| Vendor tokens | `grant` | **Keep ours** | Leave token purchases to the vendor, which checks funds and charges the player (`script/library/storyteller.java:1621–1644`). Keep service rewards on the existing grant path (`drivers/swg-source/gm.ts:1857`). |

[Storyteller effects](../knowledge/storyteller-effects.md) records the audience filter, controller
lifetime and the direct native for a possible immediate effect. Live placement, combat outcomes and
effect delivery are *unverified* in a running game for this study.

### 2.2 Dungeon sequencer

Use scene cast groups and their ordered `wait` and `ambush` beats for timed waves. An ambush enters
around the player and orders its group to attack. The runner starts any remaining ambush groups at
the end of the beats and tracks the fighting groups through scene events
(`drivers/swg-source/storyrun.ts:453–525,1277–1292`, `drivers/swg-source/tools.ts:1043`).

The dungeon controller reads an authored encounter table. It supports relative positions, named
building cells and world coordinates, and attaches the table's scripts. The checked-in
`instance.data_table` references lead to instance content and Galactic Civil War city invasions.
The ground quest `wave_event` is another authored wave system, driven by an active quest's task
data. The cutscene sequencer under `datatables/sequencer/` has its own controller. See
[Dungeon spawning, cutscenes and quest waves](../knowledge/dungeon-sequencer-and-quest-waves.md).

Reconsider the dungeon controller for an approved encounter that belongs to an existing authored
instance or invasion, or if a reusable encounter table and lifecycle are available without
importing that content's scripts and state. For a scene that needs the next group to enter on a
defeat, extend the scene runner around its existing defeat events
(`drivers/swg-source/storyrun.ts:1277–1292`).

## 3. What the game pays: the numbers a budget needs

Principle 6 says a reward fits the character's level. The game's own tables say what that is.

**Experience.** `shared/quest/quest_experience.tab` has a row for each level and a column for each
of six tiers. A shipped quest names its level and tier; the game pays that cell, and never more
than half of what the character's current level takes (`groundquests.java:1403`).

| Level | Tier 1 | Tier 3 | Tier 6 |
|---|---|---|---|
| 10 | 99 | 2,684 | 3,850 |
| 30 | 171 | 11,842 | 21,709 |
| 50 | 264 | 32,137 | 58,916 |
| 80 | 435 | 103,219 | 189,233 |
| 90 | 501 | 142,005 | 260,343 |

**Credits from a mission.** `datatables/missions/destroy/destroy_rewards.tab`, the pay of one
destroy mission from a terminal:

| Level | Least | Most |
|---|---|---|
| 10 | 568 | 710 |
| 30 | 2,247 | 2,809 |
| 50 | 4,695 | 5,869 |
| 80 | 7,731 | 9,664 |
| 90 | 8,154 | 10,193 |

**Credits from a quest.** There is no formula: each quest table names its own amount
(`QUEST_REWARD_BANK_CREDITS`). Counted over the tables in `shared/questlist/quest/`: 1,447 could be
read by the count (252 have other columns or no row), and 454 of them pay credits at all. Two
quests in three pay none.

| Quest level | Quests that pay credits | A quarter pay less than | Half pay less than | A quarter pay more than | Most paid |
|---|---|---|---|---|---|
| 1-10 | 123 | 500 | 639 | 1,650 | 10,000 |
| 11-20 | 69 | 1,460 | 3,750 | 5,000 | 9,000 |
| 21-30 | 71 | 9,324 | 9,878 | 10,879 | 29,600 |
| 31-40 | 53 | 4,500 | 14,898 | 15,569 | 50,000 |
| 41-50 | 19 | 800 | 4,400 | 4,500 | 50,000 |
| 51-60 | 25 | 5,000 | 15,000 | 33,000 | 169,946 |
| 61-70 | 51 | 1,000 | 2,000 | 7,696 | 49,918 |
| 71-80 | 7 | 5,000 | 10,000 | 50,000 | 50,000 |
| 81-90 | 36 | 4,000 | 8,986 | 32,780 | 75,000 |

What follows for a budget:

- The most any single shipped quest pays is 169,946 credits. The product's cap for one call is
  one million, six times that, and about a hundred times a level 90 mission.
- Credits do not rise evenly with level, so the mission table is the steadier base: "a story step
  pays what one to three missions of the character's level pay" is a rule the game's data
  supports.
- "No credits" is the common case in the game itself. Experience, an item, faction standing and
  a badge are what most quests pay.

## 4. Where we built our own and the game had one

Said plainly, so that the next change can close the gap or say why not.

1. **Credits are paid from the wrong account.** The game labels every credit it makes or destroys
   with one of 48 named accounts (`script/library/money.java`). The product pays support refunds,
   story rewards and arc payouts alike from `betaTest`. The game's own name for what support
   gives is `customerService`. The product then keeps a ledger of its own to say what was given
   and why. The label costs one argument.
2. **The limit on giving is a number we chose.** One million credits for one call relates to
   nothing in the game. The game has a table of experience by level and tier, a cap of half a
   level, a table of mission pay by level, and 454 quests that say what a quest of their level is
   worth (section 3). Issue #137 asks for this; the numbers are here.
3. **A notice is a broadcast.** `broadcast` reaches who is online. The game has a message for
   everyone who logs in, set by one command and saved by the game (`cmdSetGalaxyMessage`). A
   restart notice sent as a broadcast is missed by everyone who logs in after it was sent.
4. **A second audit trail.** The game's GM commands write to the customer service log. The
   bridge writes to its own event file and the service to its own activity log and journal, and
   nothing to the game's log. A person who reads the game's log to learn why a character has an
   item finds nothing. The product's logs are better; the game's should still have a line.
5. **Places are placed one object at a time.** `world` keeps each character and object of a
   camp, checks each, and puts each back after a restart. The game has theaters (a camp from one
   table), lairs and spawners that respawn by themselves, and timed regions that spawn from a
   table and clean up. The product's way has one real advantage: it can take out exactly what a
   phase put in. It also carries all the work of persistence that the game already does.
6. **A waypoint and a place on the map.** The game makes a waypoint in a datapad with one call,
   and puts a place on the planet's map with another. Both are used since bridge 1: `player
   action=waypoint`, and `onMap` on a world change.
7. **Windows that ask.** The game's library has yes/no, lists, text input and a transfer box.
   Since bridge 1 the bridge opens the first three and reports the answer: a story branches on a
   choice, a ticket asks "is it fixed?", an agent asks its own question. From bridge 8 it also
   reports the OK of a message, so a story's message is done when the player has pressed it. A story still starts
   without the player saying yes.
8. **Server events are text with dates.** The canon's event says "Life Day, 20 to 31 December"
   and an agent decorates a town by hand. The game ships Life Day, with its tree, its vendors
   and its quests, behind one configuration key and one call.
9. **A place check built by measurement.** This one is not a fault: the natives that should
   answer (`isValidLocation`, `getCollidesWithObject`) are stubs, which was found by reading the
   C++. It is listed because the lesson is general: read the native's body before building on it,
   and before deciding the game has nothing.

Not on this list, on purpose: chains, rewards and events on top of Chronicles (the game has
nothing for them); a character's voice (the game's conversations are fixed text the client
holds); the canon, stories, arcs and the ledger (the game has no memory of a story); approvals
and roles (the game's only notion is god mode, all or nothing).

## 5. Top ten things worth building next

In order of what they protect or unlock, each with the system it rides on.

1. **Rewards inside what the game pays.** The service reads `quest_experience.tab` and
   `destroy_rewards.tab` once and refuses, or sends to approval, a reward above what the game
   pays at the character's level. It is the reward table issue #137 asks for, and without it a
   budget counts amounts that were never checked against anything. Rides on the game's quest and
   mission reward tables.
2. **Credits from the right account, and a daily reading of the economy.** The bridge takes the
   account as an argument and the service chooses it from the role; once a day the service reads
   credits held and bazaar listings through SQL. A budget can then be stated as a share of what
   exists, and the game's own records separate support from story. Rides on named money accounts
   and the game's database. Issue #137.
3. **A report in the game opens a ticket, and a window closes it.** (The ticket itself is built:
   issue #136, `ticket`. Today the agent opens it from a tell and asks "is it fixed?" by
   tell; what follows is the part that is left.) A handler for
   `OnPlayerReportedChat` turns `/report` into a ticket with the chat the game attached, and a
   yes/no window asks the player whether it is fixed. The ticket of issue #136 then starts and
   ends inside the game, with evidence the player did not have to retell. Rides on the report
   command and SUI.
4. **A choice in a window.** Built (issue #151, bridge 1). One bridge verb opens a yes/no box, a list or a text input and
   reports the answer as an event; a story gets a "choice" step that waits for it. It gives a
   story its first branch and a player the chance to decline one, with no model in the loop.
   Rides on SUI.
5. **The server's news on the NewsNet terminals.** Built (issue #131, bridge 1): the service keeps
   the news and sends each planet its edition, and the terminals players pass on arrival show it
   (`gm.gm_news` on the terminal, [news-terminals.md](news-terminals.md)).
6. **The game master's places on the map, and a waypoint without a quest.** Built (issue #152,
   bridge 1). While a phase runs,
   its place is on every player's planetary map under an existing category, and one call gives a
   character a waypoint to it. Players find an arc without being told in chat, and a support
   answer can point at a spot. Rides on the planetary map and datapad waypoints.
7. **A login message.** Built (issue #153, bridge 1), except that a planned restart does not
   set it by itself yet. The service sets the galaxy's login message for a planned restart and
   for the current phase of an arc, and clears it after. It reaches the players a broadcast
   misses. Rides on the galaxy message.
8. **The game's shipped events as events of the canon.** Built on the service's side (#154); the bridge verb waits for the game. An approved event that names a shipped
   holiday starts it on its date and stops it after; the page shows which keys the game was
   started with. The owner gets four complete seasonal events for the price of a setting, and the
   game master adds stories on top instead of imitating them. Rides on the holiday controller
   and universe-wide events.
9. **A hunting ground the game runs.** Read for #155: a timed spawn region spawns its table once and
   runs dry, and its two shipped tables are a test and April Fools', so it is not used; a theater is
   a camp's objects. The game's own hunting ground is a **lair** (a shipped creature mix that
   respawns), placed for a phase and removed after it by the bridge verb `lair` (bridge 5, a world
   change of kind `lair`, issue #226). Originally:
   a phase names a circle, a spawn table and a duration, and
   the game spawns in it and ends it; or a camp is one theater. It replaces creatures placed and
   restored one by one for the case that needs no direction. Rides on dynamic spawn regions,
   theaters and lairs. It must be tried in game first: the game's own scripts barely use it.
10. **Shipped quests as steps of a story, and the missing support fixes.** A story step may grant
    a quest the game ships and wait for it, so the reward is the game's own. Support gets
    "restore one step" for ground and space quests. Both use the 1,699 quests that exist instead
    of writing around them. Rides on the ground and space quest libraries. Issues #112 and #136.

## 6. Chronicles in depth

### 6.1 What a chronicle is

| Term | Engine object | Limits |
|---|---|---|
| Chronicle | A `PlayerQuestObject` ("holocron"). When active it sits in a quest control device in the player's datapad | A player's journal lists at most 4 active ones; the cap is enforced by the menu and by the bridge, not by the engine function |
| Task | A row in that object: title, description, counter, waypoint. Twelve slots exist | **Never more than 12.** The engine does not check; a 13th writes past the end of an array. The bridge refuses it |
| Phase | A group of up to 4 tasks that are active together | Stock creation: one task per phase |
| Relic | A slot of the collection book `saga_relic_book` | Decides the task's kind and default data; values set on the task override the relic's |

A task's title, description and journal waypoint are fixed at creation: the engine has no function
to change them later. The datapad waypoint and the kill target can be set until activation.

### 6.2 Tasks

| Kind | What completes it | Game master can set | Status |
|---|---|---|---|
| Kill | Kill credit for the named creature or social group | Count; the creature; a waypoint | **used** |
| Kill, with a find chance | The same; each kill has a percent chance to count and shows a message | Count, chance, message | **used.** No item is given: it is a counter and a message |
| Travel | Arriving within the radius of a location | Any coordinates on any ground planet, and the waypoint's name | **used** |
| Message | A comm call from the relic's speaker, complete after six seconds by a message sent when the task activates, never by the call's window; or a plain window (`relic_comm_message_box`), meant to complete when OK is pressed ([what completes it](../knowledge/comm-call-face.md#what-completes-a-message-task)) | The text | **used.** The plain window was seen not to complete its task when OK was pressed on a deployed game (#304), and a comm call's task not to complete while its window stayed open (a bridge 10 trial); neither cause is known: a playable story shows its own window and completes the task itself; `advance` clears a stuck one |
| Craft | Crafting a prototype of the relic's item | Count; a waypoint | **used** |
| PvP | Kills in the war | Count | **used** |
| Find | A prop the game master placed reports that the player opened it | The prop and what it holds | **used** (`prop`, `gm_prop.java`). The stock "retrieve item" task has no code |
| Perform | Entertaining for a time in a place | | **bridge work**: the stock relics hold a value the code cannot read; one override makes it usable |
| Talk to someone | No such task | | A scene; the bridge completes a task with `advance` |

**How a kill counts** (read in code): the player or their group must have done the most damage,
be within 128 m of the corpse, and NPCs must not have done more than 65 % of the damage. The
player need not land the last blow. Ordinary creatures the game master spawns can count. The combat-results path skips targets tagged with `storytellerid` before awarding quest kill credit (`script/library/xp.java:738–741,835–842`).

**Tasks open together** are **used** (`with_previous` on a task): the bridge rearranges the tasks
on the holocron before activation. Of the three faults in the game's handlers once tasks run side
by side: the journal marking only the first task active is corrected by the bridge's watcher; two
travel tasks on the same relic sharing one arrival is avoided by allowing one travel task among
tasks that are open together; a finished kill or craft task that keeps counting while its phase is
open is *unverified* in game. The client draws every open task on its own line in the quest
tracker, and shows the journey's waypoint.

### 6.3 Waypoints

One per task, created when the task becomes active and removed when it completes. The bridge can
put one on any task (**used**). On another planet it lights up when the player gets there.
*Unverified:* whether arriving on a planet re-activates it without a relog.

### 6.4 Rewards

| Reward | How it is paid | Status |
|---|---|---|
| Quest experience | By the game, by the quest's level and weight, in the type that fits the class (combat, crafting, social), at every completion and never nothing ([note](../knowledge/a-completed-chronicle-always-pays-experience.md)) | **used** (half the normal amount; see below). A rehearsal's quest is never completed, so it pays none (#362) |
| A reward list on the quest | By the service when the quest completes: an item, credits, experience, a buff | **used** |
| Items inside the quest | Up to five, placed before activation; claimed from the quest's menu on completion | **bridge work**, and not wanted (see the catch) |
| Chronicle tokens | Silver always, gold by chance, for quests made by someone else | Deliberately off |

**Why a game-master quest carries the player's own account id.** The game decides "someone else's
quest" by comparing account ids. A quest credited to an author with no account counts as someone
else's: on completion the game opens its rating window, and the rating pays chronicler experience
and tokens to the author's object id, which is the player. With the player's own account id there
is no rating and no tokens, quest experience is half, and the journal still shows the chronicler's
name.

**The catch with items inside the quest:** because the player is on record as the author, they
can open the quest and take the items out before finishing. That is why rewards are granted on
completion. *Unverified*: whether the rating code tolerates an author object that is not a player.

### 6.5 Chains, and knowing when things happen

The game announces nothing when a chronicle completes. The bridge's script on each game-master
holocron (`gm_chronicle.java`) sees what the game's own script sees, in the same order, without
changing it, and writes events (**used**):

| Moment | Seen as |
|---|---|
| Activated | The message `handleQuestHolocronActivated` |
| Progress on a task | The same messages the game's handler receives: kill credit, arrival, crafted prototype, message closed |
| Task complete, next task | No message. The quest's phase is compared after each of the above |
| Complete or abandoned | The holocron moves back to the inventory; one second later a reset message arrives. A value on the quest tells the two apart |
| Abandoned | Also a trigger on the player |
| Destroyed | The object's destroy trigger |

On these events the service pays a quest's reward list, gives the quest that follows, and moves a
playable story to its next step.

### 6.6 What survives

Quest state is saved on the object, and travel targets are saved too: kill, travel and craft tasks
survive a restart and an absence. Lost at logout or restart: the six-second completion of a comm
call, a message window that was open, and a performance in progress. `advance` recovers each.

## 7. Hooking in without changing the game

How the engine runs scripts makes the add-on approach work (read in engine code):

- Every object has a list of scripts. A script we attach goes to the front of the list
  (`script/obj_id.java`, `attachScript`: `m_scripts.add(0, script)`).
- A trigger or a message runs in every script on the object, in order, until one returns
  "override". So ours runs before the game's own scripts, which then run as they always do. A
  watcher that needs what the game's handler did looks again a moment later.
- Our scripts always return "continue". They observe; they never block the game's own handling.

The source and what follows from it:
[a script attached last runs first](../knowledge/script-attached-last-runs-first.md).

So the bridge attaches a script to what it wants to watch (a player, an actor, a holocron, a
placed object) and edits none of the game's scripts. The one line in the game's player script that
attaches ours at login is the whole footprint there.

The NewsNet proposal is the one planned exception: its script goes before the terminal's own and
answers "Read Headline" itself when there is news.

## 8. What can be known about a player

All read-only, all for a player who is online, unless marked.

| About | Available | Status |
|---|---|---|
| Class and level | Class, display name, trader type, level | **used** (`situation`) |
| Expertise | The boxes chosen | **used** (`situation full=true`, `gm_bridge_player.java` `profile`) |
| Second careers | Pilot side and tier; beast master; chronicler skill boxes | **used** (`situation full=true`, `gm_bridge_player.java` `profile`). A politician and a chronicler's quests made and completed: **bridge work** |
| Gear | The weapon (name, damage, speed, and whether it is above the game's own table); every worn item by name | **used** (`situation full=true`, `gm_bridge_player.java` `profile`). Slots, required levels, lightsaber crystals, armour class and set pieces: **bridge work** |
| An out-of-scale weapon | Compare its damage with the game's balance table for its level | **bridge work.** No marker for admin weapons exists |
| Money | Cash and bank | **used** (`inspect`) |
| Vehicles, mounts, pets, beasts, ships | From the datapad, by kind and name | **used** (`situation full=true`, `gm_bridge_player.java` `profile`) |
| Home | The declared residence, where it is; housing lots used | **used** (`situation full=true`, `gm_bridge_player.java` `profile`) (lots: `lots`) |
| Houses, harvesters, factories owned | The game keeps only a lot count on the player, and ownership on each structure | **not possible** from the player |
| Guild | Name, abbreviation, title, whether they lead it | **used** (`situation full=true`, `gm_bridge_player.java` `profile`); rank and wars: **bridge work** |
| City | Citizenship, and whether they are its mayor | **used** (`situation full=true`, `gm_bridge_player.java` `profile`); militia: **bridge work** |
| Spouse | Name | **bridge work** |
| Badges and places visited | Badge names; exploration badges are the only travel record | **used** (`situation full=true`, `gm_bridge_player.java` `profile`) |
| Collections | Completed ones; kill counters | **bridge work** |
| Quests done | Names of completed quests | **used** (`quest`) |
| War record | Rank, rating, lifetime points and kills, highest rank held | **used** (`situation full=true`, `gm_bridge_player.java` `profile`) |
| Bounties | On the player, and the ones they hunt | **bridge work** |
| Age and time | Character age, time played, last login (offline too) | **used** |
| Now | In combat, crafting, performing and what, swimming, mounted, piloting, in a camp, in which building, active buffs, missions held, waypoints set | Partly **used** |

**Kept by the game, with no script native that reads it**: a friends and an ignore list (on the
player object, `src:…/PlayerObject.h:541`-`:542`) and the chosen title (saved, `db:player_objects.tab`
`skill_title`). Chat rooms exist (`chatCreateRoom`, `base_class:3631`), and every character's account
is a column (`station_id`), so how many characters an account has is a SQL query.

**Does not exist in the game**, so the service would have to record it itself if it is wanted: a
list of owned buildings (the owner is on each building), deaths, recent kills, travel history, play
sessions, who someone has grouped with.

Not to be shown to an agent: account names and ids.

## 9. What a design must not assume

- A native does what its name says. Two that matter do not; read the C++.
- A chronicle task's text or journal waypoint can be changed after creation. It cannot.
- A chronicle can hold more than 12 tasks. It cannot, and trying corrupts memory.
- The game tells anyone when a chronicle completes. It does not; the bridge watches.
- "Kill and loot" gives an item. It does not.
- The stock "retrieve item" task works. It has no code.
- Level or planet requirements stop a player starting a chronicle. They are display only.
- A message task survives a logout. It does not.
- An NPC tagged with `storytellerid` is skipped by the combat-results path that awards quest kill credit. See [Storyteller combat and creature rows](../knowledge/storyteller-combat-and-creature-rows.md).
- Rewards can be added to a running chronicle. They cannot.
- Mission or main-journal quest text can be free text. It cannot.
- The game knows what a player owns, where they have been or what they last killed. It does not.
- The client's ticket and knowledge base window can be fed by the game server. It cannot: it
  needs a service the game does not ship.
- A timed spawn region keeps its ground stocked. It spawns its table once, and a creature killed
  stays dead.
- A holiday, a raid or an invasion can be switched on by a call alone. Each also needs its key in
  the game's configuration when the game starts.
- Credits in the game rise evenly with level. They do not; most quests pay none.
