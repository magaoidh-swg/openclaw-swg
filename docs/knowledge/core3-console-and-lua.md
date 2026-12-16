# The driver reaches Core3 through its console and Lua

**The fact.** On Core3 (SWGEmu Pre-CU) there is no bridge of verbs. The driver sends one console
line to the server process, and the console command `runLuaFunction` calls a Lua function there.
A snippet of Lua (`eval`) is handed over as a file: the driver writes `<evalDir>/<id>.lua` in the
server's container, calls `runLuaFunction DungeonMaster:eval:<args>`, and reads the result from
`<evalDir>/<id>.json`. `DungeonMaster` is a Lua module of the Core3 fork
(`MMOCoreORB/bin/scripts/custom_scripts/screenplays/dungeon_master/`); a stock Core3 does not have
it. The driver does not use Core3's REST API.

**How it was found.**

- `drivers/core3/gm.ts`: the comment at the top, `runLuaFunction DungeonMaster:eval:` (line 100),
  and the `.lua`/`.json` pair (lines 208-224) with its error "Is DungeonMaster:eval loaded?".
- `drivers/core3/server.ts`: `runLuaFunction ${target}` joined with `:` (line 528), and the log
  lines it waits for (`runLuaFunction .*result=`, `Failed to runLuaFunction`).
- `consoleCommand`, `evalDir` and the Lua checker are settings with no default
  ([mcp-server.md](../mcp-server.md)).
- Run against a live Core3 server: every tool's documented examples
  ([changelog](../history/CHANGELOG.md), server 0.6.0 to 0.6.2).

**What it means for us.**

- On Core3, Lua is the tool. There is one typed tool for each way in (`lua`, `eval`, `console`,
  `script`, `override`, `sql`), not one for each job, and the store holds only the activity log: no
  approvals page, no budgets, no canon. A risky call still takes `confirmed_by_owner`.
- A snippet is linted before it is sent (`drivers/core3/lint.ts`), against the fork's Lua API
  reference when the server has one. A C++ exception can escape `pcall` in Core3, so "wrap it in
  pcall" is not a guard.
- How Core3's Lua behaves (one Lua state for each thread, load order of `custom_scripts`, object
  ids in Lua, containers that are not loaded) is in the shared skill
  [`core3-lua`](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/core3/skills/core3-lua/SKILL.md)
  of magaoidh-swg/swg-server-skills.
  Read it before writing Lua for the driver's tests or examples.
- The systems the storytelling side builds on (Chronicles, collections, regional war scores) are
  not in Core3. A feature of the `swg-source` driver is not ported by adding a tool.
