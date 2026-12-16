---
name: swg-source-engine
description: The SWG Source (NGE) game server as swg-gamemaster uses it - our forks of the engine's sources, which zones are up, what the bridge places and loses, how the GM bridge's verbs are written and answered, compiling a bridge script, and where an engine fact is looked up and written down - with the shared skill swg-source-server for how the engine itself works. Use when planning or refining an issue that touches the game, before reading or writing a bridge script, and when a claim about the game needs a file and line.
---

# swg-source-engine

The full skill is [`.agents/skills/swg-source-engine/SKILL.md`](../../../.agents/skills/swg-source-engine/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
