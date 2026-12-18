"""The runner of the turns (studio.runner), with no model and no game master service.

A scripted model plays the model: it answers each request with the next step of its script, a
tool call or words, and can be slow on purpose. A made-up game master service (an
``httpx.MockTransport``) hands out turns and takes their ends. The tools are plain Python
functions given to the agent in place of the turn's MCP connection.
"""

import asyncio
import json
import time
from collections.abc import AsyncGenerator, AsyncIterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import SecretStr
from strands import tool
from strands.models import Model
from strands.models.anthropic import AnthropicModel
from strands.types.content import SystemContentBlock
from strands.types.tools import ToolSpec

from studio.models import ModelChoice, build_model
from studio.runner import (
    ANSWER_NOW,
    NOTHING_DONE,
    TOOL_LESSONS_HEADING,
    UNKEPT,
    Call,
    ClaimedTurn,
    CoreLink,
    Limits,
    TurnEnd,
    TurnRunner,
    acted,
    promise_in,
    promised_without_call,
    system_prompt,
    unpriced_limit,
)
from studio.sessions import MEMORY_LABEL, label_summaries
from studio.usage import Tokens, cost, price_of

USAGE = {"inputTokens": 1000, "outputTokens": 50, "totalTokens": 1050}


@dataclass
class Step:
    """One answer of the scripted model: words, or a tool call."""

    text: str = ""
    tool: str = ""
    args: dict[str, Any] = field(default_factory=dict[str, Any])
    usage: dict[str, int] = field(default_factory=lambda: dict(USAGE))
    # seconds before each event: a model that is slow on purpose
    slow: float = 0.0
    fail: Exception | None = None


class ScriptedToolModel(Model):
    """A Strands model that answers each request with the next step of its script."""

    def __init__(self, script: Sequence[Step]) -> None:
        self._script = list(script)
        self.config: dict[str, Any] = {"model_id": "scripted"}
        self.prompts: list[Any] = []

    def update_config(self, **model_config: Any) -> None:
        self.config.update(model_config)

    def get_config(self) -> dict[str, Any]:
        return self.config

    async def structured_output(self, *args: Any, **kwargs: Any) -> AsyncGenerator[dict[str, Any]]:
        del args, kwargs
        raise NotImplementedError
        yield {}

    async def stream(self, messages: Any, *args: Any, **kwargs: Any) -> AsyncIterable[Any]:
        self.prompts.append(
            {
                "messages": messages,
                "system": kwargs.get("system_prompt", args[1] if len(args) > 1 else None),
                "specs": args[0] if args else kwargs.get("tool_specs", []),
            }
        )
        step = self._script.pop(0) if self._script else Step(text="(the script ran out)")
        if step.fail is not None:
            raise step.fail
        events: list[dict[str, Any]] = [{"messageStart": {"role": "assistant"}}]
        if step.tool:
            events += [
                {
                    "contentBlockStart": {
                        "start": {"toolUse": {"toolUseId": f"t{len(self.prompts)}", "name": step.tool}}
                    }
                },
                {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(step.args)}}}},
                {"contentBlockStop": {}},
                {"messageStop": {"stopReason": "tool_use"}},
            ]
        else:
            events += [{"contentBlockStart": {"start": {}}}]
            events += [{"contentBlockDelta": {"delta": {"text": word}}} for word in step.text.split(" ") if word]
            events += [{"contentBlockStop": {}}, {"messageStop": {"stopReason": "end_turn"}}]
        events.append({"metadata": {"usage": step.usage, "metrics": {"latencyMs": 5}}})
        for event in events:
            if step.slow:
                await asyncio.sleep(step.slow)
            delta = event.get("contentBlockDelta", {}).get("delta", {})
            yield {"contentBlockDelta": {"delta": {"text": delta["text"] + " "}}} if "text" in delta else event


@tool
def inspect(player: str) -> str:
    """What the game says about a character."""
    return f"{player}: level 34, online, on tatooine"


@tool
def ticket(action: str) -> str:
    """A support ticket."""
    return f"error: the ticket tool refuses {action}"


class Core:
    """The game master service's /runner routes, made up."""

    def __init__(self, turns: Sequence[dict[str, Any]] = ()) -> None:
        self.queue = list(turns)
        self.states: dict[int, str] = {}
        self.ends: dict[int, dict[str, Any]] = {}
        self.keys: list[str] = []
        # the kept conversations (issue #217), by Strands' key; a status to answer instead, to play a failing service
        self.blobs: dict[str, bytes] = {}
        self.blob_status: dict[str, int] = {}

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.keys.append(request.headers.get("authorization", ""))
        path = request.url.path
        if path == "/runner/sessions/blob":
            return self.blob(request)
        if path == "/runner/claim":
            if not self.queue:
                return httpx.Response(204)
            turn = self.queue.pop(0)
            self.states[turn["n"]] = "running"
            return httpx.Response(200, json={"turn": turn})
        n = int(path.split("/")[3])
        if path.endswith("/end"):
            self.ends[n] = json.loads(request.content)
            if self.states.get(n) == "running":
                self.states[n] = self.ends[n]["state"]
            return httpx.Response(200, json={"n": n, "state": self.states.get(n)})
        return httpx.Response(200, json={"n": n, "state": self.states.get(n, "running")})

    def blob(self, request: httpx.Request) -> httpx.Response:
        """/runner/sessions/blob as the service answers it: the bytes by key, the keys by prefix."""
        if request.method in self.blob_status:
            return httpx.Response(self.blob_status[request.method], json={"error": "made up"})
        prefix = request.url.params.get("prefix")
        if prefix is not None:
            return httpx.Response(200, json={"keys": sorted(k for k in self.blobs if k.startswith(prefix))})
        key = request.url.params["key"]
        if request.method == "PUT":
            self.blobs[key] = request.content
            return httpx.Response(204)
        if request.method == "DELETE":
            self.blobs.pop(key, None)
            return httpx.Response(204)
        return httpx.Response(200, content=self.blobs[key]) if key in self.blobs else httpx.Response(404)

    def kept(self, session: str = "support.kira") -> list[dict[str, Any]]:
        """The messages of the kept conversation, as Strands wrote them."""
        data = self.blobs[f"session/{session}/scopes/agent/support/snapshots/snapshot_latest.json"]
        return json.loads(data)["data"]["messages"]


def a_turn(n: int = 7, **more: Any) -> dict[str, Any]:
    return {
        "n": n,
        "kind": "tell",
        "name": "Support",
        "mode": "support",
        "player": "kira",
        "text": "I lost my datapad.",
        "history": [{"role": "user", "text": "hello"}, {"role": "assistant", "text": "Hello, kira."}],
        "system": "You answer tells in game as Support.\nYou are the support agent on <server name>.",
        "token": "swgt_made_up",
        "limits": {"seconds": 30, "calls": 25, "tokens": 200000},
        "agent": "Support",
        **more,
    }


A_CHOICE = ModelChoice(job="answer", provider="ollama", model="made-up", base_url="http://nowhere:11434")


@dataclass
class Setup:
    core: Core
    runner: TurnRunner
    model: ScriptedToolModel
    recorded: list[tuple[str, int, Tokens | None, str | None]]
    opened: list[str]
    closed: list[str]
    ran: list[str]
    # the agent each turn asked its model for: a turn's model is its agent's (#328)
    asked: list[str | None]


def setup(
    script: Sequence[Step],
    turns: Sequence[dict[str, Any]] = (),
    choice: ModelChoice = A_CHOICE,
    given: Sequence[Any] | None = None,
    **timing: float,
) -> Setup:
    core = Core(turns)
    model = ScriptedToolModel(script)
    recorded: list[tuple[str, int, Tokens | None, str | None]] = []
    ran: list[str] = []
    opened: list[str] = []
    closed: list[str] = []

    async def tools(token: str) -> tuple[list[Any], Any]:
        opened.append(token)
        return list(given if given is not None else [inspect, ticket]), lambda: closed.append(token)

    asked: list[str | None] = []

    async def pick(turn: ClaimedTurn) -> ModelChoice:
        asked.append(turn.agentMode)
        return choice

    async def record(
        chosen: ModelChoice, began: float, tokens: Tokens | None, error: Exception | None, turn: ClaimedTurn
    ) -> None:
        del chosen, began
        recorded.append((turn.name, turn.n, tokens, type(error).__name__ if error else None))
        ran.append(turn.ran_with())

    client = httpx.AsyncClient(transport=httpx.MockTransport(core.handle), base_url="http://core:8080")
    runner = TurnRunner(
        CoreLink(
            client,
            "http://core:8080",
            "the-studio-key",
            lambda: httpx.AsyncClient(transport=httpx.MockTransport(core.handle)),
        ),
        tools,
        pick,
        record,
        "Made-up Galaxy",
        **timing,
    )
    return Setup(core, runner, model, recorded, opened, closed, ran, asked)


def with_model(s: Setup, monkeypatch: Any) -> None:
    monkeypatch.setattr("studio.runner.build_model", lambda choice: s.model)


async def test_a_turn_reads_the_game_through_its_tools_and_answers_the_player(monkeypatch: Any) -> None:
    s = setup(
        [Step(tool="inspect", args={"player": "kira"}), Step(text="Your datapad is gone; I have asked a person.")]
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end.state == "done"
    assert end.reply == "Your datapad is gone; I have asked a person."
    assert (end.tokensIn, end.tokensOut, end.model) == (2000, 100, "ollama made-up")
    # the service was told, with the Studio's key; the tools were opened with the turn's token and closed after
    assert s.core.ends[7] == {
        "state": "done",
        "reply": end.reply,
        "tokensIn": 2000,
        "tokensOut": 100,
        "model": "ollama made-up",
        # a model on the server's own machine costs nothing
        "cost": 0.0,
    }
    assert set(s.core.keys) == {"Bearer the-studio-key"}
    assert (s.opened, s.closed) == (["swgt_made_up"], ["swgt_made_up"])
    # what the model read: the session, the tell, the header with the server's name, a tool result
    first = s.model.prompts[0]
    assert [m["content"][0]["text"] for m in first["messages"]] == ["hello", "Hello, kira.", "I lost my datapad."]
    assert "You are the support agent on Made-up Galaxy." in first["system"]
    assert "kira: level 34" in json.dumps(s.model.prompts[1]["messages"])
    # its use is recorded under the name and the turn
    assert s.recorded == [("Support", 7, Tokens(requests=2, input=2000, output=100), None)]
    # a service older than a model for each agent names none: the turn's model is the job's
    assert s.asked == [None]


async def test_a_turn_asks_for_its_agents_model_and_a_words_only_turn_is_the_game_masters(monkeypatch: Any) -> None:
    s = setup([Step(text="A recap."), Step(text="Hello.")])
    with_model(s, monkeypatch)
    # a Game Master name set to words only runs as the narrator's role, and is still the Game Master's (#326, #328)
    words = a_turn(8, name="Holocron", mode="narrator", agentMode="gamemaster", agent="Game master")
    assert (await s.runner.run(ClaimedTurn.model_validate(words))).state == "done"
    assert (await s.runner.run(ClaimedTurn.model_validate(a_turn(9, agentMode="support")))).state == "done"
    assert s.asked == ["gamemaster", "support"]


def kept_turn(n: int, text: str, **session: Any) -> ClaimedTurn:
    """A turn of a service that keeps conversations: a session in place of the history."""
    spec = {"id": "support.kira", "agent": "support", "keepTurns": 6, "summariseAfter": 12, "returning": False}
    return ClaimedTurn.model_validate(a_turn(n, text=text, history=[], session={**spec, **session}))


def said(prompt: dict[str, Any]) -> list[str]:
    """The text of each message a model request carried."""
    return [str(b.get("text", "")) for m in prompt["messages"] for b in m["content"] if "text" in b]


async def test_a_conversation_is_kept_by_strands_in_the_service_and_the_next_turn_starts_from_it(
    monkeypatch: Any,
) -> None:
    s = setup([Step(tool="inspect", args={"player": "kira"}), Step(text="Your datapad is gone."), Step(text="Yes.")])
    with_model(s, monkeypatch)
    first = await s.runner.run(kept_turn(7, "I lost my datapad."))
    assert first.state == "done"
    assert first.why is None
    # Strands wrote its snapshot under its own key, through the service, with the Studio's key
    kept = s.core.kept()
    assert [m["role"] for m in kept] == ["user", "assistant", "user", "assistant"]
    assert kept[0]["content"][0]["text"] == "I lost my datapad."
    assert kept[-1]["content"][0]["text"].strip() == "Your datapad is gone."
    assert set(s.core.keys) == {"Bearer the-studio-key"}
    # the next turn is the same conversation: restored by Strands, with this turn's system prompt, not the saved one
    second = kept_turn(8, "Is it back?", returning=False)
    second.system = "You answer tells in game as Support.\nA NEW PROMPT VERSION."
    end = await s.runner.run(second)
    assert end.reply == "Yes."
    last = s.model.prompts[-1]
    assert said(last)[0] == "I lost my datapad."
    assert said(last)[-1] == "Is it back?"
    assert "A NEW PROMPT VERSION." in str(last["system"])
    assert len(s.core.kept()) == 6


async def test_past_the_names_turns_the_older_ones_become_one_summary_the_model_writes(monkeypatch: Any) -> None:
    script = [Step(text=f"Answer {i}.") for i in range(1, 4)]
    script += [Step(text="kira asked three questions; each was answered."), Step(text="Answer 4.")]
    s = setup(script)
    with_model(s, monkeypatch)
    for n in range(1, 5):
        end = await s.runner.run(kept_turn(n, f"Question {n}?", keepTurns=1, summariseAfter=3))
        assert end.state == "done"
    assert end.reply == "Answer 4."
    # the fourth turn's request: Strands' summary of the older turns, then the newest turn word for word
    texts = said(s.model.prompts[-1])
    assert any("kira asked three questions" in t for t in texts)
    # it is labelled as the name's memory, not the record (#410), once
    summary = next(t for t in texts if "kira asked three questions" in t)
    assert summary.startswith("[Summarized")
    assert summary.count(MEMORY_LABEL) == 1
    assert summary.index(MEMORY_LABEL) < summary.index("kira asked three questions")
    assert texts[-1] == "Question 4?"
    assert not any(t == "Question 2?" for t in texts)
    kept = json.dumps(s.core.kept())
    assert "kira asked three questions" in kept
    assert "Question 2?" not in kept
    # the summary's model call is counted with the turn's: two requests, not one
    assert s.recorded[-1][2] == Tokens(requests=2, input=2000, output=100)


def test_a_summary_placed_as_text_is_labelled_as_memory_once_and_nothing_else_is() -> None:
    summary = {"text": "[Summarized: earlier messages, ~900 tokens]\n\nTicket 11 is about waypoints."}
    words = {"text": "Ticket 11 is open."}
    messages: list[Any] = [
        {"role": "user", "content": [{"text": "Hello."}]},
        {"role": "user", "content": [summary]},
        {"role": "assistant", "content": [words]},
    ]
    assert label_summaries(messages) == 1
    assert (
        summary["text"]
        == f"[Summarized: earlier messages, ~900 tokens]\n\n{MEMORY_LABEL}\n\nTicket 11 is about waypoints."
    )
    assert words["text"] == "Ticket 11 is open."
    # labelled already: not again
    assert label_summaries(messages) == 0
    # a summary with no body keeps its marker first
    bare: list[Any] = [{"role": "user", "content": [{"text": "[Summarized: earlier messages]"}]}]
    assert label_summaries(bare) == 1
    assert bare[0]["content"][0]["text"] == f"[Summarized: earlier messages]\n\n{MEMORY_LABEL}"


async def test_a_returning_player_has_every_earlier_turn_summarised_before_the_answer(monkeypatch: Any) -> None:
    s = setup(
        [Step(text="Answer 1."), Step(text="Answer 2."), Step(text="Earlier: two questions."), Step(text="Back.")]
    )
    with_model(s, monkeypatch)
    await s.runner.run(kept_turn(1, "Question 1?"))
    await s.runner.run(kept_turn(2, "Question 2?"))
    end = await s.runner.run(kept_turn(3, "I am back.", returning=True))
    assert end.reply == "Back."
    texts = said(s.model.prompts[-1])
    assert any("Earlier: two questions." in t for t in texts)
    assert texts[-1] == "I am back."
    assert "Question 2?" not in texts


async def test_a_conversation_that_cannot_be_read_is_not_written_over_and_the_turn_says_so(monkeypatch: Any) -> None:
    s = setup([Step(text="Hello."), Step(text="Hello again.")])
    with_model(s, monkeypatch)
    await s.runner.run(kept_turn(1, "Hi."))
    before = dict(s.core.blobs)
    s.core.blob_status["GET"] = 503
    end = await s.runner.run(kept_turn(2, "Hi?"))
    assert end.state == "done"
    assert end.reply == "Hello again."
    assert end.why is not None and "could not be read" in end.why
    assert s.core.blobs == before


async def test_a_conversation_the_service_refuses_to_keep_leaves_the_answer_and_says_why(monkeypatch: Any) -> None:
    s = setup([Step(text="Hello.")])
    with_model(s, monkeypatch)
    s.core.blob_status["PUT"] = 413
    end = await s.runner.run(kept_turn(1, "Hi."))
    assert (end.state, end.reply) == ("done", "Hello.")
    assert end.why is not None and "was not kept" in end.why


async def test_a_names_tool_lessons_are_under_that_tools_description_and_the_run_records_what_it_ran_with(
    monkeypatch: Any,
) -> None:
    s = setup([Step(text="Done.")])
    with_model(s, monkeypatch)
    turn = a_turn(prompt="v2", lessons=[1, 3], toolLessons={"ticket": ["Read the ticket before you plan."]})
    end = await s.runner.run(ClaimedTurn.model_validate(turn))
    assert end.state == "done"
    # the model was offered the tools: ticket's description carries its lesson, inspect's is its own
    specs = {spec["name"]: spec["description"] for spec in s.model.prompts[0]["specs"]}
    assert specs["ticket"].startswith("A support ticket.")
    assert specs["ticket"].endswith(f"{TOOL_LESSONS_HEADING}\n- Read the ticket before you plan.")
    assert specs["inspect"] == "What the game says about a character."
    # its model-use row says which prompt version and lessons it ran with
    assert s.ran == ["v2; lessons 1, 3"]
    # a turn with none of either says built-in
    s2 = setup([Step(text="Done.")])
    with_model(s2, monkeypatch)
    await s2.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert s2.ran == ["built-in"]


async def test_a_turn_over_its_cost_ends_over_its_limit_and_its_cost_is_reported(monkeypatch: Any) -> None:
    priced = ModelChoice(job="answer", provider="anthropic", model="claude-haiku-5-5", api_key=SecretStr("made-up"))
    price = price_of(priced.provider, priced.model)
    assert price is not None
    # each request of the scripted model uses 1,000 tokens in and 50 out: the first one already costs more than nothing
    s = setup([Step(tool="inspect", args={"player": "kira"}), Step(text="Done.")], choice=priced)
    with_model(s, monkeypatch)
    end = await s.runner.run(
        ClaimedTurn.model_validate(a_turn(limits={"seconds": 30, "calls": 25, "tokens": 200000, "cost": 0}))
    )
    assert end.state == "done"
    assert end.cost == round(cost(Tokens(requests=2, input=2000, output=100), price), 6)
    assert s.core.ends[7]["cost"] == end.cost
    # a limit below what one request costs ends the turn after its first request
    big = {"inputTokens": 150_000, "outputTokens": 1_000, "totalTokens": 151_000}
    assert cost(Tokens(requests=1, input=150_000, output=1_000), price) * 100 > 1
    tight = setup([Step(tool="inspect", args={"player": "kira"}, usage=big), Step(text="Done.")], choice=priced)
    with_model(tight, monkeypatch)
    limits = {"seconds": 30, "calls": 25, "tokens": 2_000_000, "cost": 1}
    over = await tight.runner.run(ClaimedTurn.model_validate(a_turn(limits=limits)))
    assert over.state == "over_limit"
    assert over.why == "it cost more than its 1 cents"


async def test_a_cents_limit_on_a_model_with_no_price_refuses_the_turn_before_it_starts(monkeypatch: Any) -> None:
    """#288: a limit that cannot be applied is never skipped in silence."""
    unpriced = ModelChoice(job="answer", provider="openai", model="gpt-made-up", api_key=SecretStr("made-up"))
    assert price_of(unpriced.provider, unpriced.model) is None
    s = setup([Step(text="Never asked.")], choice=unpriced)
    with_model(s, monkeypatch)
    limits = {"seconds": 30, "calls": 25, "tokens": 200000, "cost": 25, "dayCost": 300}
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(limits=limits)))
    assert end.state == "failed"
    assert end.model == "openai gpt-made-up"
    assert end.why is not None
    assert end.why.startswith(
        "its cents limit (a turn's and a day's) cannot be applied: openai gpt-made-up has no price in this"
        " application's list, so the turn was not started."
    )
    # whole within the 300 characters the service keeps of a why, even with a long model id
    long = ModelChoice(job="answer", provider="compatible", model="x" * 60, base_url="http://nowhere")
    assert len(unpriced_limit(Limits(cost=10_000, dayCost=1_000_000), long) or "") <= 300
    assert s.core.ends[7]["state"] == "failed"
    # no model request, no tool connection, no model-use row
    assert s.model.prompts == []
    assert s.opened == []
    assert s.recorded == []
    # a day's limit alone does it too; with no cents limit the same model runs
    alone = setup([], choice=unpriced)
    day = {"seconds": 30, "calls": 25, "tokens": 200000, "cost": 0, "dayCost": 300}
    said = (await alone.runner.run(ClaimedTurn.model_validate(a_turn(limits=day)))).why or ""
    assert "(a day's)" in said
    free = setup([Step(text="Hello.")], choice=unpriced)
    with_model(free, monkeypatch)
    assert (await free.runner.run(ClaimedTurn.model_validate(a_turn()))).state == "done"
    # a model on the owner's machine has a price, nothing, and a cents limit holds on it
    local = setup([Step(text="Hello.")])
    with_model(local, monkeypatch)
    assert (await local.runner.run(ClaimedTurn.model_validate(a_turn(limits=limits)))).state == "done"


async def test_no_key_fails_the_turn_with_a_sentence_and_the_player_is_not_shown_it() -> None:
    no_key = ModelChoice(job="answer", provider="anthropic", model="claude-made-up", api_key=None)
    s = setup([], choice=no_key)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end == TurnEnd(
        state="failed",
        why="Anthropic (Claude) has no API key: add one on the Settings page",
        model="anthropic claude-made-up",
    )
    assert s.core.ends[7]["state"] == "failed"
    # nothing was opened, and the failed run is recorded
    assert s.opened == []
    assert s.recorded == [("Support", 7, None, "ValueError")]


async def test_a_refused_key_fails_the_turn_with_what_the_provider_said(monkeypatch: Any) -> None:
    s = setup([Step(fail=PermissionError("Error code: 401 - invalid x-api-key"))])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end.state == "failed"
    assert end.why is not None
    assert "invalid x-api-key" in end.why
    assert s.closed == ["swgt_made_up"]
    assert s.recorded[0][3] is not None


async def test_a_turn_that_ends_on_a_tool_call_is_asked_once_for_its_answer(monkeypatch: Any) -> None:
    s = setup([Step(tool="inspect", args={"player": "kira"}), Step(text=""), Step(text="Here is what I found.")])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end.reply == "Here is what I found."
    assert ANSWER_NOW in json.dumps(s.model.prompts[-1]["messages"])


async def test_the_same_refusal_three_times_ends_the_turn_over_its_limit(monkeypatch: Any) -> None:
    s = setup([Step(tool="ticket", args={"action": "close"})] * 5)
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end.state == "over_limit"
    assert end.why is not None
    assert end.why.startswith("the same call was refused 3 times in a row")


async def test_too_many_tokens_end_the_turn_over_its_limit(monkeypatch: Any) -> None:
    big = {"inputTokens": 150_000, "outputTokens": 1_000, "totalTokens": 151_000}
    s = setup(
        [
            Step(tool="inspect", args={"player": "kira"}, usage=big),
            Step(tool="inspect", args={"player": "kira"}, usage=big),
        ]
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert (end.state, end.why) == (
        "over_limit",
        "it used more than its 200,000 tokens"
        " (input sent fresh and output; what it read from the cache is not counted)",
    )


async def test_what_a_turn_reads_from_the_cache_is_reported_beside_its_tokens_and_not_counted_in_its_limit(
    monkeypatch: Any,
) -> None:
    # issue #140: a game master turn sends about 25,000 tokens of mostly cached prompt and tools with every request;
    # nine lookups read 225,000 from the cache while sending a few thousand fresh
    cached = {
        "inputTokens": 1_000,
        "outputTokens": 50,
        "totalTokens": 26_050,
        "cacheReadInputTokens": 25_000,
        "cacheWriteInputTokens": 0,
    }
    steps = [Step(tool="inspect", args={"player": "kira"}, usage=dict(cached)) for _ in range(9)]
    s = setup([*steps, Step(text="Here is your quest.", usage=dict(cached))])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert end.state == "done"
    assert (end.tokensIn, end.tokensOut, end.tokensCached) == (10_000, 500, 250_000)
    assert (s.core.ends[7]["tokensIn"], s.core.ends[7]["tokensCached"]) == (10_000, 250_000)
    # a cache write is input sent fresh, and is counted
    written = {"inputTokens": 1_000, "outputTokens": 50, "totalTokens": 151_050, "cacheWriteInputTokens": 150_000}
    w = setup([Step(tool="inspect", args={"player": "kira"}, usage=written)] * 2 + [Step(text="Done.")])
    with_model(w, monkeypatch)
    over = await w.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert over.state == "over_limit"


async def test_a_person_s_stop_ends_a_slow_model_between_two_of_its_words(monkeypatch: Any) -> None:
    # A model that writes slowly: the agent's cancel signal stops it at its next event.
    words = " ".join(f"word{i}" for i in range(200))
    s = setup([Step(text=words, slow=0.05)], watch=0.1, wind_down=5)
    with_model(s, monkeypatch)
    turn = ClaimedTurn.model_validate(a_turn())
    s.core.states[7] = "running"
    began = time.monotonic()
    running = asyncio.create_task(s.runner.run(turn))
    await asyncio.sleep(0.5)
    s.core.states[7] = "stopped"
    end = await running
    assert time.monotonic() - began < 3
    assert (end.state, end.why) == ("failed", "the service ended it as stopped")
    # the service keeps its own end: a turn a person stopped stays stopped
    assert s.core.states[7] == "stopped"


async def test_a_model_that_hangs_is_cancelled_at_the_turn_s_time(monkeypatch: Any) -> None:
    # A model that sends nothing at all: the cancel signal is not read, and the task is cancelled after the wind-down.
    s = setup([Step(text="never", slow=60)], watch=0.1, wind_down=0.3)
    with_model(s, monkeypatch)
    began = time.monotonic()
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(limits={"seconds": 1, "calls": 25, "tokens": 200000})))
    assert time.monotonic() - began < 4
    assert (end.state, end.why) == ("timed_out", "its time ran out")
    assert s.closed == ["swgt_made_up"]


async def test_serve_claims_turns_until_there_are_none_and_runs_them(monkeypatch: Any) -> None:
    s = setup([Step(text="One."), Step(text="Two.")], turns=[a_turn(1), a_turn(2, player="tobin")], poll=0.05)
    with_model(s, monkeypatch)
    serving = asyncio.create_task(s.runner.serve())
    for _ in range(100):
        if len(s.core.ends) == 2:
            break
        await asyncio.sleep(0.05)
    serving.cancel()
    assert sorted(e["reply"] for e in s.core.ends.values()) == ["One.", "Two."]


def test_the_system_prompt_names_the_server_and_the_time() -> None:
    text = system_prompt(ClaimedTurn.model_validate(a_turn()), "Made-up Galaxy")
    assert "<server name>" not in text
    assert "support agent on Made-up Galaxy" in text
    assert "\n\nNow: " in text


def test_a_key_is_never_part_of_what_is_reported() -> None:
    secret = ModelChoice(job="answer", provider="anthropic", model="m", api_key=SecretStr("sk-made-up-0000"))
    assert (
        "sk-made-up"
        not in TurnEnd(state="done", reply="x", model=f"{secret.provider} {secret.model}").model_dump_json()
    )


def test_two_players_turns_of_one_name_share_the_request_prefix_up_to_the_breakpoint() -> None:
    """#286: tools, then the fixed part, then a cache point; who asked, where and the time only after it."""
    fixed = "THE SERVICE'S RULES\nYou are connected in the game master role.\n\nHOW YOU WORK\n" + "A rule. " * 300

    def turn(player: str, where: str) -> ClaimedTurn:
        own = f"THIS TURN\nYou answer tells in game as Holocron. This turn was started by {player}.\n{where}"
        return ClaimedTurn.model_validate(
            a_turn(player=player, system=f"{fixed}\n\n{own}", parts={"fixed": fixed, "turn": own}, clock="minute")
        )

    first = system_prompt(
        turn("kira", "planet: tatooine"), "Made-up Galaxy", "anthropic", datetime(2026, 12, 17, 14, 5, tzinfo=UTC)
    )
    second = system_prompt(
        turn("tobin", "planet: naboo"), "Made-up Galaxy", "anthropic", datetime(2026, 12, 17, 14, 9, tzinfo=UTC)
    )
    assert isinstance(first, list)
    assert isinstance(second, list)
    # what the installed Strands sends to Anthropic for each: no request is made
    model = build_model(
        ModelChoice(job="answer", provider="anthropic", model="claude-haiku-5-5", api_key=SecretStr("made-up-key"))
    )
    assert isinstance(model, AnthropicModel)
    specs: list[ToolSpec] = [
        {"name": "inspect", "description": "Reads a character.", "inputSchema": {"json": {"type": "object"}}},
        {"name": "quest", "description": "Writes a quest.", "inputSchema": {"json": {"type": "object"}}},
    ]

    def request(blocks: list[SystemContentBlock], tell: str) -> dict[str, Any]:
        return model.format_request(
            [{"role": "user", "content": [{"text": tell}]}], specs, system_prompt_content=blocks
        )

    a = request(first, "Have you got work for me?")
    b = request(second, "Any news?")
    # the tools are one prefix, cached
    assert a["tools"] == b["tools"]
    assert "cache_control" in a["tools"][-1]
    # the system up to and with its breakpoint is the same text for both players, at different minutes
    breakpoint_at = next(i for i, block in enumerate(a["system"]) if "cache_control" in block)
    assert a["system"][: breakpoint_at + 1] == b["system"][: breakpoint_at + 1]
    assert a["system"][breakpoint_at]["text"] == fixed
    prefix = json.dumps([a["tools"], a["system"][: breakpoint_at + 1]])
    for volatile in ("kira", "tatooine", "14:05", "Now:"):
        assert volatile not in prefix
    # after it: who asked, where they stand and the time, which differ
    assert a["system"][breakpoint_at + 1 :] != b["system"][breakpoint_at + 1 :]
    assert a["system"][-1]["text"].endswith("Now: Thursday 17 December 2026, 14:05 UTC.")
    # at most four breakpoints: the tools, the system, and the conversation's
    marks = json.dumps(a).count('"cache_control"')
    assert marks <= 4


def test_the_split_is_one_text_for_other_providers_and_the_date_where_no_tool_needs_the_time() -> None:
    parts = {"fixed": "FIXED on <server name>", "turn": "THIS TURN\nStarted by kira."}
    turn = ClaimedTurn.model_validate(a_turn(parts=parts, clock="date"))
    at = datetime(2026, 12, 17, 14, 5, tzinfo=UTC)
    assert system_prompt(turn, "Made-up Galaxy", "openai", at) == (
        "FIXED on Made-up Galaxy\n\nTHIS TURN\nStarted by kira.\n\nToday: Thursday 17 December 2026 (UTC)."
    )
    assert system_prompt(turn, "Made-up Galaxy", "anthropic", at)[1] == {"cachePoint": {"type": "default"}}
    # a service older than the split: its one text, as before
    assert system_prompt(ClaimedTurn.model_validate(a_turn()), "Made-up Galaxy", "anthropic", at) == (
        "You answer tells in game as Support.\nYou are the support agent on Made-up Galaxy.\n\n"
        "Now: Thursday 17 December 2026, 14:05 UTC."
    )


# --- An answer that says something was done with no call that does it (#383) ----------------------------------------

# Turn 105 of the issue, as the service recorded it: Support's whole answer to "Hello, nothing is wrong. Please answer
# in one short line.", in a turn that made no call. The ticket was not closed.
TURN_105 = (
    "Thanks for letting me know, Aibrolk. I'll close out the open ticket about your waypoints as not a fault,"
    " since nothing is wrong with them now."
)
# Recorded answers of the issue's search that promise only once the player has said more: turn 94 (the Sandbox) and a
# Core3 turn (the Sandbox), each the words the issue quotes.
NOT_NOW = ["Give me the place ... and I'll check it", "They can ask in game and I'll revive them"]


@tool(name="ticket")
def a_desk(action: str, ticket: int = 0, closed_as: str = "") -> str:
    """A support ticket, as the service answers a call it makes."""
    return f"ticket {ticket}: {action} {closed_as}".strip()


@tool(name="grant")
def a_gift(player: str, item: str) -> str:
    """A gift that waits for a person, as the service answers a parked call."""
    return f"waiting for approval 3: grant {item} to {player} (it is over the reward table)"


def test_an_answer_that_says_it_did_or_will_now_do_something_is_told_from_one_that_does_not() -> None:
    assert promise_in(TURN_105) == (
        "I'll close out the open ticket about your waypoints as not a fault, since nothing is wrong with them now."
    )
    for said in [
        "I've closed ticket 7 as not a fault.",
        "I\u2019m sending you a waypoint to the cantina now.",
        "Let me give you the crate back.",
        "Done. I have granted you 500 credits.",
        "I will now teleport you to the starport.",
    ]:
        assert promise_in(said) is not None, said
    for said in [
        *NOT_NOW,
        "Ticket 5 was closed as not a fault this morning.",
        "Shall I close it?",
        "If you like, I'll close the ticket.",
        "Once a person approves the plan, I'll give the crate back.",
        "I will not close it until you answer.",
        "I have not closed anything yet.",
        "I'll check your inventory first.",
        "Your datapad is gone, and a person decides on the plan.",
    ]:
        assert promise_in(said) is None, said


def test_only_a_call_that_was_made_or_put_before_a_person_and_is_no_look_counts_as_doing_it() -> None:
    looks = ["inspect", "situation"]
    assert not acted([], looks)
    assert not acted(
        [Call(tool="inspect"), Call(tool="ticket", action="list"), Call(tool="ticket", action="read")], looks
    )
    # refused by the service: nothing was done
    assert not acted([Call(tool="ticket", action="close", failed=True)], looks)
    assert acted([Call(tool="ticket", action="close")], looks)
    assert acted([Call(tool="grant")], looks)
    # a service older than the check names no tool that looks: only actions that read count as looking
    assert acted([Call(tool="inspect")], [])
    assert promised_without_call(TURN_105, [], looks) is not None
    assert promised_without_call(TURN_105, [Call(tool="ticket", action="close")], looks) is None


async def test_turn_105_is_told_it_promised_with_no_call_and_its_close_then_stands(monkeypatch: Any) -> None:
    s = setup(
        [
            Step(text=TURN_105),
            Step(tool="ticket", args={"action": "close", "ticket": 7, "closed_as": "not_a_fault"}),
            Step(text="Ticket 7 is closed as not a fault."),
        ],
        given=[inspect, a_desk],
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(105, looks=["inspect"])))
    assert end.state == "done"
    assert end.reply == "Ticket 7 is closed as not a fault."
    # the model was told what it said and that nothing had happened, in the same turn
    told = json.dumps(s.model.prompts[1]["messages"])
    assert "I'll close out the open ticket" in told
    assert "This turn has made no call that does it, so nothing has happened." in told
    # it made the call: the turn is not marked, and the Turns page reads why it was asked again
    assert end.why is not None
    assert not end.why.startswith(UNKEPT)
    assert "it made the call" in end.why
    assert s.core.ends[105]["why"] == end.why


async def test_a_promise_made_again_with_no_call_is_replaced_by_a_plain_line_and_marked(monkeypatch: Any) -> None:
    s = setup([Step(text=TURN_105), Step(text="Understood. I'll close it for you right away.")])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(105, looks=["inspect"])))
    assert end.state == "done"
    # the player is never sent a promise no call stands behind
    assert end.reply == NOTHING_DONE
    assert end.why is not None
    assert end.why.startswith(f"{UNKEPT}: \"I'll close out the open ticket")
    assert end.why.endswith("asked again, it promised again: the player was told nothing was done")
    assert len(end.why) <= 300


async def test_an_answer_that_says_plainly_it_was_not_done_is_sent_and_the_turn_is_marked(monkeypatch: Any) -> None:
    honest = "I have not closed anything yet: ticket 7 waits for your answer."
    s = setup([Step(text=TURN_105), Step(text=honest)])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(105)))
    assert end.reply == honest
    assert end.why is not None
    assert end.why.startswith(UNKEPT)
    assert end.why.endswith("asked again, it said it had not been done")


async def test_calls_that_only_look_or_were_refused_do_not_back_a_promise(monkeypatch: Any) -> None:
    # a look at the character, then "closed": the service says inspect only looks
    s = setup(
        [
            Step(tool="inspect", args={"player": "kira"}),
            Step(text="I've closed your ticket."),
            Step(text="I'll close it now."),
        ]
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn(looks=["inspect"])))
    assert (end.reply, (end.why or "")[: len(UNKEPT)]) == (NOTHING_DONE, UNKEPT)
    # a list of the tickets reads them
    s = setup(
        [Step(tool="ticket", args={"action": "list"}), Step(text="I'll close ticket 7 now."), Step(text="Sorry.")],
        given=[a_desk],
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert (end.reply, (end.why or "")[: len(UNKEPT)]) == ("Sorry.", UNKEPT)
    # a close the service refused did nothing
    s = setup(
        [
            Step(tool="ticket", args={"action": "close"}),
            Step(text="I've closed ticket 7."),
            Step(text="It could not be closed."),
        ]
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert (end.reply, (end.why or "")[: len(UNKEPT)]) == ("It could not be closed.", UNKEPT)


async def test_a_call_put_before_a_person_backs_an_answer_that_says_so_and_a_service_older_than_looks_is_not_doubted(
    monkeypatch: Any,
) -> None:
    s = setup(
        [
            Step(tool="grant", args={"player": "kira", "item": "a crate"}),
            Step(text="I have asked a person to approve the crate."),
        ],
        given=[a_gift],
    )
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert (end.reply, end.why) == ("I have asked a person to approve the crate.", None)
    assert len(s.model.prompts) == 2
    # a service that names no tool that looks: a call of inspect may have done it, and the answer is taken
    s = setup([Step(tool="inspect", args={"player": "kira"}), Step(text="I've closed your ticket.")])
    with_model(s, monkeypatch)
    end = await s.runner.run(ClaimedTurn.model_validate(a_turn()))
    assert (end.reply, end.why) == ("I've closed your ticket.", None)
