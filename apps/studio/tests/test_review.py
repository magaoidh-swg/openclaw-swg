"""The review job (studio.review), with a scripted model and a made-up game master service.

The scripted model is the runner's tests' own (test_runner.py). The service's review routes are an
``httpx.MockTransport``; the reviewer's tools are plain Python functions in place of the run's MCP
connection.
"""

import json
from typing import Any

import httpx
from strands import tool
from test_runner import ScriptedToolModel, Step

from studio.models import ModelChoice
from studio.prompts import Lesson, LivePrompt
from studio.review import ClaimedReview, ReviewLink, ReviewRunner, builtin_prompt, first_message, system_prompt
from studio.usage import Tokens

DRAFTS: list[dict[str, Any]] = []


@tool
def feedback(action: str) -> str:
    """What people said about finished work."""
    return f"2 open feedback row(s), {action}: 12. not_good on ticket 1: warped into a wall."


@tool
def proposal(action: str, scope: str = "", text: str = "", why: str = "", feedback: list[int] | None = None) -> str:
    """Draft a proposal."""
    DRAFTS.append({"action": action, "scope": scope, "text": text, "why": why, "feedback": feedback or []})
    return f"proposal {len(DRAFTS)} drafted: a lesson for {scope}."


class Core:
    """The service's /runner/prompt and /runner/reviews routes, made up."""

    def __init__(self, reviews: list[dict[str, Any]], live: dict[str, Any] | None = None) -> None:
        self.reviews = reviews
        self.live = live or {"slot": "job:review", "version": None, "lessons": []}
        self.claims: list[dict[str, Any]] = []
        self.ends: dict[int, dict[str, Any]] = {}
        self.keys: list[str] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.keys.append(request.headers.get("authorization", ""))
        path = request.url.path
        if path == "/runner/prompt/job/review":
            return httpx.Response(200, json=self.live)
        if path == "/runner/reviews/claim":
            self.claims.append(json.loads(request.content))
            return httpx.Response(200, json={"review": self.reviews.pop(0)}) if self.reviews else httpx.Response(204)
        n = int(path.split("/")[3])
        self.ends[n] = json.loads(request.content)
        return httpx.Response(200, json={"n": n, "state": self.ends[n]["state"]})


CHOICE = ModelChoice(job="review", provider="anthropic", model="claude-sonnet-5-5", effort="low")
A_REVIEW = {
    "n": 3,
    "about": "Review 3, asked by operator: 2 open feedback row(s) for the name Support.",
    "token": "swgr_made_up",
}


def setup(script: list[Step], core: Core) -> tuple[ReviewRunner, ScriptedToolModel, list[Any], list[str]]:
    model = ScriptedToolModel(script)
    recorded: list[Any] = []
    opened: list[str] = []

    async def tools(token: str) -> tuple[list[Any], Any]:
        opened.append(token)
        return [feedback, proposal], lambda: opened.append(f"closed {token}")

    async def pick() -> ModelChoice:
        return CHOICE

    async def record(
        choice: ModelChoice, began: float, tokens: Tokens | None, error: Exception | None, ran: str
    ) -> None:
        del began
        recorded.append((choice.job, tokens, type(error).__name__ if error else None, ran))

    client = httpx.AsyncClient(transport=httpx.MockTransport(core.handle))
    return (
        ReviewRunner(ReviewLink(client, "http://core:8080", "the-studio-key"), tools, pick, record, "Made-up Galaxy"),
        model,
        recorded,
        opened,
    )


async def test_a_review_reads_the_feedback_drafts_a_lesson_and_reports_its_summary(monkeypatch: Any) -> None:
    DRAFTS.clear()
    core = Core(
        [A_REVIEW],
        {
            "slot": "job:review",
            "version": 2,
            "text": "Review <server name> briefly.",
            "lessons": [{"n": 4, "text": "Draft at most two."}],
        },
    )
    runner, model, recorded, opened = setup(
        [
            Step(tool="feedback", args={"action": "list"}),
            Step(
                tool="proposal",
                args={
                    "action": "lesson",
                    "scope": "name:support",
                    "text": "Warp to known places.",
                    "why": "Walls.",
                    "feedback": [12],
                },
            ),
            Step(text="I drafted one lesson for Support: warp to known places only."),
        ],
        core,
    )
    monkeypatch.setattr("studio.review.build_model", lambda choice: model)
    link = ReviewLink(
        httpx.AsyncClient(transport=httpx.MockTransport(core.handle)), "http://core:8080", "the-studio-key"
    )
    live = await link.live()
    review = await link.claim(live, "Made-up Galaxy")
    assert review is not None
    # the claim says what the run is given: the live version, its lessons, and the server's name for the drafts
    assert core.claims == [{"prompt": "v2", "lessons": [4], "server": "Made-up Galaxy"}]
    end = await runner.run(review, live)
    assert end.state == "done"
    assert end.summary == "I drafted one lesson for Support: warp to known places only."
    assert DRAFTS == [
        {
            "action": "lesson",
            "scope": "name:support",
            "text": "Warp to known places.",
            "why": "Walls.",
            "feedback": [12],
        }
    ]
    # the service is told with the Studio's key; the tools were opened with the run's token and closed after
    assert core.ends[3]["state"] == "done"
    assert core.ends[3]["model"] == "anthropic claude-sonnet-5-5"
    assert core.ends[3]["tokensIn"] == 3000
    assert set(core.keys) == {"Bearer the-studio-key"}
    assert opened == ["swgr_made_up", "closed swgr_made_up"]
    # what the model read: the service's rules, the live version with the server's name, its lessons, the run's scope
    first = model.prompts[0]
    assert "you draft proposals. You change nothing in the game" in first["system"]
    assert "Review Made-up Galaxy briefly." in first["system"]
    assert "- Draft at most two." in first["system"]
    assert "2 open feedback row(s) for the name Support" in first["messages"][0]["content"][0]["text"]
    # recorded as the review job, with what it ran with
    assert recorded == [("review", Tokens(requests=3, input=3000, output=150), None, "v2; lessons 4")]


async def test_no_review_waits_and_a_failure_is_reported_with_a_sentence(monkeypatch: Any) -> None:
    core = Core([])
    runner, model, _, _ = setup([Step(fail=ValueError("the provider refused the key"))], core)
    monkeypatch.setattr("studio.review.build_model", lambda choice: model)
    link = ReviewLink(
        httpx.AsyncClient(transport=httpx.MockTransport(core.handle)), "http://core:8080", "the-studio-key"
    )
    assert await link.claim(LivePrompt(), "Made-up Galaxy") is None
    end = await runner.run(ClaimedReview.model_validate(A_REVIEW), LivePrompt())
    assert end.state == "failed"
    assert end.summary == "the provider refused the key"
    assert core.ends[3]["state"] == "failed"


def test_the_built_in_prompt_names_the_server_and_a_live_version_replaces_it() -> None:
    assert "people who run Made-up Galaxy" in builtin_prompt("Made-up Galaxy")
    assert "people who run Made-up Galaxy" in system_prompt("Made-up Galaxy", LivePrompt())
    live = LivePrompt(version=1, text="Only lessons.", lessons=[Lesson(n=2, text="Be brief.")])
    said = system_prompt("Made-up Galaxy", live)
    assert "Only lessons." in said
    assert "people who run Made-up Galaxy" not in said
    assert first_message(ClaimedReview.model_validate(A_REVIEW)).startswith("Review 3, asked by operator")
