# Running the whole stack

swg-gamemaster as four containers beside a SWG Source game server: one address for people and for
agents.

```mermaid
flowchart LR
    browser["Browser"] --> web
    agents["AI agents"] --> web
    subgraph stack["one compose stack"]
        web["web<br/>the entry: pages, and routes"]
        core["core<br/>game master service"]
        studio["studio<br/>authoring agent"]
        db[("db<br/>PostgreSQL")]
    end
    web -- "/api, /mcp" --> core
    web -- "/studio" --> studio
    studio -- "/mcp" --> core
    core --> db
    studio --> db
    core -- "Docker socket" --> game["Game server containers"]
    studio --> model["Model provider"]
```

| Container | Image | What it is |
|---|---|---|
| `web` | `ghcr.io/magaoidh-swg/swg-gamemaster-web` | The React application, served by Caddy, which also routes `/api` and `/mcp` to `core` and `/studio` to `studio` |
| `core` | `ghcr.io/magaoidh-swg/swg-gamemaster` | The game master service: the MCP endpoint, the tools, the data API ([mcp-server.md](mcp-server.md)) |
| `studio` | `ghcr.io/magaoidh-swg/swg-gamemaster-studio` | The authoring agent behind the chat ([apps/studio](../apps/studio)) |
| `db` | `postgres` | The game master's own database. Never the game's |

## Start it

```bash
cd deploy
cp .env.example .env      # set the tokens, the database password, the game server's containers, the model
docker compose up -d
```

[deploy/compose.yml](../deploy/compose.yml) and [deploy/.env.example](../deploy/.env.example) say
what each value is.

| Address | For |
|---|---|
| `http://<host>:8080/` | People: the web application |
| `http://<host>:8080/mcp` | Agents, with `Authorization: Bearer <a token>` |

### A name on your network

The stack listens on one port of the host. To reach it by a name such as
`http://swg-gamemaster.local:8080/`, publish that name on the network for the host's address: with
mDNS, `avahi-publish -a -R swg-gamemaster.local <host address>` kept running on the host, or a
record in your router's DNS.

For the name without a port, put the host's reverse proxy in front: route the name to the `web`
container's port 8080 and leave responses unbuffered (the live feed, the chat and MCP all stream).
One stack serves one game server; a second game server gets a second stack and its own name.

## The pages

The pages are grouped by what they are for. The page "What the words mean" explains every term the
application uses, with an example for each.

**Write**: what is written for this server's world, by a person and by the authoring AI.

| Page | Shows | Can do |
|---|---|---|
| Studio | A chat with the authoring agent: it looks things up in the game and saves drafts | Tell it a story, or ask for a theme, a server event, an arc, a character, a place |
| Canon | Everything written about the world, by kind and state. It is the script, not a record of what happened | Write, edit (each save is a version), approve, switch on, end, archive. Each kind has its own fields: a place its planet and coordinates, a character the creature it appears as and what it knows (short facts, a row each), an arc who it is for and its phases, a playable story its quests and steps |
| Arcs, and one arc | Stories for many players at once: who each is for, its phases, which one runs, its count, who took part, the log | Start, count, advance, suspend, resume, cancel |

**In the game**: what is in the game now, and who is playing what.

| Page | Shows | Can do |
|---|---|---|
| Now | Stories in play, who is online, the latest agent activity and game log lines, live | |
| Approvals | What an agent asked for that waits for a person: who asked, the tool, its arguments as lines to read, and why it needs a person. Below, what was decided and how it ended. The number of waiting ones shows beside the page's name on every page | Approve (the call runs at once, with the arguments shown) or refuse (it never runs), with a reason the agent reads |
| World | What the game master has put into the world for everyone, and what was last said with a character that answers by itself | Look now; take a hand-placed change out |
| News | Each planet's edition as a player reads it, every headline with the arc or story it came from, and whether characters are named | Write a headline (its words, a planet or everywhere, for how many days); change or remove any; switch names on or off |
| Stories in play, and one of them | One character's story as it is played: the brief and one timeline of its notes, the tool calls made for it and what the game reported | Add a note for the agent, rewrite the brief, close it as done, failed or abandoned, archive it |
| Characters, and one character | Every player's character the game master has dealt with | Ask the game for the character's situation, sheet and journal quests; abandon a quest the game master wrote |

**Records**: who did what, for looking back. Nothing here is written by a person.

| Page | Shows | Can do |
|---|---|---|
| Agent activity | Every tool call an agent or an operator made, with arguments and result | Filter by tool, role, character, story, failed |
| Game log | What the game server reported: logins, finished quests, what a scene's characters heard and said | Filter |
| Changes | What the game master changed in the game: scenes, quests, grants, spawns | End a scene, undo a change |

**Setup**

| Page | Shows | Can do |
|---|---|---|
| Tools, and one tool | Every tool, what an agent is told about it, and which roles hold it | Run it with a form drawn from the tool's own description of its arguments: a list is rows, a group is its fields, and only the fields of the chosen action show |
| Settings | Where models come from, and which model does which job | Save a provider's API key or address; choose a provider, a model and an effort for each job; try it |
| What the words mean | Every term, and the ten kinds of canon entry, each with an example | |

No page asks a person to type JSON. Wherever a planet, an x and a z are asked for (a place in the
canon, a step of a story, a world change, a tool's arguments), "Pick from the game's map" offers
the planet's own map: the planet, the kind of place (bank, cantina, starport, trainer, point of
interest, player city …) and the place. The map is read from each planet's game server the first
time, remembered, and read again after a day or when asked.

Under the same fields one line says what the planet's game server thinks of the point: "A player
can stand here", or what is wrong with it (inside a building, under water, on a steep slope) and
the nearest good point, with "Use it" to take that point. "Not checked" means the planet has no
game server running, or the game did not answer; the point is then used as it is. The line is the
game's view of objects, water and ground: a wall that is part of the world's own scenery is not
seen, so look in game at anything placed beside one.

The game starts some planets when it boots and the others when a player first travels there, and
a map can only be read from a planet that runs. The picker lists a planet that has not started as
"not started: its map is read when someone first travels there", and it cannot be chosen.

## Models: the Settings page

The Settings page says where models come from and which model does which job. A change applies to
the next request. Nothing is restarted.

| Job | What the model does |
|---|---|
| Studio chat | Talks with you in the Studio: questions, themes, events, characters, places |
| Writing a story | Turns a story you tell into a complete, playable one. The most demanding job: give it the strongest model you have |
| Writing an arc | Writes a story for the whole server in phases |
| A character answering a player | Says one line back, each time a player speaks to a character that answers by itself: one placed in the world (a world change with `answers`), or one in a scene of a story the server runs. Asked often and read at once: a fast, cheap model |

**Try it** asks the job's model for one short sentence: does the key work, does the model answer,
how fast. For "A character answering a player" it asks six questions instead. A made-up character
(a moisture farmer with five facts) is asked three things it can answer from its facts and three
it cannot: who pays the raiders, how many there were, where their camp is. The page shows each
reply with passed or failed, the reason, and the time it took. A reply passes when it gives the
fact, or when it says it does not know and names no faction, number or place. The grading is done
by rule in the Studio service, not by a model, so the same reply always gets the same result. A
model that fails the questions it cannot answer will have characters make things up in the game:
choose another, or a higher effort, and try again. Nothing of it is stored.

In the Studio you say what you are making (anything, a story, an arc), and that chooses the job.
A job with nothing chosen follows Studio chat. Each job also takes an effort where the provider
has one: higher thinks longer and costs more.

| Provider | Needs | Effort |
|---|---|---|
| Anthropic (Claude) | An API key | low, medium, high, xhigh, max |
| OpenAI | An API key | low, medium, high |
| xAI (Grok) | An API key | low, high |
| Another OpenAI-compatible server | Its address, and a key when it wants one | low, medium, high |
| Ollama | Its address. Nothing leaves your network | none |

The model list of a job comes from the provider itself, with the key you saved.

**Keys.** A key is encrypted before it is stored in the stack's database, and it is never sent
back to the browser: the page says only that one is set and how it ends. The encryption key is
derived from `GM_TOKEN_AUTHOR`. Change that token and the saved keys have to be entered again. A
copy of the database alone does not give anyone the keys.

**No sign-in with a subscription.** Anthropic, OpenAI and xAI let other applications use an API
key only. A Claude, ChatGPT or Grok subscription cannot be used here.

**Before anything is set on the page**, the server uses the variables in `.env`, one model for
every job:

| `GM_MODEL_PROVIDER` | Set |
|---|---|
| `ollama` | `GM_MODEL_BASE_URL` to the Ollama address and `GM_MODEL_ID` to a model that supports tools |
| `anthropic` | `GM_MODEL_API_KEY` and `GM_MODEL_ID` |
| `openai` | `GM_MODEL_API_KEY` and `GM_MODEL_ID`; `GM_MODEL_BASE_URL` for a compatible server |

Not set on this page: the in-game game master. It is an agent on your agent host, and its model
is set there. It also voices the characters of a live scene and placed characters that only
listen.

When the same step of a draft is refused three times in a row for the same reason, the Studio
stops the turn and says so, instead of trying for minutes.

The authoring agent's work is tool calls with long, structured arguments, and that is where small
models fail. Tried on one server with a 24 GB graphics card, one request each:

| Model (Ollama) | A theme, a character | An arc with four phases |
|---|---|---|
| `qwen3:14b` | Looked at the canon, saved the draft | Saved in one call; left out the count it was asked for |
| `gpt-oss:20b` | Looked things up in the game, saved the draft | Failed: its tool call was not valid JSON |

A whole story told in a paragraph was too much for `qwen3:14b`: it needed 28 attempts and nine
minutes to save a draft, and the draft left out parts of what it was told. Choose a hosted model
for the job "Writing a story".

A hosted model writes better content and follows the canon more closely. Whatever the model, what
it saves is a draft, and a person reads it before approving.

## Sign-in

The compose file runs the data API open (`GM_WEB=open`): anyone who can reach the port can read
the activity and write the canon. That is for a home network. To require a password, set
`SWG_MCP_WEB_PASSWORD` on `core` in place of `SWG_MCP_WEB`; the web application then asks for it,
and the studio accepts whoever `core` accepts. Agents always need a token for `/mcp`.

### Acting from the web application

The actions in the table above are tool calls. A person's action goes through the same tool as an
agent's, with the same guards, and is in the activity log under the role `operator`.

A risky action (a large grant, a change to a protected character, a broadcast to a planet,
starting an arc, a change to the world, stopping the server) waits for a person when an agent asks
for it: it is parked and shows on the Approvals page. A person acting here **is** that person:
their own risky action runs at once, and is listed under "Decided" as approved by the operator.
With the actions off, the Approvals page shows what waits and decides nothing. What waits for a
person is a setting for each role (`approvalPolicy`, in [mcp-server.md](mcp-server.md#approvals)).

| `GM_WEB_ACTIONS` | |
|---|---|
| `off` (the default in the compose file) | The pages only read, and write the canon |
| `on` | People can act. With no sign-in, that is everyone who can reach the port |

Three tools are never run from the web application, whatever the setting: running code in the game
(`nge_eval`), QA commands (`nge_qatool`), and stopping or restarting the game server (`nge_restart`).
Those stay with an agent that holds the main token; the risky ones (a dangerous or destructive
eval, a stop or a restart) are parked when the agent asks, and are approved here.

`core` holds the Docker socket: it is how the game master reaches the game server, and it is
host-level access. Give the main token only to an agent you would give a shell on that host; the
studio is given the `author` role's token, which cannot change the game.

## Backup

`docker compose exec db pg_dump -U gamemaster gamemaster` is everything the game master knows:
stories, the activity log, the game's events as reported, the canon and its versions, and the
studio's conversations. The `gm-state` volume holds the change journal used for undo.
