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

| Page | Shows | Can do |
|---|---|---|
| Now | Open stories, who is online, the latest tool calls and game events, live | |
| Studio | A chat with the authoring agent: it looks things up in the game and saves drafts | Ask for a theme, a server event, a character, a place, a template |
| Canon | Everything written about the world, by kind and state | Write, edit (each save is a version), approve, switch on, end, archive |
| Arcs, and one arc | Server-wide stories: the phases, which one runs, its count, the log | Start (with the owner's yes), count, advance, suspend, resume, cancel |
| Stories, and one story | Each in-game story's brief and one timeline of its notes, the tool calls made for it and what the game reported | Add a note for the agent, rewrite the brief, close it as done, failed or abandoned, archive it |
| Characters, and one character | Everyone the game master has dealt with | Ask the game for the character's situation, sheet and journal quests; abandon a quest the game master wrote |
| Changes | What the game master changed in the game: scenes, quests, grants, spawns | End a scene, undo a change |
| Tools, and one tool | Every tool, what an agent is told about it, and which roles hold it | Run it with a form |
| Activity | Every tool call an agent made, with arguments and result | Filter by tool, role, character, story, failed |
| Events | The game's events as stored | Filter |

## The model behind the Studio

| Provider | Set |
|---|---|
| `ollama` | `GM_MODEL_BASE_URL` to the Ollama address and `GM_MODEL_ID` to a model that supports tools. Nothing leaves your network |
| `anthropic` | `GM_MODEL_API_KEY` and `GM_MODEL_ID` |
| `openai` | `GM_MODEL_API_KEY` and `GM_MODEL_ID`; `GM_MODEL_BASE_URL` for a compatible server |

The Studio page shows whether the agent is ready, and why not when it is not.

The authoring agent's work is tool calls with long, structured arguments, and that is where small
models fail. Tried on one server with a 24 GB graphics card, one request each:

| Model (Ollama) | A theme, a character | An arc with four phases |
|---|---|---|
| `qwen3:14b` | Looked at the canon, saved the draft | Saved in one call; left out the count it was asked for |
| `gpt-oss:20b` | Looked things up in the game, saved the draft | Failed: its tool call was not valid JSON |

A hosted model writes better content and follows the canon more closely. Whatever the model, what
it saves is a draft, and a person reads it before approving.

## Sign-in

The compose file runs the data API open (`GM_WEB=open`): anyone who can reach the port can read
the activity and write the canon. That is for a home network. To require a password, set
`SWG_MCP_WEB_PASSWORD` on `core` in place of `SWG_MCP_WEB`; the web application then asks for it,
and the studio accepts whoever `core` accepts. Agents always need a token for `/mcp`.

### Acting from the web application

The actions in the table above are tool calls. A person's action goes through the same tool as an
agent's, with the same guards, and is in the activity log under the role `operator`. Where a
tool needs the owner's confirmation, the page asks for it.

| `GM_WEB_ACTIONS` | |
|---|---|
| `off` (the default in the compose file) | The pages only read, and write the canon |
| `on` | People can act. With no sign-in, that is everyone who can reach the port |

Three tools are never run from the web application, whatever the setting: running code in the game
(`nge_eval`), QA commands (`nge_qatool`), and stopping or restarting the game server (`nge_restart`).
Those stay with an agent that holds the main token.

`core` holds the Docker socket: it is how the game master reaches the game server, and it is
host-level access. Give the main token only to an agent you would give a shell on that host; the
studio is given the `author` role's token, which cannot change the game.

## Backup

`docker compose exec db pg_dump -U gamemaster gamemaster` is everything the game master knows:
stories, the activity log, the game's events as reported, the canon and its versions, and the
studio's conversations. The `gm-state` volume holds the change journal used for undo.
