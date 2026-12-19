"""One run of a Studio job on one description, against one game master service (issue #112).

The scenario of a story from one description (``drivers/swg-source/scenarios/``) starts the game master service over
a made-up game; this runs the Studio's own authoring agent (``agent.StrandsRunner``, as the Writers' room chat runs it)
once, with the job's model from the environment (``STUDIO_MODEL_*``; ``models.from_environment``: the story job's
recommended model is Claude Sonnet 5.5 at low effort), and prints one JSON line: how it ended, its answer, the tools
it called, its tokens and its cost by the Studio's price list.

Run: ``uv run python -m studio.story_once --core http://127.0.0.1:<port> "the description"``, with
``STUDIO_MCP_TOKEN`` the service's author key. It spends money. It needs no database.
"""

import argparse
import asyncio
import json
import os
import sys
from typing import Any

from studio.agent import ChatRunner, StrandsRunner, TextDelta, ToolFinished, ToolStarted, Used
from studio.config import Settings
from studio.models import JOBS, JobId, ModelChoice, from_environment
from studio.page import PageState
from studio.usage import Tokens, cost, price_of


async def run_once(
    settings: Settings, text: str, job: JobId = "story", runner: ChatRunner | None = None
) -> dict[str, Any]:
    """One turn of the job on ``text``; what came of it, as one dictionary. ``runner``: a test's scripted one."""
    choice = from_environment(settings, job)
    own: StrandsRunner | None = None
    agent: ChatRunner
    if runner is None:
        own = StrandsRunner(settings)
        own.connect()
        agent = own
    else:
        agent = runner
    said: list[str] = []
    tools: list[str] = []
    refused = 0
    tokens: Tokens | None = None
    state = "done"
    why: str | None = None
    try:
        async for event in agent.run([], text, choice, seen=PageState(route="/author"), saves=True):
            match event:
                case TextDelta():
                    said.append(event.text)
                case ToolStarted():
                    tools.append(event.name)
                case ToolFinished():
                    refused += 1 if event.is_error or event.result.startswith("error:") else 0
                case Used():
                    tokens = event.tokens
                case _:
                    pass
    except Exception as error:  # noqa: BLE001 - what went wrong is the run's end, said in a sentence
        state, why = "failed", f"{type(error).__name__}: {str(error)[:300]}"
    finally:
        if own is not None:
            own.close()
    out: dict[str, Any] = {"state": state, "reply": "".join(said).strip(), "tools": tools, "refused": refused}
    out["model"] = f"{choice.provider} {choice.model}"
    if why:
        out["why"] = why
    return out | used(choice, tokens)


def used(choice: ModelChoice, tokens: Tokens | None) -> dict[str, Any]:
    """The tokens of a run and, where the model's price is known, its cost in US dollars."""
    if tokens is None:
        return {}
    out: dict[str, Any] = {
        # as a turn counts them (issue #140): input sent fresh and output; what was read from the cache beside them
        "tokensIn": tokens.input + (tokens.cache_write or 0),
        "tokensOut": tokens.output,
    }
    if tokens.cache_read is not None:
        out["tokensCached"] = tokens.cache_read
    price = price_of(choice.provider, choice.model)
    if price is not None:
        out["cost"] = round(cost(tokens, price), 6)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(prog="studio.story_once", description=__doc__)
    parser.add_argument("--core", required=True, help="the game master service, such as http://127.0.0.1:18080")
    parser.add_argument("--job", default="story", choices=sorted(JOBS), help="the job whose model and prompt run it")
    parser.add_argument("text", help="what the person says in the Writers' room")
    options = parser.parse_args()
    if not os.environ.get("STUDIO_MCP_TOKEN"):
        sys.exit("set STUDIO_MCP_TOKEN: the service's author key")
    settings = Settings(
        database_url=os.environ.get("STUDIO_DATABASE_URL", "not-used-by-the-scenarios"),
        core_url=options.core,
    )
    print(json.dumps(asyncio.run(run_once(settings, options.text, options.job))), flush=True)


if __name__ == "__main__":
    main()
