"""The studio's API with a scripted agent and a stand-in for the game master service.

The database is real: set TEST_DATABASE_URL to a PostgreSQL the tests may write to.
"""

import asyncio
import hashlib
import json
import logging
import os
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Sequence
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import JsonValue, SecretStr
from starlette.requests import Request

from studio import app as studio_app
from studio.agent import ChatEvent, RunnerInfo, TextDelta, Thought, ToolFinished, ToolStarted, Turn, builtin_prompt
from studio.app import (
    ChatMessage,
    Part,
    closing_words,
    create_app,
    drafts_saved,
    explain,
    last_user_text,
    remembered,
)
from studio.config import Settings
from studio.db import Conversation, Database
from studio.models import ModelChoice
from studio.page import PageState

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="set TEST_DATABASE_URL to run the studio's tests")

WRITER_OWNER = "08cd2aa0-6c9b-4672-8095-84203f39f247"
GOOD_COOKIE = "a-valid-session"
# What the pages send with every request that changes something: JSON (#415).
PAGE = {"content-type": "application/json"}
# The web application's password, as the game master service checks it again for a provider's key (#277).
WEB_PASSWORD = "correct horse battery"
# When set, the game master service has no password: it refuses every control that asks again.
CORE_OPEN: list[bool] = []


class ScriptedRunner:
    """An agent that looks one thing up, saves a draft and says so."""

    def __init__(self) -> None:
        self.seen: list[tuple[list[Turn], str]] = []
        self.models: list[tuple[str, str, str, str]] = []
        self.thinking: list[str] = []
        self.instructions: list[str | None] = []
        self.lessons: list[list[str]] = []
        self.pages: list[object] = []
        self.fail = False

    def info(self, choice: ModelChoice) -> RunnerInfo:
        return RunnerInfo(provider=choice.provider, model=choice.model, tools=["lore", "draft"], ready=True)

    async def run(
        self,
        history: Sequence[Turn],
        prompt: str,
        choice: ModelChoice,
        instructions: str | None = None,
        lessons: Sequence[str] = (),
        page: object = None,
        seen: object = None,
        saves: bool = False,
    ) -> AsyncIterator[ChatEvent]:
        self.seen.append((list(history), prompt))
        self.pages.append(seen)
        self.instructions.append(instructions)
        self.lessons.append(list(lessons))
        self.models.append((choice.job, choice.provider, choice.model, choice.effort))
        self.thinking.append(choice.thinking)
        yield Thought("The lore first, then a draft.")
        yield TextDelta("Looking at the lore. ")
        yield ToolStarted("call-1", "lore", {})
        yield ToolFinished("call-1", "SETTING\n(nothing written yet)", False)
        if self.fail:
            raise RuntimeError("the model went away")
        yield ToolStarted("call-2", "draft", {"kind": "theme", "title": "The Spice Shortage"})
        yield ToolFinished("call-2", "draft the-spice-shortage-k3f9 saved", False)
        yield TextDelta("Saved a draft theme: The Spice Shortage.")


# The live prompt of each job, as the game master service keeps it: (version, text); a job not here is built-in.
LIVE: dict[str, tuple[int, str]] = {}
# The active lessons each job is given, as the game master service keeps them: (n, text), oldest first.
LESSONS: dict[str, list[tuple[int, str]]] = {}
# When set, the game master service does not answer the runner's question about prompts.
PROMPTS_DOWN: list[bool] = []


def core_service() -> httpx.AsyncClient:
    """The game master service's /api/me (one cookie is a valid session) and its /runner/prompt/job/<job>."""

    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/runner/prompt/job/"):
            if PROMPTS_DOWN or request.headers.get("authorization") != f"Bearer {'t' * 32}":
                return httpx.Response(503, json={"error": "down"})
            job = request.url.path.rsplit("/", 1)[-1]
            live = LIVE.get(job)
            body = {"slot": f"job:{job}", "version": live[0], "text": live[1]} if live else {"slot": f"job:{job}"}
            lessons = [{"n": n, "text": text} for n, text in LESSONS.get(job, [])]
            return httpx.Response(200, json=body | ({} if live else {"version": None}) | {"lessons": lessons})
        signed_in = f"gm_session={GOOD_COOKIE}" in request.headers.get("cookie", "") or bool(CORE_OPEN)
        if request.url.path == "/api/again":
            if not signed_in:
                return httpx.Response(401, json={"error": "sign in first"})
            if CORE_OPEN:
                return httpx.Response(403, json={"error": "no password: set STUDIO_MODEL_API_KEY", "open": True})
            given = json.loads(request.content or b"{}").get("password")
            if given != WEB_PASSWORD:
                return httpx.Response(403, json={"error": "Type the password again.", "again": True})
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(200, json={"signedIn": signed_in})

    return httpx.AsyncClient(transport=httpx.MockTransport(handle))


@pytest.fixture
async def stack() -> AsyncGenerator[tuple[httpx.AsyncClient, ScriptedRunner]]:
    assert DATABASE_URL
    # The turns of the runner are tried on their own: test_runner.py, and the last test here.
    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core", runner=False)
    runner = ScriptedRunner()
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, runner=runner, database=database, core=core_service())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            yield client, runner


def signed_in(client: httpx.AsyncClient) -> httpx.AsyncClient:
    client.cookies.set("gm_session", GOOD_COOKIE)
    return client


async def test_health_needs_no_session(stack: tuple[httpx.AsyncClient, ScriptedRunner]) -> None:
    client, _ = stack
    response = await client.get("/studio/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "database": True, "agent": True}


async def test_everything_else_needs_a_session(stack: tuple[httpx.AsyncClient, ScriptedRunner]) -> None:
    client, _ = stack
    for method, path in [("GET", "/studio/info"), ("GET", "/studio/conversations"), ("POST", "/studio/conversations")]:
        assert (await client.request(method, path, json={})).status_code == 401, path
    client.cookies.set("gm_session", "forged")
    assert (await client.get("/studio/conversations")).status_code == 401
    chat = await client.post("/studio/chat", json={"owner": WRITER_OWNER, "messages": [], "conversation": "x"})
    assert chat.status_code == 401


@pytest.mark.parametrize("action", ["chat", "write"])
async def test_a_writer_turn_requires_a_tab_owner(stack: tuple[httpx.AsyncClient, ScriptedRunner], action: str) -> None:
    client, runner = stack
    signed_in(client)
    conversation = (await client.post("/studio/conversations", json={})).json()["id"]
    try:
        response = await client.post(
            f"/studio/{action}",
            json={"conversation": conversation, "messages": [{"role": "user", "content": "Hello."}]},
        )
        assert response.status_code == 422
        assert response.json()["detail"] == "The Writer needs a tab ID. Reload this page and try again."
        assert not runner.seen
    finally:
        await client.delete(f"/studio/conversations/{conversation}")


async def test_only_one_tab_can_start_the_first_turn(
    stack: tuple[httpx.AsyncClient, ScriptedRunner], monkeypatch: pytest.MonkeyPatch
) -> None:
    client, runner = stack
    signed_in(client)
    conversation = (await client.post("/studio/conversations", json={})).json()["id"]
    choosing = asyncio.Event()
    release = asyncio.Event()
    model = studio_app.chat_model

    async def pause_choice(
        request: Request, settings: Settings, body: studio_app.ChatRequest, entry: Conversation
    ) -> ModelChoice:
        if str(body.owner) == WRITER_OWNER:
            choosing.set()
            await release.wait()
        return await model(request, settings, body, entry)

    monkeypatch.setattr(studio_app, "chat_model", pause_choice)
    body = {"conversation": conversation, "messages": [{"role": "user", "content": "First message."}]}
    first = asyncio.create_task(client.post("/studio/chat", json=body | {"owner": WRITER_OWNER}))
    try:
        await asyncio.wait_for(choosing.wait(), timeout=3)
        second = await client.post("/studio/write", json=body | {"owner": "7b29ccf2-e60d-4cc2-9819-a4a2a62b177e"})
        assert second.status_code == 409
        assert (
            second.json()["detail"] == "Wait for the Writer to finish in the other tab before sending a message here."
        )
    finally:
        release.set()
        answer = await first
        await client.delete(f"/studio/conversations/{conversation}")
    assert answer.status_code == 200
    assert len(runner.seen) == 1


async def test_a_conversation_is_kept_with_what_the_agent_did(stack: tuple[httpx.AsyncClient, ScriptedRunner]) -> None:
    client, runner = stack
    signed_in(client)
    assert (await client.get("/studio/info")).json()["tools"] == ["lore", "draft"]
    conversation = (await client.post("/studio/conversations", json={})).json()
    assert conversation["title"] == "New conversation"

    body = {
        "conversation": conversation["id"],
        "owner": WRITER_OWNER,
        "messages": [{"role": "user", "content": [{"type": "text", "text": "Draft a theme about a spice shortage."}]}],
        "tools": {},
        "runConfig": {},
    }
    response = await client.post("/studio/chat", json=body)
    assert response.status_code == 200
    stream = response.text
    # assistant-ui's data stream: text deltas, tool calls with their arguments, tool results
    assert '0:"Looking at the lore. "' in stream
    # the model's thinking is shown as it happens, and not kept with the turn
    assert "The lore first, then a draft." in stream
    assert '"toolName":"draft"' in stream.replace(" ", "")
    assert "draft the-spice-shortage-k3f9 saved" in stream
    assert "Saved a draft theme" in stream

    detail = (await client.get(f"/studio/conversations/{conversation['id']}")).json()
    assert detail["conversation"]["title"] == "Draft a theme about a spice shortage."
    user, assistant = detail["messages"]
    assert (user["role"], user["text"]) == ("user", "Draft a theme about a spice shortage.")
    assert assistant["text"] == "Looking at the lore. Saved a draft theme: The Spice Shortage."
    assert "The lore first" not in json.dumps(assistant)
    assert detail["conversation"]["choice"] is None
    assert [part["type"] for part in assistant["parts"]] == ["tool-call", "tool-result", "tool-call", "tool-result"]
    assert assistant["parts"][2]["args"] == {"kind": "theme", "title": "The Spice Shortage"}

    # the next turn gives the agent the stored history, not what the browser sends
    body["messages"] = [{"role": "user", "content": "Make it darker."}]
    await client.post("/studio/chat", json=body)
    history, prompt = runner.seen[-1]
    assert prompt == "Make it darker."
    assert [(turn.role, turn.text[:20]) for turn in history] == [
        ("user", "Draft a theme about "),
        ("assistant", "Looking at the lore."),
    ]

    listed = (await client.get("/studio/conversations")).json()
    assert conversation["id"] in [item["id"] for item in listed]
    assert (await client.delete(f"/studio/conversations/{conversation['id']}")).json() == {"deleted": True}
    assert (await client.get(f"/studio/conversations/{conversation['id']}")).status_code == 404


async def test_a_run_uses_the_live_version_of_its_jobs_prompt_and_records_it(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    signed_in(client)
    built = (await client.get("/studio/prompts")).json()
    assert [p["slot"] for p in built] == ["job:chat", "job:story", "job:arc", "job:review"]
    story = next(p for p in built if p["job"] == "story")
    assert story["text"] == builtin_prompt("this server")
    assert story["hash"] == hashlib.sha256(story["text"].encode()).hexdigest()[:16]
    conversation = (await client.post("/studio/conversations", json={"title": "Prompts"})).json()

    async def ask(job: str) -> None:
        body = {
            "owner": WRITER_OWNER,
            "conversation": conversation["id"],
            "job": job,
            "messages": [{"role": "user", "content": "Go."}],
        }
        assert (await client.post("/studio/chat", json=body)).status_code == 200

    # nothing live: the built-in one, and the run's row says so
    LIVE.clear()
    await ask("story")
    assert runner.instructions[-1] is None
    # a person made version 2 of the story job's prompt live: the next story run uses it, a chat run does not
    LIVE["story"] = (2, "Write every story as a ballad.")
    await ask("story")
    assert runner.instructions[-1] == "Write every story as a ballad."
    await ask("chat")
    assert runner.instructions[-1] is None
    # the game master service cannot be asked: the built-in one, said in the row
    PROMPTS_DOWN.append(True)
    try:
        await ask("story")
    finally:
        PROMPTS_DOWN.clear()
        LIVE.clear()
    assert runner.instructions[-1] is None
    runs = next(p for p in (await client.get("/studio/prompts")).json() if p["job"] == "story")["runs"]
    assert [r["prompt"] for r in runs[:3]] == [
        "built-in (the live one could not be read: HTTPStatusError)",
        "v2",
        "built-in",
    ]


async def test_a_run_is_given_the_lessons_of_its_job_and_records_them(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    signed_in(client)
    conversation = (await client.post("/studio/conversations", json={"title": "Lessons"})).json()
    LESSONS["story"] = [(1, "Players here are new: say where the shuttleport is."), (4, "Keep scenes short.")]
    try:
        body = {
            "owner": WRITER_OWNER,
            "conversation": conversation["id"],
            "job": "story",
            "messages": [{"role": "user", "content": "Go."}],
        }
        assert (await client.post("/studio/chat", json=body)).status_code == 200
        assert runner.lessons[-1] == ["Players here are new: say where the shuttleport is.", "Keep scenes short."]
        # a lesson retired is no longer given: the next run has none
        LESSONS["story"] = []
        assert (await client.post("/studio/chat", json=body)).status_code == 200
        assert runner.lessons[-1] == []
    finally:
        LESSONS.clear()
    runs = next(p for p in (await client.get("/studio/prompts")).json() if p["job"] == "story")["runs"]
    assert [r["prompt"] for r in runs[:2]] == ["built-in", "built-in; lessons 1, 4"]


async def test_a_failing_agent_is_reported_and_the_turn_is_still_stored(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    signed_in(client)
    runner.fail = True
    conversation = (await client.post("/studio/conversations", json={"title": "Failing"})).json()
    body = {"owner": WRITER_OWNER, "conversation": conversation["id"], "messages": [{"role": "user", "content": "Go."}]}
    response = await client.post("/studio/chat", json=body)
    assert response.status_code == 200
    assert "the model went away" in response.text
    messages = (await client.get(f"/studio/conversations/{conversation['id']}")).json()["messages"]
    assert "(The authoring agent stopped: RuntimeError: the model went away)" in messages[1]["text"]
    await client.delete(f"/studio/conversations/{conversation['id']}")


async def test_the_page_a_person_has_open_reaches_the_turn_as_data(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """#481 step 2: the page's route and what it shows travel with the request; one past its bounds is refused."""
    client, runner = stack
    signed_in(client)
    conversation = (await client.post("/studio/conversations", json={"title": "A page"})).json()
    page = {
        "route": "/stories",
        "shows": [{"part": "list", "name": "list", "value": "rows 1-3 of 3, page 1 of 1"}],
        "tools": [],
    }
    body = {
        "owner": WRITER_OWNER,
        "conversation": conversation["id"],
        "messages": [{"role": "user", "content": "Where am I?"}],
        "page": page,
    }
    assert (await client.post("/studio/chat", json=body)).status_code == 200
    got = runner.pages[-1]
    assert isinstance(got, PageState)
    assert got.info.name == "Stories"
    assert got.shows[0].value == "rows 1-3 of 3, page 1 of 1"
    # without a page the turn is given none
    body.pop("page")
    assert (await client.post("/studio/chat", json=body)).status_code == 200
    assert runner.pages[-1] is None
    # more than the page may send, or what is not a page, is refused whole
    for wrong in (
        page | {"shows": [page["shows"][0]] * 21},
        page | {"route": "stories"},
        page | {"route": "/nowhere"},
        page | {"shows": [{"part": "chat", "name": "x", "value": ""}]},
        page | {"tools": ["x" * 41]},
        page | {"entry": "<page_shown>"},
    ):
        refused = await client.post("/studio/chat", json=body | {"page": wrong})
        assert refused.status_code == 422
    await client.delete(f"/studio/conversations/{conversation['id']}")


async def test_a_refused_request_says_where_and_why_never_what_was_sent(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """#481 S5: half of an emoji, or a value too long, is refused with a 422 that does not say the input back."""
    client, _ = stack
    signed_in(client)
    conversation = (await client.post("/studio/conversations", json={"title": "Refused"})).json()
    secret = "a-made-up-password-0000 " + "y" * 400
    for value in (secret, "half an emoji \\ud83d"):
        raw = (
            '{"owner": "'
            + WRITER_OWNER
            + '", "conversation": "'
            + conversation["id"]
            + '", "messages": [{"role": "user", "content": "Hi"}],'
            ' "page": {"route": "/stories", "shows": [{"part": "list", "name": "list", "value": "' + value + '"}]}}'
        )
        refused = await client.post("/studio/chat", content=raw, headers={"content-type": "application/json"})
        assert refused.status_code == 422
        detail = refused.json()["detail"]
        assert detail
        assert all(set(problem) == {"loc", "msg", "type"} for problem in detail)
        assert "made-up-password" not in refused.text
        assert "half an emoji" not in refused.text
        assert ["body", "page", "shows", 0, "value"] in [problem["loc"] for problem in detail]
    await client.delete(f"/studio/conversations/{conversation['id']}")


async def test_chat_refuses_an_unknown_conversation_and_an_empty_message(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, _ = stack
    signed_in(client)
    missing = await client.post("/studio/chat", json={"owner": WRITER_OWNER, "conversation": "nope", "messages": []})
    assert missing.status_code == 404
    conversation = (await client.post("/studio/conversations", json={})).json()
    empty = await client.post(
        "/studio/chat",
        json={
            "owner": WRITER_OWNER,
            "conversation": conversation["id"],
            "messages": [{"role": "user", "content": "  "}],
        },
    )
    assert empty.status_code == 422
    await client.delete(f"/studio/conversations/{conversation['id']}")


async def test_settings_keep_a_key_secret_and_give_each_job_its_model(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    assert (await client.get("/studio/settings")).status_code == 401
    client.cookies.set("gm_session", GOOD_COOKIE)
    # start from nothing, whatever an earlier test left
    for job in ("chat", "story", "arc", "answer"):
        await client.delete(f"/studio/settings/jobs/{job}")
    await client.put("/studio/settings/providers/anthropic", json={"clear_key": True})

    first = (await client.get("/studio/settings")).json()
    assert [p["id"] for p in first["providers"]] == ["anthropic", "openai", "xai", "compatible", "ollama"]
    assert {j["job"]: j["source"] for j in first["jobs"]} == {
        "chat": "environment",
        "story": "environment",
        "arc": "environment",
        "suggest": "environment",
        "voice": "environment",
        "answer": "environment",
        "news": "environment",
        "review": "environment",
    }
    assert first["elsewhere"][0][0].startswith("A character of a scene")
    # no runner key of its own (#283): the page says the author token is also the runner's, and what to set
    assert len(first["warnings"]) == 1
    assert "GM_RUNNER_KEY" in first["warnings"][0]

    key = "sk-ant-api03-abcdefghijklmnop"
    saved = (
        await client.put("/studio/settings/providers/anthropic", json={"api_key": key, "password": WEB_PASSWORD})
    ).json()
    anthropic = next(p for p in saved["providers"] if p["id"] == "anthropic")
    assert (anthropic["has_key"], anthropic["key_hint"]) == (True, "…mnop")
    assert anthropic["key_source"] == "settings"
    assert key not in json.dumps(saved)
    # another change keeps the key that is set
    kept = (await client.put("/studio/settings/providers/anthropic", json={})).json()
    assert next(p for p in kept["providers"] if p["id"] == "anthropic")["has_key"] is True
    bad = await client.put("/studio/settings/providers/ollama", json={"base_url": "ollama:11434"})
    assert bad.status_code == 422

    body = {"provider": "anthropic", "model": "claude-sonnet-5-5", "effort": "high"}
    chosen = (await client.put("/studio/settings/jobs/story", json=body)).json()
    story = next(j for j in chosen["jobs"] if j["job"] == "story")
    assert (story["provider"], story["model"], story["effort"], story["source"], story["ready"]) == (
        "anthropic",
        "claude-sonnet-5-5",
        "high",
        "settings",
        True,
    )
    assert next(j for j in chosen["jobs"] if j["job"] == "arc")["source"] == "environment"
    refused = await client.put(
        "/studio/settings/jobs/chat",
        json={"provider": "ollama", "model": "qwen3:14b", "effort": "max"},
    )
    assert refused.status_code == 422

    # a turn is run with the model of what the person is making
    conversation = (await client.post("/studio/conversations", json={})).json()["id"]
    message = [{"role": "user", "content": [{"type": "text", "text": "A story about Pell's debt."}]}]
    await client.post(
        "/studio/chat", json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "job": "story"}
    )
    await client.post("/studio/chat", json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message})
    assert runner.models[-2] == ("story", "anthropic", "claude-sonnet-5-5", "high")
    # with no model named in the server's variables, a job runs its recommended Claude model at low effort
    assert runner.models[-1] == ("chat", "anthropic", "claude-sonnet-5-5", "low")

    # with the key set, each job is offered its recommended model; a model known to be too small is marked
    offered = {j["job"]: j for j in chosen["jobs"]}
    assert offered["answer"]["recommended"] == {"provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low"}
    assert offered["arc"]["recommended"] == {"provider": "anthropic", "model": "claude-sonnet-5-5", "effort": "low"}
    assert offered["answer"]["warning"] is None
    small = (
        await client.put(
            "/studio/settings/jobs/answer", json={"provider": "ollama", "model": "qwen3:14b", "effort": "default"}
        )
    ).json()
    answer = next(j for j in small["jobs"] if j["job"] == "answer")
    assert answer["warning"].startswith("Known to be too small for this job: qwen3 14b")
    await client.delete("/studio/settings/jobs/answer")

    await client.delete("/studio/settings/jobs/story")
    await client.put("/studio/settings/providers/anthropic", json={"clear_key": True})
    cleared = (await client.get("/studio/settings")).json()
    assert next(p for p in cleared["providers"] if p["id"] == "anthropic")["has_key"] is False


async def test_an_agent_answered_in_game_has_a_model_of_its_own(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, _ = stack
    client.cookies.set("gm_session", GOOD_COOKIE)
    for role in ("support", "gamemaster", "staff", "kiosk"):
        await client.delete(f"/studio/settings/agents/{role}")
    await client.put(
        "/studio/settings/jobs/answer", json={"provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low"}
    )
    first = (await client.get("/studio/settings")).json()
    # every agent follows the answer job until it is given a model of its own: an upgrade changes no model
    assert [(a["role"], a["own"], a["model"]) for a in first["agents"]] == [
        ("support", False, "claude-haiku-5-5"),
        ("gamemaster", False, "claude-haiku-5-5"),
        ("staff", False, "claude-haiku-5-5"),
    ]
    body = {"provider": "anthropic", "model": "claude-sonnet-5-5", "effort": "low"}
    saved = (await client.put("/studio/settings/agents/gamemaster", json=body)).json()
    agents = {a["role"]: a for a in saved["agents"]}
    assert (agents["gamemaster"]["own"], agents["gamemaster"]["model"], agents["gamemaster"]["priced"]) == (
        True,
        "claude-sonnet-5-5",
        True,
    )
    assert (agents["support"]["own"], agents["support"]["model"]) == (False, "claude-haiku-5-5")
    # the agent's row is not a job: the jobs are as they were
    assert {j["job"] for j in saved["jobs"]} == {"chat", "story", "arc", "suggest", "voice", "answer", "news", "review"}
    # an agent of another driver can be given one too, and is listed after the three
    other = (
        await client.put("/studio/settings/agents/kiosk", json={"provider": "anthropic", "model": "x", "effort": "low"})
    ).json()
    assert [a["role"] for a in other["agents"]] == ["support", "gamemaster", "staff", "kiosk"]
    assert next(a for a in other["agents"] if a["role"] == "kiosk")["priced"] is False
    # a role is a word; an effort the provider does not take is refused
    assert (await client.put("/studio/settings/agents/Game%20Master", json=body)).status_code == 422
    bad = {"provider": "xai", "model": "grok-4.3", "effort": "max"}
    assert (await client.put("/studio/settings/agents/staff", json=bad)).status_code == 422
    # without its own, it follows the job again
    cleared = (await client.delete("/studio/settings/agents/gamemaster")).json()
    assert next(a for a in cleared["agents"] if a["role"] == "gamemaster")["own"] is False
    await client.delete("/studio/settings/agents/kiosk")
    await client.delete("/studio/settings/jobs/answer")
    client.cookies.clear()
    assert (await client.put("/studio/settings/agents/gamemaster", json=body)).status_code == 401


async def test_a_provider_key_or_address_asks_for_the_password_again(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, _ = stack
    signed_in(client)
    await client.put("/studio/settings/providers/openai", json={"clear_key": True})
    await client.put("/studio/settings/providers/compatible", json={"base_url": "", "clear_key": True})

    def has_key(view: object) -> bool:
        assert isinstance(view, dict)
        providers = view["providers"]
        assert isinstance(providers, list)
        return next(p for p in providers if p["id"] == "openai")["has_key"]

    key = "sk-proj-abcdefghijklmnop"
    asked = await client.put("/studio/settings/providers/openai", json={"api_key": key})
    assert asked.status_code == 403
    assert asked.json() == {"detail": {"error": "Type the password again.", "again": True}}
    wrong = await client.put("/studio/settings/providers/openai", json={"api_key": key, "password": "nope"})
    assert wrong.status_code == 403
    assert has_key((await client.get("/studio/settings")).json()) is False
    # a new address is asked again too: every request with the key would go there
    moved = await client.put("/studio/settings/providers/compatible", json={"base_url": "http://elsewhere:8000/v1"})
    assert moved.status_code == 403
    # what cannot hand a turn to another program is not asked: clearing a key, the address it has
    assert (await client.put("/studio/settings/providers/openai", json={"clear_key": True})).status_code == 200
    assert (await client.put("/studio/settings/providers/compatible", json={"base_url": ""})).status_code == 200
    saved = await client.put("/studio/settings/providers/openai", json={"api_key": key, "password": WEB_PASSWORD})
    assert saved.status_code == 200
    assert has_key(saved.json()) is True
    assert key not in saved.text

    # whether it is reached at its own, standard endpoint, as a yes or no (#481): the Writer proposes a job's model on
    # it only then. Sent to another address it may be a model on the person's own machine, and nothing of the address
    # or the key goes with the answer's yes or no
    def hosted(view: object) -> dict[str, bool]:
        assert isinstance(view, dict)
        providers = view["providers"]
        assert isinstance(providers, list)
        return {p["id"]: p["hosted"] for p in providers}

    assert hosted(saved.json()) == {
        "anthropic": True,
        "openai": True,
        "xai": True,
        "compatible": False,
        "ollama": False,
    }
    custom = await client.put(
        "/studio/settings/providers/openai", json={"base_url": "http://elsewhere:8000/v1", "password": WEB_PASSWORD}
    )
    assert custom.status_code == 200
    assert hosted(custom.json())["openai"] is False
    standard = await client.put("/studio/settings/providers/openai", json={"base_url": ""})
    assert hosted(standard.json())["openai"] is True

    # an open deployment never saves one, and says what to set instead
    CORE_OPEN.append(True)
    try:
        refused = await client.put("/studio/settings/providers/openai", json={"api_key": key, "password": WEB_PASSWORD})
        assert refused.status_code == 403
        assert refused.json()["detail"]["open"] is True
        assert "STUDIO_MODEL_API_KEY" in refused.json()["detail"]["error"]
    finally:
        CORE_OPEN.clear()
    await client.put("/studio/settings/providers/openai", json={"clear_key": True})


async def test_the_chat_chooses_the_model_for_its_conversation(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    signed_in(client)
    key = {"api_key": "sk-ant-api03-abcdefghijklmnop", "password": WEB_PASSWORD}
    await client.put("/studio/settings/providers/anthropic", json=key)
    await client.put("/studio/settings/providers/ollama", json={"base_url": ""})
    shown = (await client.get("/studio/settings")).json()
    assert {p["id"]: p["thinking"] for p in shown["providers"]}["anthropic"] is True
    assert {p["id"]: p["thinking"] for p in shown["providers"]}["openai"] is False

    conversation = (await client.post("/studio/conversations", json={})).json()["id"]
    message = [{"role": "user", "content": "A story about a debt."}]
    choice = {"job": "story", "provider": "anthropic", "model": "claude-opus-5-5", "effort": "max", "thinking": "on"}
    response = await client.post(
        "/studio/chat",
        json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "choice": choice},
    )
    assert response.status_code == 200
    assert runner.models[-1] == ("story", "anthropic", "claude-opus-5-5", "max")
    assert runner.thinking[-1] == "on"
    # the choice is kept with the conversation, for the page to show when it is opened again
    detail = (await client.get(f"/studio/conversations/{conversation}")).json()
    assert detail["conversation"]["choice"] == choice
    listed = next(c for c in (await client.get("/studio/conversations")).json() if c["id"] == conversation)
    assert listed["choice"] == choice

    # what a provider cannot take, or one that is not set up, is refused with a sentence and nothing is run
    runs = len(runner.models)
    for bad, words in [
        ({**choice, "effort": "xhigh", "provider": "openai"}, "takes effort"),
        ({**choice, "provider": "openai", "effort": "high"}, "has no switch for thinking"),
        ({**choice, "provider": "ollama", "effort": "default", "thinking": "default"}, "has no address"),
    ]:
        refused = await client.post(
            "/studio/chat",
            json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "choice": bad},
        )
        assert refused.status_code == 422, bad
        assert words in refused.json()["detail"]
    assert len(runner.models) == runs
    assert (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"] == choice

    await client.delete(f"/studio/conversations/{conversation}")
    await client.put("/studio/settings/providers/anthropic", json={"clear_key": True})


async def model_use(since: datetime) -> set[tuple[str, str, str, str]]:
    """The runs kept since a time, as the Model use page adds them up: job, provider, model and effort."""
    assert DATABASE_URL
    async with Database.open(DATABASE_URL) as database:
        return {(s.job, s.provider, s.model, s.effort) for s in await database.usage_sums(since)}


async def test_one_conversation_switches_provider_model_effort_and_thinking(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """Issue #190: the chat's choice, from the Settings default to two providers, kept and counted under the job."""
    client, runner = stack
    signed_in(client)
    since = datetime.now(UTC) - timedelta(seconds=5)
    key = {"api_key": "sk-ant-api03-abcdefghijklmnop", "password": WEB_PASSWORD}
    await client.put("/studio/settings/providers/anthropic", json=key)
    address = {"base_url": "http://other.invalid/v1", "password": WEB_PASSWORD}
    assert (await client.put("/studio/settings/providers/compatible", json=address)).status_code == 200
    default = {"provider": "anthropic", "model": "claude-sonnet-5-5", "effort": "low"}
    assert (await client.put("/studio/settings/jobs/chat", json=default)).status_code == 200
    message = [{"role": "user", "content": "Which cities have a cloning facility?"}]

    # a new conversation holds no choice: its first turn runs on the chat job's model from Settings
    conversation = (await client.post("/studio/conversations", json={})).json()["id"]
    assert (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"] is None
    assert (
        await client.post(
            "/studio/chat", json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message}
        )
    ).is_success
    assert runner.models[-1] == ("chat", "anthropic", "claude-sonnet-5-5", "low")
    assert (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"] is None

    # the person changes the model, the effort and thinking in the chat
    claude = {"job": "chat", "provider": "anthropic", "model": "claude-haiku-5-5", "effort": "medium", "thinking": "on"}
    sent = await client.post(
        "/studio/chat",
        json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "choice": claude},
    )
    assert sent.is_success
    assert (runner.models[-1], runner.thinking[-1]) == (("chat", "anthropic", "claude-haiku-5-5", "medium"), "on")

    # then the provider, in the same conversation: its own model, an effort it takes, and no thinking switch
    other = {
        "job": "chat",
        "provider": "compatible",
        "model": " made-up-model ",
        "effort": "high",
        "thinking": "default",
    }
    sent = await client.post(
        "/studio/chat", json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "choice": other}
    )
    assert sent.is_success
    assert (runner.models[-1], runner.thinking[-1]) == (("chat", "compatible", "made-up-model", "high"), "default")

    # opened again, the conversation holds the last choice as it ran; another new one starts from Settings again
    reopened = (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"]
    assert reopened == other | {"model": "made-up-model"}
    fresh = (await client.post("/studio/conversations", json={})).json()["id"]
    assert (await client.get(f"/studio/conversations/{fresh}")).json()["conversation"]["choice"] is None

    # every run is counted under the job, with the model and the effort it ran on
    assert {
        ("chat", "anthropic", "claude-sonnet-5-5", "low"),
        ("chat", "anthropic", "claude-haiku-5-5", "medium"),
        ("chat", "compatible", "made-up-model", "high"),
    } <= await model_use(since)

    # a choice the page never offers is refused by the service with one sentence, and nothing runs or is kept
    runs = len(runner.models)
    for bad in [
        other | {"provider": "made-up-provider"},
        other | {"model": "  "},
        other | {"effort": "max"},
        other | {"thinking": "on"},
        other | {"job": "review"},
    ]:
        refused = await client.post(
            "/studio/chat",
            json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "choice": bad},
        )
        assert refused.status_code == 422, bad
        assert isinstance(refused.json()["detail"], str), refused.json()
    no_job = await client.post(
        "/studio/chat", json={"owner": WRITER_OWNER, "conversation": conversation, "messages": message, "job": "voice"}
    )
    assert no_job.status_code == 422
    assert "no other job" in no_job.json()["detail"]
    assert len(runner.models) == runs
    assert (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"] == reopened

    for made in (conversation, fresh):
        await client.delete(f"/studio/conversations/{made}")
    await client.delete("/studio/settings/jobs/chat")
    await client.put("/studio/settings/providers/compatible", json={"base_url": ""})
    await client.put("/studio/settings/providers/anthropic", json={"clear_key": True})


def test_a_model_failure_is_explained_for_a_person() -> None:
    unreadable = explain(
        RuntimeError("error parsing tool call: raw='{kind: arc' err=invalid character (status code: 500)")
    )
    assert "could not be read" in unreadable
    assert "raw=" not in unreadable
    assert explain(ValueError("no such model")) == "ValueError: no such model"
    assert len(explain(RuntimeError("x" * 5000))) < 340


def test_a_turn_is_remembered_with_the_drafts_it_saved() -> None:
    saved = 'draft what-pell-owes-k3f9 saved (story, version 2): "What Pell Owes". Every creature was checked.'
    parts: list[JsonValue] = [
        {"type": "tool-call", "id": "a", "name": "draft", "args": {}},
        {"type": "tool-result", "id": "a", "result": "error: the story is not complete", "isError": True},
        {"type": "tool-result", "id": "b", "result": saved, "isError": False},
    ]
    assert drafts_saved(parts) == ['story "What Pell Owes", id what-pell-owes-k3f9, version 2']
    again = remembered("Saved.", parts)
    assert again.startswith("Saved.\n\n(Drafts saved in that turn: story")
    assert "save it again with its id" in again
    assert remembered("Nothing to save.", []) == "Nothing to save."


def test_a_turn_without_words_still_tells_the_person_what_happened() -> None:
    saved = 'draft what-pell-owes-k3f9 saved (story, version 1): "What Pell Owes".'
    assert "It saved: story" in closing_words([{"type": "tool-result", "id": "b", "result": saved, "isError": False}])
    refused: list[JsonValue] = [
        {"type": "tool-result", "id": "b", "result": "error: no such creature", "isError": True}
    ]
    assert closing_words(refused).endswith("Its last tool said: error: no such creature")
    assert "did nothing" in closing_words([])


def test_last_user_text_reads_text_parts_only() -> None:
    messages = [
        ChatMessage(role="user", content="first"),
        ChatMessage(role="assistant", content=[Part(type="text", text="an answer")]),
        ChatMessage(
            role="user", content=[Part(type="text", text="second"), Part(type="file"), Part(type="text", text="line")]
        ),
    ]
    assert last_user_text(messages) == "second\nline"
    assert last_user_text([]) == ""
    assert json.loads(ChatMessage(role="user", content="x").model_dump_json())["content"] == "x"


async def test_with_no_operator_password_everyone_is_the_operator() -> None:
    """The game master service decides: when it runs open, the studio needs no cookie either."""
    assert DATABASE_URL
    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core")
    open_core = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"signedIn": True, "auth": False}))
    )
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, runner=ScriptedRunner(), database=database, core=open_core)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            assert (await client.get("/studio/info")).status_code == 200


async def test_the_application_runs_a_turn_and_keeps_its_use_with_the_name_and_the_turn() -> None:
    """The runner as the application starts it: a turn from the service, a model that cannot be reached."""
    assert DATABASE_URL
    handed: list[int] = []
    ends: dict[str, dict[str, object]] = {}

    def handle(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/runner/claim":
            if handed:
                return httpx.Response(204)
            handed.append(1)
            turn = {
                "n": 4100,
                "name": "Support",
                "mode": "support",
                "player": "kira",
                "text": "my datapad is gone",
                "system": "You answer tells in game as Support.",
                "token": "swgt_made_up",
            }
            return httpx.Response(200, json={"turn": turn})
        if path.endswith("/end"):
            ends[path] = json.loads(request.content)
            return httpx.Response(200, json={"state": "failed"})
        if path.startswith("/runner/turns/"):
            return httpx.Response(200, json={"state": "running"})
        return httpx.Response(200, json={"signedIn": True})

    async def no_tools(token: str) -> tuple[list[object], Callable[[], None]]:
        del token
        return [], lambda: None

    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core")
    core = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    async with Database.open(DATABASE_URL) as database:
        # the model of the job: a local server where nothing listens
        await database.save_job("answer", "ollama", "nothing-listens-here", "default")
        await database.save_provider("ollama", "http://nowhere.invalid:11434", None)
        app = create_app(settings, runner=ScriptedRunner(), database=database, core=core, turn_tools=no_tools)
        try:
            async with app.router.lifespan_context(app):
                for _ in range(200):
                    if ends:
                        break
                    await asyncio.sleep(0.05)
        finally:
            await database.clear_job("answer")
            await database.save_provider("ollama", None, None)
        assert list(ends) == ["/runner/turns/4100/end"]
        end = ends["/runner/turns/4100/end"]
        assert (end["state"], end["model"]) == ("failed", "ollama nothing-listens-here")
        assert (
            "ConnectError" in str(end["why"]) or "nodename" in str(end["why"]) or "resolve" in str(end["why"]).lower()
        )
        # its use is kept as a failed run of the job, with the name and the turn
        assert (await database.latest_runs())["answer"][0][1] is not None
        assert await database.turn_runs(4100) == [("Support", "answer", False)]


async def test_a_service_with_no_author_mode_gets_no_authoring_agent_and_says_so_once(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A Core3 stack (#297): the Studio starts quietly, its Settings page has only this stack's jobs."""
    assert DATABASE_URL
    asked: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.path)
        if request.url.path == "/runner/jobs":
            assert request.headers.get("authorization") == f"Bearer {'r' * 32}"
            return httpx.Response(200, json={"jobs": ["answer"]})
        if request.url.path == "/mcp":
            return httpx.Response(500, json={"error": "no author token here"})
        return httpx.Response(200, json={"signedIn": True})

    settings = Settings(
        database_url=DATABASE_URL,
        mcp_token=SecretStr("t" * 32),
        runner_key=SecretStr("r" * 32),
        core_url="http://core",
        runner=False,
    )
    caplog.set_level("INFO")
    async with Database.open(DATABASE_URL) as database:
        # no runner given: the Studio's own authoring agent, which must not try the service's /mcp
        app = create_app(settings, database=database, core=httpx.AsyncClient(transport=httpx.MockTransport(handle)))
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            client.cookies.set("gm_session", GOOD_COOKIE)
            view = (await client.get("/studio/settings")).json()
            info = (await client.get("/studio/info")).json()
            health = (await client.get("/studio/health")).json()
    assert "/mcp" not in asked
    # one line says why, and nothing is logged as an error
    said = [r for r in caplog.records if "authoring agent is not connected" in r.getMessage()]
    assert len(said) == 1
    assert said[0].levelname == "INFO"
    assert not [
        r for r in caplog.records if r.levelno >= logging.WARNING and r.name.startswith(("studio", "strands", "mcp"))
    ]
    # the Settings page: only the jobs this stack has, and a sentence for the rest
    assert [job["job"] for job in view["jobs"]] == ["answer"]
    assert view["jobs_note"].startswith("This server uses these jobs: Answering a player in game.")
    assert "Writers' room chat, Writing a story, Writing an arc, Suggesting a value for one field" in view["jobs_note"]
    assert info["ready"] is False
    assert "no author mode" in info["problem"]
    assert health["ok"] is True


async def test_a_service_that_says_nothing_about_its_jobs_shows_every_job() -> None:
    """A service from before #297, or one not up yet: every job, and no sentence."""
    assert DATABASE_URL
    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core", runner=False)
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, runner=ScriptedRunner(), database=database, core=core_service())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            view = (await signed_in(client).get("/studio/settings")).json()
    # every job the Studio has, in the order of the Settings page: `suggest` is the form's Suggest button (#433)
    assert [job["job"] for job in view["jobs"]] == [
        "chat",
        "story",
        "arc",
        "suggest",
        "voice",
        "answer",
        "news",
        "review",
    ]
    assert view["jobs_note"] == ""


async def test_a_service_that_starts_after_the_studio_is_asked_again_before_the_agent_connects(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The service is not up when the Studio starts (#297): asked again, and no agent connects where it has none."""
    assert DATABASE_URL
    monkeypatch.setattr("studio.app.JOBS_ASKED_EVERY_S", 0.01)
    asked: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.path)
        if request.url.path == "/runner/jobs":
            # down for the first two asks, as a service that is still starting
            if asked.count("/runner/jobs") <= 2:
                return httpx.Response(503, json={"error": "starting"})
            return httpx.Response(200, json={"jobs": ["answer"]})
        return httpx.Response(200, json={"signedIn": True})

    settings = Settings(
        database_url=DATABASE_URL,
        mcp_token=SecretStr("t" * 32),
        runner_key=SecretStr("r" * 32),
        core_url="http://core",
        runner=False,
    )
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, database=database, core=httpx.AsyncClient(transport=httpx.MockTransport(handle)))
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            for _ in range(200):
                if app.state.jobs is not None and not (await client.get("/studio/health")).json()["agent"]:
                    break
                await asyncio.sleep(0.01)
            client.cookies.set("gm_session", GOOD_COOKIE)
            view = (await client.get("/studio/settings")).json()
    assert asked.count("/runner/jobs") == 3
    assert "/mcp" not in asked
    assert [job["job"] for job in view["jobs"]] == ["answer"]
