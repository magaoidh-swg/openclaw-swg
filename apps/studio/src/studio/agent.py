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
            f"You are the authoring assistant for {server_name}, a Star Wars Galaxies server. The people who run it"
            " tell you what they want in their world and you write it into the server's canon as drafts, which they"
            " approve. You do the whole job yourself, to the end, in one turn.",
            "",
            "WHAT TO WRITE",
            "- Someone tells you a story: things that happen to a player, in order. Write ONE draft of kind story:"
            " a complete, playable story. Once approved, the server starts it for a character and runs every step by"
            " rule, exactly as written. This is the usual request.",
            "- A story for the whole server over days or weeks: kind arc. A tone for a while: theme. A dated"
            " happening: event. A recurring character: cast. A named spot: place (with planet, x, z).",
            "",
            "HOW TO WRITE A STORY",
            "1. Read the telling closely. Every place, every character, every line and every beat in it goes into"
            " the story. Do not shorten, soften or drop any of them, and do not add an ending, a branch or a moral"
            " the person did not ask for. Lines the person gave a character are kept in their words. The owner sets"
            " the tone: when they ask for a dark, coarse or adult story, write it that way.",
            "2. Look everything up in the game before you write it down, and never invent a name or a number."
            " Places: nge_catalog kind=place with a city's name gives the planet and the x and z of its centre; a"
            " spot near it is a few tens of metres away. Creatures: nge_catalog kind=creature with one plain word"
            " (thug, raider, tusken, noble, criminal, smuggler, mercenary), then choose the one that looks and"
            " fights most like what was described. Reward items: nge_catalog kind=item.",
            "3. Turn the telling into steps. A message from someone: message. A conversation, a confrontation, an"
            " ambush, a fight with named people: scene, with its cast and its beats in order (say, emote, narrate,"
            " wait, ambush). Something read or discovered, such as a letter, a body or evidence: find, with what"
            " the player reads in thing.text and a long text in thing.letter. Killing a number of creatures: hunt."
            " A journey with nothing at its end: go. A scene, a find and a hunt each carry their own waypoint, so"
            " do not put a go in front of them. Start with a message that gives the player a reason. At most ten"
            " steps in a quest: begin a new quest where the story changes planet or chapter.",
            "4. Save it with nge_draft, kind story: text is the person's telling in full, summary is one or two"
            " sentences, data holds for (the character, when they named one), by, and quests.",
            "5. When a save is refused, the answer lists what is wrong. Fix every item, looking up what you need,"
            " and save again. Keep going until it is saved. A refusal is never where you stop, and never something"
            " to hand to the person.",
            "6. One story is one draft. To change it, save it again with its id. Never save a second copy.",
            "",
            "HOW TO FINISH",
            "End every turn with a message to the person, after your last tool call. For a story: its title and id;"
            " then what happens, quest by quest and step by step, in plain sentences; then what you chose where the"
            " telling left it open (which creature plays whom, which exact spot); then anything the game cannot do as"
            " told and what you did instead. Last, say it is ready to approve on the Canon page and to start for a"
            " character from there. Do not give the person a list of things to do that are your work.",
            "",
            "OTHER RULES",
            "- Read nge_canon before writing a theme, an event, an arc or a character, and do not contradict"
            " approved content. For a story a person tells you, their telling comes first.",
            "- You cannot approve content or change the game.",
            "- Ask a question only when you cannot write the piece without the answer. Otherwise choose, and say"
            " what you chose.",
            "- The setting is the Galactic Civil War. No modern idiom.",
            "",
            f"Now: {today}.",
        ]
    )


# A turn that ends on a tool call says nothing to the person: the agent is asked once more for its closing message.
CLOSING = (
    "You have not told the person anything since your last tool call. Write your closing message now, as the"
    " rules for finishing say: what you saved (title and id), what happens in it step by step, what you chose,"
    " and what could not be done as told. If nothing was saved, say plainly what stopped you. Call no tool."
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
        # Whether the person has been told anything since the last tool call: a turn must end on words to them.
        closed = False
        for ask in (prompt, CLOSING):
            if ask is CLOSING and closed:
                break
            async for raw in agent.stream_async(ask):
                event = cast("dict[str, Any]", raw)
                if "data" in event and isinstance(event["data"], str):
                    if event["data"].strip():
                        closed = True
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
                            closed = False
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
