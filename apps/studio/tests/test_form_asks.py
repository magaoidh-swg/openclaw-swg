"""The conversation behind a form's box (#480): not listed on the Studio page, forgotten a day after its last ask.

Nothing is stored for it but a part on each ask that came with a form.

The database is real: set TEST_DATABASE_URL to a PostgreSQL the tests may write to.
"""

import os
from collections.abc import AsyncGenerator

import httpx
import pytest
from psycopg import AsyncConnection
from psycopg.types.json import Jsonb
from pydantic import SecretStr
from test_app import PAGE, ScriptedRunner, core_service, signed_in

from studio.app import create_app
from studio.config import Settings
from studio.db import MIGRATIONS, Database
from studio.forms import FORM_TOOLS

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


# What a form's box posts with an ask: the one tool of a suggestion, and the form as it is.
FROM_A_FORM: dict[str, object] = {
    "tools": {"suggest_field": {"description": "Suggests a value.", "parameters": {"type": "object"}}},
    "form": {"kind": "theme", "fields": {"title": ""}},
}


async def asks(client: httpx.AsyncClient, conversation: str, text: str, *, form: bool = False) -> None:
    body = {"conversation": conversation, "messages": [{"role": "user", "content": text}], "tools": {}}
    response = await client.post("/studio/chat", json=body | (FROM_A_FORM if form else {}))
    assert response.status_code == 200, response.text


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


async def test_a_forms_asks_are_not_listed_and_are_forgotten_a_day_after_the_last(
    stack: tuple[httpx.AsyncClient, ScriptedRunner],
) -> None:
    client, runner = stack
    signed_in(client)
    mine, box, both, empty = [await made(client, title) for title in ("Mine", "Lore: a theme", "Both", "New")]
    before = await calls_recorded()
    await asks(client, mine, "Draft a theme about a spice shortage.")
    await asks(client, box, "Suggest a value for the field title (Title) of this form.", form=True)
    # a second ask in the box knows the first: the conversation is kept, it is only not shown
    await asks(client, box, "Another one.", form=True)
    assert runner.seen[-1][0][0].text == "Suggest a value for the field title (Title) of this form."
    # one message a person typed on the Studio page makes a conversation theirs, whatever else is in it
    await asks(client, both, "Fill it in.", form=True)
    await asks(client, both, "And now tell me about the lore.")

    shown = await listed(client)
    assert box not in shown
    # a person's own, one with both kinds of ask, and one nobody has asked in yet are all listed
    assert {mine, both, empty} <= set(shown)
    # the ask is stored as one that came from a form, and no other message is
    detail = (await client.get(f"/studio/conversations/{box}")).json()
    assert [m["parts"] for m in detail["messages"] if m["role"] == "user"] == [[{"type": "form", "kind": "theme"}]] * 2
    theirs = (await client.get(f"/studio/conversations/{mine}")).json()
    assert [m["parts"] for m in theirs["messages"] if m["role"] == "user"] == [[]]
    # every ask is counted for the Model use page, a form's too
    assert await calls_recorded() == before + 5

    # a day and an hour later the next ask from a form comes: the old box's conversation goes, a person's never does
    await a_day_passes(mine, box, both, empty)
    fresh = await made(client, "Lore: a place")
    await asks(client, fresh, "A cantina in Mos Eisley.", form=True)
    assert (await client.get(f"/studio/conversations/{box}")).status_code == 404
    for kept in (mine, both, empty, fresh):
        assert (await client.get(f"/studio/conversations/{kept}")).status_code == 200
    # what the forgotten asks used is still counted
    assert await calls_recorded() == before + 6

    # an ask on the Studio page forgets nothing, and the box that asks again within the day keeps its conversation
    await a_day_passes(fresh)
    await asks(client, mine, "Make it darker.")
    assert (await client.get(f"/studio/conversations/{fresh}")).status_code == 200
    await asks(client, fresh, "Smaller.", form=True)
    assert (await client.get(f"/studio/conversations/{fresh}")).status_code == 200
    for conversation in (mine, both, empty, fresh):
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
    # every form tool is named in it: a later one needs no migration, its asks are marked as they are stored
    assert all(f"'{name}'" in mark for name in FORM_TOOLS)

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
