"""The turns of a scenario run (issue #140): the runner's own loop, against one game master service, until done.

The scenarios (``drivers/swg-source/scenarios/run.ts``) start the game master service over a made-up game and
tell it what a scripted player says. This runs the turns that follow exactly as the Studio's runner does
(``runner.TurnRunner``: the same claim, tools through ``/mcp`` with the turn's token, limits and end), with the
model of the ``answer`` job from the environment (``STUDIO_MODEL_*``; ``models.from_environment``), and prints
each turn's end as one JSON line. It stops after ``--turns`` turns, or after ``--seconds`` with fewer.

Run: ``uv run python -m studio.scenario_turns --core http://127.0.0.1:<port> --turns 1``, with ``STUDIO_MCP_TOKEN``
the service's runner key. It spends money: a real model answers. It needs no database: nothing is recorded here,
the service records each turn with its tokens and its cost.
"""

import argparse
import asyncio
import json
import os
import sys
import time

import httpx

from studio.config import Settings
from studio.models import ModelChoice, from_environment
from studio.runner import ChoiceSource, ClaimedTurn, CoreLink, Recorder, ToolSource, TurnEnd, TurnRunner, mcp_tools
from studio.usage import Tokens

# How often the service is asked for the scenario's turn while none is queued yet.
POLL_SECONDS = 1.0


async def _record(
    _choice: ModelChoice, _began: float, _tokens: Tokens | None, _error: Exception | None, _turn: ClaimedTurn
) -> None:
    """Nothing is recorded here: the service keeps each turn's tokens, model and cost."""


async def run_turns(  # noqa: PLR0913 - the parts a test replaces are given by name
    core_url: str,
    key: str,
    settings: Settings,
    turns: int,
    seconds: float,
    *,
    client: httpx.AsyncClient | None = None,
    tools: ToolSource | None = None,
    choice: ChoiceSource | None = None,
    record: Recorder | None = None,
    poll: float = POLL_SECONDS,
) -> list[TurnEnd]:
    """Claim and run turns from this service until ``turns`` have ended, or ``seconds`` have passed.

    ``choice``: the model (the environment's for the command; the Settings page's for the Studio's route).
    ``record``: where its use is kept (nowhere for the command; the Model use page for the route).
    """
    ends: list[TurnEnd] = []
    deadline = time.monotonic() + seconds

    async def from_env(_turn: ClaimedTurn) -> ModelChoice:
        return from_environment(settings, "answer")

    # a client given by the Studio is its own and stays open; one made here is closed here
    http = client or httpx.AsyncClient()
    try:
        core = CoreLink(http, core_url, key)
        runner = TurnRunner(
            core, tools or mcp_tools(core_url), choice or from_env, record or _record, settings.server_name
        )
        while len(ends) < turns and time.monotonic() < deadline:
            turn = await core.claim()
            if turn is None:
                await asyncio.sleep(poll)
                continue
            end = await runner.run(turn)
            ends.append(end)
            print(json.dumps({"turn": turn.n, "name": turn.name, **end.model_dump(exclude_none=True)}), flush=True)
    finally:
        if client is None:
            await http.aclose()
    return ends


def main() -> None:
    parser = argparse.ArgumentParser(prog="studio.scenario_turns", description=__doc__)
    parser.add_argument("--core", required=True, help="the game master service, such as http://127.0.0.1:18080")
    parser.add_argument("--turns", type=int, default=1, help="how many turns to run before stopping")
    parser.add_argument("--seconds", type=float, default=300, help="stop after this long, with fewer turns")
    options = parser.parse_args()
    key = os.environ.get("STUDIO_RUNNER_KEY", "") or os.environ.get("STUDIO_MCP_TOKEN", "")
    if not key:
        sys.exit("set STUDIO_RUNNER_KEY (or STUDIO_MCP_TOKEN): the service's runner key")
    # The scenarios need no database: Settings asks for one, so it is given a word that is never connected to.
    settings = Settings(database_url=os.environ.get("STUDIO_DATABASE_URL", "not-used-by-the-scenarios"))
    ends = asyncio.run(run_turns(options.core, key, settings, options.turns, options.seconds))
    if len(ends) < options.turns:
        print(
            json.dumps({"problem": f"{len(ends)} of {options.turns} turn(s) ran in {options.seconds:.0f} s"}),
            flush=True,
        )


if __name__ == "__main__":
    main()
