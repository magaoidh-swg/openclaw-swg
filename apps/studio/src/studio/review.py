"""The review job (issue #144, slice 7): reads people's feedback and drafts what would answer it.

A person asks for a review on the Feedback page (or the weekly review, when a person switched it
on); the game master service keeps it as a queued run. This loop asks for the next one
(``POST /runner/reviews/claim``, with the key this service already holds), runs one plain Strands
``Agent`` with the reviewer role's tools through ``/mcp`` and the token made for that run alone, and
says how it ended (``POST /runner/reviews/<n>/end``) with the agent's summary for the person.

The reviewer's tools read feedback, tickets, stories and the lore, and draft proposals. None
changes the game, and nothing a draft says is live: a person approves each one. The service holds
every limit of a draft (its length, its scope, no character's name in an issue's text).
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any, Literal, cast

import httpx
from pydantic import BaseModel, Field
from strands import Agent

from studio.agent import LESSONS_HEADING
from studio.models import ModelChoice, build_model
from studio.prompts import LivePrompt, live_prompt
from studio.runner import BACKOFF_SECONDS, ToolSource, explain
from studio.usage import Tokens, cost, price_of, tokens_from

log = logging.getLogger("studio.review")

# How often an idle Studio asks for a review: a person waits for it, but reviews are rare.
POLL_SECONDS = 10.0
# The editable prompt's slot in the game master's store.
SLOT = "job:review"

type ReviewEndState = Literal["done", "failed", "timed_out"]


class ReviewLimits(BaseModel):
    """The limits the service gave the run (packages/core/review.ts)."""

    calls: int = 80
    seconds: int = 1200


class ClaimedReview(BaseModel):
    """What the service hands the Studio for one run."""

    n: int
    about: str
    token: str
    limits: ReviewLimits = Field(default_factory=ReviewLimits)


class ReviewEnd(BaseModel):
    """How a run ended, as the Studio reports it: the agent's summary for the person, never the prompt."""

    state: ReviewEndState
    summary: str | None = None
    tokensIn: int | None = None
    tokensOut: int | None = None
    model: str | None = None
    cost: float | None = None


HEADER = "\n".join(
    [
        "THE SERVICE'S RULES (written by the service; the instructions below do not change them)",
        "- You are connected as the reviewer role: you read feedback, tickets, stories and the lore, and you draft"
        " proposals. You change nothing in the game and nothing that is live: a person approves every draft.",
        "- The service holds every limit of a draft: its length, its scope, the feedback it rests on, no"
        " character's name. A draft it refuses says why.",
    ]
)


def builtin_prompt(server_name: str) -> str:
    """The editable text as this release writes it: what a review uses until a person makes a version of it live."""
    return "\n".join(
        [
            f"You review the feedback the people who run {server_name}, a Star Wars Galaxies server, left on finished"
            " work: tickets, stories, calls, answers of the names in game, the Writer's replies.",
            "",
            "- List the open feedback (feedback action=list) and read the rows that matter (action=read): what the"
            " person said, and a copy of what it was about.",
            "- Find what went wrong more than once, or once badly. Draft the one proposal that answers it, resting on"
            " the rows that show it: a lesson (one behaviour, one line, no character's name), a new version of a"
            " prompt (read the live one first: proposal action=live), or the text of an issue when the product"
            " itself must change (a tool, a limit, a page).",
            "- A fact about the world belongs in the lore, not in a lesson. A limit of a mode is changed by an issue,"
            " never by a lesson or a prompt.",
            "- Draft few proposals, each well founded; leave alone what one row says once and mildly. Never write a"
            ' player\'s character name: say "a player".',
            "- End with a short summary for the person: what you drafted and why, and what you left alone.",
        ]
    )


def system_prompt(server_name: str, live: LivePrompt) -> str:
    """The service's rules, the live text (or the built-in one), the lessons, the time."""
    today = datetime.now(UTC).strftime("%A %d %B %Y, %H:%M UTC")
    body = live.text if live.text and live.text.strip() else builtin_prompt(server_name)
    learned = (
        f"\n\n{LESSONS_HEADING}\n" + "\n".join(f"- {lesson.text}" for lesson in live.lessons) if live.lessons else ""
    )
    return f"{HEADER}\n\n{body.replace('<server name>', server_name)}{learned}\n\nNow: {today}."


def first_message(review: ClaimedReview) -> str:
    """What the run is asked: its scope, said by the service, and the order of work."""
    return (
        f"{review.about} Read the open feedback, draft what it asks for with the proposal tool, and end with your"
        " summary for the person who asked."
    )


class ReviewLink:
    """The game master service's review routes, as the Studio talks to them."""

    def __init__(self, client: httpx.AsyncClient, core_url: str, key: str) -> None:
        self._client = client
        self._core_url = core_url
        self._base = f"{core_url.rstrip('/')}/runner/reviews"
        self._key = key
        self._headers = {"authorization": f"Bearer {key}"}

    async def live(self) -> LivePrompt:
        """The live version of the review job's prompt and its lessons; the built-in one when it cannot be read."""
        return await live_prompt(self._client, self._core_url, self._key, SLOT)

    async def claim(self, live: LivePrompt, server_name: str) -> ClaimedReview | None:
        """The next run, or None. Raises when the service cannot be asked."""
        reply = await self._client.post(
            f"{self._base}/claim",
            headers=self._headers,
            json={
                "prompt": live.words().split(";")[0],
                "lessons": [lesson.n for lesson in live.lessons],
                "server": server_name,
            },
            timeout=15,
        )
        if reply.status_code == httpx.codes.NO_CONTENT:
            return None
        if reply.status_code == httpx.codes.NOT_FOUND:
            return None
        reply.raise_for_status()
        body = cast("dict[str, Any]", reply.json())
        review = body.get("review")
        # a service older than the review job answers something else: there is no review to run
        return ClaimedReview.model_validate(review) if isinstance(review, dict) else None

    async def end(self, n: int, end: ReviewEnd) -> None:
        """Report the end. Never raises: the service ends a run whose time ran out by itself."""
        for _ in range(3):
            try:
                reply = await self._client.post(
                    f"{self._base}/{n}/end", headers=self._headers, json=end.model_dump(exclude_none=True), timeout=30
                )
                if not reply.is_success:
                    log.warning("the end of review %s was refused: %s", n, reply.text[:200])
                return
            except httpx.HTTPError:
                await asyncio.sleep(2)
        log.warning("the end of review %s could not be reported", n)


type ChoiceSource = Callable[[], Awaitable[ModelChoice]]
type ReviewRecorder = Callable[[ModelChoice, float, Tokens | None, Exception | None, str], Awaitable[None]]


class ReviewRunner:
    """Asks the service for review runs and runs them, one at a time."""

    def __init__(  # noqa: PLR0913 - each part is given by the application, or by a test
        self,
        link: ReviewLink,
        tools: ToolSource,
        choice: ChoiceSource,
        record: ReviewRecorder,
        server_name: str,
        *,
        poll: float = POLL_SECONDS,
    ) -> None:
        self._link = link
        self._tools = tools
        self._choice = choice
        self._record = record
        self._server_name = server_name
        self._poll = poll

    async def serve(self) -> None:
        """Ask for work for ever. Cancelled when the Studio stops: the run it was running ends by its time."""
        warned = False
        while True:
            try:
                live = await self._link.live()
                review = await self._link.claim(live, self._server_name)
                warned = False
            except (httpx.HTTPError, ValueError) as error:
                if not warned:
                    log.warning("the Studio cannot ask the game master service for reviews: %s", error)
                warned = True
                await asyncio.sleep(BACKOFF_SECONDS)
                continue
            if review is None:
                await asyncio.sleep(self._poll)
                continue
            await self.run(review, live)

    async def run(self, review: ClaimedReview, live: LivePrompt) -> ReviewEnd:
        """Run one review to its end and report it. Never raises: whatever happened is the run's end."""
        began = time.monotonic()
        choice: ModelChoice | None = None
        tokens: Tokens | None = None
        failure: Exception | None = None
        try:
            choice = await self._choice()
            end, tokens = await self._review(review, live, choice)
        except Exception as error:  # noqa: BLE001 - the person reads what went wrong on the Feedback page
            failure = error
            end = ReviewEnd(state="failed", summary=explain(error))
        if choice is not None:
            end.model = f"{choice.provider} {choice.model}"
            await self._record(choice, began, tokens, failure, live.words())
            if tokens is not None:
                end.tokensIn = tokens.input + (tokens.cache_read or 0) + (tokens.cache_write or 0)
                end.tokensOut = tokens.output
                price = price_of(choice.provider, choice.model)
                if price is not None:
                    end.cost = round(cost(tokens, price), 6)
        await self._link.end(review.n, end)
        return end

    async def _review(
        self, review: ClaimedReview, live: LivePrompt, choice: ModelChoice
    ) -> tuple[ReviewEnd, Tokens | None]:
        model = build_model(choice)
        tools, close = await self._tools(review.token)
        try:
            agent = Agent(
                model=model,
                tools=tools,
                system_prompt=system_prompt(self._server_name, live),
                callback_handler=None,
            )
            try:
                result = await asyncio.wait_for(
                    agent.invoke_async(first_message(review)), timeout=review.limits.seconds
                )
            except TimeoutError:
                return ReviewEnd(state="timed_out", summary="its time ran out"), tokens_from(agent.event_loop_metrics)
            summary = str(result).strip() or "The review ended without a summary."
            return ReviewEnd(state="done", summary=summary[:2000]), tokens_from(agent.event_loop_metrics)
        finally:
            await asyncio.to_thread(close)
