"""One run of a Studio job on one description (studio.story_once), with a scripted runner: no model, no key."""

from collections.abc import AsyncIterator, Sequence

from pydantic import SecretStr

from studio.agent import ChatEvent, RunnerInfo, TextDelta, ToolFinished, ToolStarted, Turn, Used
from studio.config import Settings
from studio.models import ModelChoice
from studio.page import PageState
from studio.story_once import run_once
from studio.usage import Tokens


class Scripted:
    """The authoring agent, played: a draft refused once, saved, then the closing words."""

    def __init__(self) -> None:
        self.chosen: list[ModelChoice] = []

    def info(self, choice: ModelChoice) -> RunnerInfo:
        raise NotImplementedError(choice)

    async def run(
        self,
        history: Sequence[Turn],
        prompt: str,
        choice: ModelChoice,
        instructions: str | None = None,
        lessons: Sequence[str] = (),
        page: object = None,
        seen: PageState | None = None,
        saves: bool = False,
    ) -> AsyncIterator[ChatEvent]:
        del history, prompt, instructions, lessons
        assert seen is not None and seen.route == "/author" and saves
        self.chosen.append(choice)
        yield ToolStarted(call_id="1", name="draft", args={"kind": "story"})
        yield ToolFinished(call_id="1", result="error: the story is not complete", is_error=True)
        yield ToolStarted(call_id="2", name="draft", args={"kind": "story"})
        yield ToolFinished(call_id="2", result="draft tavo-xyz saved (story, version 1)", is_error=False)
        yield TextDelta(text="I saved the draft tavo-xyz.")
        yield Used(tokens=Tokens(requests=3, input=20_000, output=3_000))


async def test_it_runs_the_story_job_with_its_model_and_says_what_came_of_it() -> None:
    settings = Settings(
        database_url="not-used",
        mcp_token=SecretStr("the-author-key-of-these-tests"),
        model_provider="anthropic",
        model_api_key=SecretStr("not-a-key"),
    )
    scripted = Scripted()
    out = await run_once(settings, "A story for level 30.", runner=scripted)
    # the story job's recommended model: Claude Sonnet 5.5 at low effort
    assert (scripted.chosen[0].job, scripted.chosen[0].model, scripted.chosen[0].effort) == (
        "story",
        "claude-sonnet-5-5",
        "low",
    )
    assert out["state"] == "done"
    assert out["reply"] == "I saved the draft tavo-xyz."
    assert out["tools"] == ["draft", "draft"]
    assert out["refused"] == 1
    assert (out["tokensIn"], out["tokensOut"], out["model"]) == (20_000, 3_000, "anthropic claude-sonnet-5-5")
    assert out["cost"] > 0
    assert "not-a-key" not in str(out)
