# Skills

How-to guides for agents using this MCP server. Each is a standard agent skill (`SKILL.md` with
`name` and `description` front matter), so a host that supports skills can install the folder as it
is.

They are also **built into the server**: each driver's guide tool (`nge_guide`, `precu_guide`)
lists and returns them, and they are MCP resources (`swg://skills/<name>`). An agent on a client
with no skill support still reaches them, and the server's instructions name them.

The tools describe themselves (use case, parameters, examples), so a skill never repeats a tool's
reference. A skill covers what no single tool can say: the order of work across tools, how the
game's data is laid out, and what to do when things go wrong.

## SWG Source (`skills/swg-source/`)

| Skill | Covers |
|---|---|
| `swg-source-game-master` | The working loop for helping a player, which tool for which job, guards, undo |
| `swg-source-quests` | Ground quests: how a chain is stored, how the next quest starts, moving a character along it, branches |
| `swg-source-explore` | Where items, creatures, skills, scripts and configs live on disk |
| `swg-source-incident` | A stopped game server, a silent bridge, a stuck character |
| `swg-source-operations` | Status, backups, the restart rules |
| `swg-source-support` | A player's problem as a ticket: open, verify by reading, the fix as a plan, wait for a person, act, ask the player, close with a summary |
| `swg-source-storytelling` | Planning a story that fits: reading the situation, the brief, build-up and journey, who else is there, tone |
| `swg-source-chronicles` | Writing a quest into the journal: relics, waypoints on every step, pairing tasks with scenes |
| `swg-source-scenes` | Directing a role-play scene: casting actors, instant reactions, following events, speaking for NPCs, narration, cleanup |

## Core3 (`plugins/swg-emu-precu/skills/`)

Core3's skills live with its OpenClaw plugin, which ships them as native skills; the Core3 driver
serves the same files.

| Skill | Covers |
|---|---|
| `game-master` | Reading and changing the live game with Lua, modes, undo, lasting rule changes |
| `find-a-template` | Finding the template name of an item, creature or object |
| `gear-a-character` | Items, credits and equipment |
| `grant-skills` | Skill boxes and professions |
| `spawn-an-encounter` | Creatures and NPCs for an event, and cleaning up |
| `teleport-and-locations` | Moving characters, coordinates and cells |
| `server-events` | Reacting to logins, deaths, badges and other server events |
| `companions` | The server-driven companions |
| `scripts-and-safety` | The agent's own Lua modules and what can stop the server |

After editing a skill run `npm run gen` (it rebuilds `drivers/<driver>/guides.generated.ts`; a test
fails when they differ).
