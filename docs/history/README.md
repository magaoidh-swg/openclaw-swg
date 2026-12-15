# History

This folder is the only place the repository keeps its past. Everything outside it describes the
repository as it is now, and is rewritten when that changes.

| Document | What it records |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | What each release changed, and what running it against a live server found |
| [adr/0001-mcp-server-and-gm-bridge.md](adr/0001-mcp-server-and-gm-bridge.md) | The decision to serve the tools over MCP, with a thin game-master endpoint in the game and one driver per engine |
| [NGE-PLAN.md](NGE-PLAN.md) | The original plan for SWG Source support, written when the repository was a set of OpenClaw plugins |
| [upgrade-notes-swg-emu-precu.md](upgrade-notes-swg-emu-precu.md) | Version-to-version notes for the Pre-CU OpenClaw plugin |

A decision is changed by a new record in `adr/` that supersedes the old one, never by rewriting it.
