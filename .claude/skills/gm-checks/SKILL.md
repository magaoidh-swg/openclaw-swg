---
name: gm-checks
description: How to run every check of swg-gamemaster and read its output - vitest, the type check, the Studio's ruff, ty and pytest, the web build, the generated files, what CI runs - and how the made-up game in the tests works and is extended. Use before asking for a merge, when a check fails, and when a test needs the game to answer something new.
---

# gm-checks

The full skill is [`.agents/skills/gm-checks/SKILL.md`](../../../.agents/skills/gm-checks/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
