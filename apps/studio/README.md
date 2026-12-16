# Studio service

The authoring agent behind the web application's chat. A person asks for a theme, a server-wide
event, a character or a template; the agent checks the game for what exists and saves a draft.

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
| `STUDIO_MCP_TOKEN` | The token of the game master's `author` role: read the game and the canon, write drafts, nothing else |
| `STUDIO_MODEL_PROVIDER`, `STUDIO_MODEL_ID` | `anthropic`, `openai` or `ollama`, and the model |
| `STUDIO_MODEL_API_KEY`, `STUDIO_MODEL_BASE_URL` | The provider's key; the address of an Ollama or OpenAI-compatible server |
| `STUDIO_SERVER_NAME` | How the agent names the game server |

The agent cannot change the game or approve its own drafts: its role holds no tool that does.
`tests/live_agent.py` runs one real turn against a running game master service and model.
