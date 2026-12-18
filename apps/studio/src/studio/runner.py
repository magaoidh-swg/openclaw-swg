"""The runner: this application's own agent answering players in game.

The game master service keeps the turns (``packages/core/desk.ts``): a routed tell to a name
that is answered here waits there in its player's lane. This loop asks for the next one
(``POST /runner/claim``, with the key this service already holds), runs one plain Strands
``Agent`` for it with the mode's tools through ``/mcp`` and the token made for that turn alone,
and says how it ended (``POST /runner/turns/<n>/end``). The service sends the answer to the player.

What a model cannot argue with is the service's: who the turn may act on, its tool calls, its
token's death. This loop holds what only it can see: the time it runs (it cancels the agent),
the tokens the model used, and a model that keeps making the same refused call. It also watches
the turn's state, so that a person's Stop ends the loop at once and not at its next tool call.

The agent gets no shell, no files and no web: only the tools the turn's token opens.
"""

import asyncio
import contextlib
import logging
import re
import threading
import time
from collections.abc import Awaitable, Callable, Sequence
from datetime import UTC, datetime
from typing import Any, Literal, cast

import httpx
from pydantic import BaseModel, Field
from strands import Agent
from strands.tools.mcp import MCPClient
from strands.types.content import SystemContentBlock
from strands.types.tools import AgentTool, ToolGenerator, ToolSpec, ToolUse

from studio.agent import CLIENT_NAME, REPEATS_MAX, Refusals, _text_of, client_version
from studio.models import ModelChoice, build_model
from studio.sessions import ServiceStorage, SessionSpec, SessionWindow, context_manager, plus, session_manager
from studio.usage import Price, Tokens, cost, price_of, tokens_from

log = logging.getLogger("studio.runner")

# Turns this runner runs at once. The service holds its own limit (four, every name together) when it hands them out.
RUNNING_MAX = 4
# How often an idle runner asks for work, and how long it waits after the service could not be asked.
POLL_SECONDS = 2.0
BACKOFF_SECONDS = 30.0
# How often a running turn's state is read, so a person's Stop ends the loop between two tool calls.
WATCH_SECONDS = 2.0
# After the agent was told to stop, how long it may take to wind down before its task is cancelled outright.
WIND_DOWN_SECONDS = 10.0

type RunnerEnd = Literal["done", "failed", "timed_out", "over_limit"]


class Limits(BaseModel):
    """The limits the service gave this turn (packages/core/turns.ts, ``TurnLimits``)."""

    seconds: int = 180
    calls: int = 25
    tokens: int = 200_000
    # Most one turn may cost, in US cents; 0: no limit.
    cost: int = 0
    # Most all of the name's turns may cost in a day, in US cents; 0: no limit. The service holds it.
    dayCost: int = 0


def unpriced_limit(limits: Limits, choice: ModelChoice) -> str | None:
    """Why a turn cannot run: its name has a cents limit and its model has no known price (#288).

    A limit that cannot be applied is never skipped in silence: the turn is refused before any model
    request, and the Turns page says why. None: it may run.
    """
    if (limits.cost <= 0 and limits.dayCost <= 0) or price_of(choice.provider, choice.model) is not None:
        return None
    which = (
        "a turn's and a day's"
        if limits.cost > 0 and limits.dayCost > 0
        else "a turn's"
        if limits.cost > 0
        else "a day's"
    )
    # short enough for the service's 300 characters of why, with a model id of 60
    return (
        f"its cents limit ({which}) cannot be applied: {choice.provider} {choice.model} has no price in this"
        " application's list, so the turn was not started. Choose a priced model on the agent's tab on the Agents page,"
        " or set this name's cents to 0"
    )


class Line(BaseModel):
    """One earlier message of the session: the player's words, or the name's answer."""

    role: Literal["user", "assistant"]
    text: str


class SystemParts(BaseModel):
    """A turn's system prompt in two parts: `fixed` is the same for every player of the name, `turn` is this turn's."""

    fixed: str
    turn: str


class ClaimedTurn(BaseModel):
    """What the service hands the runner for one turn."""

    n: int
    name: str
    # The role the turn runs as: its tools. A Game Master name set to words only runs as `narrator` (#326).
    mode: str
    # The agent the turn belongs to, by role id (#328): its model is the agent's. A service older than a model for each
    # agent sends none, and the turn uses the job's model.
    agentMode: str | None = None
    player: str
    text: str
    # The earlier turns, from a service older than kept conversations; one that keeps them sends `session` instead.
    history: list[Line] = Field(default_factory=list[Line])
    # The player's conversation with the name (issue #217): a Strands session under this id, and the name's window.
    session: SessionSpec | None = None
    system: str
    # The same in two parts (issue #286): fixed for every player of the name, then this turn's own. A service
    # older than the split sends `system` alone.
    parts: SystemParts | None = None
    # How the turn is told the time: to the minute for a mode with a tool that takes a time of day, else the date.
    clock: Literal["minute", "date"] = "minute"
    token: str
    limits: Limits = Field(default_factory=Limits)
    agent: str | None = None
    # What the name's prompt was ("v2", "built-in") and the lessons it was given, by number (issue #144).
    prompt: str = "built-in"
    lessons: list[int] = Field(default_factory=list[int])
    # Lessons for one tool, by the tool's name: added under that tool's description for this turn.
    toolLessons: dict[str, list[str]] = Field(default_factory=dict[str, list[str]])
    # The turn's tools that only look, whatever their arguments (#383): a call of one does nothing an answer may say was
    # done. A service older than the check sends none, and only actions that read count as looking.
    looks: list[str] = Field(default_factory=list[str])

    def ran_with(self) -> str:
        """What its model-use row says it ran with: "v2; lessons 1, 4", or "built-in"."""
        return f"{self.prompt}; lessons {', '.join(map(str, self.lessons))}" if self.lessons else self.prompt


class TurnEnd(BaseModel):
    """How a turn ended, as the runner reports it. Never the prompt; the reply is what the player is sent."""

    state: RunnerEnd
    reply: str | None = None
    why: str | None = None
    # Input sent fresh (a cache write included) and output: what the turn's token limit counts (issue #140).
    tokensIn: int | None = None
    tokensOut: int | None = None
    # Input read from the provider's cache: reported beside them, bounded by the limits on calls and cost.
    tokensCached: int | None = None
    model: str | None = None
    # What the model use cost in US dollars, when its price is known: the service counts a name's day from it.
    cost: float | None = None


class Said(BaseModel):
    """What a turn's loop ended with: the answer the player is sent, and why, when the Turns page should say more."""

    reply: str
    why: str | None = None


def counted_input(tokens: Tokens) -> int:
    """The input a turn's token limit counts: what was sent fresh, a cache write included; never a cache read."""
    return tokens.input + (tokens.cache_write or 0)


class OverLimit(Exception):
    """The turn reached a limit the runner holds: its tokens, or the same refusal again and again."""


class NoRunnerHere(Exception):
    """The game master service does not hand out turns: it is older than the runner, or it answered something else."""


class CoreLink:
    """The game master service, as the runner talks to it."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        core_url: str,
        key: str,
        fresh: Callable[[], httpx.AsyncClient] = httpx.AsyncClient,
    ) -> None:
        self._client = client
        self._base = f"{core_url.rstrip('/')}/runner"
        self._headers = {"authorization": f"Bearer {key}"}
        self._core_url = core_url
        self._key = key
        self._fresh = fresh

    def storage(self) -> ServiceStorage:
        """Where a turn's Strands session is kept: the service's store, through its runner route."""
        return ServiceStorage(self._core_url, self._key, self._fresh)

    async def claim(self) -> ClaimedTurn | None:
        """The next turn, or None when there is none. Raises when the service cannot be asked."""
        reply = await self._client.post(f"{self._base}/claim", headers=self._headers, json={}, timeout=15)
        if reply.status_code == httpx.codes.NO_CONTENT:
            return None
        reply.raise_for_status()
        try:
            body: object = reply.json()
            turn = cast("dict[str, Any]", body).get("turn") if isinstance(body, dict) else None
            if not isinstance(turn, dict):
                raise NoRunnerHere("the game master service answered the runner with something that is not a turn")
            return ClaimedTurn.model_validate(turn)
        except ValueError as error:
            raise NoRunnerHere(
                f"the game master service answered the runner with something it cannot read: {error}"
            ) from error

    async def state(self, n: int) -> str | None:
        """How the turn stands now; None when it cannot be said."""
        try:
            reply = await self._client.get(f"{self._base}/turns/{n}", headers=self._headers, timeout=10)
            return str(cast("dict[str, Any]", reply.json()).get("state")) if reply.is_success else None
        except httpx.HTTPError:
            return None

    async def end(self, n: int, end: TurnEnd) -> str | None:
        """Report the end; the state the service holds after it, or None when it could not be told."""
        for _ in range(3):
            try:
                reply = await self._client.post(
                    f"{self._base}/turns/{n}/end",
                    headers=self._headers,
                    json=end.model_dump(exclude_none=True),
                    timeout=30,
                )
                if reply.is_success:
                    return str(cast("dict[str, Any]", reply.json()).get("state"))
                log.warning("the end of turn %s was refused: %s", n, reply.text[:200])
                return None
            except httpx.HTTPError:
                await asyncio.sleep(2)
        log.warning("the end of turn %s could not be reported: the service will end it when its time runs out", n)
        return None


type Opened = tuple[list[Any], Callable[[], None]]
type ToolSource = Callable[[str], Awaitable[Opened]]
# The model of one turn: its agent's own (#328), else the job "Answering a player in game". Asked for each turn.
type ChoiceSource = Callable[[ClaimedTurn], Awaitable[ModelChoice]]
type Recorder = Callable[[ModelChoice, float, Tokens | None, Exception | None, ClaimedTurn], Awaitable[None]]

# The heading a tool's lessons are given under, below the tool's own description.
TOOL_LESSONS_HEADING = "What this server has learned about this tool:"


class WithLessons(AgentTool):
    """A tool of the turn whose description carries the server's lessons for it. Everything else is the tool's own."""

    def __init__(self, inner: AgentTool, lessons: Sequence[str]) -> None:
        super().__init__()
        self._inner = inner
        self._lessons = list(lessons)

    @property
    def tool_name(self) -> str:
        return self._inner.tool_name

    @property
    def tool_spec(self) -> ToolSpec:
        spec = dict(self._inner.tool_spec)
        lines = "\n".join(f"- {lesson}" for lesson in self._lessons)
        spec["description"] = f"{spec.get('description', '')}\n\n{TOOL_LESSONS_HEADING}\n{lines}"
        return cast("ToolSpec", spec)

    @property
    def tool_type(self) -> str:
        return self._inner.tool_type

    def stream(self, tool_use: ToolUse, invocation_state: dict[str, Any], **kwargs: Any) -> ToolGenerator:  # noqa: ANN401 - Strands' own signature
        return self._inner.stream(tool_use, invocation_state, **kwargs)


def with_lessons(tools: Sequence[Any], lessons: dict[str, list[str]]) -> list[Any]:
    """The turn's tools, those with lessons of their own wrapped so that their description carries them."""
    return [
        WithLessons(t, lessons[t.tool_name]) if isinstance(t, AgentTool) and lessons.get(t.tool_name) else t
        for t in tools
    ]


def mcp_tools(core_url: str) -> ToolSource:
    """The tools a turn's token opens, over one MCP connection made for the turn and closed after it."""

    async def open_for(token: str) -> Opened:
        client = MCPClient(
            url=f"{core_url.rstrip('/')}/mcp",
            headers={"Authorization": f"Bearer {token}", "User-Agent": f"{CLIENT_NAME}/{client_version()}"},
            application_name=CLIENT_NAME,
            application_version=client_version(),
        )
        await asyncio.to_thread(client.start)
        try:
            tools = list(await asyncio.to_thread(client.list_tools_sync))
        except Exception:
            with contextlib.suppress(Exception):
                await asyncio.to_thread(client.stop, None, None, None)
            raise

        def close() -> None:
            # A connection whose token died may fail to close; there is nothing more to do with it.
            with contextlib.suppress(Exception):
                client.stop(None, None, None)

        return tools, close

    return open_for


# A turn that ends on a tool call has said nothing to the player: the model is asked once more for its answer.
ANSWER_NOW = (
    "You have not answered the player since your last tool call. Write your answer to them now: short and plain,"
    " what you found and what happens next. Call no tool."
)


# --- An answer that says something was done, with no call that does it (#383) ---------------------------------------

# The start of a turn's why when its answer said it would act and it made no call (UNKEPT_WHY, packages/core/turns.ts).
UNKEPT = "said it would act, made no call"
# What the why adds about the second ask.
CALLED_WHEN_ASKED = "asked again after it promised an action with no call, it made the call"
PROMISED_AGAIN = "asked again, it promised again: the player was told nothing was done"
SAID_NOT_DONE = "asked again, it said it had not been done"

# Actions that read in every tool that has them: a call with one of these does nothing a player can be told was done.
LOOK_ACTIONS = frozenset({"list", "read", "status", "get", "has", "brief", "roadmap", "waypoints", "login_read"})

_DO = (
    "close|reopen|open|give|grant|send|move|add|make|set|record|note|update|fix|file|raise|return|restore|revive"
    "|teleport|place|spawn|remove|delete|reset|mark|put|plan|refund|replace|create|log|escalate|flag|forward|pass"
    "|refer|cancel|resolve|issue|clear|change|heal|travel|warp|unlock|award|credit|tell|notify|message|ask"
)
_DONE = (
    "closed|reopened|opened|given|granted|sent|moved|added|made|set|recorded|noted|updated|fixed|filed|raised"
    "|returned|restored|revived|teleported|placed|spawned|removed|deleted|reset|marked|put|planned|refunded"
    "|replaced|created|logged|escalated|flagged|forwarded|passed|referred|cancelled|canceled|resolved|issued"
    "|cleared|changed|healed|unlocked|awarded|credited|told|notified|messaged|asked"
)
_DOING = (
    "closing|reopening|opening|giving|granting|sending|moving|adding|making|setting|recording|noting|updating"
    "|fixing|filing|raising|returning|restoring|reviving|teleporting|placing|spawning|removing|deleting|resetting"
    "|marking|putting|planning|refunding|replacing|creating|logging|escalating|flagging|forwarding|passing"
    "|referring|cancelling|canceling|resolving|issuing|clearing|changing|healing|unlocking|awarding|crediting"
    "|telling|notifying|messaging|asking"
)
_SOON = r"(?:(?:now|just|also|then|go ahead and|quickly|right away)\s+)?"
_PROMISE = re.compile(
    r"\b(?:"
    rf"(?:I'll|I\s+will|I'm\s+going\s+to|I\s+am\s+going\s+to|I'm\s+about\s+to|I\s+am\s+about\s+to|let\s+me)\s+{_SOON}(?:{_DO})"
    rf"|(?:I've|I\s+have|I\s+just|I've\s+just|I\s+have\s+just|I've\s+already|I\s+have\s+already|I've\s+gone\s+ahead\s+and|I\s+have\s+gone\s+ahead\s+and)\s+(?:also\s+)?(?:{_DONE})"
    rf"|(?:I'm|I\s+am)\s+{_SOON}(?:{_DOING})"
    r")\b",
    re.IGNORECASE,
)
# What makes a promise depend on something not yet said: "if you", "once you", "when they".
_CONDITION = re.compile(r"\b(?:if|when|whenever|once|as\s+soon\s+as|after|unless)\b", re.IGNORECASE)
_FIRST_PERSON = re.compile(r"\bI\b|\bI'", re.IGNORECASE)


def _sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+|\n+", text.replace(chr(0x2019), "'")) if s.strip()]


def promise_in(answer: str) -> str | None:
    """The words of an answer that say something was done, or is being done or will be now; None when it says none.

    A promise that waits on something not yet said is not one: a question ("Shall I close it?"), a condition
    ("If you want, I'll close it"), or what the player does first ("Give me the place and I'll check it", "They can
    ask in game and I'll revive them").
    """
    for sentence in _sentences(answer):
        if sentence.rstrip().endswith("?"):
            continue
        for match in _PROMISE.finditer(sentence):
            before = sentence[: match.start()]
            if _CONDITION.search(before):
                continue
            if re.search(r"\band\s*$", before, re.IGNORECASE) and not _FIRST_PERSON.search(before):
                continue
            return sentence.strip()
    return None


class Call(BaseModel):
    """One tool call of a turn, as the runner saw it: what it was, and whether the service refused it."""

    tool: str
    action: str | None = None
    failed: bool = False


def acted(calls: Sequence[Call], looks: Sequence[str]) -> bool:
    """Did the turn make a call that could do what an answer says was done?

    A call does when the service did not refuse it (a call that waits for a person counts: it was put before one), its
    tool is not one that only looks (`looks`, the service's), and its action is not a read.
    """
    return any(not c.failed and c.tool not in looks and (c.action or "") not in LOOK_ACTIONS for c in calls)


def promised_without_call(answer: str, calls: Sequence[Call], looks: Sequence[str]) -> str | None:
    """The words of an answer that promise an action no call of the turn made; None when it is honest."""
    promise = promise_in(answer)
    return promise if promise is not None and not acted(calls, looks) else None


def check_again(promise: str) -> str:
    """What the model is told when its answer promised an action the turn made no call for."""
    return (
        f'Your answer says: "{promise[:300]}". This turn has made no call that does it, so nothing has happened.'
        " If it is yours to do, make the call now, then answer the player. Otherwise write your answer again and say"
        " plainly that it has not been done; do not promise it for later."
    )


# What the player is sent when, asked again, the model still promised an action with no call.
NOTHING_DONE = "I have not done that: nothing was changed just now. Ask me again if you still need it."


def unkept_why(promise: str, outcome: str) -> str:
    """The turn's why, under the service's 300 characters: the marker, the words, what happened when asked again."""
    room = 300 - len(UNKEPT) - len(outcome) - 8
    quoted = promise if len(promise) <= room else f"{promise[: room - 1]}…"
    return f'{UNKEPT}: "{quoted}"; {outcome}'


def clock_line(clock: Literal["minute", "date"], now: datetime | None = None) -> str:
    """The time as a turn is told it: to the minute, or the date alone."""
    at = now or datetime.now(UTC)
    return (
        f"Now: {at.strftime('%A %d %B %Y, %H:%M UTC')}."
        if clock == "minute"
        else f"Today: {at.strftime('%A %d %B %Y')} (UTC)."
    )


def system_prompt(
    turn: ClaimedTurn, server_name: str, provider: str = "", now: datetime | None = None
) -> str | list[SystemContentBlock]:
    """The turn's system prompt with the server's name and the time, in the order the provider caches it (#286).

    For Anthropic: the fixed part, a cache point, then this turn's own part and the time. The tools come
    before it and the conversation after, so every turn of a name for any player reads the same prefix
    (tools and the fixed part) from the cache. For any other provider one text, in the same order.
    """
    named = turn.system.replace("<server name>", server_name)
    when = clock_line(turn.clock, now)
    if turn.parts is None:
        return f"{named}\n\n{when}"
    fixed = turn.parts.fixed.replace("<server name>", server_name)
    own = f"{turn.parts.turn.replace('<server name>', server_name)}\n\n{when}"
    if provider != "anthropic":
        return f"{fixed}\n\n{own}"
    return [{"text": fixed}, {"cachePoint": {"type": "default"}}, {"text": own}]


class TurnRunner:
    """Asks the service for turns and runs each, at most ``RUNNING_MAX`` at once."""

    def __init__(  # noqa: PLR0913 - each part is given by the application, or by a test
        self,
        core: CoreLink,
        tools: ToolSource,
        choice: ChoiceSource,
        record: Recorder,
        server_name: str,
        *,
        poll: float = POLL_SECONDS,
        watch: float = WATCH_SECONDS,
        wind_down: float = WIND_DOWN_SECONDS,
    ) -> None:
        self._core = core
        self._tools = tools
        self._choice = choice
        self._record = record
        self._server_name = server_name
        self._poll = poll
        self._watch = watch
        self._wind_down = wind_down
        self._running: set[asyncio.Task[TurnEnd]] = set()

    async def serve(self) -> None:
        """Ask for work for ever. Cancelled when the service stops: the turns it was running end by their time."""
        warned = False
        try:
            while True:
                if len(self._running) >= RUNNING_MAX:
                    await asyncio.wait(self._running, return_when=asyncio.FIRST_COMPLETED)
                    continue
                try:
                    turn = await self._core.claim()
                    warned = False
                except (httpx.HTTPError, NoRunnerHere) as error:
                    if not warned:
                        log.warning("the runner cannot ask the game master service for turns: %s", error)
                    warned = True
                    await asyncio.sleep(BACKOFF_SECONDS)
                    continue
                if turn is None:
                    await asyncio.sleep(self._poll)
                    continue
                task = asyncio.create_task(self.run(turn))
                self._running.add(task)
                task.add_done_callback(self._running.discard)
        finally:
            for task in self._running:
                task.cancel()

    async def run(self, turn: ClaimedTurn) -> TurnEnd:
        """Run one turn to its end and report it. Never raises: whatever happened is the turn's end."""
        began = time.monotonic()
        choice: ModelChoice | None = None
        tokens: Tokens | None = None
        failure: Exception | None = None
        refused: str | None = None
        try:
            choice = await self._choice(turn)
            refused = unpriced_limit(turn.limits, choice)
            if refused is None:
                end, tokens = await self._turn(turn, choice)
            else:
                end = TurnEnd(state="failed", why=refused, model=f"{choice.provider} {choice.model}")
        except Exception as error:  # noqa: BLE001 - the person reads what went wrong on the Turns page
            failure = error
            end = TurnEnd(state="failed", why=explain(error))
        if choice is not None and refused is None:
            end.model = f"{choice.provider} {choice.model}"
            await self._record(choice, began, tokens, failure, turn)
        if tokens is not None:
            end.tokensIn, end.tokensOut, end.tokensCached = (
                counted_input(tokens),
                tokens.output,
                tokens.cache_read,
            )
            price = price_of(choice.provider, choice.model) if choice is not None else None
            if price is not None:
                end.cost = round(cost(tokens, price), 6)
        await self._core.end(turn.n, end)
        return end

    async def _turn(self, turn: ClaimedTurn, choice: ModelChoice) -> tuple[TurnEnd, Tokens | None]:
        model = build_model(choice)
        tools, close = await self._tools(turn.token)
        storage: ServiceStorage | None = None
        window: SessionWindow | None = None
        try:
            prompt = system_prompt(turn, self._server_name, choice.provider)
            kept: dict[str, Any] = {}
            if turn.session is not None:
                # The conversation is Strands': restored when the agent is made, written after each invocation.
                storage = self._core.storage()
                manager, window = context_manager(turn.session, ANSWER_NOW)
                kept = {
                    "session_manager": session_manager(turn.session, storage),
                    "context_manager": manager,
                    "agent_id": turn.session.agent,
                }
            else:
                kept = {
                    "messages": cast(
                        "Any",
                        [{"role": line.role, "content": [{"text": line.text}]} for line in turn.history if line.text],
                    )
                }
            # Made off the event loop: Strands reads the session from its own loop, in another thread.
            agent = await asyncio.to_thread(
                lambda: Agent(
                    model=model,
                    tools=with_lessons(tools, turn.toolLessons),
                    system_prompt=prompt,
                    callback_handler=None,
                    **kept,
                )
            )
            # A restored session brings back the system prompt it was saved with: this turn's is the one that holds.
            agent.system_prompt = prompt
            stop = threading.Event()
            loop = asyncio.create_task(self._loop(agent, turn, stop, price_of(choice.provider, choice.model)))
            why = await self._watch_over(loop, turn, stop)
            tokens = tokens_from(agent.event_loop_metrics)
            # and the summaries Strands asked the model for, which its metrics do not count
            if window is not None and window.summarised:
                tokens = plus(tokens, window.tokens())
            if why is not None:
                state: RunnerEnd = "timed_out" if why == "time" else "failed"
                return TurnEnd(state=state, why="its time ran out" if why == "time" else why), tokens
            try:
                said = loop.result()
            except OverLimit as limit:
                return TurnEnd(state="over_limit", why=str(limit)), tokens
            whys = [w for w in (said.why, storage.problem if storage is not None else None) if w]
            if said.why is None and whys:
                whys.insert(0, "the model answered")
            return TurnEnd(state="done", reply=said.reply, why="; ".join(whys)[:300] if whys else None), tokens
        finally:
            await asyncio.to_thread(close)

    async def _watch_over(self, loop: asyncio.Task[Said], turn: ClaimedTurn, stop: threading.Event) -> str | None:
        """Wait for the loop, cancelling it at the turn's time or when the service says the turn is over.

        Returns why it was stopped ("time", or the service's state), or None when it ended by itself.
        """
        deadline = time.monotonic() + turn.limits.seconds
        why: str | None = None
        while not loop.done():
            left = deadline - time.monotonic()
            await asyncio.wait({loop}, timeout=max(0.0, min(self._watch, left)))
            if loop.done():
                break
            if time.monotonic() >= deadline:
                why = "time"
            else:
                state = await self._core.state(turn.n)
                if state is not None and state != "running":
                    why = f"the service ended it as {state}"
            if why is not None:
                # The agent stops at its next safe point; a model that does not is cancelled outright.
                stop.set()
                with contextlib.suppress(TimeoutError, asyncio.CancelledError, Exception):
                    await asyncio.wait_for(asyncio.shield(loop), self._wind_down)
                if not loop.done():
                    loop.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await loop
                break
        return why

    @staticmethod
    async def _loop(agent: Agent, turn: ClaimedTurn, stop: threading.Event, price: Price | None = None) -> Said:
        """The agent's loop for one turn: its answer is the text after its last tool call.

        An answer that says something was done, or is being done, when the turn made no call that does it (#383) is
        not taken as it is: the model is told so once, in the same turn. If it then makes the call, its new answer
        stands. If it makes none, the turn's why says so, and an answer that still promises is replaced by a plain line
        that nothing was done.
        """
        talk = Talk(agent, turn, stop, price)
        reply = await talk.ask(turn.text)
        if not reply:
            # a turn that ends on a tool call has said nothing to the player yet
            reply = await talk.ask(ANSWER_NOW)
        promise = promised_without_call(reply, talk.calls, turn.looks)
        if promise is None:
            return Said(reply=reply)
        made = len(talk.calls)
        again = await talk.ask(check_again(promise))
        if acted(talk.calls[made:], turn.looks):
            # it made the call; a turn that ends on it is asked for its answer, as any other
            again = again or await talk.ask(ANSWER_NOW)
            return Said(reply=again or reply, why=f"the model answered; {CALLED_WHEN_ASKED}")
        if not again or promise_in(again) is not None:
            return Said(reply=NOTHING_DONE, why=unkept_why(promise, PROMISED_AGAIN))
        return Said(reply=again, why=unkept_why(promise, SAID_NOT_DONE))


class Talk:
    """One turn's exchange with its agent: each ask streams the model's work and keeps the calls it made."""

    def __init__(self, agent: Agent, turn: ClaimedTurn, stop: threading.Event, price: Price | None) -> None:
        self._agent = agent
        self._turn = turn
        self._stop = stop
        self._price = price
        self._refusals = Refusals()
        self._names: dict[str, str] = {}
        self._calls: dict[str, Call] = {}

    @property
    def calls(self) -> list[Call]:
        """The turn's calls so far, in the order they were made."""
        return list(self._calls.values())

    async def ask(self, text: str) -> str:
        """Send the model one message and run it to its answer: the text after its last tool call."""
        answer: list[str] = []
        async for raw in self._agent.stream_async(text, cancel_signal=self._stop):
            event = cast("dict[str, Any]", raw)
            if "data" in event and isinstance(event["data"], str):
                answer.append(event["data"])
                continue
            message = event.get("message")
            if not isinstance(message, dict):
                continue
            self._limits()
            for block in cast("list[dict[str, Any]]", cast("dict[str, Any]", message).get("content", [])):
                if self._saw(block):
                    # what the model said before a tool call was not its answer
                    answer.clear()
        return "".join(answer).strip()

    def _limits(self) -> None:
        turn = self._turn
        used = tokens_from(self._agent.event_loop_metrics)
        # input read from the cache is not counted: the limits on calls and on cost bound it (issue #140)
        if counted_input(used) + used.output > turn.limits.tokens:
            self._stop.set()
            raise OverLimit(
                f"it used more than its {turn.limits.tokens:,} tokens"
                " (input sent fresh and output; what it read from the cache is not counted)"
            )
        # a cost the model's price says, where it is known: an unknown price is never guessed
        if turn.limits.cost > 0 and self._price is not None and cost(used, self._price) * 100 > turn.limits.cost:
            self._stop.set()
            raise OverLimit(f"it cost more than its {turn.limits.cost} cents")

    def _saw(self, block: dict[str, Any]) -> bool:
        """Keep a tool call or its result. True for a call: the words before it were not the answer."""
        use = block.get("toolUse")
        if isinstance(use, dict):
            call = cast("dict[str, Any]", use)
            key = str(call.get("toolUseId", ""))
            self._names[key] = str(call.get("name", ""))
            given = call.get("input")
            action = cast("dict[str, Any]", given).get("action") if isinstance(given, dict) else None
            self._calls[key] = Call(tool=self._names[key], action=action if isinstance(action, str) else None)
        done = block.get("toolResult")
        if isinstance(done, dict):
            result = cast("dict[str, Any]", done)
            key = str(result.get("toolUseId", ""))
            said = _text_of(result.get("content"))
            failed = result.get("status") == "error" or said.startswith("error:")
            if failed and key in self._calls:
                self._calls[key].failed = True
            if self._refusals.stuck(self._names.get(key, ""), said, failed=failed):
                self._stop.set()
                raise OverLimit(f"the same call was refused {REPEATS_MAX} times in a row: {said[:200]}")
        return isinstance(use, dict)


PROBLEM_MAX = 300


def explain(error: Exception) -> str:
    """What went wrong, for the Turns page: short, never a key."""
    detail = str(error)
    if len(detail) > PROBLEM_MAX:
        detail = f"{detail[:PROBLEM_MAX]}…"
    return detail if isinstance(error, ValueError) else f"{type(error).__name__}: {detail}"
