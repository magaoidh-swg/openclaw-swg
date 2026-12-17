# A placed object works as its template says

**The fact.** `createObject(template, location)` gives the new object every script its template
lists. A placed bank, bazaar, mission or character-builder terminal is a working terminal for anyone
who reaches it, until it is removed. The character builder hands out items, skills, credits,
resources and ships to whoever uses it when the game's configuration has `[CharacterBuilder]
builderEnabled` on, and to a god-mode player always; the upstream configuration switches it and every
part of it on. The blue frog of `grant kind=frog` is the same terminal, in an inventory.

Bridges up to 6 keep those scripts on what `world` and `prop` create. Bridge 7 detaches them
(`detachAllScripts`) right after `createObject`, unless the call says `scripts=keep`; characters,
lairs and gifts keep theirs. The detach cannot undo everything: the scripts' `OnAttach` and
`OnInitialize` have already run inside `createObject`, and the detach runs their `OnDetach`.

**How it was found.** Read, not tried: a working terminal is never placed to see it work.

- A template's scripts: the `scripts` line of its `.tpf` and of each `@base` above it, where
  `scripts = +[…]` keeps the base's and `scripts = […]` replaces them.
  `object/tangible/terminal/terminal_bank.tpf:24` (`terminal.bank`), `terminal_bazaar.tpf:24`,
  `terminal_mission.tpf:24` (`systems.missions.base.mission_terminal`),
  `terminal_character_builder.tpf:10` (`terminal.terminal_character_builder`). The type is
  `gameObjectType` of its shared template (`sys.shared/…/object/tangible/terminal/shared_terminal_bank.tpf:31`,
  `GOT_terminal_bank`).
- `script/gm/gm_prop.java:49-55`: `OnObjectMenuSelect` returns `SCRIPT_CONTINUE`, so on a bridge
  that keeps the template's scripts its own menu runs after the prop's.
- `script/gm/gm_bridge.java` (`world`, kind object) and `gm_bridge_player.java` (`doProp`, and grant
  `frog`): `createObject`; from bridge 7 (swgsource-dsrc pull request 25) `detachAllScripts` follows
  it in `world` and `prop` unless `scripts=keep`.
- `detachAllScripts` is a real native (`src:…/serverScript/src/shared/ScriptMethodsScript.cpp:188-211`).
- What runs before the detach: `ServerObject::serverObjectInitializeFirstTimeObject`
  (`src:engine/server/library/serverGame/src/shared/object/ServerObject.cpp:2599-2603`) attaches
  each script with its trigger, so `OnAttach` runs (`GameScriptObject.cpp:298-310`), and
  `setOwnerIsInitialized` (`ServerObject.cpp:2621`, `GameScriptObject.cpp:191-201`) runs
  `OnInitialize`, both before `createObject` returns. `GameScriptObject::detachScript`
  (`GameScriptObject.cpp:337-413`) runs `OnDetach`, and keeps a script whose `OnDetach` answers
  `SCRIPT_OVERRIDE`. `planet_map.map_loc` (on the bank and mission terminals) adds the object to the
  planetary map in `OnInitialize`. *Read, not yet seen in a game.*
- `script/terminal/terminal_character_builder.java:2059-2083` (`checkConfigSetting`,
  `OnObjectMenuSelect`: `isGod(player) || checkConfigSetting("builderEnabled")`), and the upstream
  `configs` repository, `linux/localOptions.cfg:341-356`.
- The default prop, `object/tangible/container/loot/loot_crate.tpf`, lists
  `item.container.loot_crate_opened`, whose only handler is an empty `OnAttach`; its `cash_min` and
  loot objvars are read by `item.container.loot_crate`, a script it does not list.

**What it means for us.**

- The service reads a template's files before it places one, and every mode but the developer's
  places only scenery, a container or a sign (`drivers/swg-source/templates.ts`, the rules in
  `packages/core/world.ts`). A script nobody here has read counts as working. When the files cannot
  be read, nothing is placed. A terminal is not given either, nor the blue frog. This is the first
  lock, on every bridge.
- The path alone says nothing: a bank terminal is under `object/tangible/` like a crate.
- On bridge 7 the detach is the second lock. The service sends `scripts=keep` only for the
  developer's mode and only for a template it read to do something (`keepsScripts` in
  `packages/core/world.ts`), and keeps that choice with the world change. The Now page says which
  lock the game has (`detached=` of `hello`).
- What `OnInitialize` did stays: a `prop` of a template with `planet_map.map_loc` that `gm_prop`
  destroys could leave its entry on the map until the game restarts. Such templates are working and
  refused outside the developer's mode, so this is a gap only behind the first lock.
- Whether a container's "Open" still works without `item.container.base.base_container` is
  *unverified*: the test is the default crate as a prop for a test character on a bridge 7 game.
