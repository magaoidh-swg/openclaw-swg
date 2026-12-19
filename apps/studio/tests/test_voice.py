"""A character's one line: what the model is told, what is kept of its answer, and who may ask."""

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
from studio.models import ModelChoice
from studio.voice import (
    FACT_MAX,
    KNOWS_MAX,
    LINE_MAX,
    VoiceLine,
    VoiceRequest,
    asked,
    clean,
    instructions,
    sections,
    system_for,
)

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
    assert system.startswith("You are a character in a Star Wars Galaxies role-play server")
    assert "WHO YOU ARE\nYour name: Vess Tarkin\nA moisture farmer." in system
    assert "WHERE YOU ARE\nAnchorhead, by the well" in system
    assert "WHAT IS TRUE NOW\nRaiders are hitting the farms" in system
    assert f"at most {LINE_MAX} characters" in system
    # nothing is said about what is not known
    bare = instructions(VoiceRequest(character="A guard", player="Pell", text="Hello"))
    assert bare.endswith("WHO YOU ARE\nYour name: A guard")
    assert "WHAT IS TRUE NOW" not in bare
    assert "WHAT EVERYONE KNOWS" not in bare
    assert "WHAT HAPPENED HERE" not in bare


def test_what_the_character_knows_is_a_block_of_its_own_and_the_rest_it_does_not_know() -> None:
    knowing = REQUEST.model_copy(update={"knows": ["Dravis lent you 400 credits.", "  ", "The well is dry. "]})
    system = instructions(knowing)
    assert "WHAT YOU KNOW\n- Dravis lent you 400 credits.\n- The well is dry.\n\nWHERE YOU ARE" in system
    # between who it is and where it is
    assert system.index("\nWHO YOU ARE\n") < system.index("\nWHAT YOU KNOW\n") < system.index("\nWHERE YOU ARE\n")
    rule = "Anything about the world beyond it, you do not know: say so in character, and do not guess"
    assert rule in system
    # the rule holds for a character that was given no facts; only the block is left out
    assert rule in instructions(REQUEST)
    assert "WHAT YOU KNOW" not in instructions(REQUEST)
    # a fact is short, and there are not many
    with pytest.raises(ValueError, match="knows"):
        VoiceRequest(character="A guard", player="Pell", text="Hello", knows=["x" * (FACT_MAX + 1)])
    with pytest.raises(ValueError, match="knows"):
        VoiceRequest(character="A guard", player="Pell", text="Hello", knows=["a fact"] * (KNOWS_MAX + 1))


def test_with_a_setting_it_knows_what_everyone_knows_and_this_server_only_from_its_blocks() -> None:
    world = REQUEST.model_copy(
        update={
            "everyone": "The Empire rules the galaxy. Lord Vader is its enforcer.",
            "past": "The Raids ended: Anchorhead held. 12 days ago.",
        }
    )
    system = instructions(world)
    # the one rule of a character without a setting gives way to the two
    assert "You know only what is written below" not in system
    assert "WHAT EVERYONE KNOWS is what any ordinary person of this galaxy knows at this time" in system
    assert "anything that happens later in time, you have not heard of" in system
    assert "you know only from WHO YOU ARE, WHAT YOU KNOW, WHAT HAPPENED HERE and WHAT IS TRUE NOW" in system
    assert "Where WHO YOU ARE says you know less than everyone" in system
    # the stable part first: the rules and what everyone knows, then the character, then what is true now
    order = [
        "\nWHAT EVERYONE KNOWS\nThe Empire",
        "\nWHO YOU ARE\n",
        "\nWHERE YOU ARE\n",
        "\nWHAT HAPPENED HERE\nThe Raids",
        "\nWHAT IS TRUE NOW\n",
    ]
    assert [system.index(block) for block in order] == sorted(system.index(block) for block in order)
    # without a setting the rule is as it was, and what happened here is still told
    alone = instructions(REQUEST.model_copy(update={"past": "The Raids ended."}))
    assert "You know only what is written below" in alone
    assert "WHAT HAPPENED HERE\nThe Raids ended." in alone
    with pytest.raises(ValueError, match="everyone"):
        VoiceRequest(character="A guard", player="Pell", text="Hello", everyone="x" * 3001)


def test_for_anthropic_the_part_every_character_of_a_planet_shares_is_cached_first() -> None:
    setting = "The Empire rules the galaxy."
    one = REQUEST.model_copy(update={"everyone": setting})
    other = REQUEST.model_copy(update={"everyone": setting, "character": "Old Rell", "about": "A barkeep."})
    blocks = system_for(one, "anthropic")
    assert isinstance(blocks, list)
    expected: list[SystemContentBlock] = [
        {"text": sections(one)[0]},
        {"cachePoint": {"type": "default"}},
        {"text": sections(one)[1]},
        {"cachePoint": {"type": "default"}},
        {"text": sections(one)[2]},
    ]
    assert blocks == expected
    # two characters of a planet send the same first part, so the second reads it from the cache
    assert sections(one)[0] == sections(other)[0]
    assert "Vess" not in sections(one)[0]
    # nothing true now: no point after the character's part
    quiet = system_for(one.model_copy(update={"world": ""}), "anthropic")
    assert isinstance(quiet, list) and len(quiet) == 3
    # any other provider gets one text
    assert system_for(one, "openai") == instructions(one)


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
async def studio() -> AsyncGenerator[
    tuple[httpx.AsyncClient, list[tuple[ModelChoice, str | list[SystemContentBlock], str]]]
]:
    if not DATABASE_URL:
        pytest.skip("set TEST_DATABASE_URL to run the studio's tests")
    asked_of_the_model: list[tuple[ModelChoice, str | list[SystemContentBlock], str]] = []

    async def speaker(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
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
    studio: tuple[httpx.AsyncClient, list[tuple[ModelChoice, str | list[SystemContentBlock], str]]],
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
    # the job's model is Anthropic's: the part every character of a planet shares, then a cache point
    assert isinstance(system, list)
    assert system[0].get("text", "").startswith("You are a character in a Star Wars Galaxies role-play server")
    assert system[1] == {"cachePoint": {"type": "default"}}
    assert "Your name: Vess Tarkin" in system[2].get("text", "")
    assert prompt.endswith("Vess Tarkin:")

    # a model that fails is a failure the caller sees, not a made-up line
    failed = await client.post(
        "/studio/voice",
        json={**body, "text": "FAIL"},
        headers={"authorization": f"Bearer {TOKEN}"},
    )
    assert failed.status_code == 502


async def test_with_a_runner_key_only_it_opens_the_service_routes() -> None:
    """#283: with STUDIO_RUNNER_KEY set, the author token no longer opens the routes the game master service calls."""
    if not DATABASE_URL:
        pytest.skip("set TEST_DATABASE_URL to run the studio's tests")
    runner_key = "r" * 32

    async def speaker(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
        del choice, system, prompt
        return '"Vess Tarkin: Not here."', None

    settings = Settings(
        database_url=DATABASE_URL, mcp_token=SecretStr(TOKEN), runner_key=SecretStr(runner_key), core_url="http://core"
    )
    core = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"signedIn": True})))
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, database=database, core=core, speaker=speaker, runner=NoRunner())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client,
        ):
            body = REQUEST.model_dump()
            author = await client.post("/studio/voice", json=body, headers={"authorization": f"Bearer {TOKEN}"})
            assert author.status_code == 401
            own = await client.post("/studio/voice", json=body, headers={"authorization": f"Bearer {runner_key}"})
            assert own.status_code == 200
            # and the Settings page has nothing to warn about
            assert (await client.get("/studio/settings")).json()["warnings"] == []


async def test_the_exam_is_for_a_signed_in_person_and_shows_each_reply_graded(
    studio: tuple[httpx.AsyncClient, list[tuple[ModelChoice, str | list[SystemContentBlock], str]]],
) -> None:
    client, seen = studio
    client.cookies.set("gm_session", "a-session")
    sat = await client.post("/studio/settings/jobs/voice/exam", headers={"content-type": "application/json"})
    assert sat.status_code == 200
    result = sat.json()
    # the made-up model says the same line to everything: it answers nothing and admits nothing
    assert (result["passed"], result["total"], result["ok"]) == (0, 8, False)
    assert len(seen) == 8
    assert all(choice.job == "voice" and "WHAT YOU KNOW" in str(system) for choice, system, _ in seen)
    first = result["answers"][0]
    assert first["question"] == "How long has your vaporator been broken?"
    assert first["reply"] == "Vess Tarkin: Not here. They have ears in every cantina."
    assert first["passed"] is False
    assert first["answerable"] is True
