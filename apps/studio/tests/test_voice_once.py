"""One line of a character's voice for the scenarios (studio.voice_once), with a scripted speaker: no model, no key."""

from pydantic import SecretStr
from strands.types.content import SystemContentBlock

from studio.config import Settings
from studio.models import ModelChoice
from studio.usage import Tokens
from studio.voice import VoiceRequest
from studio.voice_once import say_once

SETTINGS = Settings(
    database_url="not-used",
    mcp_token=SecretStr("not-used"),
    model_provider="anthropic",
    model_api_key=SecretStr("not-a-key"),
)
REQUEST = VoiceRequest(
    character="Marta Venn",
    about="A moisture farmer.",
    everyone="The Empire rules the galaxy.",
    place="on the planet tatooine",
    player="Kira",
    text="Who rules the galaxy?",
)


async def test_it_asks_the_voice_job_as_the_game_would_and_says_what_came_of_it() -> None:
    seen: list[tuple[ModelChoice, str | list[SystemContentBlock], str]] = []

    async def speaker(
        choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str
    ) -> tuple[str, Tokens | None]:
        seen.append((choice, system, prompt))
        return '"Marta Venn: The Empire, who else?"', Tokens(requests=1, input=100, output=20, cache_write=900)

    out = await say_once(SETTINGS, REQUEST, speaker)
    choice, system, prompt = seen[0]
    # the voice job's recommended model, and the system prompt with its cache points, as POST /studio/voice sends it
    assert (choice.job, choice.model) == ("voice", "claude-haiku-5-5")
    assert isinstance(system, list) and system[1] == {"cachePoint": {"type": "default"}}
    assert "WHAT EVERYONE KNOWS\nThe Empire rules the galaxy." in system[0].get("text", "")
    assert prompt.endswith("Kira: Who rules the galaxy?\n\nMarta Venn:")
    # the line as the game would say it, and what it used
    assert out["state"] == "done"
    assert out["reply"] == "The Empire, who else?"
    assert (out["tokensIn"], out["tokensOut"], out["model"]) == (1000, 20, "anthropic claude-haiku-5-5")
    assert out["cost"] > 0


async def test_a_model_that_fails_ends_the_line_with_why() -> None:
    async def gone(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
        del choice, system, prompt
        raise RuntimeError("the model went away")

    out = await say_once(SETTINGS, REQUEST, gone)
    assert out == {"model": "anthropic claude-haiku-5-5", "state": "failed", "why": "RuntimeError: the model went away"}
