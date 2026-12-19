# Studio service

The authoring agent behind the web application's chat. A person asks for a theme, a server-wide
event, a character or a template; the agent checks the game for what exists and saves a draft.
It also gives a character that answers by itself its line, and runs **the runner**: the turns of
the in-game names that are answered here (`runner.py`).

Python 3.15, FastAPI, Strands Agents, typed throughout (checked with ty), dependencies locked
with uv.

```bash
uv sync
uv run uvicorn studio.main:app --port 8090
uv run ruff check src tests && uv run ty check src tests
TEST_DATABASE_URL=postgres://... uv run pytest
```

| Setting | |
|---|---|
| `STUDIO_DATABASE_URL` | The game master's PostgreSQL. The studio keeps its conversations in a schema of its own, `studio` |
| `STUDIO_CORE_URL` | The game master service. Its `/mcp` is where every tool of the agent comes from; its `/api/me` decides who the operator is |
| `STUDIO_MCP_TOKEN` | The token of the game master's `author` role: read the game and the lore, write drafts, nothing else |
| `STUDIO_MODEL_PROVIDER`, `STUDIO_MODEL_ID` | `anthropic` (the default), `xai`, `openai` or `ollama`, and the model. An empty model: each job's recommended model of the provider (`RECOMMENDED` in `models.py`); a local provider has none |
| `STUDIO_MODEL_API_KEY`, `STUDIO_MODEL_BASE_URL` | The provider's key; the address of an Ollama or OpenAI-compatible server |
| `STUDIO_SERVER_NAME` | How the agent names the game server |
| `STUDIO_FORM_WAIT_S` | How long a turn that fills in a form waits for the page to answer a form tool before it ends (default 120) |
| `STUDIO_RUNNER` | `true` (the default): answer the turns of the names answered here; `false`: they expire on the service |

## How it uses Strands

- **A plain `Agent`, built for each turn**, with the stored conversation passed in as its messages.
  The pre-assembled Strands harness (`strands-harness`) is not used: it gives an agent a shell,
  file tools and web access, and this agent must hold the author role's tools and nothing else.
- **Its tools are the game master's**, through one `MCPClient(url=…, headers=…)` on Streamable
  HTTP, kept for the life of the process. It names itself `swg-gamemaster-studio` (the activity
  log shows it), reconnects by itself when the game master service was restarted
  (`auto_reconnect`), and reads the tool list again at the start of every turn.
- **Models** come from the chat's own choice for the conversation (checked by `picked`, which refuses what it
  cannot run with one sentence), else the Settings page: `AnthropicModel`, `OpenAIModel` (also xAI and any
  compatible server) or `OllamaModel`. On Claude the instructions and tool definitions are cached
  (`cache_config`), because one turn is many requests with the same beginning.
- **Streaming**: `stream_async`; text comes from `data` events, the model's thinking from
  `reasoningText` events (sent to the browser as reasoning, never stored), tool calls and their
  results from `message` events.
- **No session or memory manager of Strands**: conversations are rows in PostgreSQL, so the web
  application can list, show and delete them.

Working on this service with a coding agent: the Strands documentation has an MCP server of its
own, which keeps generated code on the current API. In Claude Code:
`claude mcp add strands uvx strands-agents-mcp-server` (needs uv).

## The runner

`runner.py` asks the game master service for the next turn (`POST /runner/claim`, with
`STUDIO_MCP_TOKEN`), and for each builds a plain `Agent` like the authoring one: the job
`answer`'s model, the service's header and the mode's prompt, the lane's earlier turns as
messages, and the tools of **that turn's own token** over one `MCPClient` opened for the turn and
closed after it. The token opens the name's mode for the player who asked, and the service refuses
it once the turn has ended. The runner holds the turn's seconds and tokens and stops a model that
repeats a refused call; it watches the turn's state and stops the agent with
`stream_async(..., cancel_signal=...)` when a person stops it. It reports the end with the reply
and the tokens (`POST /runner/turns/<n>/end`), and keeps the model call with the name and the
turn. Tests: `tests/test_runner.py`, with a scripted model that calls tools and a made-up service.

The agent cannot change the game or approve its own drafts: its role holds no tool that does.
`tests/live_agent.py` runs one real turn against a running game master service and model.
