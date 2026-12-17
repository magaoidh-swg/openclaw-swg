---
name: gm-in-game-test
description: How a change to swg-gamemaster is tried in the real game on a test stack - the cheapest proof first (server-side, then a client that only stands there, never a play-through), test characters placed server-side and never steered, what must be true before, what to watch, how to leave the game as it was, how to report it, and what has gone wrong in earlier tests. Use when a change touches the game, a bridge verb or a story's play, before claiming it works, and when taking pictures for the site.
---

# gm-in-game-test

The full skill is [`.agents/skills/gm-in-game-test/SKILL.md`](../../../.agents/skills/gm-in-game-test/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
