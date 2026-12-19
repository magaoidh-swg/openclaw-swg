"""What the models cost: the tokens of a run, the price arithmetic, models with no price, and what is kept."""

import os
from collections.abc import AsyncGenerator, AsyncIterable, AsyncIterator, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from psycopg import AsyncConnection
from pydantic import SecretStr
from strands import Agent
from strands.models import Model
from strands.types.content import SystemContentBlock
from test_app import WRITER_OWNER

from studio.agent import ChatEvent, RunnerInfo, TextDelta, Turn, Used
from studio.app import create_app
from studio.config import Settings
from studio.db import Database
from studio.models import ModelChoice
from studio.usage import (
    CACHE_READ_SHARE,
    CACHE_WRITE_SHARE,
    FREE,
    GROK_LONG,
    PRICES,
    PRICES_WRITTEN,
    ModelCall,
    Price,
    Sum,
    Tokens,
    cost,
    failing_jobs,
    price_of,
    summarise,
    tokens_from,
    tokens_of,
)

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
needs_database = pytest.mark.skipif(not DATABASE_URL, reason="set TEST_DATABASE_URL to run the studio's tests")
SERVICE_TOKEN = "t" * 32
SECRET_WORDS = "the paymaster hides at the old well"


class ScriptedModel(Model):
    """A model that answers each request with the next scripted text, and reports the usage scripted with it."""

    def __init__(self, script: Sequence[tuple[str, dict[str, int]]]) -> None:
        self._script = list(script)
        self.config: dict[str, Any] = {"model_id": "scripted"}

    def update_config(self, **model_config: Any) -> None:
        self.config.update(model_config)

    def get_config(self) -> dict[str, Any]:
        return self.config

    async def structured_output(self, *args: Any, **kwargs: Any) -> AsyncGenerator[dict[str, Any]]:
        del args, kwargs
        raise NotImplementedError
        yield {}

    async def stream(self, *args: Any, **kwargs: Any) -> AsyncIterable[Any]:
        del args, kwargs
        text, usage = self._script.pop(0)
        yield {"messageStart": {"role": "assistant"}}
        yield {"contentBlockStart": {"start": {}}}
        yield {"contentBlockDelta": {"delta": {"text": text}}}
        yield {"contentBlockStop": {}}
        yield {"messageStop": {"stopReason": "end_turn"}}
        yield {"metadata": {"usage": usage, "metrics": {"latencyMs": 5}}}


async def test_the_tokens_of_a_run_are_what_strands_counted() -> None:
    # two requests in one agent, as the authoring agent's turn makes (the prompt, then the closing message)
    model = ScriptedModel(
        [
            ("First.", {"inputTokens": 1200, "outputTokens": 300, "totalTokens": 1500}),
            ("Second.", {"inputTokens": 1700, "outputTokens": 50, "totalTokens": 1750}),
        ]
    )
    agent = Agent(model=model, callback_handler=None)
    result = await agent.invoke_async("one")
    assert tokens_from(result.metrics) == Tokens(requests=1, input=1200, output=300)
    await agent.invoke_async("two")
    # the agent's own count runs on across the turn: this is what a turn's row holds
    assert tokens_from(agent.event_loop_metrics) == Tokens(requests=2, input=2900, output=350)
    # an object that is no metrics at all gives nothing, and does not fail the run
    assert tokens_from(object()) == Tokens()


def test_cached_tokens_are_counted_once_whichever_way_the_provider_reports_them() -> None:
    # Anthropic: input is what was not cached; the total includes the cache
    apart = {
        "inputTokens": 100,
        "outputTokens": 50,
        "totalTokens": 100 + 50 + 4000 + 200,
        "cacheReadInputTokens": 4000,
        "cacheWriteInputTokens": 200,
    }
    assert tokens_of(apart, 3) == Tokens(requests=3, input=100, output=50, cache_read=4000, cache_write=200)
    # OpenAI: the cached tokens are inside the input
    inside = {"inputTokens": 4100, "outputTokens": 50, "totalTokens": 4150, "cacheReadInputTokens": 4000}
    assert tokens_of(inside) == Tokens(input=100, output=50, cache_read=4000, cache_write=None)
    # a provider with no cache says nothing about one
    assert tokens_of({"inputTokens": 10, "outputTokens": 2, "totalTokens": 12}) == Tokens(input=10, output=2)


def test_cost_is_tokens_times_price() -> None:
    price = Price(input=2, output=10, cache_read=0.1, cache_write=3)
    used = Tokens(input=1_000_000, output=500_000, cache_read=2_000_000, cache_write=100_000)
    assert cost(used, price) == pytest.approx(2 + 5 + 0.2 + 0.3)
    # with no cache price of its own: a tenth of the input price to read, a quarter more to write
    plain = Price(input=5, output=25)
    assert cost(Tokens(cache_read=1_000_000), plain) == pytest.approx(5 * CACHE_READ_SHARE)
    assert cost(Tokens(cache_write=1_000_000), plain) == pytest.approx(5 * CACHE_WRITE_SHARE)
    assert cost(Tokens(), plain) == 0
    assert cost(used, FREE) == 0


def test_a_model_is_priced_by_its_family_and_an_unknown_one_is_not_guessed() -> None:
    opus = PRICES["anthropic"]["claude-opus-5-5"]
    assert price_of("anthropic", "claude-opus-5-5") == opus
    assert price_of("anthropic", "Claude-Opus-5-5") == opus
    # the longer family wins: claude-opus-5-5 is not claude-opus-5
    assert price_of("anthropic", "claude-opus-5") == PRICES["anthropic"]["claude-opus-5"]
    assert opus != PRICES["anthropic"]["claude-opus-5"]
    # a snapshot date at the end is the same family
    assert price_of("anthropic", "claude-haiku-4-5-20251001") == PRICES["anthropic"]["claude-haiku-4-5"]
    # a model this list has never heard of is not the nearest one: it is unknown
    assert price_of("anthropic", "claude-opus-5-9") is None
    assert price_of("anthropic", "claude-opus-5-5-fast") is None
    assert price_of("openai", "gpt-anything") is None
    assert price_of("xai", "grok-anything") is None
    # xAI's page, read 2026-12-17 (#288): its models by id, the cached input as the read, the input as a write
    assert price_of("xai", "grok-4.3") == Price(
        input=1.25, output=2.50, cache_read=0.20, cache_write=1.25, note=GROK_LONG
    )
    assert price_of("xai", "grok-4.7") == Price(
        input=2.00, output=6.00, cache_read=0.50, cache_write=2.00, note=GROK_LONG
    )
    assert price_of("xai", "grok-4.20-0309-reasoning") is not None
    assert price_of("xai", "grok-4.30") is None
    assert price_of("xai", "grok-4") is None
    # Anthropic's page, read 2026-12-17: a cache hit on Fable 5.1 and Mythos 5.1 is $0.25 a million, not a tenth
    for model in ("claude-fable-5-1", "claude-mythos-5-1"):
        price = price_of("anthropic", model)
        assert price is not None
        assert cost(Tokens(cache_read=1_000_000), price) == pytest.approx(0.25)
    assert date(2026, 12, 17) == PRICES_WRITTEN
    assert price_of("compatible", "something-local") is None
    assert price_of("no-such-provider", "x") is None
    # a model on the owner's machine costs nothing, whatever it is called
    assert price_of("ollama", "qwen3:14b") == FREE


def row(
    day: date, job: str, provider: str, model: str, name: str | None = None, effort: str = "default", **numbers: int
) -> Sum:
    base = {"calls": 1, "failures": 0, "requests": 1, "input": 0, "output": 0, "cache_read": 0, "cache_write": 0}
    return Sum(
        day=day, job=job, provider=provider, model=model, name=name, effort=effort, seconds=1.0, **{**base, **numbers}
    )


def test_a_model_has_a_line_for_each_effort_it_ran_at() -> None:
    """#505: effort changes what a call costs, so the page can say which effort the calls were made at."""
    day = date(2026, 12, 18)
    sonnet = ("anthropic", "claude-sonnet-5-5")
    low = row(day, "chat", *sonnet, effort="low", calls=3, requests=4, input=30_000, output=900)
    high = row(day, "chat", *sonnet, effort="high", calls=1, failures=1, requests=2, input=10_000, output=4_000)
    # a job at the provider's own effort, and a second job at an effort the chat also ran at
    rest = [
        row(day, "voice", "anthropic", "claude-haiku-5-5", calls=7, input=700, output=70),
        row(day, "story", *sonnet, effort="high", calls=2, requests=6, input=40_000, output=8_000),
    ]
    use = summarise([low, high, *rest], [day], [], {})
    lines = {line.key: line for line in use.by_model}
    assert set(lines) == {
        "anthropic/claude-sonnet-5-5@low",
        "anthropic/claude-sonnet-5-5@high",
        "anthropic/claude-haiku-5-5@default",
    }
    at_low, at_high = lines["anthropic/claude-sonnet-5-5@low"], lines["anthropic/claude-sonnet-5-5@high"]
    assert (at_low.provider, at_low.model, at_low.effort, at_low.label) == (
        *sonnet,
        "low",
        "anthropic claude-sonnet-5-5",
    )
    assert (at_low.calls, at_low.requests, at_low.input, at_low.output) == (3, 4, 30_000, 900)
    # the two jobs that ran at high are one line
    assert (at_high.calls, at_high.failures, at_high.requests, at_high.input, at_high.output) == (
        3,
        1,
        8,
        50_000,
        12_000,
    )
    assert lines["anthropic/claude-haiku-5-5@default"].effort == "default"

    # the lines of one model add up to the line it had before efforts were told apart
    one = summarise([r.model_copy(update={"effort": "default"}) for r in (low, high, *rest)], [day], [], {})
    old = next(line for line in one.by_model if line.model == "claude-sonnet-5-5")
    assert old.key == "anthropic/claude-sonnet-5-5@default"
    for field in ("calls", "failures", "requests", "input", "output", "cache_read", "cache_write", "seconds"):
        assert getattr(at_low, field) + getattr(at_high, field) == getattr(old, field), field
    assert at_low.cost is not None and at_high.cost is not None
    assert at_low.cost + at_high.cost == pytest.approx(old.cost)
    # and nothing else of the page counts a call twice for it
    assert (use.total.calls, one.total.calls) == (13, 13)
    assert use.total.cost == pytest.approx(one.total.cost)
    assert [(line.key, line.calls) for line in use.by_job] == [(line.key, line.calls) for line in one.by_job]


def test_the_runners_turns_are_added_up_by_the_name_they_answered_for() -> None:
    day = date(2026, 12, 17)
    rows = [
        row(day, "answer", "anthropic", "claude-haiku-5-5", name="Support", calls=3, input=3000, output=300),
        row(day, "answer", "anthropic", "claude-sonnet-5-5", name="Holocron", calls=1, input=1000, output=100),
        row(day, "answer", "anthropic", "claude-haiku-5-5", name="Holocron", calls=2, input=2000, output=200),
        # a character's line and the Studio's writing name no in-game name
        row(day, "voice", "anthropic", "claude-haiku-5-5", calls=5, input=500, output=50),
    ]
    use = summarise(rows, [day], [], {})
    by_name = {line.key: line for line in use.by_name}
    assert set(by_name) == {"Support", "Holocron"}
    assert (by_name["Holocron"].calls, by_name["Holocron"].input) == (3, 3000)
    assert by_name["Holocron"].priced == "known"
    assert by_name["Holocron"].cost is not None
    # sorted by calls, most first
    assert [line.key for line in use.by_name] == ["Support", "Holocron"]
    # and by name and model (#363): a name that ran on two models has a line for each, with its own runs and cost
    by_model = {(line.name, line.model): line for line in use.by_name_model}
    assert set(by_model) == {
        ("Support", "claude-haiku-5-5"),
        ("Holocron", "claude-sonnet-5-5"),
        ("Holocron", "claude-haiku-5-5"),
    }
    sonnet = by_model[("Holocron", "claude-sonnet-5-5")]
    assert (sonnet.provider, sonnet.label, sonnet.calls, sonnet.input) == (
        "anthropic",
        "anthropic claude-sonnet-5-5",
        1,
        1000,
    )
    haiku = by_model[("Holocron", "claude-haiku-5-5")]
    assert haiku.calls == 2
    assert sonnet.cost is not None and haiku.cost is not None
    assert sonnet.cost + haiku.cost == pytest.approx(by_name["Holocron"].cost)


def test_use_is_added_up_by_day_by_job_and_by_model() -> None:
    today = date(2026, 12, 16)
    days = [today - timedelta(days=1), today]
    rows = [
        row(today, "story", "anthropic", "claude-opus-5-5", calls=2, requests=9, input=1_000_000, output=100_000),
        row(today, "voice", "ollama", "qwen3:14b", calls=40, input=80_000, output=4_000),
        row(days[0], "voice", "openai", "gpt-anything", calls=3, failures=1, input=6_000, output=300),
    ]
    use = summarise(rows, days, [], {"story": "Writing a story", "voice": "A character answering a player"})
    assert use.days == 2
    assert [line.key for line in use.by_day] == ["2026-12-15", "2026-12-16"]
    assert use.total.calls == 45
    assert use.total.failures == 1
    assert use.total.input == 1_086_000
    # the estimate covers what has a price, and says that part of it has none
    assert use.total.cost == pytest.approx(4 + 2)
    assert use.total.priced == "part"
    assert use.total.unpriced_calls == 3

    story = next(line for line in use.by_job if line.key == "story")
    assert (story.label, story.cost, story.priced, story.requests) == ("Writing a story", 6.0, "known", 9)
    voice = next(line for line in use.by_job if line.key == "voice")
    assert (voice.calls, voice.cost, voice.priced) == (43, 0, "part")

    by_model = {line.key: line for line in use.by_model}
    assert by_model["ollama/qwen3:14b@default"].priced == "free"
    # a job that ran only on the owner's machine is free too, and a day with both kinds is not
    only_local = summarise(rows[1:2], days, [], {})
    assert (only_local.by_job[0].priced, only_local.by_day[1].priced, only_local.total.priced) == (
        "free",
        "free",
        "free",
    )
    assert use.by_day[1].priced == "known"
    assert by_model["ollama/qwen3:14b@default"].cost == 0
    assert by_model["openai/gpt-anything@default"].priced == "unknown"
    assert by_model["openai/gpt-anything@default"].cost is None
    assert [(u.provider, u.model, u.calls) for u in use.unknown] == [("openai", "gpt-anything", 3)]
    assert "OpenAI" in use.unknown[0].why
    # the day with only an unpriced model shows no cost, not a zero
    assert use.by_day[0].cost is None
    assert use.by_day[0].priced == "unknown"
    # the list the page prints has every cache price worked out
    listed = next(p for p in use.prices if p.family == "claude-opus-5")
    assert (listed.input, listed.cache_read, listed.cache_write) == (5, 0.5, 6.25)


def test_a_job_is_failing_after_three_failures_in_a_row() -> None:
    def runs(*errors: str | None) -> list[tuple[str, str | None]]:
        return [(f"2026-12-16T10:0{i}:00+00:00", error) for i, error in enumerate(errors)]

    latest = {
        "story": runs("RateLimitError", "RateLimitError", "APIConnectionError", "RateLimitError", None),
        "chat": runs("RateLimitError", "RateLimitError", None, "RateLimitError"),
        "voice": runs(None, "RateLimitError", "RateLimitError", "RateLimitError"),
        "arc": runs("RateLimitError", "RateLimitError"),
    }
    failing = failing_jobs(latest)
    assert [(f.job, f.failures, f.error) for f in failing] == [("story", 4, "RateLimitError")]
    # since the oldest of the failures in a row
    assert failing[0].since == "2026-12-16T10:03:00+00:00"


class CountingRunner:
    """A turn that uses tokens, and can break after it has."""

    def __init__(self) -> None:
        self.fail = False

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
        yield TextDelta("Written. ")
        if self.fail:
            yield Used(Tokens(requests=1, input=700, output=10))
            raise ConnectionError("the model went away")
        yield Used(Tokens(requests=4, input=5000, output=900, cache_read=20_000, cache_write=3000))


@pytest.fixture
async def stack() -> AsyncGenerator[tuple[httpx.AsyncClient, CountingRunner, Database]]:
    if not DATABASE_URL:
        pytest.skip("set TEST_DATABASE_URL to run the studio's tests")

    async def speaker(
        choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str
    ) -> tuple[str, Tokens | None]:
        del choice, system
        if "FAIL" in prompt:
            raise TimeoutError("no answer")
        return "Not here.", Tokens(requests=1, input=400, output=12)

    settings = Settings(
        database_url=DATABASE_URL,
        mcp_token=SecretStr(SERVICE_TOKEN),
        core_url="http://core",
        model_provider="ollama",
        model_id="qwen3:14b",
    )
    core = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"signedIn": True})))
    runner = CountingRunner()
    async with Database.open(DATABASE_URL) as database:
        async with await AsyncConnection.connect(DATABASE_URL, autocommit=True) as conn:
            await conn.execute("delete from studio.model_call")
            await conn.execute("delete from studio.job")
        app = create_app(settings, database=database, core=core, speaker=speaker, runner=runner)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client,
        ):
            yield client, runner, database


async def chat(client: httpx.AsyncClient, text: str, job: str = "chat") -> None:
    conversation = (await client.post("/studio/conversations", json={"title": "t"})).json()["id"]
    body = {
        "owner": WRITER_OWNER,
        "conversation": conversation,
        "job": job,
        "messages": [{"role": "user", "content": text}],
    }
    async with client.stream("POST", "/studio/chat", json=body) as response:
        assert response.status_code == 200
        async for _ in response.aiter_bytes():
            pass


@needs_database
async def test_every_run_is_kept_with_its_tokens_and_never_its_words(
    stack: tuple[httpx.AsyncClient, CountingRunner, Database],
) -> None:
    client, runner, database = stack
    await chat(client, SECRET_WORDS, job="story")
    runner.fail = True
    await chat(client, SECRET_WORDS, job="story")
    voice = {"character": "Vess", "player": "Pell", "text": SECRET_WORDS}
    headers = {"authorization": f"Bearer {SERVICE_TOKEN}"}
    assert (await client.post("/studio/voice", json=voice, headers=headers)).status_code == 200
    assert (await client.post("/studio/voice", json={**voice, "text": "FAIL"}, headers=headers)).status_code == 502

    assert DATABASE_URL
    async with await AsyncConnection.connect(DATABASE_URL) as conn:
        rows = await (await conn.execute("select * from studio.model_call order by n")).fetchall()
    # job, provider, model, effort, requests, in, out, cache read, cache write, ok, error
    kept = [(r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[12], r[13]) for r in rows]
    assert kept == [
        ("story", "ollama", "qwen3:14b", "default", 4, 5000, 900, 20_000, 3000, True, None),
        # a turn that broke is kept with what it had used, and the class of what broke it
        ("story", "ollama", "qwen3:14b", "default", 1, 700, 10, None, None, False, "ConnectionError"),
        ("voice", "ollama", "qwen3:14b", "default", 1, 400, 12, None, None, True, None),
        ("voice", "ollama", "qwen3:14b", "default", 0, 0, 0, None, None, False, "TimeoutError"),
    ]
    # what was asked and what was answered are in no column of it
    everything = " ".join(str(value) for r in rows for value in r)
    assert SECRET_WORDS not in everything
    assert "Not here." not in everything
    assert "went away" not in everything

    use = (await client.get("/studio/usage?days=7")).json()
    assert use["total"]["calls"] == 4
    assert use["total"]["failures"] == 2
    assert use["total"]["priced"] == "free"
    assert use["total"]["cost"] == 0
    assert [(line["key"], line["calls"], line["failures"]) for line in use["by_job"]] == [
        ("story", 2, 1),
        ("voice", 2, 1),
    ]
    assert len(use["by_day"]) == 7
    assert use["by_day"][-1]["calls"] == 4
    assert use["failing"] == []
    assert (await client.get("/studio/usage?days=0")).status_code == 422

    # two more failures of the voice: three in a row, and the Now page is told
    for _ in range(2):
        await client.post("/studio/voice", json={**voice, "text": "FAIL"}, headers=headers)
    failing = (await client.get("/studio/usage/failing")).json()
    assert [(f["job"], f["failures"], f["error"]) for f in failing] == [("voice", 3, "TimeoutError")]
    # one run that works, and it is over
    await client.post("/studio/voice", json=voice, headers=headers)
    assert (await client.get("/studio/usage/failing")).json() == []

    # a row from before the span is not in it
    await database.add_model_call(
        ModelCall(
            job="arc", provider="anthropic", model="claude-opus-5-5", effort="high", tokens=Tokens(input=1), seconds=1
        ),
        at=datetime.now(UTC) - timedelta(days=40),
    )
    assert "arc" not in [line["key"] for line in (await client.get("/studio/usage?days=30")).json()["by_job"]]
    wide = (await client.get("/studio/usage?days=90")).json()
    assert "arc" in [line["key"] for line in wide["by_job"]]
    # by model and effort, as the database adds them up (#505): the arc ran at high, everything else at the default
    assert {(line["key"], line["effort"]) for line in wide["by_model"]} == {
        ("ollama/qwen3:14b@default", "default"),
        ("anthropic/claude-opus-5-5@high", "high"),
    }


@needs_database
async def test_model_use_is_for_the_signed_in_operator() -> None:
    assert DATABASE_URL
    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr(SERVICE_TOKEN), core_url="http://core")
    core = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"signedIn": False})))
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, database=database, core=core, runner=CountingRunner())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client,
        ):
            assert (await client.get("/studio/usage")).status_code == 401
            assert (await client.get("/studio/usage/failing")).status_code == 401
            # the token the two services share is not a person's session
            headers = {"authorization": f"Bearer {SERVICE_TOKEN}"}
            assert (await client.get("/studio/usage", headers=headers)).status_code == 401
