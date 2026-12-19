"""The studio's own tables: conversations with the authoring agent and their messages, the models chosen, and what
every model call used.

They live in a schema of their own (``studio``) in the game master's database. Content the agent
drafts is not written here: it goes through the game master's MCP tools, like any agent's work.
"""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Literal, LiteralString
from uuid import uuid4

from psycopg import AsyncConnection
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel, JsonValue

from studio.usage import ModelCall, Sum

type Role = Literal["user", "assistant"]

MIGRATIONS: tuple[tuple[int, tuple[LiteralString, ...]], ...] = (
    (
        1,
        (
            "create table studio.conversation ("
            " id text primary key, title text not null, created timestamptz not null, updated timestamptz not null)",
            "create table studio.message ("
            " n bigserial primary key,"
            " conversation text not null references studio.conversation (id) on delete cascade,"
            " role text not null, text text not null, parts jsonb not null, created timestamptz not null)",
            "create index message_conversation on studio.message (conversation, n)",
        ),
    ),
    (
        2,
        (
            # A provider's key is stored encrypted (studio.models.Vault).
            "create table studio.provider (id text primary key, base_url text, key text, updated timestamptz not null)",
            "create table studio.job ("
            " job text primary key, provider text not null, model text not null, effort text not null,"
            " updated timestamptz not null)",
        ),
    ),
    (
        3,
        (
            # One row for each run of a job: which model, its tokens, how long, whether it worked. Never the
            # prompt or the reply. The cache columns are null when the provider did not report them.
            "create table studio.model_call ("
            " n bigserial primary key, at timestamptz not null, job text not null, provider text not null,"
            " model text not null, effort text not null, requests integer not null,"
            " input_tokens bigint not null, output_tokens bigint not null,"
            " cache_read_tokens bigint, cache_write_tokens bigint,"
            " seconds double precision not null, ok boolean not null, error text)",
            "create index model_call_at on studio.model_call (at)",
            "create index model_call_job on studio.model_call (job, n)",
        ),
    ),
    (
        4,
        (
            # The model the person chose in the chat for this conversation (studio.models.ChatChoice); null until
            # they choose, and a new conversation starts from the job's model on the Settings page.
            "alter table studio.conversation add column choice jsonb",
        ),
    ),
    (
        5,
        (
            # A turn of the runner: the in-game name it answered for and its number in the game master's store
            # (table turn). Null for every other job.
            "alter table studio.model_call add column name text",
            "alter table studio.model_call add column turn bigint",
        ),
    ),
    (
        6,
        (
            # The prompt a run of an editable job used: "v3" (a version of the Agents page) or "built-in" (issue #144).
            "alter table studio.model_call add column prompt text",
        ),
    ),
    (
        7,
        (
            # No change of shape: a person's message that came from a form's box carries the part {"type": "form"}
            # (FORM_PART, #480). The ones stored before that are told by what only a form's turn can hold, a call
            # of a form tool in their conversation (the names of studio.forms.FORM_TOOLS as they were then; a
            # migration is not changed when that list is). A box had a conversation of its own, never a person's.
            'update studio.message u set parts = \'[{"type": "form"}]\'::jsonb'
            " where u.role = 'user' and u.parts = '[]'::jsonb and exists ("
            " select 1 from studio.message m,"
            " jsonb_array_elements(case when jsonb_typeof(m.parts) = 'array' then m.parts else '[]'::jsonb end) part"
            " where m.conversation = u.conversation and part->>'type' = 'tool-call' and part->>'name' in ("
            "'set_fields', 'add_phase', 'change_phase', 'remove_phase', 'add_world_change', 'change_world_change',"
            " 'remove_world_change', 'set_rewards', 'set_arc_plan', 'set_story', 'suggest_field'))",
        ),
    ),
)

# What a person's message carries in its parts when it was asked from a form's box of its own (#480): until the
# Writer's panel (#481) each box kept a conversation of the Studio to itself, and its asks were stored with this
# part. Nothing is stored with it any more: an ask that comes with a form is a turn of the person's one
# conversation. It is read only to tell the conversations those boxes left behind.
FORM_PART: dict[str, JsonValue] = {"type": "form"}
# A conversation in which every ask carries that part: a box's working memory from before the panel, not one a
# person opened. It is not listed in the Writers' room and is forgotten a day after its last ask. A conversation with
# one message stored without the part is a person's, whatever else is in it.
ONLY_FORM_ASKS: LiteralString = (
    "(exists (select 1 from studio.message m where m.conversation = c.id and m.role = 'user')"
    " and not exists (select 1 from studio.message m where m.conversation = c.id and m.role = 'user'"
    ' and not m.parts @> \'[{"type": "form"}]\'::jsonb))'
)

# How many of a job's newest runs are read to see whether it keeps failing.
LATEST_RUNS = 20


class Conversation(BaseModel):
    """A chat with the authoring agent."""

    id: str
    title: str
    created: datetime
    updated: datetime
    # The model chosen in the chat for it, as studio.models.ChatChoice reads it; None until one is chosen.
    choice: dict[str, JsonValue] | None = None


class Message(BaseModel):
    """One turn. ``parts`` keeps what the agent did besides text: the tools it called and what came back."""

    n: int
    role: Role
    text: str
    parts: list[JsonValue]
    created: datetime


def now() -> datetime:
    return datetime.now(UTC)


class Database:
    """The studio's storage on a PostgreSQL connection pool."""

    def __init__(self, pool: AsyncConnectionPool[AsyncConnection[DictRow]]) -> None:
        self._pool = pool

    @classmethod
    @asynccontextmanager
    async def open(cls, url: str) -> AsyncGenerator[Database]:
        """Connect, bring the schema up to date, and close the pool on exit."""
        pool = AsyncConnectionPool(
            url,
            min_size=1,
            max_size=5,
            open=False,
            connection_class=AsyncConnection[DictRow],
            kwargs={"row_factory": dict_row},
        )
        await pool.open(wait=True, timeout=30)
        try:
            db = cls(pool)
            await db.migrate()
            yield db
        finally:
            await pool.close()

    async def migrate(self) -> None:
        """Apply the migrations that have not run yet, each in its own transaction."""
        async with self._pool.connection() as conn:
            await conn.execute("create schema if not exists studio")
            await conn.execute(
                "create table if not exists studio.schema_migration"
                " (id integer primary key, applied timestamptz not null)"
            )
            rows = await (await conn.execute("select id from studio.schema_migration")).fetchall()
            done = {int(row["id"]) for row in rows}
        for number, statements in MIGRATIONS:
            if number in done:
                continue
            async with self._pool.connection() as conn, conn.transaction():
                for statement in statements:
                    await conn.execute(statement)
                await conn.execute("insert into studio.schema_migration (id, applied) values (%s, %s)", (number, now()))

    async def ping(self) -> bool:
        async with self._pool.connection() as conn:
            row = await (await conn.execute("select 1 as ok")).fetchone()
            return row is not None

    async def providers(self) -> dict[str, tuple[str | None, str | None]]:
        """Each stored provider: its address and its encrypted key."""
        async with self._pool.connection() as conn:
            rows = await (await conn.execute("select id, base_url, key from studio.provider")).fetchall()
        return {str(row["id"]): (row["base_url"], row["key"]) for row in rows}

    async def save_provider(self, provider: str, base_url: str | None, key: str | None) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "insert into studio.provider (id, base_url, key, updated) values (%s, %s, %s, %s)"
                " on conflict (id) do update set base_url = excluded.base_url, key = excluded.key,"
                " updated = excluded.updated",
                (provider, base_url, key, now()),
            )

    async def jobs(self) -> dict[str, tuple[str, str, str]]:
        """Each job that has a model chosen: provider, model, effort."""
        async with self._pool.connection() as conn:
            rows = await (await conn.execute("select job, provider, model, effort from studio.job")).fetchall()
        return {str(row["job"]): (str(row["provider"]), str(row["model"]), str(row["effort"])) for row in rows}

    async def save_job(self, job: str, provider: str, model: str, effort: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "insert into studio.job (job, provider, model, effort, updated) values (%s, %s, %s, %s, %s)"
                " on conflict (job) do update set provider = excluded.provider, model = excluded.model,"
                " effort = excluded.effort, updated = excluded.updated",
                (job, provider, model, effort, now()),
            )

    async def clear_job(self, job: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute("delete from studio.job where job = %s", (job,))

    async def add_model_call(self, call: ModelCall, at: datetime | None = None) -> None:
        """Keep what one run of a job used."""
        async with self._pool.connection() as conn:
            await conn.execute(
                "insert into studio.model_call (at, job, provider, model, effort, requests, input_tokens,"
                " output_tokens, cache_read_tokens, cache_write_tokens, seconds, ok, error, name, turn, prompt)"
                " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    at or now(),
                    call.job,
                    call.provider,
                    call.model[:200],
                    call.effort,
                    call.tokens.requests,
                    call.tokens.input,
                    call.tokens.output,
                    call.tokens.cache_read,
                    call.tokens.cache_write,
                    call.seconds,
                    call.error is None,
                    call.error[:100] if call.error else None,
                    call.name[:40] if call.name else None,
                    call.turn,
                    call.prompt[:120] if call.prompt else None,
                ),
            )

    async def prompt_runs(self, job: str, limit: int = 10) -> list[tuple[datetime, str, bool]]:
        """A job's newest runs, newest first: when, the prompt it ran with, whether it worked."""
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute(
                    "select at, prompt, ok from studio.model_call where job = %s order by n desc limit %s",
                    (job, limit),
                )
            ).fetchall()
        return [(row["at"], str(row["prompt"] or "not recorded"), bool(row["ok"])) for row in rows]

    async def usage_sums(self, since: datetime) -> list[Sum]:
        """The model calls since a time, by day (UTC), job, model, effort and in-game name (a turn's, else none).

        A call kept without an effort ran at the provider's own, and is counted as "default".
        """
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute(
                    "select (at at time zone 'UTC')::date as day, job, provider, model, name,"
                    " coalesce(nullif(effort, ''), 'default') as effort, count(*) as calls,"
                    " count(*) filter (where not ok) as failures, sum(requests) as requests,"
                    " sum(input_tokens) as input, sum(output_tokens) as output,"
                    " coalesce(sum(cache_read_tokens), 0) as cache_read,"
                    " coalesce(sum(cache_write_tokens), 0) as cache_write, sum(seconds) as seconds"
                    " from studio.model_call where at >= %s group by 1, 2, 3, 4, 5, 6 order by 1, 2, 3, 4, 5, 6",
                    (since,),
                )
            ).fetchall()
        return [Sum.model_validate(row) for row in rows]

    async def turn_runs(self, turn: int) -> list[tuple[str, str, bool]]:
        """The model runs of one turn of the runner, oldest first: the name, the job, whether it worked."""
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute("select name, job, ok from studio.model_call where turn = %s order by n", (turn,))
            ).fetchall()
        return [(str(row["name"]), str(row["job"]), bool(row["ok"])) for row in rows]

    async def latest_runs(self, since: datetime | None = None) -> dict[str, list[tuple[str, str | None]]]:
        """For each job, its newest runs, newest first: when, and the error class (None when it worked)."""
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute(
                    "select job, at, error, ok from ("
                    " select job, at, error, ok, n, row_number() over (partition by job order by n desc) as r"
                    " from studio.model_call where at >= %s) x where r <= %s order by job, n desc",
                    (since or datetime(2000, 1, 1, tzinfo=UTC), LATEST_RUNS),
                )
            ).fetchall()
        out: dict[str, list[tuple[str, str | None]]] = {}
        for row in rows:
            at: datetime = row["at"]
            error = None if row["ok"] else str(row["error"] or "failed")
            out.setdefault(str(row["job"]), []).append((at.astimezone(UTC).isoformat(), error))
        return out

    async def create_conversation(self, title: str) -> Conversation:
        at = now()
        conversation = Conversation(id=uuid4().hex, title=title[:120] or "New conversation", created=at, updated=at)
        async with self._pool.connection() as conn:
            await conn.execute(
                "insert into studio.conversation (id, title, created, updated) values (%s, %s, %s, %s)",
                (conversation.id, conversation.title, at, at),
            )
        return conversation

    async def list_conversations(self, limit: int = 100) -> list[Conversation]:
        """The conversations of the Writers' room, newest first: never one a form's box kept to itself (#480)."""
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute(
                    "select id, title, created, updated, choice from studio.conversation c"
                    " where not " + ONLY_FORM_ASKS + " order by updated desc limit %s",
                    (limit,),
                )
            ).fetchall()
        return [Conversation.model_validate(row) for row in rows]

    async def forget_form_asks(self, before: datetime) -> int:
        """Remove the conversations a form's box kept to itself, last asked before ``before``. What they used stays."""
        async with self._pool.connection() as conn:
            done = await conn.execute(
                "delete from studio.conversation c where c.updated < %s and " + ONLY_FORM_ASKS, (before,)
            )
            return done.rowcount

    async def get_conversation(self, conversation_id: str) -> Conversation | None:
        async with self._pool.connection() as conn:
            row = await (
                await conn.execute(
                    "select id, title, created, updated, choice from studio.conversation where id = %s",
                    (conversation_id,),
                )
            ).fetchone()
        return Conversation.model_validate(row) if row else None

    async def choose_for_conversation(self, conversation_id: str, choice: dict[str, JsonValue]) -> None:
        """Keep the model the person chose in the chat with the conversation."""
        async with self._pool.connection() as conn:
            await conn.execute(
                "update studio.conversation set choice = %s where id = %s", (Jsonb(choice), conversation_id)
            )

    async def rename_conversation(self, conversation_id: str, title: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "update studio.conversation set title = %s, updated = %s where id = %s",
                (title[:120], now(), conversation_id),
            )

    async def delete_conversation(self, conversation_id: str) -> bool:
        async with self._pool.connection() as conn:
            done = await conn.execute("delete from studio.conversation where id = %s", (conversation_id,))
            return done.rowcount > 0

    async def add_message(self, conversation_id: str, role: Role, text: str, parts: list[JsonValue]) -> Message:
        at = now()
        async with self._pool.connection() as conn, conn.transaction():
            row = await (
                await conn.execute(
                    "insert into studio.message (conversation, role, text, parts, created)"
                    " values (%s, %s, %s, %s, %s) returning n",
                    (conversation_id, role, text, Jsonb(parts), at),
                )
            ).fetchone()
            await conn.execute("update studio.conversation set updated = %s where id = %s", (at, conversation_id))
        if row is None:  # pragma: no cover - an insert returning nothing is a driver fault
            raise RuntimeError("the message was not stored")
        return Message(n=int(row["n"]), role=role, text=text, parts=parts, created=at)

    async def messages(self, conversation_id: str, limit: int = 500) -> list[Message]:
        """The conversation's messages, oldest first; at most the newest ``limit``."""
        async with self._pool.connection() as conn:
            rows = await (
                await conn.execute(
                    "select n, role, text, parts, created from studio.message where conversation = %s"
                    " order by n desc limit %s",
                    (conversation_id, limit),
                )
            ).fetchall()
        return [Message.model_validate(row) for row in reversed(rows)]
