---
name: swg-source-explore
description: Where things live in a SWG Source (NGE) server's files and how to look them up safely with nge_find, nge_read, nge_catalog and nge_sql - items, creatures, skills, buffs, quests, script functions, configs, stored character data. Use whenever you need a name, an id, a table or a function, and before considering nge_eval.
---

# Looking things up

Explore from the files and the database. Never run code in the game to find something out: the
script engine sits inside the game server, and a bad call stops the planet.

## The four read tools

| Need | Tool |
|---|---|
| A grantable or spawnable name | `nge_catalog query=<words> [kind=item/creature/skill/buff]` |
| Anything in the scripts and data tables | `nge_find pattern=<text> [path=<folder>]`, then `nge_read` |
| What is stored about accounts, characters, objects | `nge_sql` (read-only, Oracle) |
| What is happening now | `nge_status`, `nge_online`, `nge_inspect`, `nge_quest` |

The server checks every name you give a tool against these same tables before it sends anything:
a creature, an item, a buff, a skill, an xp type, a relic, a quest, a badge, a collection, an
object template. A name the game does not have comes back as
`the game has no creature named "crime_lord". Names with "crime": criminal, crimelord_guard.`
and nothing was done: pick one of the names it offers, or look with the tool it names, and call
again. Do not try spellings until one passes. When a result ends with `name not checked`, the
tables could not be read and the name went to the game as you gave it: look at what the game
answered.

## Map of the sources

All under the server's checkout; `dsrc/sku.0/` holds scripts and data.

| Path under `dsrc/sku.0/` | What |
|---|---|
| `sys.server/compiled/game/script/` | Java game scripts. `base_class.java` is the script API; `library/*.java` the helpers (`utils`, `skill`, `buff`, `money`, `static_item`, `groundquests`, `factions`) |
| `sys.server/compiled/game/script/gm/cmd.java` | The game's own game-master commands: the best place to see how the game does an admin job |
| `sys.server/compiled/game/datatables/item/master_item/master_item.tab` | Every static item (`nge_catalog kind=item`) |
| `sys.server/compiled/game/datatables/mob/creatures.tab` | Every creature and NPC (`kind=creature`) |
| `sys.shared/compiled/game/datatables/skill/skills.tab` | Skills (`kind=skill`) |
| `sys.shared/compiled/game/datatables/buff/buff.tab` | Buffs (`kind=buff`) |
| `sys.shared/compiled/game/datatables/questlist/quest/` and `questtask/quest/` | Ground quests (skill `swg-source-quests`) |
| `sys.server/compiled/game/datatables/admin/` | Admin accounts and command permissions |

`exe/linux/localOptions.cfg` is the server's live configuration. `.tab` files are tab-separated:
line 1 column names, line 2 column types, data from line 3.

## Searching well

- Search a folder, not the whole tree: pass `path`.
- A fixed string is the default; set `regex=true` for patterns.
- `nge_find` skips compiled `.class` and binary `.iff` files. The `.tab` is the readable source
  of an `.iff` datatable.
- For "how does the game do X", search `gm/cmd.java` and `library/` for the verb.

## The database

Oracle; table and column names are upper case in the dictionary. Start with
`select table_name from user_tables` and
`select column_name from user_tab_columns where table_name = '<TABLE>'`. One `SELECT` or `WITH`
per call. It shows what was saved, which lags the live game by up to the save interval.
