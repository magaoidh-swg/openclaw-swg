---
name: gm-workflow
description: How a change to swg-gamemaster goes from a GitHub issue to a merged, released, deployed and verified change - the issue, the branch, tests, checks, trying it for real, documents, the changelog's Unreleased heading, store migration numbers, what was learned, who releases, verifying on a test stack (the sha-* image before a release) and closing the issue only with that evidence plus the deployed server's smoke check. Use at the start of any task in this repository, before opening an issue or a pull request, and before closing an issue.
---

# gm-workflow

The full skill is [`.agents/skills/gm-workflow/SKILL.md`](../../../.agents/skills/gm-workflow/SKILL.md), shared by
every agent harness: some load `.agents/skills/`, Claude Code loads this folder. Read that file
now and follow it. This file only lets the skill be found; `tests/skills.test.ts` keeps its name
and description equal to the real one.
