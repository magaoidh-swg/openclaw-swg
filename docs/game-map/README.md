# Game map: how swg-gamemaster sits on a SWG Source (NGE) server

A read-only study of the game's code and ours, drawn as LikeC4 diagrams. Every box and arrow names
the file it was read from. What could not be confirmed in a file is tagged `unverified` in the
model and listed at the end of this note.

| File | What it is |
|---|---|
| `model.c4` | The specification (element kinds, tags, arrow kinds) and the model: people, client, game, bridge, swg-gamemaster, and every relationship |
| `views.c4` | Six views, one per question, with four step-by-step (dynamic) views; and the domain model: three views and its loop, step by step |
| `png/` | The views exported as PNG |

Colours: **blue** the game, **green** ours, **amber** a game file we patched, **grey dashed** a game
system we do not use yet. Arrows: **red** a command into the game, **green dashed** an event out of
it, **grey dotted** a read of a table or file.

To look at it live: `npx likec4 start docs/game-map` from the repository root. To check it:
`npx -y likec4@latest validate docs/game-map`. To export: `npx -y likec4@latest export png --theme light -o docs/game-map/png docs/game-map`.

**Adding to the model.** A description is one text in single quotes: an apostrophe inside it ends
the text, and the model does not validate. A view that includes an element also draws the
relationships of what is inside it: a new element under one that a view above includes, or a new
relationship between two that a view includes, changes that view, and its picture is then wrong. So
a new subject gets an element of its own beside the others, as the domain model has (section 7).

The pictures were exported before the line numbers into this repository were last brought up to
date (2026-12-18): the boxes and arrows are the same, but where a picture and the text below give
different line numbers, the text is right. A new export with LikeC4 1.62 in a Linux container lost
the arrows and the nesting, so the pictures were left as they are. The views of section 7 have no
picture for the same reason: look at them live.

Path short forms used below: `dsrc/` is `swgsource-dsrc/sku.0/sys.server/compiled/game/`,
`shared/` is `swgsource-dsrc/sku.0/sys.shared/compiled/game/`, `src/` is `swgsource-src/`; a bare
path is in this repository.

---

## 1. NewsNet terminals (view `newsnet`, steps `newsnet_flow`)

![newsnet](png/newsnet.png)

**What the game has.** A NewsNet terminal is an object template with two game scripts
(`dsrc/object/tangible/terminal/terminal_newsnet.tpf:23`). `systems.gcw.newsnet_terminal` adds one
radial entry, "Read Headline" (`dsrc/script/systems/gcw/newsnet_terminal.java:50-54`), and on use
opens one SUI message box with one string: `@gcw:headline_<planet>_<rating>`, where planet is
`naboo`, `corellia` or `general` and rating is one of nine steps of the Rebel-to-Imperial score
ratio (`newsnet_terminal.java:21-44, 64-81`). The ratio comes from two objvars on the terminal that
`systems.gcw.gcw_data_updater` refreshes from the region's war score
(`dsrc/script/systems/gcw/gcw_data_updater.java:22-40`, `dsrc/script/library/gcw.java:737-752`).

It reads **no datatable**. `dsrc/script/systems/news_net/` holds only a `read.me`. The terminal's
"bark" never fires in this code base: it sends itself `barkForAttention`, but the handler is named
`factionBaseUnitRefund` (`newsnet_terminal.java:125-136`). Its `chat.chat` would likely be dropped
too: only a creature has a command queue (`src/engine/server/library/serverGame/src/shared/object/CreatureObject.cpp:767`;
*unverified* that nothing else adds one to a terminal). Where a call-out would sit in the domain
model is [D6](../design/domain.md#d6-the-games-own-systems-that-the-content-does-not-drive-yet-where-each-sits-in-the-model) (#395).

**How much it holds.** 27 headlines (3 planet sets x 9 ratings) and 3 window titles, one shown at a
time, chosen by the war score. They live in the compiled string file `gcw`. There is no list, no
paging, no player input.

**Can content be appended at runtime?** Not in the game's own system: the text is a compiled string
table. With our patch, yes, as a whole edition that is replaced, not appended to.

**What we added.** The template is patched to attach `gm.gm_news` last, so it gets the menu trigger
first (`terminal_newsnet.tpf:23`; `dsrc/script/gm/gm_news.java:8-14`). When the planet object holds
an edition it shows that in a message box and returns `SCRIPT_OVERRIDE`; with none, the game's war
headline shows as before (`gm_news.java:26-36`). The bridge verb `news` sets or clears the edition
(`dsrc/script/gm/gm_bridge.java:790-830`).

| Limit | Value | Where |
|---|---|---|
| Editions | one per planet (per game server process) | `gm_bridge.java:806`, `gm_news.java:28` |
| Edition title | up to 60 characters | `gm_bridge.java:823-826` |
| Edition text | 1 to 1,000 characters, line breaks allowed | `gm_bridge.java:818-821` |
| What the service sends | newest 6 headlines for the planet and for everywhere, at most 2 of them from the resource report, oldest dropped until the text is under 900 characters and the console line under 2,000 bytes | `packages/core/news.ts:19-23, 259-279`, `drivers/swg-source/gm.ts:1005-1012` |
| One headline | up to 200 characters, news for 7 days (up to 60) | `packages/core/news.ts:17, 25-26` |
| Storage in the game | script variables `gm_news.text`, `gm_news.title` on the planet object: memory only, gone with a restart | `gm_news.java:22-24` |
| Storage with us | the headlines table of the game master's database | `packages/core/news.ts`, `packages/core/store.ts` |
| Resend | when the edition changed, after a game restart, and every ten minutes | `drivers/swg-source/gm.ts:406, 2987-3040` |

**Not saved, by decision** (#394, the owner's direction of 2026-12-17): the edition stays in memory
and is sent again. With the game master off the terminals show the game's own headline: the
service is to clear the edition by each planet's state when it stops, when a planet is switched
off and once when it starts (domain model, D6). A saved objvar would outlive the game master.

The `news` tool (`drivers/swg-source/tools.ts:1430`) reads editions, adds a headline (waits for
a person's approval), removes one, and sets the login message, which is a different game mechanism:
the saved objvar `galaxyMessage` on the Tatooine planet object, up to 500 characters
(`gm_bridge.java:299-339`). Most headlines are written by rule, not by an agent, when an arc begins,
a phase ends or a story finishes (`tools.ts:1433`, `packages/core/arc.ts:9`).

---

## 2. Journal quests and the comm window (view `journal_and_comms`, steps `chronicle_flow`)

![journal_and_comms](png/journal_and_comms.png)

Two game systems put quests in the journal.

**Ground quests.** 1,699 quests, each a pair of tables: `shared/datatables/questlist/quest/<name>.tab`
(one row: journal title, level, prerequisites, rewards) and
`shared/datatables/questtask/quest/<name>.tab` (9,871 task rows in all). The C++ quest engine reads
them (`src/engine/shared/library/sharedGame/src/shared/quest/Quest.cpp:29`, `QuestTask.cpp:23`) and
calls the Java script named in each task's `ATTACH_SCRIPT`; every task script extends
`quest.task.ground.base_task` (`dsrc/script/quest/task/ground/base_task.java`).

**Chronicles** (player-generated quests). A quest is a holocron object. `library.pgc_quests` holds
the rules: 4 active per player, 12 tasks, 4 tasks per phase
(`dsrc/script/library/pgc_quests.java:26-28`). Each task is built on a *relic*, a collection slot
named `relic_*` (1,499 of them in `shared/datatables/collection/collection.tab`).
`quest.task.pgc.quest_holocron` on the holocron counts progress
(`dsrc/script/quest/task/pgc/quest_holocron.java:598-887`); the journal is fed by the player-quest
natives (`dsrc/script/base_class.java:26591-26834`). `systems/player_quest/*` is the relic and
booster-pack economy around it.

**The comm window** is one family of natives: `commPlayer`, `commPlayers(source, appearance
template, sound, seconds, targets, prose)` and `commPlayerQuest` (`base_class.java:25397-25500`).
Ground quests reach it through the task type `comm_player` (877 task rows), which sends the row's
`COMM_MESSAGE_TEXT` with `NPC_APPEARANCE_SERVER_TEMPLATE`
(`dsrc/script/quest/task/ground/comm_player.java:22-30`). Chronicles reach it through a Message
relic: `commPlayerQuest`, and the task completes 6 seconds later (`pgc_quests.java:41, 2038-2076`).

**What our tools do.**

| Tool | Uses | Bypasses |
|---|---|---|
| `quest` | The game's own natives, as the QA quest tool does: `questActivateQuest`, `questCompleteTask`, `questCompleteQuest`, `questClearQuest` (`dsrc/script/gm/gm_bridge_player.java:555-643`). Complete finishes the tasks first so follow-on quests and signals still fire (`:605-632`) | The quest giver and prerequisites. It cannot create a ground quest: those are compiled tables |
| `chronicle` | The game's own holocron creation (`messageTo handleSharedPgcHolocronCreation`, `gm_bridge_player.java:1860`; `dsrc/script/player/player_saga_quest.java:246-252`) and activation (`pgc_quests.activateQuestHolocron`, `gm_bridge_player.java:2082`). So the journal entry, waypoints, kill counters and saving are the game's | The builder window and its relic costs; the 3-second creation countdown; the rating window and token payout (the creator station id is the player's own, `gm_bridge_player.java:1844-1848`). After creation it regroups tasks into shared phases and can set a waypoint or a named creature per task (`:2029-2072`) |
| `gm_chronicle` | Listens to the same messages the game's holocron script gets and looks one second later (`dsrc/script/gm/gm_chronicle.java:128-182`) | Changes nothing, except marking every task of the first phase active in the journal (`:103-120`) |
| `story` | Starts the story runner, which writes each quest of an approved plan as a Chronicle and stages each step from the game's events (`drivers/swg-source/storyrun.ts:1-33, 599-628`) | No model is asked while it runs |
| `narrate how=comm` | The comm native directly: `commPlayers(self, portrait, null, seconds, self, prose)` with the string `saga_system:holocron_string_message` carrying free text (`gm_bridge_player.java:2132-2143`) | Any quest: a comm call with no journal entry. Up to 500 characters, 3 to 60 seconds |

---

## 3. Dialog and pop-up boxes (view `dialogs`)

![dialogs](png/dialogs.png)

**SUI** (server UI) is `dsrc/script/library/sui.java`. Its page types: message box, list box, input
box, table, transfer, countdown timer bar, colour picker (`sui.java:46-165`). The game uses message
boxes for the ground-quest task `show_message_box` (287 task rows,
`dsrc/script/quest/task/ground/show_message_box.java:43-68`), for the Chronicles message relic
(`pgc_quests.java:2079-2096`) and for NewsNet.

**Conversation windows** are a different system: `npcStartConversation(player, npc, name, greeting,
responses)` (`base_class.java:13346-13402`), with 1,397 conversation scripts in
`dsrc/script/conversation/` and their texts in string files. The only convo datatable folder is
`dsrc/datatables/convo/alderaan`.

| Window | Do we use it | Where |
|---|---|---|
| SUI message box, OK only | Yes: `narrate how=box`, `ask kind=ok`, NewsNet edition, a found prop's text | `gm_bridge_player.java:2128-2130, 2240`, `gm_news.java:33`, `dsrc/script/gm/gm_prop.java` |
| SUI message box, yes / no | Yes: `ask kind=yesno` | `gm_bridge_player.java:2205-2217` |
| SUI list box | Yes: `ask kind=list`, 2 to 8 choices of up to 80 characters | `gm_bridge_player.java:2219-2235` |
| SUI input box | Yes: `ask kind=text`, one line (the game allows 127 characters) | `gm_bridge_player.java:2237` |
| Comm window | Yes: `narrate how=comm`, and Message relics of a Chronicle | section 2 |
| System message, spatial chat, mail | Yes: `narrate how=message` or `mail`; NPC lines with `chat.chat` | `gm_bridge_player.java:2124-2160`, `dsrc/script/gm/gm_actor.java:186, 257` |
| SUI table, transfer, countdown, colour picker | No | `sui.java:58, 104, 165` |
| NPC conversation window | No. Our NPCs talk in spatial chat and hear players through `OnHearSpeech` | `gm_actor.java:50` |

An answer to `ask` comes back as an `answer` event (yes, no, choice with index, text, or closed),
written by the window's handler on the player (`gm_bridge_player.java:2262-2312`). Title up to 60
characters, text 1 to 1,000 (`:2168-2176`).

---

## 4. Items, rewards, points of interest, waypoints (view `items_rewards_waypoints`)

![items_rewards_waypoints](png/items_rewards_waypoints.png)

**Counts** (data rows, two header lines taken off):

| Table | Rows | Path |
|---|---|---|
| Static items | 8,669 | `dsrc/datatables/item/master_item/master_item.tab` |
| Storyteller tokens | 1,737 | `dsrc/datatables/item/master_item/storyteller_item.tab` |
| Creatures | 6,749 | `dsrc/datatables/mob/creatures.tab` |
| Skills | 2,768 | `shared/datatables/skill/skills.tab` |
| Buffs | 1,991 | `shared/datatables/buff/buff.tab` |
| Collection slots (badges, collections, relics) | 6,207, of which 1,499 relics | `shared/datatables/collection/collection.tab` |
| Loot tables | 538 files | `dsrc/datatables/loot/` |
| Ground quests / task rows | 1,699 / 9,871 | section 2 |
| Space quests | 1,013 files | `shared/datatables/questlist/spacequest/` |
| Regions | about 2,520 in 23 files | `dsrc/datatables/region/region_*.tab` |
| Planetary map categories | 88 | `shared/datatables/player/planet_map_cat.tab` |
| Fixed map locations | 108 | `dsrc/datatables/planet_map/map_locations.tab` |
| Treasure maps | 9 | `dsrc/datatables/treasure_map/treasure_map.tab` |

**Rewards in the game.** A ground quest pays from its questlist row: experience, faction, bank
credits, up to 3 loot names, up to 10 "exclusive" loot names the player picks from, an item, weapon
or armor, a badge (column list in the first line of any questlist table;
`dsrc/script/library/groundquests.java:100-121, 1000-1004`). A `reward` task (648 rows) pays in the
middle of a quest. A Chronicle pays quest experience and Chronicles tokens by itself
(`pgc_quests.java:1244-1262, 1324-1368`).

**How `grant` maps.** One bridge verb, seven kinds (`gm_bridge_player.java:286-380`):
`static_item` calls `static_item.createNewItemFunction(name, inventory)`, the same function the game
uses, which reads the master_item row (`dsrc/script/library/static_item.java:16, 71`); `template`
creates any object template; `credits` are a bank transfer from the named account `ACCT_BETA_TEST`;
`skill`, `xp`, `buff` call `skill.grant`, `grantExperiencePoints`, `buff.applyBuff`. Caps in the
game script: 50 items, 100,000,000 credits, 10,000,000 xp (`gm_bridge_player.java:19-21`); the
service's reward table and budgets sit in front of those. Badges and collections have their own
verbs (`:708-790`). A Chronicle's `rewards` are not the game's: the service pays them through
`grant` when the `complete` event arrives (`drivers/swg-source/tools.ts:1743`).

**How `catalog` maps.** It never runs code in the game: it greps the game's checkout inside the
container (`drivers/swg-source/server.ts:1031-1045`). Kinds and tables
(`drivers/swg-source/bridge.ts:467-497`): `item` master_item.tab, `creature` creatures.tab, `skill`
skills.tab, `buff` buff.tab, `relic` collection.tab, `place` the region tables plus the lore's own
places, `quest_item` the questtask and questlist tables (`drivers/swg-source/quest-items.ts:1-21`).
A `place` query that is a point asks the planet's game server whether a player can stand there
(bridge verb `place`, `gm_bridge.java:438-449`).

**Waypoints and the map.**

| Game mechanism | Who uses it in the game | How we use it |
|---|---|---|
| Datapad waypoint (`createWaypointInDatapad`, saved with the character) | Ground-quest tasks: 2,663 task rows have `CREATE_WAYPOINT` (`groundquests.java:1435-1460`); Chronicles tasks (`pgc_quests.java:834`) | Through the Chronicle's own tasks, and directly with `player action=waypoint` (`gm_bridge_player.java:2314-2400`) |
| Planetary map entry (`addPlanetaryMapLocation`) | Cities, buildings, camps | `world` lists a placed change on the map as `MLT_DYNAMIC`, not saved, category checked against planet_map_cat (`gm_bridge.java:230-297`) |
| Regions (named areas, cities) | Spawning, missions, the war score | Read only: `catalog kind=place`, and the `situation` report |

---

## 5. Chaining quests (view `quest_chaining`, steps `chain_flow`)

![quest_chaining](png/quest_chaining.png)

**Ground quests chain in their tables**, at three levels:

| Column | What it does | How often |
|---|---|---|
| `TASKS_ON_COMPLETE` (questtask) | The next tasks of the same quest. More than one opens a branch or parallel tasks | 6,340 task rows; 695 open more than one |
| `GRANT_QUEST_ON_COMPLETE` (questtask) | Completing the task grants another quest, with no accept window (`base_task.java:93-100`). There is a matching `GRANT_QUEST_ON_FAIL` (`:114-121`) | 307 rows in 246 quests |
| `SIGNALS_ON_COMPLETE` (questtask) | Sends named signals; a `wait_for_signal` task of any quest wakes on one (`base_task.java:110`, `groundquests.java:464`) | 2,324 rows send; 2,737 rows wait |
| `PREREQUISITE_QUESTS`, `EXCLUSION_QUESTS` (questlist) | Gates on which quests may be taken | `Quest.cpp:29` |

**A Chronicle chains only inside itself.** Tasks sit in phases; when no task of the phase is open,
the next phase's tasks become active; with no phase left the quest completes
(`pgc_quests.java:682-712, 752-764`). There is no "next quest" in Chronicles.

**Our three chains** are all in the service, outside the game:

- `chronicle` with `then`: the quest that follows, started when the game reports the first one
  complete; up to 5 in a chain (`drivers/swg-source/bridge.ts:331`, `tools.ts:1743`,
  `drivers/swg-source/gm.ts:1108-1115`). `with_previous=true` puts a task in the same phase as the
  one before it, which is the game's own parallel-task mechanism (`gm_bridge_player.java:2029-2054`).
- The story runner: on each `task` event it stages the next step; on `complete` it starts the
  branch of the player's choice, else the next quest of the plan, else ends
  (`drivers/swg-source/storyrun.ts:704-733, 755-791`). A choice is always the last step of its
  quest, asked in a SUI window.
- Arcs: phases for the whole server, moved on by a one-minute clock (days over, count reached,
  or a person advances). "Nothing here touches the game" (`packages/core/arc.ts:1-8`); a phase's
  world changes are placed and removed with it (`arc.ts:75-76`, `packages/core/arc-clock.ts:1-10`).
- The three template kinds of the lore are retired: their entries are archived and read only
  (`RETIRED_KINDS` in `packages/core/store.ts`, store migration 46). What an agent reuses is an
  approved playable story, which the game runs.

**Where the two meet.** One place: the `chronicle` event. The game's phase chain ends in
`setQuestComplete`; `gm_chronicle` sees the holocron leave its device and writes `complete`
(`gm_chronicle.java:48-92`); the service reads it from the events file and starts whatever follows.
The other direction: `chronicle action=advance` completes a task the game cannot complete itself
(a scene, a choice, something found), through the game's own `pgc_quests.setTaskComplete`
(`dsrc/script/library/gm_bridge_lib.java:117-146`). For ground quests the meeting point is the
`quest` tool: granting or completing a quest sets the game's table chain in motion.

---

## 6. The overall picture (view `overview`, steps `overview_flow`)

![overview](png/overview.png)

There are exactly three channels between the game and swg-gamemaster.

| Direction | Channel | Carried |
|---|---|---|
| **Command into the game** | `docker exec` in the game container, one line into `./bin/ServerConsole`: `game <any or process id> runScript gm.gm_bridge <verb> <url-encoded query>` (`drivers/swg-source/server.ts:271-277`, `drivers/swg-source/bridge.ts:45-51`; engine side `src/engine/server/library/serverGame/src/shared/console/CentralCommandParserGame.cpp:51`). Query up to 2,000 bytes. Reply on the same line: `OK <id> ...` or `ERROR <id> ...` | Every tool call that acts in the game. 37 verbs (`gm_bridge.java:21-57`) |
| **Event out of the game** | `exe/linux/logs/gm-bridge-events.jsonl`, appended by our scripts (`gm_bridge_lib.java:21, 148-167`), followed by byte offset with `docker exec tail` (`drivers/swg-source/tail.ts:1-3`) | `result` (the outcome of an accepted verb, same id), `login`, `logout`, `chronicle`, `scene`, `prop`, `answer`, `survey`, `report`, `story` |
| **Tell out of the game** | `exe/linux/logs/agent-inbox.jsonl`, appended by the patched ChatServer when a tell goes to a name in `[ChatServer] agentChatName` (`src/engine/server/application/ChatServer/src/shared/ChatServer.cpp:202-240, 2135-2143`) | What a player says to an agent. The reply goes back in as the verb `tell` |

Reads of the game's files (catalog, quest tables, logs) and of its database (`sql`, `resources`)
also go through `docker exec`; they change nothing.

**Inside the game.** A console call lands on any game server process with no object of its own.
Verbs with no player (news, map, world, place, weather, motd, tell) run there; a verb that must run
on one planet is sent to that planet's process id. Every other verb is handed to
`gm.gm_bridge_player` on the player's own game server with `remoteMessageTo`
(`gm_bridge.java:172-192`); that script is attached to every player at login by a patch to
`base_player` (`dsrc/script/player/base/base_player.java:1325-1328`). From there our scripts call
the game's own libraries (sections 1 to 5).

**Inside swg-gamemaster.** A tell becomes a turn (`packages/core/turns.ts:1-11`); the runner in the
Studio service claims it and runs the model for that name's mode (Game master, Support, Sandbox,
narrator); the model calls tools over `/mcp`; the service checks mode, budget and approval and makes
the bridge calls. The story runner, the news sync and the arc clock act on the events and the clock
with no model. The lore (seven kinds: setting, theme, event, cast, place, story, arc;
`CONTENT_KINDS` in `packages/core/store.ts`), the runs, the headlines and
the logs are in the game master's own database. People work in the web application
(`apps/web/src/pages/`).

**What we changed in the game** (`bridge/manifest.json`): 8 script files added; 5 dsrc files patched
(base_player, base_class, the survey tool, the NewsNet template, the reserved names table); 4 C++
files patched (ChatServer.cpp, ConfigChatServer.cpp and .h for the inbox, CreatureObject.cpp for a
crash guard). No client file, no table in the game's database.

---

## 7. The domain model (views `domain_entities`, `domain_in_game`, `domain_told`, steps `domain_loop`)

The content of the world, entity by entity, is written out in
[docs/design/domain.md](../design/domain.md): what each is for, its fields, its life, its relations,
what it drives in the game and what agents are told of it. These views draw the same model against
the game's systems. Its elements stand apart in the model (`domain`), so the six views above are as
they were.

| View | What it answers |
|---|---|
| `domain_entities` | Which kinds of lore there are, which records each makes, and who writes what: people and the Writer write the lore, a rule or a tool writes every record |
| `domain_in_game` | Which bridge verb and which game system each entity drives, and what the game reports back |
| `domain_told` | Which of the three reads (`lore`, `situation`, a character that answers by itself) tells an agent of each entity, and how much of it |
| `domain_loop` | One arc from a draft to what players did and round again, each step marked a rule, a model or a person |
| `domain_game_systems` | Six game systems the content does not drive yet, and the entity each would belong to (grey dashed: proposed, not built) |

**Where six systems not used yet would sit** (proposed, [D6](../design/domain.md#d6-the-games-own-systems-that-the-content-does-not-drive-yet-where-each-sits-in-the-model)). The NewsNet fallback is built (#394). The other five are not:

| Game system | Entity of the model | Issue |
|---|---|---|
| Theaters (engine set pieces) | A world change of kind `theater` | #398 |
| Treasure maps | A reward of kind `treasure_map` (a phase's, a story quest's) | #400 |
| NPC conversation window | A cast entry's greeting and topics | #397 |
| Countdown bar | The last hour of a phase that ends by `days` | #396 |
| NewsNet call-out | A headline's edition: a new headline | #395 |
| NewsNet fallback | A headline's edition: it ends by itself 15 minutes after the last send (bridge 9's `ttl`), and is cleared when the service stops, when a planet is switched off, and when a planet holds one the service does not. Built (#394) | #394 |

**What the lore drives for everyone** (the element `game.zone.world`, added for these views):

| Game system | What it is | Driven by | Verb | Saved by the game |
|---|---|---|---|---|
| Creatures and objects | `createObject` for a thing; for characters an unseen keeper that spawns them and puts back the defeated (`dsrc/script/gm/gm_bridge.java:996-1046`, `dsrc/script/gm/gm_world.java:60-132`) | A world change of kind `npc` or `object`; an event's herald | `world` | No |
| Lairs | The game's lair object with a lair type of `dsrc/datatables/npc_lair/` (`gm_bridge.java:1068-1156`); it destroys itself at once in a mission city (`dsrc/script/theme_park/poi/poi_object.java:41-54`) | A world change of kind `lair` | `lair` | No |
| Weather | `setWeatherData` for one planet (`gm_bridge.java:654-706`) | A world change of kind `weather` | `weather` | No |
| War score | `adjustGcwImperialScore`, `adjustGcwRebelScore` on a category of `dsrc/datatables/gcw/gcw_score_category.tab` (`gm_bridge.java:940-953`) | A world change of kind `gcw` | `world action=gcw` | Yes, and it decays (from the bridge's own comment, `gm_bridge.java:849-853`: *unverified* in the engine) |
| Holidays | A universe-wide event that brings a holiday's buildout, gated by a key of the configuration (`dsrc/script/event/holiday_controller.java:13-29, 41-44`) | A server event that names a holiday | `holiday` (`gm_bridge.java:708-761`) | No: the list is in memory |

What comes back: `near` and `left` from a herald within 16 m (`dsrc/script/gm/gm_actor.java:19, 66-86`), and `heard` when a player speaks where the game delivers speech (ordinary speech at 50 m, [the distance](../knowledge/ordinary-speech-is-heard-at-50-m.md); `gm_actor.java:50-62`)
become an event's attendance; `task`, `complete` and `abandoned` from a Chronicle
(`dsrc/script/gm/gm_chronicle.java:80-90`) move a story's run and, for a quest an agent wrote for a
running arc, write a line of its ledger.

---

## Gaps: game systems that would serve the game master and are not used

| System | What it would give | Proof it exists |
|---|---|---|
| **Storyteller** | The game's own event kit: tokens that place props, NPCs (with difficulty), visual effects and whole theaters, with an invitation terminal. 1,737 tokens | `dsrc/script/systems/storyteller/` (20 scripts), `dsrc/script/library/storyteller.java`, `dsrc/datatables/item/master_item/storyteller_item.tab` |
| **Theaters** | A table of objects placed as one set piece, instead of placing objects one by one with `world`: a world change of kind `theater` in the domain model (D6, #398). The engine's theaters (`createTheater`) are meant; the script-side camps of `library/theater.java` are reached already through a lair type | `dsrc/script/base_class.java:6816-6817`, `dsrc/datatables/theater/event_perk/`, `dsrc/datatables/event_perk/perk_data.tab:36-96` |
| **NPC conversation windows** | A proper dialogue with answer buttons on a scene's NPC, instead of spatial chat and `ask` windows: a cast entry's greeting and topics in the domain model (D6, #397) | `dsrc/script/base_class.java:13346-13402`, `dsrc/script/library/conversation.java`, 1,397 scripts in `dsrc/script/conversation/` |
| **SUI table, transfer, countdown bar** | A ledger or scoreboard window; a "how many" slider; a visible timer: the last hour of a phase that ends by `days` in the domain model (D6, #396) | `dsrc/script/library/sui.java:58, 104, 165`; a countdown is used at `dsrc/script/player/player_saga_quest.java:239` |
| **Ground quest engine as a target** | Signals: an agent could wake a `wait_for_signal` task of a shipped quest (`groundquests.sendSignal`) and so steer the 1,699 shipped quests, not only grant and complete them | `dsrc/script/library/groundquests.java:464-482` |
| **Quest task types Chronicles lacks** | Escort, timer, wave events, encounter, give item, talk to NPC exist only for ground quests | `dsrc/script/quest/task/ground/` (41 scripts) |
| **Chronicles perform and retrieve relics** | Two relic kinds the `chronicle` verb refuses today | `pgc_quests.java:47, 51`; refusal at `gm_bridge_player.java:1783-1785` |
| **Dungeon sequencer** | Authored instance and GCW invasion encounters, driven by controller tables | `dsrc/script/systems/dungeon_sequencer/sequence_controller.java:60–93,390–426` |
| **Cutscene sequencer** | Table-driven staging for registered actors | `dsrc/script/content_tools/sequencer_master_object.java:95–106,209–392`, `dsrc/script/library/sequencer.java:26–36`, `dsrc/datatables/sequencer/` |
| **Ground quest waves** | Enemies and utterances defined by an active quest task | `dsrc/script/quest/task/ground/wave_event_controller.java:219–355` |
| **Loot tables** | A reward rolled from the game's own loot, instead of a named item | `dsrc/datatables/loot/` (538 tables), `dsrc/script/library/loot.java` |
| **Quest reward window with a choice** | "Pick one of these" rewards (the `QUEST_REWARD_EXCLUSIVE_LOOT_NAME` columns) | `dsrc/script/library/groundquests.java:113-121` |
| **Space quests** | 1,013 quest tables no tool reads or grants | `shared/datatables/questlist/spacequest/` |
| **NewsNet barker** | The terminal calling out "extra, extra" when there is news; the game's handler is misnamed and never runs, so `gm_news` could do it, once for each new headline (D6, #395) | `newsnet_terminal.java:125-136` |

## Not verified

- **Client windows.** Only the server side was read. What the journal, comm window, SUI windows,
  datapad and map look like, and how the client is told, comes from the names of the natives.
- **The 27 headline texts.** The string file `gcw` is not in the dsrc checkout; the count is from
  the keys the script builds.
- **Client connection and saving.** The path client to game server, and how the engine writes the
  Oracle database, were not read.
- **Quest rewards to item creation.** `groundquests.grantQuestReward` was read by signature only;
  that it ends in `static_item` is assumed.
- **`catalog kind=place`, "the planets' own maps".** The tool text says it searches them
  (`tools.ts:580`); which data it reads for that was not traced. `map_locations.tab` is drawn as
  unused on that basis.
- **Where the service pays a Chronicle's rewards and starts `then`.** Taken from the tool's own
  description (`tools.ts:1743`) and the spec check (`gm.ts:1108-1115`); the handler was not traced.
- **Headlines "by rule" for a finished story.** From the tool's description (`tools.ts:1433`); the
  arc side is confirmed by `arc.ts:9`.
- **Free text in a conversation window or on a storyteller object from script.** Listed as gaps
  because the systems exist; that they accept text made at runtime was not tested.
- **How an agent uses a chronicle template.** Only its definition was read (`content.ts:31`).
