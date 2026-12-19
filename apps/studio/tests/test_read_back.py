"""What the service saved, read back after the agent's words (issue #314): a story's level once lost without a word."""

import os
from collections.abc import AsyncIterator, Sequence

import httpx
import pytest
from pydantic import JsonValue, SecretStr
from test_app import WRITER_OWNER

from studio.agent import ChatEvent, RunnerInfo, TextDelta, ToolFinished, ToolStarted, Turn
from studio.app import create_app, read_back
from studio.config import Settings
from studio.db import Database
from studio.models import ModelChoice

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
COOKIE = "a-valid-session"

# What the model sent on a deployed server: the story's level one data too deep, and 50,000 credits.
MISPLACED: dict[str, JsonValue] = {
    "kind": "story",
    "title": "A Courier's Message",
    "data": {"by": "Courier", "data": {"level": 5}, "quests": [{"title": "A Courier's Message"}]},
}
# The service's answers to it, as drivers/swg-source/story.test.ts has them ("a level put one data too deep").
REFUSED_DEEP = (
    'error: the story is not complete. the story\'s data has a field "data", an object inside the data: its fields'
    ' belong in the story\'s data itself, as {"level": 5, "quests": [...]} (the level is data.level, not'
    " data.data.level). Nothing in it was kept"
)
REFUSED_TABLE = (
    "error: the story is not complete: it names something this game does not have, a place where no player can"
    " stand, or a reward above the table for its level (level 1 when it names none). Nothing was saved.\n"
    "1. quest 1 (\"A Courier's Message\") pays 50,000 credits to a character (level 5): the game's own quests pay"
    " at most 1,335 there: lower the reward, or the story's level if it is written for higher"
)
SAVED = (
    'draft a-couriers-message-k3f9 saved (story, version 1): "A Courier\'s Message", applies everywhere. Every'
    " creature, item, relic and planet in it was checked against the game. It is not approved lore yet: a person"
    " approves it on the Server lore page, and then it can be started for a character.\n"
    "WHAT WAS SAVED (read back from the lore: tell the person what this says, and nothing it does not)\n"
    "For level 5: its rewards are inside the reward table there.\n"
    "QUEST 1 of 1: A Courier's Message\n"
    "  Meet the dock hand.\n"
    "  1. [message] The message: Meet the dock hand at the cantina.\n"
    "  Pays: 1000 credits"
)


class Misplaced:
    """The story job, played: the level put too deep, refused; the reward above the table, refused; then saved."""

    def info(self, choice: ModelChoice) -> RunnerInfo:
        return RunnerInfo(provider=choice.provider, model=choice.model, tools=["draft"], ready=True)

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
        del history, prompt, choice, instructions, lessons
        yield ToolStarted("1", "draft", MISPLACED)
        yield ToolFinished("1", REFUSED_DEEP, True)
        yield ToolStarted("2", "draft", {"kind": "story", "data": {"level": 5}})
        yield ToolFinished("2", REFUSED_TABLE, True)
        yield ToolStarted("3", "draft", {"kind": "story", "data": {"level": 5}})
        yield ToolFinished("3", SAVED, False)
        # a model's account, which may say more than the draft holds
        yield TextDelta("The story is marked as written for level 5 and pays 50,000 credits.")


def test_the_read_back_is_the_services_and_only_of_what_was_saved() -> None:
    back = read_back([REFUSED_DEEP, SAVED])
    assert back.startswith("\n\n(What the service saved, read back from the lore:)\nDraft a-couriers-message-k3f9")
    assert "For level 5: its rewards are inside the reward table there." in back
    assert "Pays: 1000 credits" in back
    assert "WHAT WAS SAVED" not in back
    # a draft of another kind, or one saved before this read-back existed, adds nothing
    assert read_back(['draft the-spice-shortage-k3f9 saved (theme, version 1): "The Spice Shortage".']) == ""
    assert read_back([]) == ""
    # saved twice in one turn: the last version
    second = SAVED.replace("version 1", "version 2").replace("1000 credits", "900 credits")
    assert "900 credits" in read_back([SAVED, second])
    assert "1000 credits" not in read_back([SAVED, second])


@pytest.mark.skipif(not DATABASE_URL, reason="set TEST_DATABASE_URL to run the studio's tests")
async def test_a_turn_that_saved_a_story_ends_with_what_the_service_saved() -> None:
    assert DATABASE_URL

    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/runner/prompt/job/"):
            return httpx.Response(200, json={"slot": "job:story", "version": None, "lessons": []})
        return httpx.Response(200, json={"signedIn": f"gm_session={COOKIE}" in request.headers.get("cookie", "")})

    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core", runner=False)
    async with Database.open(DATABASE_URL) as database:
        app = create_app(
            settings,
            runner=Misplaced(),
            database=database,
            core=httpx.AsyncClient(transport=httpx.MockTransport(handle)),
        )
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio") as client,
        ):
            client.cookies.set("gm_session", COOKIE)
            conversation = (await client.post("/studio/conversations", json={})).json()
            body = {
                "conversation": conversation["id"],
                "owner": WRITER_OWNER,
                "messages": [{"role": "user", "content": [{"type": "text", "text": "A story for level 5."}]}],
                "tools": {},
                "runConfig": {},
            }
            stream = (await client.post("/studio/chat", json=body)).text
            detail = (await client.get(f"/studio/conversations/{conversation['id']}")).json()
    assert "read back from the lore" in stream
    _, assistant = detail["messages"]
    said, _, back = assistant["text"].partition("\n\n(What the service saved, read back from the lore:)\n")
    # the model's words are kept as it said them, and the service's account follows them
    assert said == "The story is marked as written for level 5 and pays 50,000 credits."
    assert back.splitlines()[:2] == [
        "Draft a-couriers-message-k3f9, version 1:",
        "For level 5: its rewards are inside the reward table there.",
    ]
    assert back.endswith("Pays: 1000 credits")
