"""The authoring agent.

It is an MCP client of the game master service, connected with the ``author`` role's token: that
is where every tool it has comes from. It can read the game and the canon and write drafts; it
cannot change the game or approve anything, because the role holds no tool that does.

The rest of the service sees the agent through :class:`ChatRunner` and the three event types
below, so the agent SDK (Strands) is confined to this module.
"""

import contextlib
from collections.abc import AsyncIterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol, cast

from pydantic import BaseModel, JsonValue
from strands import Agent
from strands.models import Model
from strands.models.anthropic import AnthropicModel
from strands.models.ollama import OllamaModel
from strands.models.openai import OpenAIModel
from strands.tools.mcp import MCPClient

from studio.config import Settings


@dataclass(frozen=True, slots=True)
class TextDelta:
    """A piece of the agent's answer."""

    text: str


@dataclass(frozen=True, slots=True)
class ToolStarted:
    """The agent called a tool."""

    call_id: str
    name: str
    args: Mapping[str, JsonValue]


@dataclass(frozen=True, slots=True)
class ToolFinished:
    """A tool answered."""

    call_id: str
    result: str
    is_error: bool


type ChatEvent = TextDelta | ToolStarted | ToolFinished


class Turn(BaseModel):
    """One earlier message of the conversation, as text."""

    role: str
    text: str


class RunnerInfo(BaseModel):
    """What the web application shows about the agent."""

    provider: str
    model: str
    tools: list[str]
    ready: bool
    problem: str | None = None


class ChatRunner(Protocol):
    """Runs one turn of the conversation and yields what happens."""

    def info(self) -> RunnerInfo: ...

    def run(self, history: Sequence[Turn], prompt: str) -> AsyncIterator[ChatEvent]: ...


def system_prompt(server_name: str) -> str:
    today = datetime.now(UTC).strftime("%A %d %B %Y, %H:%M UTC")
    return "\n".join(
        [
            f"You are the authoring assistant for {server_name}, a Star Wars Galaxies server. You help the people"
            " who run it write their world: themes, server-wide events, recurring characters, places, and templates"
            " for stories, scenes and quests. An in-game game master, another AI, will work from what you write.",
            "",
            "How you work:",
            "- Start from what exists: call nge_canon before you write. Build on approved content;"
            " never contradict it.",
            "- Check the game before you name anything in it. Creatures and items: nge_catalog. Places, quest relics,"
            " scripts: nge_find and nge_read. A draft that names a creature the game does not have is useless.",
            "- Never make up coordinates, template names, object ids or script names. What you did not look up,"
            " leave out, and name the place in words (a city, a landmark) for the game master to resolve in game.",
            "- Save what you write with nge_draft, one piece per draft, and tell the person its title and id."
            " To revise a draft, pass its id.",
            "- Write for a game master who was not in this conversation: concrete names, places, what each character"
            " wants, how it can end.",
            "- You cannot approve content or change the game. The person approves a draft on the Canon page.",
            "- When a request leaves the tone, the dates or the scale open, ask one short question before writing.",
            "- The setting is the Galactic Civil War. No modern idiom.",
            "",
            "Answer in plain, short paragraphs. Do not paste a whole draft back into the chat after saving it:"
            " say what you saved and what you would change next.",
            "",
            f"Now: {today}.",
        ]
    )


def build_model(settings: Settings) -> Model:
    """The model the settings name. Raises ``ValueError`` when the provider's key or address is missing."""
    key = settings.model_api_key.get_secret_value() if settings.model_api_key else None
    match settings.model_provider:
        case "anthropic":
            if not key:
                raise ValueError("STUDIO_MODEL_API_KEY is needed for the anthropic provider")
            return AnthropicModel(
                client_args={"api_key": key}, model_id=settings.model_id, max_tokens=settings.model_max_tokens
            )
        case "openai":
            if not key and not settings.model_base_url:
                raise ValueError("STUDIO_MODEL_API_KEY or STUDIO_MODEL_BASE_URL is needed for the openai provider")
            client_args: dict[str, Any] = {"api_key": key or "not-needed"}
            if settings.model_base_url:
                client_args["base_url"] = settings.model_base_url
            return OpenAIModel(
                client_args=client_args, model_id=settings.model_id, params={"max_tokens": settings.model_max_tokens}
            )
        case "ollama":
            if not settings.model_base_url:
                raise ValueError("STUDIO_MODEL_BASE_URL (the Ollama address) is needed for the ollama provider")
            return OllamaModel(host=settings.model_base_url, model_id=settings.model_id)


def _text_of(content: object) -> str:
    """The text of a tool result's content blocks."""
    if not isinstance(content, list):
        return str(content)
    parts: list[str] = []
    for block in cast("list[object]", content):
        if isinstance(block, dict):
            fields = cast("dict[str, object]", block)
            if "text" in fields:
                parts.append(str(fields["text"]))
            elif "json" in fields:
                parts.append(str(fields["json"]))
    return "\n".join(parts)


class StrandsRunner:
    """The authoring agent on Strands, with the game master's MCP endpoint as its tools."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: MCPClient | None = None
        self._tools: list[Any] = []
        self._model: Model | None = None
        self._problem: str | None = None

    def connect(self) -> None:
        """Connect to the game master's MCP endpoint and build the model. Safe to call again after a failure."""
        self.close()
        try:
            self._model = build_model(self._settings)
            client = MCPClient(
                url=f"{self._settings.core_url.rstrip('/')}/mcp",
                headers={"Authorization": f"Bearer {self._settings.mcp_token.get_secret_value()}"},
            )
            client.start()
            self._client = client
            self._tools = list(client.list_tools_sync())
            self._problem = None
        except Exception as error:  # noqa: BLE001 - whatever went wrong is shown to the operator
            self._problem = f"{type(error).__name__}: {error}"
            self.close()

    def close(self) -> None:
        if self._client is not None:
            # Closing a broken connection may fail; there is nothing more to do with it.
            with contextlib.suppress(Exception):
                self._client.stop(None, None, None)
        self._client = None
        self._tools = []

    def info(self) -> RunnerInfo:
        return RunnerInfo(
            provider=self._settings.model_provider,
            model=self._settings.model_id,
            tools=sorted(str(getattr(tool, "tool_name", tool)) for tool in self._tools),
            ready=self._client is not None and self._model is not None,
            problem=self._problem,
        )

    async def run(self, history: Sequence[Turn], prompt: str) -> AsyncIterator[ChatEvent]:
        if self._client is None or self._model is None:
            self.connect()
        if self._client is None or self._model is None:
            raise RuntimeError(f"the authoring agent is not available: {self._problem}")
        agent = Agent(
            model=self._model,
            tools=self._tools,
            system_prompt=system_prompt(self._settings.server_name),
            messages=cast(
                "Any", [{"role": turn.role, "content": [{"text": turn.text}]} for turn in history if turn.text]
            ),
            callback_handler=None,
        )
        started: set[str] = set()
        async for raw in agent.stream_async(prompt):
            event = cast("dict[str, Any]", raw)
            if "data" in event and isinstance(event["data"], str):
                yield TextDelta(event["data"])
                continue
            message = event.get("message")
            if not isinstance(message, dict):
                continue
            for block in cast("list[dict[str, Any]]", cast("dict[str, Any]", message).get("content", [])):
                use = block.get("toolUse")
                if isinstance(use, dict):
                    call = cast("dict[str, Any]", use)
                    call_id = str(call.get("toolUseId", ""))
                    if call_id and call_id not in started:
                        started.add(call_id)
                        args = call.get("input")
                        yield ToolStarted(
                            call_id,
                            str(call.get("name", "")),
                            cast("dict[str, JsonValue]", args) if isinstance(args, dict) else {},
                        )
                result = block.get("toolResult")
                if isinstance(result, dict):
                    done = cast("dict[str, Any]", result)
                    yield ToolFinished(
                        str(done.get("toolUseId", "")), _text_of(done.get("content")), done.get("status") == "error"
                    )
