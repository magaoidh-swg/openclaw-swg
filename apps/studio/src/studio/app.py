"""The studio's HTTP API, under /studio.

A signed-in operator talks to the authoring agent here. The chat endpoint speaks assistant-ui's
data stream protocol, so the web application's thread shows text and tool calls as they happen.
"""

import json
import re
from collections.abc import AsyncGenerator, Sequence
from contextlib import asynccontextmanager
from typing import Annotated

import httpx
from assistant_stream import RunController, create_run
from assistant_stream.modules.tool_call import ToolCallController
from assistant_stream.serialization import DataStreamResponse
from fastapi import APIRouter, Body, FastAPI, HTTPException, Request, status
from pydantic import BaseModel, Field, JsonValue

from studio.agent import ChatRunner, RunnerInfo, StrandsRunner, TextDelta, ToolFinished, ToolStarted, Turn
from studio.auth import Operator, SessionChecker
from studio.config import Settings
from studio.db import Conversation, Database, Message

TITLE_FROM_FIRST_MESSAGE = 60
STORED_RESULT_MAX = 4000


class NewConversation(BaseModel):
    title: str = Field(default="New conversation", max_length=120)


class ConversationDetail(BaseModel):
    conversation: Conversation
    messages: list[Message]


class Deleted(BaseModel):
    deleted: bool


class Health(BaseModel):
    ok: bool
    database: bool
    agent: bool


class Part(BaseModel):
    """One part of a message as assistant-ui sends it; only text parts are read."""

    type: str
    text: str | None = None


class ChatMessage(BaseModel):
    role: str
    content: list[Part] | str


class ChatRequest(BaseModel):
    """What assistant-ui's data stream runtime posts. Anything else it sends is ignored."""

    messages: list[ChatMessage]
    conversation: str = Field(description="The conversation this turn belongs to.")


def last_user_text(messages: Sequence[ChatMessage]) -> str:
    """The text of the newest user message."""
    for message in reversed(messages):
        if message.role != "user":
            continue
        if isinstance(message.content, str):
            return message.content.strip()
        return "\n".join(part.text for part in message.content if part.type == "text" and part.text).strip()
    return ""


def _database(request: Request) -> Database:
    database: Database = request.app.state.db
    return database


def _runner(request: Request) -> ChatRunner:
    runner: ChatRunner = request.app.state.runner
    return runner


def conversation_routes(api: APIRouter) -> None:
    @api.get("/health")
    async def health(request: Request) -> Health:
        """For the container's health check; needs no session and says nothing about content."""
        database = await _database(request).ping()
        return Health(ok=database, database=database, agent=_runner(request).info().ready)

    @api.get("/info")
    async def info(request: Request, _: Operator) -> RunnerInfo:
        return _runner(request).info()

    @api.get("/conversations")
    async def conversations(request: Request, _: Operator) -> list[Conversation]:
        return await _database(request).list_conversations()

    @api.post("/conversations")
    async def create(request: Request, _: Operator, body: Annotated[NewConversation, Body()]) -> Conversation:
        return await _database(request).create_conversation(body.title)

    @api.get("/conversations/{conversation_id}")
    async def read(request: Request, _: Operator, conversation_id: str) -> ConversationDetail:
        conversation = await _database(request).get_conversation(conversation_id)
        if conversation is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such conversation")
        return ConversationDetail(
            conversation=conversation, messages=await _database(request).messages(conversation_id)
        )

    @api.delete("/conversations/{conversation_id}")
    async def delete(request: Request, _: Operator, conversation_id: str) -> Deleted:
        return Deleted(deleted=await _database(request).delete_conversation(conversation_id))


PROBLEM_MAX = 300


def explain(error: Exception) -> str:
    """What went wrong, for a person: short, and with what to do about the failures a model causes."""
    detail = str(error)
    if "error parsing tool call" in detail:
        return (
            "the model wrote a tool call that could not be read. Smaller local models do this with long,"
            " structured content such as an arc. Ask again, ask for it in smaller pieces, or use a larger model."
        )
    if len(detail) > PROBLEM_MAX:
        detail = f"{detail[:PROBLEM_MAX]}…"
    return f"{type(error).__name__}: {detail}"


SAVED = re.compile(r"^draft (\S+) saved \(([a-z_]+), version (\d+)\): \"(.*?)\"")


def drafts_saved(parts: Sequence[JsonValue]) -> list[str]:
    """One line for each draft a turn's tool calls saved: what a later turn must know to revise it, not copy it."""
    lines: dict[str, str] = {}
    for part in parts:
        if not isinstance(part, dict) or part.get("type") != "tool-result" or part.get("isError"):
            continue
        found = SAVED.match(str(part.get("result", "")))
        if found:
            lines[found.group(1)] = (
                f'{found.group(2)} "{found.group(4)}", id {found.group(1)}, version {found.group(3)}'
            )
    return list(lines.values())


def remembered(text: str, parts: Sequence[JsonValue]) -> str:
    """An earlier answer as the agent reads it again: its words, and the drafts it saved then."""
    saved = drafts_saved(parts)
    if not saved:
        return text
    return f"{text}\n\n(Drafts saved in that turn: {'; '.join(saved)}. To change one, save it again with its id.)"


def closing_words(parts: Sequence[JsonValue]) -> str:
    """What to tell the person when the agent ended its turn without a word."""
    saved = drafts_saved(parts)
    if saved:
        return (
            "The authoring agent finished without describing its work. It saved: "
            + "; ".join(saved)
            + ". Open it on the Canon page to read it."
        )
    last = next((p for p in reversed(parts) if isinstance(p, dict) and p.get("type") == "tool-result"), None)
    if isinstance(last, dict):
        return (
            "The authoring agent finished without an answer and saved nothing. Its last tool said: "
            + str(last.get("result", ""))[:PROBLEM_MAX]
        )
    return "The authoring agent finished without an answer and did nothing. Ask again, or choose a stronger model."


async def stream_turn(  # noqa: PLR0913, PLR0917 - one turn needs each of these
    controller: RunController,
    runner: ChatRunner,
    db: Database,
    conversation_id: str,
    history: Sequence[Turn],
    prompt: str,
) -> None:
    """Run one turn: send what the agent does to the browser as it happens, then store the turn."""
    text: list[str] = []
    parts: list[JsonValue] = []
    calls: dict[str, ToolCallController] = {}
    try:
        async for event in runner.run(history, prompt):
            match event:
                case TextDelta():
                    text.append(event.text)
                    controller.append_text(event.text)
                case ToolStarted():
                    call = await controller.add_tool_call(event.name, event.call_id)
                    call.append_args_text(json.dumps(event.args, ensure_ascii=False))
                    calls[event.call_id] = call
                    parts.append(
                        {"type": "tool-call", "id": event.call_id, "name": event.name, "args": dict(event.args)}
                    )
                case ToolFinished():
                    started = calls.get(event.call_id)
                    if started is not None:
                        started.set_response(event.result, is_error=event.is_error)
                    result = event.result[:STORED_RESULT_MAX]
                    parts.append(
                        {"type": "tool-result", "id": event.call_id, "result": result, "isError": event.is_error}
                    )
    except Exception as error:  # noqa: BLE001 - the person sees what went wrong, and the turn is still stored
        problem = explain(error)
        text.append(f"\n\n(The authoring agent stopped: {problem})")
        controller.add_error(problem)
    finally:
        if not "".join(text).strip():
            words = closing_words(parts)
            text.append(words)
            controller.append_text(words)
        await db.add_message(conversation_id, "assistant", "".join(text), parts)


def chat_routes(api: APIRouter, settings: Settings) -> None:
    @api.post("/chat")
    async def chat(request: Request, _: Operator, body: Annotated[ChatRequest, Body()]) -> DataStreamResponse:
        db = _database(request)
        runner = _runner(request)
        conversation = await db.get_conversation(body.conversation)
        if conversation is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such conversation")
        prompt = last_user_text(body.messages)
        if not prompt:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "the message is empty")
        # The stored conversation is the history the agent reads, not what the browser sent.
        earlier = await db.messages(conversation.id, settings.history_limit)
        history = [
            Turn(
                role=message.role,
                text=remembered(message.text, message.parts) if message.role == "assistant" else message.text,
            )
            for message in earlier
        ]
        await db.add_message(conversation.id, "user", prompt, [])
        if not earlier:
            await db.rename_conversation(conversation.id, prompt[:TITLE_FROM_FIRST_MESSAGE])

        async def run(controller: RunController) -> None:
            await stream_turn(controller, runner, db, conversation.id, history, prompt)

        return DataStreamResponse(create_run(run))


def create_app(
    settings: Settings,
    *,
    runner: ChatRunner | None = None,
    database: Database | None = None,
    core: httpx.AsyncClient | None = None,
) -> FastAPI:
    """The application. ``runner``, ``database`` and ``core`` are given by tests; otherwise they are opened here."""

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        client = core or httpx.AsyncClient()
        app.state.sessions = SessionChecker(client, settings.core_url)
        own_runner: StrandsRunner | None = None
        if runner is None:
            own_runner = StrandsRunner(settings)
            # The game master service may still be starting: the agent connects again on first use.
            own_runner.connect()
        app.state.runner = runner or own_runner
        try:
            if database is not None:
                app.state.db = database
                yield
            else:
                async with Database.open(settings.database_url) as db:
                    app.state.db = db
                    yield
        finally:
            if own_runner is not None:
                own_runner.close()
            if core is None:
                await client.aclose()

    app = FastAPI(
        title="swg-gamemaster studio",
        version="0.24.1",
        lifespan=lifespan,
        docs_url="/studio/docs",
        openapi_url="/studio/openapi.json",
    )
    api = APIRouter(prefix="/studio")
    conversation_routes(api)
    chat_routes(api, settings)
    app.include_router(api)
    return app
