---
name: core3-engine
description: How Core3 (SWGEmu Pre-CU) works as far as the core3 driver of swg-gamemaster needs - Lua as the tool, the console and runLuaFunction, the eval file hand-over, linting, overrides, what the driver has no store for - with pointers to the Core3 fork's own skills for depth. Use for any change under drivers/core3 or plugins/swg-emu-precu, and when asked whether a swg-source feature can exist on Core3.
---

# core3-engine

The full skill is [`.agents/skills/core3-engine/SKILL.md`](../../../.agents/skills/core3-engine/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
