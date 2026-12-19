"""A headline in a bulletin's voice: what the model is told, what is kept of its answer, and who may ask."""

import os
from collections.abc import AsyncGenerator, AsyncIterator, Sequence

import httpx
import pytest
from pydantic import SecretStr
from strands.types.content import SystemContentBlock

from studio.agent import ChatEvent, RunnerInfo, Turn
from studio.app import create_app
from studio.config import Settings
from studio.db import Database
from studio.models import JOBS, ModelChoice
from studio.news import HEADLINE_MAX, NewsRequest, asked, clean, instructions

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
TOKEN = "t" * 32

REQUEST = NewsRequest(
    headline="Dravis was caught at the cantina. Kira and Tobin took part. Next in The Smuggler War: Aftermath.",
    place="tatooine",
    facts=["The arc: The Smuggler War", "The phase that ended: The raids", "Who took part: Kira and Tobin"],
)


def test_the_job_is_on_the_settings_page() -> None:
    assert JOBS["news"].label == "Writing the news"
    assert "waits" in JOBS["news"].help


def test_the_model_is_told_to_keep_the_news_and_add_nothing() -> None:
    system = instructions(REQUEST)
    assert "NewsNet bulletin read on tatooine" in system
    assert f"at most {HEADLINE_MAX} characters" in system
    assert "keep every name" in system
    assert "Add no fact" in system
    assert "- Who took part: Kira and Tobin" in system
    assert "every planet" in instructions(NewsRequest(headline="A fair opens."))
    assert asked(REQUEST).startswith("HEADLINE\nDravis was caught")


def test_an_answer_becomes_one_headline_or_nothing() -> None:
    assert clean('"Bulletin: Dravis caught in Mos Eisley cantina!"') == "Dravis caught in Mos Eisley cantina!"
    assert clean("<think>hmm</think>\nKira and Tobin\nbring Dravis in.") == "Kira and Tobin bring Dravis in."
    assert clean("") == ""
    # too long is not cut in the middle: nothing is offered instead
    assert clean("x" * (HEADLINE_MAX + 1)) == ""


class NoRunner:
    def info(self, choice: ModelChoice) -> RunnerInfo:
        return RunnerInfo(provider=choice.provider, model=choice.model, tools=[], ready=True)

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
        del history, prompt, choice
        return
        yield


@pytest.fixture
async def studio() -> AsyncGenerator[tuple[httpx.AsyncClient, list[tuple[ModelChoice, str, str]]]]:
    if not DATABASE_URL:
        pytest.skip("set TEST_DATABASE_URL to run the studio's tests")
    asked_of_the_model: list[tuple[ModelChoice, str, str]] = []

    async def speaker(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
        asked_of_the_model.append((choice, str(system), prompt))  # the news is one text
        if "FAIL" in prompt:
            raise RuntimeError("the model went away")
        return '"Bulletin: Smuggler Dravis taken at the cantina with help from Kira and Tobin."', None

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
    assert (await client.post("/studio/news", json=body)).status_code == 401
    assert (await client.post("/studio/news", json=body, headers={"authorization": "Bearer wrong"})).status_code == 401
    assert seen == []

    answered = await client.post("/studio/news", json=body, headers={"authorization": f"Bearer {TOKEN}"})
    assert answered.status_code == 200
    reply = answered.json()
    assert reply["text"] == "Smuggler Dravis taken at the cantina with help from Kira and Tobin."
    assert reply["model"]
    choice, system, prompt = seen[0]
    assert choice.job == "news"
    assert system.startswith("You write the NewsNet bulletin")
    assert prompt.endswith("BULLETIN:")

    # the call is counted on the Model use page under its job
    client.cookies.set("gm_session", "a-session")
    usage = await client.get("/studio/usage?days=7")
    assert usage.status_code == 200
    assert "Writing the news" in usage.text

    failed = await client.post(
        "/studio/news",
        json={**body, "headline": "FAIL"},
        headers={"authorization": f"Bearer {TOKEN}"},
    )
    assert failed.status_code == 502
