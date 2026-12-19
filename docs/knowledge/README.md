# What we know about the engines

One file for each finding that was expensive to learn. Each has the same three parts: the fact,
how it was found (a file and line, or what was seen in game), and what it means for this product.
The skills in [`.agents/skills/`](../../.agents/skills/) link here and do not repeat it.

**What is true of any server lives in the shared skills.** An engine fact that does not depend on
this product (what a native does, how the console passes text, what a table holds) is kept in
[magaoidh-swg/swg-agent-skills](https://github.com/magaoidh-swg/swg-agent-skills): the
`swg-source` plugin's skill `swg-source-server` and its `references/`, and the `core3` plugin's
skills. A note here whose fact is there keeps only what it means for us (and what was seen with
this product), and links to the shared note for the fact and its source. A new engine fact that
is not about this product goes to that repository, through its own pull request.

Add a file when you learn something about a game engine that the next agent would otherwise have
to find again ([AGENTS.md](../../AGENTS.md), "When you learn something"). Keep the form. Say
*unverified* for what you read somewhere and did not confirm in a file or in game. Line numbers
are those of the checkout that was read: they move, so name the function too.

## Where the engines' sources are

| Engine | Repository | What is in it |
|---|---|---|
| SWG Source (NGE) | [magaoidh-swg/swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc) | Scripts (Java), datatables, templates. The GM bridge: `sku.0/sys.server/compiled/game/script/gm/` and `script/library/gm_bridge_lib.java` |
| | [magaoidh-swg/swgsource-src](https://github.com/magaoidh-swg/swgsource-src) | The C++ server: what a native really does (`engine/server/library/serverScript/src/shared/ScriptMethods*.cpp`) |
| | [magaoidh-swg/swgsource-main](https://github.com/magaoidh-swg/swgsource-main) | The build (`build.xml`) and the Docker image |
| | [SWG-Source/configs](https://github.com/SWG-Source/configs), [SWG-Source/serverdata](https://github.com/SWG-Source/serverdata) | Server configuration; compiled data and the server's copy of the strings |
| Core3 (SWGEmu Pre-CU) | [magaoidh-swg/swgemu-Core3](https://github.com/magaoidh-swg/swgemu-Core3) | The server, its Lua, and its own `AGENTS.md` and `.agents/skills/` |

Paths below are shortened as in [game-systems.md](../proposals/game-systems.md#how-to-read-the-file-references):
`script/…` is `sku.0/sys.server/compiled/game/script/…` in `swgsource-dsrc`, and `src:…` is a path
in `swgsource-src`.

## SWG Source: scripts and triggers

| Finding | In one line |
|---|---|
| [A script attached last runs first](script-attached-last-runs-first.md) | A trigger goes through an object's scripts newest first, and stops at the first that does not answer "continue" |
| [A console handler has no self](console-handler-has-no-self.md) | No `messageTo`, no `LOG`, no creature: hand the work to an object's script |
| [Script variables are memory, objvars are saved](script-variables-and-objvars.md) | Which of the two a value belongs in, and what a restart does to each |
| [Bad input can stop a game server](bad-input-stops-the-process.md) | A native on bad input ends the process; a Java `try` does not help |
| [A character's account is in the game's table `players`](a-characters-account-is-in-players.md) | `players.station_id` maps each character to its account, read only with no game change; a listening world character writes `near`, `left` and `heard` with the player's object id |
| [The game keeps no customer service log as it ships](the-game-keeps-no-customer-service-log.md) | Its customer service and god mode channels reach no file until three cfg lines turn them on; then every admin command is written with its target and arguments, in a format the audit report reads |
| [A shipped holiday has two switches, and one of them is not saved](holidays-two-switches.md) | A key of the configuration at start gates its gifts and quests; a universe-wide event, not saved, brings its decorations |
| [A timed spawn region spawns once; a lair respawns](timed-spawn-regions-spawn-once.md) | `createCircleRegionWithSpawn` creates its table once and ends; a lair is the game's hunting ground |
| [A lair is not saved, takes its creatures with it, and can end by itself](a-lair-is-not-saved-and-takes-its-creatures.md) | Placed again after a restart, never twice in one run; gone at once in a mission city; its creatures count for kill tasks |
| [An engine theater is made at height zero](a-theater-is-made-at-height-zero.md) | Its master stands at height 0 and only objects whose template snaps to the terrain are lifted; nothing of it is saved. One table measured in a running game |
| [The countdown bar takes our own prompt](the-countdown-bar-takes-our-text.md) | It draws free text and the seconds left, counts by itself, has no title, and stays at zero until the server closes it |
| [A native can be a stub](natives-that-are-stubs.md) | `isValidLocation` always says yes, `getCollidesWithObject` always no |

## SWG Source: the console and the bridge

| Finding | In one line |
|---|---|
| [The limits of one console call](console-call-limits.md) | A request is one line of 2,000 bytes; a reply from a console handler is cut at 1,500 characters |
| [Planets start when first visited](planets-start-when-first-visited.md) | A planet nobody has travelled to has no game server: nothing to read, check or place |
| [A zone's restart is told by its process number](a-zones-restart-is-a-new-process-number.md) | `game enumerate` lists a number the central server never gives twice; there is no start time |
| [Loot rolls follow more than one table](loot-roll-tables.md) | The outer table may add required drops and the item rows can point at another table |
| [A grant can make fewer than it was asked](a-grant-can-make-fewer-than-it-was-asked.md) | The bridge's grant stops at the first object it cannot make and answers success with how many it made; who may move an object is its template's moveFlags |
| [A placed object works as its template says](a-placed-object-works-as-its-template-says.md) | A terminal placed by the bridge banks, sells or builds characters for anyone; the service reads a template's files and places only scenery, containers and signs |
| [Nothing the bridge places is saved](nothing-placed-is-saved.md) | Actors, world changes, a place on the map and a planet's news are gone with a restart; the service places them again. A waypoint and the login message are the game's own, and are saved |
| [The weather is not saved, and no native reads it](weather-is-not-saved-or-read.md) | `setWeatherData` is real, every planet starts clear, nothing reads it back or resets it: the service sets it again and keeps what was there for the undo |
| [A verb the game does not have answers nothing](a-missing-verb-answers-nothing.md) | Ask the bridge what it is (`hello`) and never guess from silence; a window says nothing when its player logs out |
| [The events file resumes from its saved place](the-events-file-resumes-from-its-saved-place.md) | A line written while the service was down, including an old `heard`, is delivered on the next start |
| [The bridge's tell answers "sent" to a player who is offline](a-tell-to-an-offline-player-is-sent.md) | "Sent" is not "delivered": ask who is online before an answer that matters; a tell can come from any name |
| [A character on leave has no faction, as the game reports it](a-character-on-leave-has-no-faction.md) | `getFaction` answers nothing for a war status of neutral: `situation` says `on leave` or `neutral`, `inspect` says `faction=null`; who an entry is for counts both as neutral |

## SWG Source: data

| Finding | In one line |
|---|---|
| [The game's tables have Windows line endings](tables-have-crlf.md) | Split on `\r?\n`, and keep CRLF when you edit one |
| [No server table lists every animation mood, and names are in binary files](moods-have-no-server-table.md) | Two tables name 56 moods; only an item has a readable name in a table |
| [Text for the client is a string id, and we cannot add one](client-strings-cannot-be-added.md) | Free text needs a window, chat, mail, or a string that takes a parameter |
| [The planetary map lives in memory](planetary-map-in-memory.md) | On each planet's own game server; no file holds it |
| [Which war regions and which resource classes the game really has](war-score-regions-and-resource-classes.md) | A region's planet can be only in a `GcwGroup` column; the game names every region in its string file `gcw_regions`, which the server ships; types are made of the tree's leaves |
| [What the game's database says about resources and the market](game-database-resources-and-market.md) | A type ends on the game's clock, its planets are packed text, a listing's `active` is a set of flags, and a listing's place holds a player's words |

## SWG Source: encounters and events

| Finding | In one line |
|---|---|
| [Storyteller scenery and player-owned placement](storyteller-ownership-and-lifetime.md) | Template checks, token ownership, city rules and lifetime |
| [Storyteller combat depends on ownership and the creature row](storyteller-combat-and-creature-rows.md) | Membership, kill results, NPC defaults and engine difficulty |
| [Storyteller effects have two delivery paths](storyteller-effects.md) | Immediate client messages, audience checks and static effect hosts |
| [Dungeon spawning, cutscenes and quest waves](dungeon-sequencer-and-quest-waves.md) | Authored encounter tables, session cleanup and separate wave and cutscene systems |

## SWG Source: places

| Finding | In one line |
|---|---|
| [A valid point can be inside a wall](a-valid-point-can-be-inside-a-wall.md) | What the game can tell about a point, what is an estimate, and what is not seen at all |
| [What the line of sight sees](what-the-line-of-sight-sees.md) | `canSee` to a point: from the head, to a point of the open world, object extents and doors, no terrain, cached for 1.5 s per 5 m square; why a point behind a wall can read as seen |
| [x is east and z is north](x-is-east-z-is-north.md) | The game's axes on every planet, as its own scripts name the compass; a model swapped north and south, so the service gives a place's distance and direction |

## SWG Source: quests, money, speech

| Finding | In one line |
|---|---|
| [A quest cannot branch](a-quest-cannot-branch.md) | A task cannot be hidden or skipped, only completed: a story's choice ends its quest, and the branch taken is a new quest |
| [A completed chronicle always pays experience](a-completed-chronicle-always-pays-experience.md) | The game calculates native XP from the relic-derived quest level, its weight and the character at completion. The budget uses the native grant ceiling |
| [What a chronicle cannot do](chronicle-limits.md) | Twelve tasks, text fixed at creation, no word when it completes, and why it carries the player's own account id |
| [A shipped quest's follow-on hangs on its tasks](quest-follow-on-hangs-on-tasks.md) | Complete the tasks, then the quest, or the next quest never starts |
| [A quest signal wakes every step that listens for it](a-quest-signal-wakes-every-listener.md) | One signal counts on every waiting step of every quest that lists the name: send one only when the step you mean is the only listener |
| [A quest item is what a task gives, and most quests give none](a-quest-item-is-what-a-task-gives.md) | Only a `give_item` task puts an item into the inventory; a retrieved object is counted, a reward is paid; a journal title is a UTF-16 string |
| [Every credit is paid from `betaTest`](credits-paid-from-betatest.md) | The game has 48 named accounts; the bridge uses one |
| [The face of a comm call](comm-call-face.md) | An object template for a narration; a comm relic for a chronicle's message task |
| [Ordinary speech is heard at 50 m](ordinary-speech-is-heard-at-50-m.md) | `heard` is the chat volume used as a sphere: 50 m by default, 100 for a shout, 16 m only for `near` and `left` |
| [A /report carries no reason](a-report-carries-no-reason.md) | The harassment window's text never reaches a script; the command takes a name, and text only after a `\|` |

## Core3

| Finding | In one line |
|---|---|
| [The driver reaches Core3 through its console and Lua](core3-console-and-lua.md) | `runLuaFunction`, and a snippet handed over as a file |
| [An older Core3 game master module ignores a field it does not know](an-older-core3-module-ignores-a-new-field.md) | A new field against an older module answers `ok` and does the old thing: ask with a dry run and read the field's own answer |

## Models

| Finding | In one line |
|---|---|
| [What small local models could not do](small-local-models.md) | A whole story, long structured tool calls, stopping when refused, and support: the models the Settings page warns about |
| [The chat shows a box for typographic characters](the-chat-shows-a-box-for-typographic-characters.md) | A narrow no-break space and a non-breaking hyphen in a tell showed as boxes: the service sends plain characters |

## The runtime

| Finding | In one line |
|---|---|
| [Bun runs the service and the tests](bun-as-the-runtime.md) | Bun 1.4.5 has `node:sqlite` and runs everything unchanged; what differs is an upgraded socket in its HTTP server, `bun test`, and a script's `#!` line |

## More of the same kind

[game-systems.md, section 9](../proposals/game-systems.md#9-what-a-design-must-not-assume) is a
list of things a design must not assume. An item of that list gets a file here when someone has
the file and line for it.
