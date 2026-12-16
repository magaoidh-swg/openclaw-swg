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

## The pages

| Page | Shows | Can do |
|---|---|---|
| Now | Open stories, who is online, the latest tool calls and game events, live | |
| Studio | A chat with the authoring agent: it looks things up in the game and saves drafts | Ask for a theme, a server event, a character, a place, a template |
| Canon | Everything written about the world, by kind and state | Write, edit (each save is a version), approve, switch on, end, archive |
| Stories, and one story | Each in-game story's brief and one timeline of its notes, the tool calls made for it and what the game reported | |
| Characters, and one character | Everyone the game master has dealt with | |
| Activity | Every tool call an agent made, with arguments and result | Filter by tool, role, character, story, failed |
| Events | The game's events as stored | Filter |

## The model behind the Studio

| Provider | Set |
|---|---|
| `ollama` | `GM_MODEL_BASE_URL` to the Ollama address and `GM_MODEL_ID` to a model that supports tools. Nothing leaves your network |
| `anthropic` | `GM_MODEL_API_KEY` and `GM_MODEL_ID` |
| `openai` | `GM_MODEL_API_KEY` and `GM_MODEL_ID`; `GM_MODEL_BASE_URL` for a compatible server |

The Studio page shows whether the agent is ready, and why not when it is not.

## Sign-in

The compose file runs the data API open (`GM_WEB=open`): anyone who can reach the port can read
the activity and write the canon. That is for a home network. To require a password, set
`SWG_MCP_WEB_PASSWORD` on `core` in place of `SWG_MCP_WEB`; the web application then asks for it,
and the studio accepts whoever `core` accepts. Agents always need a token for `/mcp`.

`core` holds the Docker socket: it is how the game master reaches the game server, and it is
host-level access. Give the main token only to an agent you would give a shell on that host; the
studio is given the `author` role's token, which cannot change the game.

## Backup

`docker compose exec db pg_dump -U gamemaster gamemaster` is everything the game master knows:
stories, the activity log, the game's events as reported, the canon and its versions, and the
studio's conversations. The `gm-state` volume holds the change journal used for undo.
