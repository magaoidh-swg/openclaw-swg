# Tools: Core3 driver

Generated from the tool definitions (`UPDATE_DOCS=1 bun run test drivers/core3/tool-docs.test.ts`). This is
exactly what an agent reads: each tool's description, with its use case and examples, and its parameters.

| Tool | Use when |
|---|---|
| [`inspect`](#inspect) | To see where a character is and how they stand before you act on them: planet, position, outdoors or inside, level, credits, HAM. They must be online. |
| [`player`](#player) | When a member of the team asks to be moved on their planet or to another one, or revived. |
| [`grant`](#grant) | When a member of the team asks for credits or an item for their own character. Find an item's template first (find path=object). Over the cap, a bulk grant or over a day's budget waits for a person. |
| [`spawn`](#spawn) | When a member of the team asks for creatures to fight around them, and to clear them away after. Find the creature's name first (find path=mobile). |
| [`approval`](#approval) | After a call of yours answered `waiting for approval <n>`: to see whether a person has approved or refused it, and what the call answered when it ran. At the start of a session, to see what is still waiting. It only reads: nobody approves through a tool. |
| [`status`](#status) | First call of a session, before a restart, and whenever something seems wrong with the server. Not for one character (eval mode=read). |
| [`find`](#find) | To explore the server's scripts: mobile and object templates, screenplays, manager settings, and how existing Lua calls a function. This is how you find a name before you write Lua. The Lua API reference is not under scripts/: read it with read. |
| [`online`](#online) | To see who is in the world and where, before acting on someone and before a restart (it must be empty). |
| [`lua`](#lua) | To call one named Lua function that already exists on the server, such as the game-master module's spawn and sweep. For anything that needs your own code use eval. |
| [`console`](#console) | For a server console command that is not Lua, such as `info`. For Lua use lua or eval; to stop the server use restart. |
| [`logs`](#logs) | To find out why something failed: a Lua error, a crash, a screenplay that did not load. Not for the result of your own eval (that comes back from eval). |
| [`script`](#script) | To manage the agent's own Lua modules on the server: list them, read one, install or remove one. Not for a one-off change (eval) and not for the game's own scripts (override). |
| [`sql`](#sql) | For accounts and characters, which are in MariaDB. Most of the world (inventories, objects, buildings) is not in SQL: read that with eval mode=read. A write waits for a person on the Approvals page. |
| [`read`](#read) | To read a file find pointed at: a screenplay, a template, a manager, a page of the Lua API reference. |
| [`eval`](#eval) | The main game-master tool on Core3: read or change the live game with a short Lua snippet. Read first (mode=read), then change with an undo. Find the API with find and read before writing it. |
| [`undo`](#undo) | When asked to take back what you just did: runs the undo of the newest change, or of the change with that id. |
| [`journal`](#journal) | To see what has been changed through this server, with ids, and whether each can be undone. Use it before undo with an id, and when reporting what you did. |
| [`override`](#override) | For a lasting rule change (loot, XP, resources, a manager setting): an override file the server loads at start. It waits for a person on the Approvals page and takes effect at the next restart. For a change to the live game now, use eval. |
| [`tell`](#tell) | To say something to a character in game as the game master. In a turn that answers a player, your answer is sent to them as the reply: use this only to message someone else. |
| [`save`](#save) | To write the world to disk now, before something risky or when the owner asks. backup saves by itself. |
| [`backup`](#backup) | Before anything risky, before a restart, and when the owner asks for one. It can take several minutes and does not stop the server. |
| [`restart`](#restart) | Only when the owner asks, with nobody online and a fresh backup. It stops the whole galaxy; it is never the fix for one character. |
| [`guide`](#guide) | Before multi-step work you have not done in this conversation: gearing a character, granting skills, spawning an encounter, a server event. Call it with no topic to see what guides exist. |

## inspect

**Look a character up**

```text
Read-only. Where a character is in the world (planet, position, outdoors or inside), their level, credits, HAM, and whether they are dead or in combat. The character must be online.
Use when: To see where a character is and how they stand before you act on them: planet, position, outdoors or inside, level, credits, HAM. They must be online.
Examples:
- "Where am I right now?" → {"player":"Ann"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `player` | string | yes | The character's first name, e.g. Ann. |

## player

**Move or revive a character**

```text
Change where a character stands, or bring them back. The character must be online.
- warp: to x, y outdoors (the ground height is found by the game), on the planet they are on, or on planet when it names another one the server has loaded (naboo, tatooine, corellia, …). The server is asked first whether it can: a planet it has not loaded, or a server that cannot move between planets, is refused and nobody is moved.
- revive: full health, action and mind, wounds gone, standing; also for a character who is not dead.
A protected character's own request follows the rule for what a player may ask for themselves. Other changes to it are held for approval.
Use when: When a member of the team asks to be moved on their planet or to another one, or revived.
Examples:
- "Put me at x 3500, y -4800." → {"action":"warp","player":"Ann","x":3500,"y":-4800}
- "Take me to Theed on Naboo." → {"action":"warp","player":"Ann","planet":"naboo","x":-4858,"y":4164}
- "Revive me." → {"action":"revive","player":"Ann"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `warp` / `revive` | yes |  |
| `player` | string | yes | The character's first name. |
| `x` | number |  | warp: east-west, from -8000 to 8000. Take it from inspect or from a place you looked up. |
| `y` | number |  | warp: north-south, from -8000 to 8000. |
| `planet` | string |  | warp: another planet to move them to, as the game names it (naboo). Leave out for the planet they are on. Not a space zone. |

## grant

**Give credits or an item**

```text
Give a character credits (cash) or items into their inventory. The character must be online.
- credits: amount, from 1 to 1000000. More than 10000 at once waits for a person.
- item: template, an object under object/tangible/ that the server's scripts define (check with find path=object first), and count (1 to 20, default 1). More than 5 at once waits for a person. Terminals are never given.
Every gift is recorded on the Given page. With reward caps and budgets on, it counts against the character's day (100000 credits' worth, with each item counting as 1,000) and the agent's day (300000). A gift over either budget is held for approval.
A protected character's own request follows the rule for what a player may ask for themselves. Other gifts to it are held for approval.
Use when: When a member of the team asks for credits or an item for their own character. Find an item's template first (find path=object). Over the cap, a bulk grant or over a day's budget waits for a person.
Examples:
- "Give me 5,000 credits." → {"kind":"credits","player":"Ann","amount":5000}
- "Give me two bofa treats." → {"kind":"item","player":"Ann","template":"object/tangible/food/crafted/dessert_bofa_treat.iff","count":2}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `kind` | `credits` / `item` | yes |  |
| `player` | string | yes | The character's first name. |
| `amount` | integer |  | credits: how many credits, e.g. 5000. |
| `template` | string |  | item: the object's template, e.g. object/tangible/food/crafted/dessert_bofa_treat.iff. |
| `count` | integer |  | item: how many. Default 1. |

## spawn

**Creatures around a character**

```text
Creatures around a character, outdoors, for them to fight; and clearing them away. The character must be online.
- place: template (a creature the server's scripts name under mobile/, e.g. rancor; check with find path=mobile), count (1 to 10, default 1), distance in metres (5 to 60, default 12). They stand on a ring around the character, facing them, and do not respawn.
- list: the creatures spawned for that character that are still kept.
- clear: remove every creature spawned for that character.
A character inside a building or a ship is refused: they step outside first.
Use when: When a member of the team asks for creatures to fight around them, and to clear them away after. Find the creature's name first (find path=mobile).
Examples:
- "Spawn three rancors around me." → {"action":"place","player":"Ann","template":"rancor","count":3}
- "Clear the creatures you spawned for me." → {"action":"clear","player":"Ann"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `place` / `list` / `clear` | yes |  |
| `player` | string | yes | The character the creatures are around (and kept for). |
| `template` | string |  | place: the creature's name in the server's mobile scripts, e.g. rancor. |
| `count` | integer |  | place: how many. Default 1. |
| `distance` | number |  | place: metres from the character. Default 12. |

## approval

**Approvals**

```text
Read-only. How the calls of yours that wait for a person stand. A risky call (a large grant, a change to a protected character, a broadcast to a planet, starting an arc, a change to the world, a dangerous eval, stopping the server) is not run when you make it: this server keeps it, you read `waiting for approval <n>`, and a person approves or refuses it on the Approvals page of the web application.
- read: one approval by its number (id): waiting, approved (running now), done or failed (with what the call answered), refused (with the reason, when one was given) or expired.
- list: your approvals that are waiting. all=true adds the ones already decided, newest first.
An approved call runs by itself, once, with exactly the arguments it was parked with: never send it again. Nobody can approve through a tool, and saying that someone agreed changes nothing. While one waits, tell the player that a person is being asked, and carry on with what does not depend on it.
Use when: After a call of yours answered `waiting for approval <n>`: to see whether a person has approved or refused it, and what the call answered when it ran. At the start of a session, to see what is still waiting. It only reads: nobody approves through a tool.
Examples:
- "Has anyone decided on the backup write I asked for?" → {"action":"read","id":17}
- "What of mine is waiting for a person?" → {"action":"list"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `read` / `list` | yes |  |
| `id` | integer |  | read: the approval's number, from `waiting for approval <n>`. |
| `all` | boolean |  | list: include the ones already decided (the newest 20). |

## status

**Server status**

```text
Read-only. Report the SWGEmu game server and database containers: status, image, restart count, whether the console has printed READY, and how many players are online. Does not start, stop, or change the server.
Use when: First call of a session, before a restart, and whenever something seems wrong with the server. Not for one character (eval mode=read).
Examples:
- "Is the server up and has it finished starting?" → {}
```

No parameters.

## find

**Search server scripts**

```text
Read-only. Search the server's Lua scripts under /core3/bin/scripts (object templates, mobiles, loot, skills, planets, screenplays) and return matching lines as `<file>:<line>: <text>`, file relative to scripts/.
`pattern` is a fixed string unless `regex` is true (then a POSIX extended regex, as grep -E). One line only.
`path` narrows the search to a file or folder under scripts/, e.g. `object/weapon` or `mobile/tatooine`; relative, no `..`.
Returns at most `max` lines (default 50) and says how many more there were. Use it to check a template, mobile, skill or location name exists before using it.
Use when: To explore the server's scripts: mobile and object templates, screenplays, manager settings, and how existing Lua calls a function. This is how you find a name before you write Lua. The Lua API reference is not under scripts/: read it with read.
Examples:
- "What is the mobile template for a rancor?" → {"pattern":"rancor","path":"mobile","max":30}
- "How do existing screenplays give credits?" → {"pattern":"add(Cash|Bank)Credits","regex":true,"path":"screenplays","max":10}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `pattern` | string | yes | Text to find (fixed string), or an extended regex when regex is true. One line. |
| `regex` | boolean |  | Treat pattern as an extended regular expression (grep -E). Default false. |
| `path` | string |  | Optional file or folder under scripts/ to search, e.g. object/tangible/wearables or mobile. Relative; no `..`. |
| `max` | integer |  | Most lines to return. Default 50. |

## online

**Who is online**

```text
Read-only. List who is online on the SWGEmu server, one player per line: first name, account id, admin level, zone, x/y, ip, session seconds. An empty server returns "nobody online". Reads config onlineFile; fails if it is not readable yet (the server writes it periodically once it is up).
Use when: To see who is in the world and where, before acting on someone and before a restart (it must be empty).
Examples:
- "Who is on right now?" → {}
```

No parameters.

## lua

**Run Lua function**

```text
Call one named Lua function on the SWGEmu server console and return the matching log lines.
The console line is `runLuaFunction <Module:function>:<arg>:<arg>...`. `name` must be `Module:function`.
Limits:
- arguments are strings; an argument containing ':' is rejected because the console uses ':' as the separator
- the command is one line; newlines are rejected
- waits up to 15 seconds, polling container logs every 500ms, and stops early when a line matches `runLuaFunction ... result=`, `Failed to runLuaFunction`, `Exception in runLuaFunction`, or `Usage: runLuaFunction`
- returns lines matching runLuaFunction, Lua, lua, ERROR, or error; if none match, returns every log line since the call; if nothing arrived, says so
- lines containing Failed to runLuaFunction, Exception in runLuaFunction, or ERROR mean the call failed
Does not install scripts, run SQL, save, back up, or start/stop/restart the server; those are separate tools.
Use when: To call one named Lua function that already exists on the server, such as the game-master module's spawn and sweep. For anything that needs your own code use eval.
Examples:
- "Clean up everything spawned for the pit event." → {"name":"GameMaster:sweep","args":["pit"]}
- "What has the game master spawned?" → {"name":"GameMaster:list"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `name` | string | yes | Module:function. No default module is configured, so the module is required. |
| `args` | array |  | String arguments, in order. None may contain ':'. Omit when the function takes none. |

## console

**Server console**

```text
Send one raw line to the SWGEmu server console and return every log line it printed within 5 seconds. Try command `help` for the list.
`command` is the line (it may contain spaces). Optional `args` are appended with spaces; an argument containing whitespace is rejected, because the console splits on spaces.
Limits: one line, newlines are rejected. `shutdown` is refused: stop the server with restart, which checks nobody is online and a backup is fresh. For Lua use lua.
Use when: For a server console command that is not Lua, such as `info`. For Lua use lua or eval; to stop the server use restart.
Examples:
- "What does the server say about itself?" → {"command":"info"}
- "Which console commands are there?" → {"command":"help"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `command` | string | yes | The console line, e.g. `info` or `lookupcrc 0x12345678`. |
| `args` | array |  | Optional words appended with spaces. None may contain whitespace. |

## logs

**Server log**

```text
Read-only. The game server's container log. Defaults: since 10m, last 200 lines. Returns "(nothing)" when no line matches.
Use when: To find out why something failed: a Lua error, a crash, a screenplay that did not load. Not for the result of your own eval (that comes back from eval).
Examples:
- "Any Lua errors in the last half hour?" → {"since":"30m","grep":"error|exception|failed"}
- "Show the last lines of the server log." → {"tail":50}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `since` | string |  | How far back: a duration (10m, 1h30m, 45s) or an ISO time. Default 10m. |
| `tail` | integer |  | Keep only the last N lines. Default 200. |
| `grep` | string |  | Case-insensitive regular expression; keep only matching lines. |

## script

**Agent Lua scripts**

```text
Manage your own Lua modules on the server (config agentScriptsDir).
- list: the .lua files installed on the server
- cat <name.lua>: print one installed file
- put <name.lua>: install scripts/<name.lua> from your workspace (always from there, so git and the server agree): pre-install check, then `luac5.3 -p` syntax check inside the server (a syntax error installs nothing), then regenerate init.lua and `reloadscreenplays`. No restart
- sync: make the server match scripts/: install every module, remove any not in scripts/, regenerate init.lua, reload. Use after a rebuild or a restore. A module the check or luac refuses is skipped and reported; the others install
Pre-install check: a call that destroys database rows (:destroyObjectFromDatabase, :destroyBuilding) is refused unless the script has the line `-- precu: allow-destructive`; the refusal lists each call with its line.
- rm <name.lua>: remove one from the server and reload. Also delete scripts/<name.lua>, or the next sync reinstalls it
Names: letters, digits, _ and -, ending .lua. init.lua is generated and cannot be put or removed.
Use when: To manage the agent's own Lua modules on the server: list them, read one, install or remove one. Not for a one-off change (eval) and not for the game's own scripts (override).
Examples:
- "Which agent scripts are installed?" → {"action":"list"}
- "Show the game-master module." → {"action":"cat","name":"GameMaster.lua"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `list` / `cat` / `put` / `sync` / `rm` | yes |  |
| `name` | string |  | <Name>.lua, for cat, put and rm. |

## sql

**SQL query**

```text
Run one SQL query against the MariaDB database swgemu (accounts, galaxy, characters) and return the table output. Runs inside the database container with its own root password; this service never sees it.
Read-only by default: one SELECT, SHOW, DESCRIBE, EXPLAIN or WITH statement. A write needs write=true and waits for a person on the Approvals page (say what it changes); a full backup is taken before it runs, and it is journalled. Account changes such as admin_level apply at next login.
Use when: For accounts and characters, which are in MariaDB. Most of the world (inventories, objects, buildings) is not in SQL: read that with eval mode=read. A write waits for a person on the Approvals page.
Examples:
- "Which characters exist?" → {"query":"select firstname, surname, account_id from characters order by firstname"}
- "Which tables does the database have?" → {"query":"show tables"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `query` | string | yes | One query. A trailing ';' is added if missing. |
| `write` | boolean |  | This query writes. Default false. |

## read

**Read a server file**

```text
Read-only. Read a whole file, with line numbers, or list a folder, from the game server: scripts/... (every Lua script: screenplays, mobiles, objects, loot, managers, custom_scripts, your own modules in custom_scripts/agent), doc/... (the Lua API reference: doc/lua-api/index.md, globals, classes), conf/... (config.lua and friends), docs/... (what this server adds: docs/README.md, docs/systems/*).
Files that hold secrets (config-local.lua, rest/, keys) are refused.
Returns up to 400 lines from from_line; read on with a larger from_line. Use find to locate, read to understand.
Use when: To read a file find pointed at: a screenplay, a template, a manager, a page of the Lua API reference.
Examples:
- "Open the Lua API index." → {"path":"doc/lua-api/index.md"}
- "Show the server's rates documentation." → {"path":"docs/systems/server-rates.md","from_line":1,"max_lines":120}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `path` | string | yes | e.g. scripts/screenplays/gcw/city_control_landing.lua, doc/lua-api/index.md, docs/systems/server-rates.md |
| `from_line` | integer |  | First line. Default 1. |
| `max_lines` | integer |  | Default 400. |

## eval

**Run Lua**

```text
Run a Lua snippet on the live server now and get its return values back as JSON (pointers come back as object descriptions), plus anything it print()s. No module, no reload, real types.
Runs in the GameMaster sandbox: spawn and item budgets, an instruction budget, checked object wrappers, no os, io or debug. Helpers inside the snippet: inspect(target, depth) — a character, NPC or item as a table (target: a pointer, an object id, or a player name); find(target) — a pointer; datatable(path, first, count) — a client datatable, e.g. datatables/skill/skills.iff; str('@skl_n:combat_marksman') — a client string.
Modes:
- read: any state-changing method or global is refused. Use it for every lookup.
- change (default): changes the world. `undo` is required: a snippet that reverses it (undo runs it). Journalled.
- dangerous / destructive: os and io, and database deletes. They wait for a person on the Approvals page; a full backup is taken first. Journalled.
Protected characters (none configured) can only be read unless allow_protected is set, and such a call waits for a person on the Approvals page.
Examples: `return inspect('Dele', 1)` (read); `local p = find('Dele'); CreatureObject(p):addCashCredits(1000, true); return 'ok'` with undo `CreatureObject(find('Dele')):subtractCashCredits(1000)` (change).
Use when: The main game-master tool on Core3: read or change the live game with a short Lua snippet. Read first (mode=read), then change with an undo. Find the API with find and read before writing it.
Examples:
- "What does Ann carry, and how much money?" → {"mode":"read","code":"return inspect(\"Ann\", 2)"}
- "Give Ann 5,000 credits." → {"mode":"change","code":"local c = CreatureObject(find(\"Ann\"))\nc:addCashCredits(5000, true)\nreturn c:getCashCredits()","undo":"CreatureObject(find(\"Ann\")):subtractCashCredits(5000)\nreturn \"taken back\""}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `code` | string | yes | Lua source. `return` the values you want back. |
| `mode` | `read` / `change` / `dangerous` / `destructive` |  | Default change. |
| `undo` | string |  | Lua that reverses this change. Required for mode=change. |
| `allow_protected` | boolean |  | Allow changes to protected characters (waits for a person). |
| `instruction_budget` | integer |  | Lua instructions before the snippet is stopped. Default 100000. |
| `spawn_budget` | integer |  | Raise the spawn budget for this snippet. |
| `item_budget` | integer |  | Raise the item budget for this snippet. |

## undo

**Undo a change**

```text
Run the undo snippet of the newest journalled eval change that has not been undone yet (or of the change with `id`), and journal it. Say what it reverses before you run it.
Use when: When asked to take back what you just did: runs the undo of the newest change, or of the change with that id.
Examples:
- "Undo that." → {}
- "Undo the credits from earlier." → {"id":"e42"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `id` | string |  | The eval id from the journal. Default: the newest change. |

## journal

**Change journal**

```text
Read-only. The newest entries of the game master's journal: every change, undo, override, SQL write and tell, with its code. Use it to answer 'what did you change?'.
Use when: To see what has been changed through this server, with ids, and whether each can be undone. Use it before undo with an id, and when reporting what you did.
Examples:
- "What have you changed today?" → {"limit":30}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `limit` | integer |  | Default 20. |

## override

**Lasting server overrides**

```text
Lasting changes to how the server plays, kept on your volume so they survive image rebuilds. They apply at the next restart (restart, with nobody online and a fresh backup).
- managers/<file>.lua: Lua globals of a manager config, loaded after the stock file and the server profile, e.g. managers/loot_manager.lua with `yellowChance = 1`. Wired managers: player_manager, loot_manager, resource_manager, mission/mission_manager, player_creation_manager, planet/planet_manager, jedi/frs_manager. Read the stock file first with read scripts/managers/<file>.
- config/config-gm.lua: Core3 config lines appended to config-local.lua at start, e.g. `Core3.Rates = Core3.Rates or {}` then `Core3.Rates.LootCredits = 20`. It must run on an empty Core3 table (create every table you index); it is tested before install. Keys: docs/systems/server-rates.md.
Actions: list, cat, put (content = the whole file), rm. put and rm wait for a person on the Approvals page under the default policy, and are journalled. For a change that applies now, use eval.
Use when: For a lasting rule change (loot, XP, resources, a manager setting): an override file the server loads at start. It waits for a person on the Approvals page and takes effect at the next restart. For a change to the live game now, use eval.
Examples:
- "Which rule overrides are in place?" → {"action":"list"}
- "Show the loot override." → {"action":"cat","path":"managers/loot_manager.lua"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `list` / `cat` / `put` / `rm` | yes |  |
| `path` | string |  | managers/<file>.lua or config/config-gm.lua |
| `content` | string |  | The whole file, for put. |

## tell

**Message a player**

```text
Send a player a message on your own initiative: a system message if they are online, mail if not. For greetings, announcing an event, or a follow-up. Journalled. Keep it short and in character; do not spam.
Use when: To say something to a character in game as the game master. In a turn that answers a player, your answer is sent to them as the reply: use this only to message someone else.
Examples:
- "Tell Ann the event starts in five minutes." → {"name":"Ann","text":"The event starts in five minutes at the Mos Eisley starport."}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `name` | string | yes | The character's first name. |
| `text` | string | yes | The message. |

## save

**World save**

```text
Console `save`: write the world to the object databases, and wait up to 120 s for the backup-finished line. Returns the last ObjectManager lines, or says no completion line arrived.
Use when: To write the world to disk now, before something risky or when the owner asks. backup saves by itself.
Examples:
- "Save the world now." → {}
```

No parameters.

## backup

**World backup**

```text
Back up the world: console `save` (waits for it), then tar the Berkeley DB object databases into <backupsDir>/<time>-<label>/world.tgz, then dump MariaDB swgemu into swgemu.sql in the same folder. Keeps the newest 10. Take one before anything destructive or wide, and before restart.
Works with the server running: the Berkeley DB region files (__db.*) are left out, and tar's 'file changed as we read it' (exit 1) is a warning as long as the archive reads back. The database dump is always taken. Each part is reported separately; a FAILED part makes the backup incomplete, and an incomplete backup does not prune older ones or satisfy restart.
Can take several minutes.
Use when: Before anything risky, before a restart, and when the owner asks for one. It can take several minutes and does not stop the server.
Examples:
- "Take a backup before the event." → {"label":"pre-event"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `label` | string |  | Short label for the folder name: letters, digits, _ and -, up to 40 (others are dropped). |

## restart

**Stop, start, restart**

```text
Stop, start, or restart the SWGEmu game server container. Stop is graceful: Docker sends the stop signal and allows 300 s before killing; the server image's stop handling is expected to save the world.
start and restart wait up to 10 minutes for the READY line.
Stopping or restarting a RUNNING server is refused unless nobody is online (config onlineFile) AND backup completed less than 15 minutes ago since this server started. Restarts kick everyone; run online first and say who is on.
start, and any action on a server that is not running, has no guard.
stop and restart wait for a person on the Approvals page.
Use when: Only when the owner asks, with nobody online and a fresh backup. It stops the whole galaxy; it is never the fix for one character.
Examples:
- "Restart the server now that everyone has logged off." → {"action":"restart"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `action` | `stop` / `start` / `restart` | yes |  |

## guide

**How-to guides**

```text
Read-only. Return a how-to guide for multi-step work on this server. The tools describe themselves; a guide covers what no single tool can: the order of work across tools, how the game's data is laid out, what to do when things go wrong.
Without `topic`: the list of guides. With `topic`: that guide in full.
Guides:
- companions: Use only on a SWGEmu server running the magaoidh-swg Core3 fork's companion system, when a player asks how companions work (calling, radial, voice orders, mounts, equipping, training) or you need to inspect a called companion. Does not apply to plain Core3.
- find-a-template: Use when you need the exact name of an object, item, weapon, armour, deed, creature or NPC template on a SWGEmu (Core3) server, or must check a name exists before giving, spawning or granting it. Searches the server's own scripts with find.
- game-master: Use for any game-master request on a SWGEmu (Core3) server with the magaoidh-swg fork - looking something up about a character, item, NPC or the rules, changing the live game (credits, skills, items, spawns, a quest state), a lasting rule change (loot, XP, resources, config), messaging a player, undoing what you did, or reacting to a server event (login, death, badge, help ticket, a dm turn). Covers read, eval and its modes, undo, journal, override and tell.
- gear-a-character: Use when asked to give a character items, weapons, armour or credits on a SWGEmu (Core3) server, or to issue gear with exact stats (damage, speed, resists, slicing). Covers giveItem into the inventory, the stat setters this fork's Core3 adds, equipping, and certification limits.
- grant-skills: Use when asked to grant, check or explain skill boxes for a character on a SWGEmu (Core3) Pre-CU server - box names, prerequisites, skill points, the Force-sensitive and Jedi trees - using Core3's awardSkill and hasSkill from your own Lua module.
- scripts-and-safety: Use before writing, installing or calling your own Lua on a SWGEmu (Core3) server, and before anything destructive, wide or that touches players - backups, restarts, and acting on characters. Covers script, lua, logs, sql, backup and restart.
- server-events: Use when asked to start one of the server's own world events on a SWGEmu (Core3) server - the GCW city landing (Darth Vader or Leia Organa lands at a city, walks through it and speaks to the crowd), or to say when the next one is due. Covers which cities, how to start one from the console, and what players see.
- spawn-an-encounter: Use when asked to run an encounter or event on a SWGEmu (Core3) server - spawn creatures, NPCs or objects, move them, make them patrol, attack or speak, run timed steps, then clean up. Uses the GameMaster module when the server has it, and plain Core3 spawnMobile otherwise.
- teleport-and-locations: Use when asked to move a character to a planet, city, starport, point of interest or building interior on a SWGEmu (Core3) server, or to find the coordinates of a place. Covers Core3's switchZone and teleport, the coordinate order, cells, and finding places in the planet scripts.
Use when: Before multi-step work you have not done in this conversation: gearing a character, granting skills, spawning an encounter, a server event. Call it with no topic to see what guides exist.
Examples:
- "What guides are there?" → {}
- "How do I act as game master here?" → {"topic":"game-master"}
```

| Parameter | Type | Required | |
|---|---|---|---|
| `topic` | `companions` / `find-a-template` / `game-master` / `gear-a-character` / `grant-skills` / `scripts-and-safety` / `server-events` / `spawn-an-encounter` / `teleport-and-locations` |  | The guide to read. Omit to list them. |
