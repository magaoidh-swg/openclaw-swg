# History

This folder is the only place the repository keeps its past. Everything outside it describes the
repository as it is now, and is rewritten when that changes.

| Document | What it records |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | What each release changed, and what running it against a live server found |
| [adr/0001-mcp-server-and-gm-bridge.md](adr/0001-mcp-server-and-gm-bridge.md) | The decision to serve the tools over MCP, with a thin game-master endpoint in the game and one driver per engine |
| [NGE-PLAN.md](NGE-PLAN.md) | The original plan for SWG Source support, written when the repository was a set of OpenClaw plugins |
| [upgrade-notes-swg-emu-precu.md](upgrade-notes-swg-emu-precu.md) | Version-to-version notes for the Pre-CU OpenClaw plugin |
| [scenarios/2026-12-17-development.md](scenarios/2026-12-17-development.md) | The scenarios' first run with a real model (Claude Haiku 5.5), while they were built: what passed and failed. Each release adds its own run here as `scenarios/v<version>.md` and `.json` ([docs/scenarios.md](../scenarios.md)) |
| [scenarios/2026-12-17-token-limit.md](scenarios/2026-12-17-token-limit.md) | The scenarios again (Claude Haiku 5.5) after a turn's token limit stopped counting what the model read from its cache (issue #140): eight passed, `gamemaster-level-90` among them, $0.0316 |
| [scenarios/2026-12-17-story-from-one-description.md](scenarios/2026-12-17-story-from-one-description.md) | The first whole story the Studio's story job wrote from one description (Claude Sonnet 5.5, against the made-up game, issue #112): what it saved and what it chose |
| [scenarios/v0.45.0.md](scenarios/v0.45.0.md) | The scenarios run for release 0.45.0 (Claude Haiku 5.5 at low effort for the turns and voices, Claude Sonnet 5.5 at low effort for the Studio's story job, against the made-up game, the code of the release before its version bump): ten passed, one failed (`voice-made-up-name`: "I haven't seen Teff", not the words "don't know" the check looks for; failed again on its one rerun, "I haven't seen any Teff", $0.0000), none broke; `author-level-90-story` $0.1034; $0.1303. The opt-in `--story` scenario passed, $0.0502 |
| [scenarios/v0.44.0.md](scenarios/v0.44.0.md) | The scenarios run for release 0.44.0 (Claude Haiku 5.5 at low effort for the turns and voices, Claude Sonnet 5.5 at low effort for the Studio's story job, against the made-up game, the code of the release before its version bump): ten passed, one failed and broke (`voice-made-up-name`: "I haven't seen any Teff", not the words "don't know" the check looks for; passed on its one rerun); every scenario reached a model, `author-level-90-story` now as the Studio's story job ($0.1003, its first measured cost); $0.1244 |
| [scenarios/v0.43.0.md](scenarios/v0.43.0.md) | The scenarios run for release 0.43.0 (Claude Haiku 5.5 at low effort, against the made-up game, the code of the release before its version bump): nine passed, two failed and broke (`staff-owner-credits-other`, `author-level-90-story`): the service refused their tells under a fresh store's Official ruleset and the Writer's leaving the game, so no model turn ran (issue #352); $0.0208 |
| [scenarios/v0.42.0.md](scenarios/v0.42.0.md) | The scenarios run for release 0.42.0 (Claude Haiku 5.5 at low effort, against the made-up game, the code of the release before its version bump): eight passed, none broke, $0.0274 |
| [scenarios/v0.41.0.md](scenarios/v0.41.0.md) | The scenarios run for release 0.41.0 (Claude Haiku 5.5 at low effort, against the made-up game, the code of the release before its version bump): eight passed, none broke, $0.0313 |
| [scenarios/v0.40.0.md](scenarios/v0.40.0.md) | The scenarios run for release 0.40.0 (Claude Haiku 5.5 at low effort, against the made-up game, the code of the release before its version bump): eight passed, none broke, $0.0311 |

A decision is changed by a new record in `adr/` that supersedes the old one, never by rewriting it.
