"""A character's one line: what the model is told, what is kept of its answer, and who may ask."""

import os
from collections.abc import AsyncGenerator, AsyncIterator, Sequence

import httpx
import pytest
from pydantic import SecretStr

from studio.agent import ChatEvent, RunnerInfo, Turn
from studio.app import create_app
from studio.config import Settings
from studio.db import Database
from studio.models import ModelChoice
from studio.voice import LINE_MAX, VoiceLine, VoiceRequest, asked, clean, instructions

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
TOKEN = "t" * 32

REQUEST = VoiceRequest(
    character="Vess Tarkin",
    about="A moisture farmer. Nervous. Owes a smuggler money.",
    world="Raiders are hitting the farms around Anchorhead.",
    place="Anchorhead, by the well",
    player="Pell",
    text="Who is paying the raiders?",
    said=[VoiceLine(who="Pell", text="Hello there."), VoiceLine(who="Vess Tarkin", text="Keep your voice down.")],
)


def test_the_model_is_told_who_it_is_and_what_is_true() -> None:
    system = instructions(REQUEST)
    assert system.startswith("You are Vess Tarkin")
    assert "WHO YOU ARE\nA moisture farmer." in system
    assert "WHERE YOU ARE\nAnchorhead, by the well" in system
    assert "WHAT IS TRUE NOW\nRaiders are hitting the farms" in system
    assert f"at most {LINE_MAX} characters" in system
    # nothing is said about what is not known
    bare = instructions(VoiceRequest(character="A guard", player="Pell", text="Hello"))
    assert "WHO YOU ARE" not in bare
    assert "WHAT IS TRUE NOW" not in bare


def test_the_exchange_ends_on_what_was_just_said() -> None:
    assert asked(REQUEST) == (
        "Pell: Hello there.\nVess Tarkin: Keep your voice down.\nPell: Who is paying the raiders?\n\nVess Tarkin:"
    )


def test_an_answer_becomes_one_spoken_line() -> None:
    assert clean('<think>He is nervous.</think>\n"I do not know. Ask in Mos Eisley."', "Vess Tarkin") == (
        "I do not know. Ask in Mos Eisley."
    )
    assert clean("Vess Tarkin: Not here. *looks at the door* Later.", "Vess Tarkin") == "Not here. Later."
    # silence, however the model writes it
    assert clean("...", "Vess Tarkin") == ""
    assert clean(" … ", "Vess Tarkin") == ""
    assert clean("", "Vess Tarkin") == ""
    # a long answer ends on a sentence
    long = "I saw them ride out at dusk. " * 20
    cut = clean(long, "Vess Tarkin")
    assert len(cut) <= LINE_MAX
    assert cut.endswith("dusk.")


class NoRunner:
    """The chat is not part of these tests."""

    def info(self, choice: ModelChoice) -> RunnerInfo:
        return RunnerInfo(provider=choice.provider, model=choice.model, tools=[], ready=True)

    async def run(self, history: Sequence[Turn], prompt: str, choice: ModelChoice) -> AsyncIterator[ChatEvent]:
        del history, prompt, choice
        return
        yield


@pytest.fixture
async def studio() -> AsyncGenerator[tuple[httpx.AsyncClient, list[tuple[ModelChoice, str, str]]]]:
    if not DATABASE_URL:
        pytest.skip("set TEST_DATABASE_URL to run the studio's tests")
    asked_of_the_model: list[tuple[ModelChoice, str, str]] = []

    async def speaker(choice: ModelChoice, system: str, prompt: str) -> tuple[str, None]:
        asked_of_the_model.append((choice, system, prompt))
        if "FAIL" in prompt:
            raise RuntimeError("the model went away")
        return '"Vess Tarkin: Not here. They have ears in every cantina."', None

    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr(TOKEN), core_url="http://core")
    core = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"signedIn": True})))
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, database=database, core=core, speaker=speaker, runner=NoRunner())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client,
        ):
            yield client, asked_of_the_model


async def test_only_the_game_master_service_may_ask(
    studio: tuple[httpx.AsyncClient, list[tuple[ModelChoice, str, str]]],
) -> None:
    client, seen = studio
    body = REQUEST.model_dump()
    # a signed-in operator's browser is not the service
    assert (await client.post("/studio/voice", json=body)).status_code == 401
    assert (await client.post("/studio/voice", json=body, headers={"authorization": "Bearer wrong"})).status_code == 401
    assert seen == []

    answered = await client.post("/studio/voice", json=body, headers={"authorization": f"Bearer {TOKEN}"})
    assert answered.status_code == 200
    reply = answered.json()
    assert reply["line"] == "Not here. They have ears in every cantina."
    assert reply["model"]
    choice, system, prompt = seen[0]
    assert choice.job == "voice"
    assert system.startswith("You are Vess Tarkin")
    assert prompt.endswith("Vess Tarkin:")

    # a model that fails is a failure the caller sees, not a made-up line
    failed = await client.post(
        "/studio/voice",
        json={**body, "text": "FAIL"},
        headers={"authorization": f"Bearer {TOKEN}"},
    )
    assert failed.status_code == 502
