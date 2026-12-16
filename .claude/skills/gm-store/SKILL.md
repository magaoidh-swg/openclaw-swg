---
name: gm-store
description: The game master's own store - migrations by number in packages/core/store.ts, the two backends (PostgreSQL and SQLite), the Studio's separate schema, and how to test a schema change on both. Use when a change adds or alters a table or a column, or reads or writes the store in a new way.
---

# gm-store

The full skill is [`.agents/skills/gm-store/SKILL.md`](../../../.agents/skills/gm-store/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
