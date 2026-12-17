# The driver reaches Core3 through its console and Lua

**The fact.** On Core3 (SWGEmu Pre-CU) there is no bridge of verbs. The driver sends one console
line to the server process, and the console command `runLuaFunction` calls a Lua function there.
A snippet of Lua (`eval`) is handed over as a file: the driver writes `<evalDir>/<id>.lua` in the
server's container, calls `runLuaFunction GameMaster:eval:<args>`, and reads the result from
`<evalDir>/<id>.json`. `GameMaster` is a Lua module of the Core3 fork
(`MMOCoreORB/bin/scripts/custom_scripts/screenplays/game_master/`); a stock Core3 does not have
it. A fork built before the module took that name has it as the global `DungeonMaster` (the
present fork keeps that name as an alias of the same table): the console answers
`Failed to runLuaFunction GameMaster:eval: not defined`, and the driver then calls the older
name and keeps it for the rest of the process. The console is the driver's only path for Lua: the
REST server is used for the agent chat alone, its inbox and its reply endpoint (`drivers/core3/chat.ts`).

**How it was found.**

- `drivers/core3/gm.ts`: the comment at the top, `evalConsoleLine` (`runLuaFunction
  GameMaster:eval:`), and `runEval`: the `.lua`/`.json` pair, the fallback to the older name
  (`moduleUndefined`), and the error "Is GameMaster:eval loaded?".
- Core3's `ServerCore.cpp`, command `runLuaFunction`: a module that is not a table, or a function
  it does not have, prints `Failed to runLuaFunction <module>:<function>: not defined` and runs
  nothing.
- `drivers/core3/server.ts`: `runLuaFunction ${target}` joined with `:` (line 528), and the log
  lines it waits for (`runLuaFunction .*result=`, `Failed to runLuaFunction`).
- `consoleCommand`, `evalDir` and the Lua checker are settings with no default
  ([mcp-server.md](../mcp-server.md)).
- Run against a live Core3 server: every tool's documented examples
  ([changelog](../history/CHANGELOG.md), server 0.6.0 to 0.6.2).

**What it means for us.**

- On Core3, Lua is the developer's tool: one tool for each way in (`lua`, `eval`, `console`,
  `script`, `override`, `sql`), not one for each job. A risky call waits for a person on the
  Approvals page. The staff mode, the one a turn of the runner may hold, has typed tools instead
  (`inspect`, `player`, `grant`, `spawn`), whose Lua the service writes over the fork's game
  master module (`drivers/core3/staff.ts`). The store holds the activity log, the approvals, the
  modes' settings, the agents and the gifts; there is no canon.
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
