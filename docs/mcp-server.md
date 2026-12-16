# Running the MCP server

One instance serves one game server. The image holds both drivers; `SWG_MCP_DRIVER` picks one.

| Driver | For | Tool reference |
|---|---|---|
| `swg-source` | SWG Source servers (NGE, and a CU hybrid on the same engine) | [tools/swg-source.md](tools/swg-source.md) |
| `core3` | Core3 servers (SWGEmu, Pre-CU) | [tools/core3.md](tools/core3.md) |

## What it needs

- **The Docker socket** of the host that runs the game server's containers. The driver runs the
  server console, the script compiler and the database client inside them. That is host-level
  access: give the token only to agents you would give a shell on that host.
- **SWG Source only:** the GM bridge scripts on the game server
  ([protocol](design/gm-bridge-protocol.md)). Without them the read-only tools work and the
  game-master tools answer that the bridge is not deployed.
- **Core3 only:** the game-master Lua modules installed on the server (`precu_script` installs them),
  and a console command the server image provides.

## Run: SWG Source

```bash
docker run -d --name swg-gamemaster \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v swg-gamemaster-state:/state \
  -e SWG_MCP_DRIVER=swg-source \
  -e SWG_MCP_TOKEN_FILE=/run/secrets/token -v /path/to/token:/run/secrets/token:ro \
  -e SWG_MCP_SERVER_CONTAINER=<cluster container> \
  -e SWG_MCP_DATABASE_CONTAINER=<oracle container> \
  -e SWG_MCP_DB_CONNECT='<user>/<password>@localhost/FREEPDB1' \
  -p 8080:8080 ghcr.io/magaoidh-swg/swg-gamemaster:latest
```

## Run: Core3

```bash
docker run -d --name swg-gamemaster \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /path/to/mcp.json:/config/mcp.json:ro \
  -v /path/to/agent-lua:/scripts \
  -e SWG_MCP_DRIVER=core3 \
  -e SWG_MCP_TOKEN_FILE=/run/secrets/token -v /path/to/token:/run/secrets/token:ro \
  -e SWG_MCP_SERVER_CONTAINER=<core3 container> \
  -e SWG_MCP_DATABASE_CONTAINER=<mariadb container> \
  -e SWG_MCP_CONFIG=/config/mcp.json \
  -p 8080:8080 ghcr.io/magaoidh-swg/swg-gamemaster:latest
```

Core3 has no defaults for the values that name a deployment; a tool that needs one refuses until
it is set. `mcp.json`:

```json
{
  "scriptsDir": "/scripts",
  "consoleCommand": ["core3-console"],
  "onlineFile": "log/who.json",
  "agentScriptsDir": "/core3/bin/scripts/custom_scripts/dm",
  "backupsDir": "/backups",
  "defaultLuaModule": "SwgAgent",
  "protectedCharacters": []
}
```

Use the paths and the console command of your own server image.

## Without a container

`npm ci && npm run build`, then `node dist/<driver>-mcp.mjs` (HTTP) or
`node dist/<driver>-mcp.mjs --stdio`.

## Settings

| Variable | Default | |
|---|---|---|
| `SWG_MCP_DRIVER` | `swg-source` | `swg-source` or `core3` |
| `SWG_MCP_PORT`, `SWG_MCP_HOST` | `8080`, `0.0.0.0` | Where HTTP listens |
| `SWG_MCP_TOKEN` or `SWG_MCP_TOKEN_FILE` | none, required for HTTP | Bearer token, at least 24 characters |
| `SWG_MCP_SERVER_CONTAINER`, `SWG_MCP_DATABASE_CONTAINER` | none | The game server and database containers |
| `SWG_MCP_DB_CONNECT` | none | `swg-source`: the sqlplus connect string inside the database container |
| `SWG_MCP_STATE_DIR` | `/state` in the image | `swg-source`: where the journal is kept, so undo survives a restart. Mount a volume there |
| `SWG_MCP_CONFIG` | none | A JSON file with every other setting |

Settings in the JSON file:

| Driver | Keys |
|---|---|
| `swg-source` | `protectedCharacters`, `staffCharacters`, `agentChatName`, `setting` (what is particular about this server's world, shown with every situation report), `storyFile` (the store as a SQLite file; `SWG_MCP_STATE_DIR` sets it to `stories.db` in that folder), `databaseUrl` (the store on PostgreSQL instead; `SWG_MCP_DATABASE_URL` sets it), `newsNames` (false: the news describes characters instead of naming them, until the News page's switch is used; default true), `creditsCap`, `bulkCount`, `budgetCharacterDay`, `budgetAgentDay`, `budgetArc` (see Budgets below), `resultWaitMs`, `readRoots`, `evalKeep`, `approvalPolicy`, `approvalHours` (see Approvals below), `swgMainDir`, `eventsFile`, `inboxFile` (all of `resolveSettings` in `drivers/swg-source/tools.ts`) |
| `core3` | `scriptsDir`, `consoleCommand`, `onlineFile`, `agentScriptsDir`, `backupsDir`, `defaultLuaModule`, `protectedCharacters`, `coreDir`, `databaseName`, `luaApiDir`, `docsDir` (all of `resolveSettings` in `drivers/core3/tools.ts`) |

### Approvals

On `swg-source` a risky action waits for a person ([how it works](design/game-master.md#an-approval)).
Two settings in the JSON file say what waits and for how long. Each is one value for every role,
or an object with a value per role and `default` for the rest. The roles are `gm` (the main
token), `director`, `author`, `stage`, `storyteller` and `companion`.

| Key | Default | |
|---|---|---|
| `approvalPolicy` | `"risky"` | `"risky"`: large and bulk grants, changes to protected characters, wide broadcasts, starting or cancelling an arc, world changes, the stop switch, dangerous evals, stopping the server. `"all"`: every call that changes something in the game or reaches a player. `"none"`: nothing waits; for a developer alone on their own server |
| `approvalHours` | `24` | How long a waiting approval can still be approved, in hours (0.1 to 744). After that it is expired and does not run |

```json
{
  "approvalPolicy": { "default": "risky", "director": "all" },
  "approvalHours": { "default": 24, "gm": 4 },
  "protectedCharacters": ["<a character's first name>"]
}
```

### Budgets

On `swg-source` everything the game master gives is recorded and counted
([how it works](design/game-master.md#budgets)). An agent's gift that is over one of these waits
for a person, with the numbers as the reason; a person's own action runs and is counted. Each is
a number above 0 in the JSON file.

| Key | Default | | Why this default |
|---|---|---|---|
| `creditsCap` | `10000` | The most credits one call gives (a grant, or one reward of a quest) before a person is asked | One destroy mission from a terminal pays a level 90 character 10,193. The default was one million: about a hundred of those, and six times the best-paid quest the game ships (169,946) |
| `bulkCount` | `5` | The most objects one call gives before a person is asked | A quest table of the game holds up to three reward items. It was 10 |
| `budgetCharacterDay` | `100000` | The most one character is given in a day (UTC), in credits' worth | Twice what the reward table allows one quest at level 90 (30,579 credits and 142,005 experience, together worth about 45,000) |
| `budgetAgentDay` | `300000` | The most one agent (a role and a client name) gives in a day | Three characters' full days |
| `budgetArc` | `500000` | The most one arc gives from start to end: its phases' payouts and the rewards of quests written for it | Five characters' full days. An arc whose phases pay one character more than this cannot be approved or started |

**Credits' worth** is what the budgets count: credits as they are, 10 experience as 1, an object
as 1,000, a skill as 5,000, a buff as 100. The service cannot see what an item sells for, so every
object counts the same.

**The reward table** is not a setting. It is the game's own data, in `packages/core/budget.ts`:

| Level | Most credits for one quest | Most experience for one quest |
|---|---|---|
| 1 | 960 | 127 |
| 10 | 2,130 | 2,684 |
| 30 | 8,427 | 11,842 |
| 50 | 17,607 | 32,137 |
| 70 | 26,094 | 71,517 |
| 90 | 30,579 | 142,005 |

Credits: three times `intMaxReward` of the level in
`sys.server/…/datatables/missions/destroy/destroy_rewards.tab` ("a quest pays what up to three
missions of the character's level pay"). The game's quests themselves follow no rule: each names
its own amount, about one in three pays credits at all, and what they pay goes up and down with
level, so the mission table is the steadier base. Experience: the column `TIER_3_EXPERIENCE` of
`sys.shared/…/datatables/quest/quest_experience.tab`, the tier most of the game's quests use. A
character whose level cannot be read (offline) is held to the table for level 1.

```json
{
  "creditsCap": 10000,
  "bulkCount": 5,
  "budgetCharacterDay": 100000,
  "budgetAgentDay": 300000,
  "budgetArc": 500000
}
```

These are in the server's file until the Settings page holds them (issue #135).

A value that is not valid is left out and the default applies. The operator in the web
application is a person and is never parked. The settings are read at start; a page for them
comes with modes (issue #135). Core3 has no store and no approvals: its tools still take
`confirmed_by_owner`.

Endpoints: `POST /mcp` (Streamable HTTP, stateless, `Authorization: Bearer <token>`) and
`GET /healthz` (no token; says only that the process is up).

## The store

Stories (`nge_story`) and the activity log (`nge_activity`: every tool call, with its arguments and
result) are kept in the server's store.

| Configuration | Store |
|---|---|
| `SWG_MCP_DATABASE_URL=postgres://user:password@host:5432/database` | PostgreSQL. The server creates and updates its own tables at start |
| `SWG_MCP_STATE_DIR=/state` (the image's default) | One SQLite file, `/state/stories.db` |
| Neither | Memory: lost when the server stops |

The server also reads the game's event file into the store every few seconds, with its place in
the file saved, so a restart of the server loses no event.

The store holds nothing of the game's and the game's database is never used for it. To move from
the file to PostgreSQL, start once with `--import-store /state/stories.db` and the database URL
set: it copies stories, notes and calls and exits.

## The data API and the web application

The web application ([apps/web](../apps/web)) is a separate image; it reads this server through a
data API under `/api` on the same port as `/mcp`. `swg-source` driver only.

| Setting | |
|---|---|
| `SWG_MCP_WEB=open` | The data API is on with no sign-in. For a server reachable only on a trusted network |
| `SWG_MCP_WEB_PASSWORD` (or `_FILE`), at least 12 characters | The data API is on behind one operator password; the session is a cookie that lasts twelve hours |
| Neither | The data API is off |
| `SWG_MCP_VOICE_URL=http://studio:8090/studio/voice` | Where a character that answers by itself gets its line (the Studio service). Unset: no character can answer by itself. The token sent is the author role's, or `SWG_MCP_VOICE_TOKEN` |
| `SWG_MCP_WEB_ACTIONS=on` or `off` | Whether the web application may run tools as the operator. Default: on behind a password, off when open |

It answers what the store holds: an overview, stories, tool calls, events, characters, the canon,
the tools, and the change journal. It writes the canon: a draft, an edit, a change of state.

With actions on, `POST /api/tools/<name>` runs a tool for a person in the web application. It is
the same call an agent makes: the tool's guards apply, and the activity log records it under the
role `operator`. `nge_eval`, `nge_qatool` and `nge_restart` are refused
there. `/mcp` keeps its bearer tokens whatever these are set to.

Running the web application, the studio and their database with this server:
[stack.md](stack.md).

## Roles

The main token opens the whole server. On the `swg-source` driver, further tokens each open a
narrower view, for an agent that should not hold a game master's tools. A role sees only its tools;
any other tool does not exist for it, whatever its prompt is talked into.

| Role | Token variable | Its tools | For |
|---|---|---|---|
| `author` | `SWG_MCP_TOKEN_AUTHOR` | canon, draft, story, situation, inspect, online, catalog, find, read, guide | The authoring agent of the studio: reads the game and the canon, writes drafts. Cannot change the game or approve |
| `director` | `SWG_MCP_TOKEN_DIRECTOR` | canon, arc, world, history, story, situation, inspect, online, chronicle, prop, narrate, catalog, find, read, events, journal, guide | Planning stories and writing quests. Cannot grant, change characters or direct NPCs |
| `stage` | `SWG_MCP_TOKEN_STAGE` | story, situation, scene, actor, scene_events, narrate, guide | Playing the NPCs of a scene from a director's plan. A small, fast model fits |
| `storyteller` | `SWG_MCP_TOKEN_STORYTELLER` | canon, history, story, situation, inspect, online, narrate, events, guide | Recaps and narration. Can message a player, nothing more |
| `companion` | `SWG_MCP_TOKEN_COMPANION` | canon, history, story, situation, inspect, online, narrate, catalog, guide | Answering a player's questions about their own character and stories |

A role is on when its variable (or `<variable>_FILE`) is set; each token must be its own, at least
24 characters. A role's agent receives instructions that begin with what the role is and which
tools it has, and the MCP prompt `system_prompt` is a starting prompt written for that role
(`drivers/swg-source/roles.ts`). The roles share the story store, which is how a director's plan
reaches the stage manager who plays it.

A role limits tools, and for the most part not what a tool may do: `nge_narrate` in any role can
message any online player, and `nge_story` in any role can add a note to any story. The one
exception is reading: a role's `nge_read` and `nge_find` reach the game's data (`dsrc/`,
`serverdata/`) and not the server's runtime folder with its configuration, which stays with the
main token.

## Connect a client

Any MCP client that speaks Streamable HTTP with a header:

```json
{ "url": "http://<host>:8080/mcp", "headers": { "Authorization": "Bearer <token>" } }
```

- **OpenClaw**: an entry under `mcp.servers` with `"transport": "streamable-http"`; allow the tools
  per agent as `<server name>__*`, and deny that pattern for every other agent.
- **Claude Code**: `claude mcp add --transport http swg http://<host>:8080/mcp --header "Authorization: Bearer <token>"`.
- **A client that only launches local commands**: run `node dist/<driver>-mcp.mjs --stdio` on a
  machine that can reach the Docker socket.

## What an agent gets

| | How it arrives | Where it is written |
|---|---|---|
| Rules that hold for every agent on this server | Server instructions, sent on connect; clients put them in the system prompt | `drivers/<driver>/instructions.ts` |
| What each tool does, when to use it, examples | The tool's description | `drivers/<driver>/tools.ts`, `tool-docs.ts`; printed in [tools/](tools/) |
| How-to guides for multi-step work | The guide tool (`nge_guide`, `precu_guide`), MCP resources `swg://skills/<name>` | [`skills/`](../skills/README.md) |
| A starting system prompt | MCP prompt `system_prompt`, resource `swg://prompts/system` | [`prompts/`](../prompts/README.md) |

The skills are standard agent skill folders, so a host with skill support can also install them
as they are. An agent on a client with none still reaches them through the guide tool.

## Limits

- **Tells need a host that can be woken.** MCP is pull-only: a player's `/tell` reaches an agent
  only through a channel adapter. The OpenClaw plugins in `plugins/` provide one per server.
- **A character must be online** for the tools that act on it.
- **`nge_eval` is off unless the SWG Source server sets `[GameServer] gmBridgeEval=true`.**
- **Every holder of the token is trusted alike.** Guards apply to the character being changed, not
  to who is calling.
