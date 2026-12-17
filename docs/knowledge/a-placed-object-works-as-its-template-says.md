# A placed object works as its template says

**The fact.** `createObject(template, location)` gives the new object every script its template
lists, and the bridge's `world` and `prop` verbs keep them. A placed bank, bazaar, mission or
character-builder terminal is a working terminal for anyone who reaches it, until it is removed. The
character builder hands out items, skills, credits, resources and ships to whoever uses it when the
game's configuration has `[CharacterBuilder] builderEnabled` on, and to a god-mode player always;
the upstream configuration switches it and every part of it on. The blue frog of `grant kind=frog`
is the same terminal, in an inventory.

**How it was found.** Read, not tried: a working terminal is never placed to see it work.

- A template's scripts: the `scripts` line of its `.tpf` and of each `@base` above it, where
  `scripts = +[…]` keeps the base's and `scripts = […]` replaces them.
  `object/tangible/terminal/terminal_bank.tpf:24` (`terminal.bank`), `terminal_bazaar.tpf:24`,
  `terminal_mission.tpf:24` (`systems.missions.base.mission_terminal`),
  `terminal_character_builder.tpf:10` (`terminal.terminal_character_builder`). The type is
  `gameObjectType` of its shared template (`sys.shared/…/object/tangible/terminal/shared_terminal_bank.tpf:31`,
  `GOT_terminal_bank`).
- `script/gm/gm_prop.java:49-55`: `OnObjectMenuSelect` returns `SCRIPT_CONTINUE`, so the template's
  own menu runs after the prop's.
- `script/gm/gm_bridge.java` (`world`, kind object) and `gm_bridge_player.java` (`doProp`, and grant
  `frog`): `createObject`, and nothing detaches what the template attached.
- `script/terminal/terminal_character_builder.java:2059-2083` (`checkConfigSetting`,
  `OnObjectMenuSelect`: `isGod(player) || checkConfigSetting("builderEnabled")`), and the upstream
  `configs` repository, `linux/localOptions.cfg:341-356`.
- The default prop, `object/tangible/container/loot/loot_crate.tpf`, lists
  `item.container.loot_crate_opened`, whose only handler is an empty `OnAttach`; its `cash_min` and
  loot objvars are read by `item.container.loot_crate`, a script it does not list.
- `detachAllScripts` is a real native (`src:…/serverScript/src/shared/ScriptMethodsScript.cpp:188-211`):
  the bridge could take a template's scripts off what it creates.

**What it means for us.**

- The service reads a template's files before it places one, and every mode but the developer's
  places only scenery, a container or a sign (`drivers/swg-source/templates.ts`, the rules in
  `packages/core/world.ts`). A script nobody here has read counts as working. When the files cannot
  be read, nothing is placed. A terminal is not given either, nor the blue frog.
- The path alone says nothing: a bank terminal is under `object/tangible/` like a crate.
- Until the bridge detaches a template's scripts from what it creates (issue #267, the second lock),
  the service's check is the only lock.
