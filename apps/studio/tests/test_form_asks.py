"""An ask that comes with a form (#480, #481): a turn of the person's one conversation, stored as theirs.

Before the Writer's panel each form's box kept a conversation to itself, whose asks were stored with a part that
says so. Those are still not listed in the Writers' room and are forgotten a day after their last ask.

The database is real: set TEST_DATABASE_URL to a PostgreSQL the tests may write to.
"""

import os
from collections.abc import AsyncGenerator

import httpx
import pytest
from psycopg import AsyncConnection
from psycopg.types.json import Jsonb
from pydantic import SecretStr
from test_app import PAGE, WEB_PASSWORD, WRITER_OWNER, ScriptedRunner, core_service, signed_in

from studio.app import create_app
from studio.config import Settings
from studio.db import FORM_PART, MIGRATIONS, Database

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="set TEST_DATABASE_URL to run the studio's tests")


@pytest.fixture
async def stack() -> AsyncGenerator[tuple[httpx.AsyncClient, ScriptedRunner]]:
    assert DATABASE_URL
    settings = Settings(database_url=DATABASE_URL, mcp_token=SecretStr("t" * 32), core_url="http://core", runner=False)
    runner = ScriptedRunner()
    async with Database.open(DATABASE_URL) as database:
        app = create_app(settings, runner=runner, database=database, core=core_service())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://studio", headers=PAGE) as client,
        ):
            yield client, runner


# The form tools there were when migration 7 marked the asks from a form (0.52 to 0.54): it names each.
FORM_TOOLS_THEN = (
    "set_fields",
    "add_phase",
    "change_phase",
    "remove_phase",
    "add_world_change",
    "change_world_change",
    "remove_world_change",
    "set_rewards",
    "set_arc_plan",
    "set_story",
    "suggest_field",
)


# What a form's box posts with an ask: the one tool of a suggestion, the form as it is, and the page it is on.
FROM_A_FORM: dict[str, object] = {
    "tools": {"suggest_field": {"description": "Suggests a value.", "parameters": {"type": "object"}}},
    "form": {"kind": "theme", "suggestion": "title", "fields": {"title": ""}},
    "page": {"route": "/lore/new", "shows": [], "tools": ["suggest_field"]},
}


async def asks(
    client: httpx.AsyncClient, conversation: str, text: str, *, form: bool = False, choice: dict[str, str] | None = None
) -> None:
    body = {
        "owner": WRITER_OWNER,
        "conversation": conversation,
        "messages": [{"role": "user", "content": text}],
        "tools": {},
    }
    chosen = {"choice": choice} if choice else {}
    response = await client.post("/studio/chat", json=body | (FROM_A_FORM if form else {}) | chosen)
    assert response.status_code == 200, response.text


async def choice_of(client: httpx.AsyncClient, conversation: str) -> object:
    return (await client.get(f"/studio/conversations/{conversation}")).json()["conversation"]["choice"]


async def calls_recorded() -> int:
    assert DATABASE_URL
    async with await AsyncConnection.connect(DATABASE_URL, autocommit=True) as conn:
        row = await (await conn.execute("select count(*) from studio.model_call")).fetchone()
    assert row is not None
    return int(row[0])


async def a_day_passes(*conversations: str) -> None:
    assert DATABASE_URL
    async with await AsyncConnection.connect(DATABASE_URL, autocommit=True) as conn:
        await conn.execute(
            "update studio.conversation set updated = updated - interval '25 hours' where id = any(%s)",
            (list(conversations),),
        )


async def listed(client: httpx.AsyncClient) -> list[str]:
    return [item["id"] for item in (await client.get("/studio/conversations")).json()]


async def made(client: httpx.AsyncClient, title: str) -> str:
    return str((await client.post("/studio/conversations", json={"title": title})).json()["id"])


async def kept_by_a_box(conversation: str, *asked: str) -> None:
    """Asks as a form's box stored them before the panel (#480): each with the part that says it came from a form."""
    assert DATABASE_URL
    async with await AsyncConnection.connect(DATABASE_URL, autocommit=True) as conn:
        for text in asked:
            for role, words, parts in (("user", text, [FORM_PART | {"kind": "theme"}]), ("assistant", "Done.", [])):
                await conn.execute(
                    "insert into studio.message (conversation, role, text, parts, created)"
                    " values (%s, %s, %s, %s, now())",
                    (conversation, role, words, Jsonb(parts)),
                )


async def test_an_ask_from_a_form_is_a_turn_of_the_persons_conversation(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """The Writer's panel (#481): one conversation a person carries from page to page, and it is theirs."""
    client, runner = stack
    signed_in(client)
    mine, carried, empty = [await made(client, title) for title in ("Mine", "New conversation", "New")]
    before = await calls_recorded()
    await asks(client, mine, "Draft a theme about a spice shortage.")
    # asked on a page with a form, by the box or in the panel: the same request
    await asks(client, carried, "Suggest a value for the field title (Title) of this form.", form=True)
    await asks(client, carried, "Another one.", form=True)
    # a second ask knows the first
    assert runner.seen[-1][0][0].text == "Suggest a value for the field title (Title) of this form."
    # on a page with no form the same conversation goes on
    await asks(client, carried, "And now tell me about the lore.")

    # every one is listed in the Writers' room, also one in which every ask came with a form
    only_forms = await made(client, "New conversation")
    await asks(client, only_forms, "A cantina in Mos Eisley.", form=True)
    assert {mine, carried, empty, only_forms} <= set(await listed(client))
    # nothing is stored that says where an ask was made: a turn is a turn
    for conversation in (mine, carried, only_forms):
        detail = (await client.get(f"/studio/conversations/{conversation}")).json()
        assert all(m["parts"] == [] for m in detail["messages"] if m["role"] == "user")
    # every ask is counted for the Model use page
    assert await calls_recorded() == before + 5

    # a person's conversation is never removed for its age, whatever was asked in it and wherever
    await a_day_passes(mine, carried, empty, only_forms)
    await asks(client, mine, "Make it darker.")
    await asks(client, carried, "Shorter.", form=True)
    for kept in (mine, carried, empty, only_forms):
        assert (await client.get(f"/studio/conversations/{kept}")).status_code == 200
    for conversation in (mine, carried, empty, only_forms):
        assert (await client.delete(f"/studio/conversations/{conversation}")).json() == {"deleted": True}


async def test_a_form_of_something_else_does_not_change_what_the_conversation_is_making(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """A story's or an arc's form says what is made while it is open; the conversation keeps what the person chose."""
    client, runner = stack
    signed_in(client)
    key = {"api_key": "sk-ant-api03-abcdefghijklmnop", "password": WEB_PASSWORD}
    await client.put("/studio/settings/providers/anthropic", json=key)
    chat = {"job": "chat", "provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low", "thinking": "default"}
    arc = chat | {"job": "arc", "model": "claude-opus-5-5", "effort": "high"}
    story = chat | {"job": "story", "model": "claude-sonnet-5-5"}

    # a form of what the person is making anyway (a theme: the chat's job): the model chosen there is kept
    carried = await made(client, "New conversation")
    await asks(client, carried, "A cantina in Mos Eisley.", form=True, choice=chat)
    assert await choice_of(client, carried) == chat
    # an arc's form: the turn runs on the model chosen for it, and the conversation still says what it did
    await asks(client, carried, "Raiders cut off a town.", form=True, choice=arc)
    assert runner.models[-1] == ("arc", "anthropic", "claude-opus-5-5", "high")
    assert await choice_of(client, carried) == chat
    # chosen in the composer with no form open, it is the conversation's
    await asks(client, carried, "Now a story about a debt.", choice=story)
    assert await choice_of(client, carried) == story
    await asks(client, carried, "Its first quest.", form=True, choice=story | {"effort": "high"})
    assert await choice_of(client, carried) == story | {"effort": "high"}

    # a conversation that began on an arc's form has chosen nothing yet: the composer starts from Settings
    began = await made(client, "New conversation")
    await asks(client, began, "Raiders cut off a town.", form=True, choice=arc)
    assert await choice_of(client, began) is None

    for conversation in (carried, began):
        await client.delete(f"/studio/conversations/{conversation}")
    await client.put("/studio/settings/providers/anthropic", json={"clear_key": True})


async def test_what_a_forms_box_kept_to_itself_is_not_listed_and_goes_a_day_after_its_last_ask(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """Before the panel each box had a conversation of its own (#480): those are still hidden, and still removed."""
    client, _ = stack
    signed_in(client)
    mine, box, both, carried = [await made(client, title) for title in ("Mine", "Lore: a theme", "Both", "Carried")]
    await asks(client, mine, "Draft a theme about a spice shortage.")
    await kept_by_a_box(box, "Suggest a value for the field title (Title) of this form.", "Another one.")
    # one message stored as a person's own makes a conversation theirs, whatever else is in it
    await kept_by_a_box(both, "Fill it in.")
    await asks(client, both, "And now tell me about the lore.")

    shown = await listed(client)
    assert box not in shown
    assert {mine, both, carried} <= set(shown)

    # within its day the next ask from a form leaves it: a page opened before the update may still ask in it
    await asks(client, carried, "A cantina in Mos Eisley.", form=True)
    assert (await client.get(f"/studio/conversations/{box}")).status_code == 200

    # a day and an hour later an ask on a page with no form removes nothing
    await a_day_passes(mine, box, both, carried)
    before = await calls_recorded()
    await asks(client, mine, "Make it darker.")
    assert (await client.get(f"/studio/conversations/{box}")).status_code == 200
    # and the next one that comes with a form removes the box's, and only the box's
    await asks(client, carried, "Smaller.", form=True)
    assert (await client.get(f"/studio/conversations/{box}")).status_code == 404
    for kept in (mine, both, carried):
        assert (await client.get(f"/studio/conversations/{kept}")).status_code == 200
    # what a removed conversation's asks used stays counted: only the two asks above were added
    assert await calls_recorded() == before + 2
    for conversation in (mine, both, carried):
        assert (await client.delete(f"/studio/conversations/{conversation}")).json() == {"deleted": True}


async def test_an_ask_from_before_is_told_by_its_conversations_form_tool_calls(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    """Migration 7 marks the asks stored before an ask from a form was marked: only a form's turn calls a form tool."""
    client, _ = stack
    signed_in(client)
    assert DATABASE_URL
    number, statements = MIGRATIONS[-1]
    assert number == 7  # a later migration: read this one by its number instead
    (mark,) = statements
    # every form tool of that time is named in it; no ask is marked since the panel, so a later tool needs none
    assert all(f"'{name}'" in mark for name in FORM_TOOLS_THEN)

    def call(name: str) -> list[dict[str, object]]:
        return [
            {"type": "tool-call", "id": "c1", "name": name, "args": {}},
            {"type": "tool-result", "id": "c1", "result": "ok", "isError": False},
        ]

    held = {"filled": call("set_fields"), "suggested": call("suggest_field"), "chatted": call("draft")}
    ids = {title: await made(client, title) for title in held}
    async with await AsyncConnection.connect(DATABASE_URL, autocommit=True) as conn:
        for title, parts in held.items():
            for role, text, kept in (("user", "Asked.", []), ("assistant", "Done.", parts)):
                await conn.execute(
                    "insert into studio.message (conversation, role, text, parts, created)"
                    " values (%s, %s, %s, %s, now())",
                    (ids[title], role, text, Jsonb(kept)),
                )
        assert {ids["filled"], ids["suggested"], ids["chatted"]} <= set(await listed(client))
        await conn.execute(mark)
    shown = await listed(client)
    assert ids["chatted"] in shown
    assert ids["filled"] not in shown
    assert ids["suggested"] not in shown
    for conversation in ids.values():
        assert (await client.delete(f"/studio/conversations/{conversation}")).json() == {"deleted": True}
