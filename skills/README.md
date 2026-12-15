# Skills

How-to guides for agents using this MCP server, one folder per driver. Each is a standard agent
skill (`SKILL.md` with `name` and `description` front matter), so a host that supports skills can
install the folder as it is.

They are also **built into the server**: the `nge_guide` tool lists and returns them, and they are
MCP resources (`swg://skills/<name>`). An agent on a client with no skill support still reaches
them, and the server's instructions name them.

The tools describe themselves (use case, parameters, examples), so a skill never repeats a tool's
reference. A skill covers what no single tool can say: the order of work across tools, how the
game's data is laid out, and what to do when things go wrong.

| Driver | Skill | Covers |
|---|---|---|
| swg-source | `swg-source-game-master` | The working loop for helping a player, guards, undo |
| swg-source | `swg-source-quests` | Ground quests: reading a chain from the tables, moving a character along it, branches |
| swg-source | `swg-source-explore` | Where items, creatures, skills, scripts and configs live on disk |
| swg-source | `swg-source-incident` | A stopped game server, a silent bridge, a stuck character |
| swg-source | `swg-source-operations` | Status, backups, the restart rules |

After editing a skill run `npm run gen` (it rebuilds `drivers/<driver>/guides.generated.ts`; a test
fails when they differ).
