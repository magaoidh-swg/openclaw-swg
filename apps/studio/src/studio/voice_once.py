"""One line of a character's voice, for the scenarios (issue #335).

The voice scenarios (``drivers/swg-source/scenarios/``) build what the game master service would send for a character
that answers by itself (who it is, what everyone knows from an approved setting, the player's words) and give it here
on standard input, as JSON. This asks the voice job's model once, exactly as ``POST /studio/voice`` does (the same
system prompt, cache points and clean-up), with the model from the environment (``STUDIO_MODEL_*``;
``models.from_environment``), and prints one JSON line: the line said, the model, its tokens and its cost by the
Studio's price list.

Run: ``uv run python -m studio.voice_once < ask.json``. It spends money. It needs no database and no service.
"""

import asyncio
import json
import os
import sys
from typing import Any

from pydantic import SecretStr

from studio.config import Settings
from studio.models import from_environment
from studio.story_once import used
from studio.voice import Speaker, VoiceRequest, asked, clean, speak, system_for


async def say_once(settings: Settings, request: VoiceRequest, speaker: Speaker = speak) -> dict[str, Any]:
    """One line for ``request``; what came of it, as one dictionary. ``speaker``: a test's scripted one."""
    choice = from_environment(settings, "voice")
    out: dict[str, Any] = {"model": f"{choice.provider} {choice.model}"}
    try:
        said, tokens = await speaker(choice, system_for(request, choice.provider), asked(request))
    except Exception as error:  # noqa: BLE001 - what went wrong is the run's end, said in a sentence
        return out | {"state": "failed", "why": f"{type(error).__name__}: {str(error)[:300]}"}
    return out | {"state": "done", "reply": clean(said, request.character)} | used(choice, tokens)


def main() -> None:
    request = VoiceRequest.model_validate_json(sys.stdin.read())
    # a voice line holds no token and calls no service: the author key is not needed
    settings = Settings(
        database_url=os.environ.get("STUDIO_DATABASE_URL", "not-used-by-the-scenarios"),
        mcp_token=SecretStr(os.environ.get("STUDIO_MCP_TOKEN", "not-used-by-a-voice-line")),
    )
    print(json.dumps(asyncio.run(say_once(settings, request))), flush=True)


if __name__ == "__main__":
    main()
