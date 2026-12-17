"""The turns of a scenario run (studio.scenario_turns), with a scripted model and a made-up service.

The same stand-ins as the runner's tests: a game master service that hands out turns and takes their ends, a
scripted model in place of the real one, and plain tools in place of the turn's MCP connection. No key is used.
"""

import json
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from test_runner import Core, ScriptedToolModel, Step, a_turn, inspect

from studio.config import Settings
from studio.scenario_turns import run_turns


def settings() -> Settings:
    return Settings(
        database_url="not-used",
        mcp_token=SecretStr("the-studio-key-of-these-tests"),
        model_provider="anthropic",
        model_api_key=SecretStr("not-a-key"),
    )


async def test_it_runs_the_turns_it_was_asked_for_with_the_answer_job_and_prints_each_end(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    core = Core([a_turn(3)])
    model = ScriptedToolModel([Step(tool="inspect", args={"player": "kira"}), Step(text="I have asked a person.")])
    chosen: list[Any] = []

    def build(choice: Any) -> ScriptedToolModel:
        chosen.append(choice)
        return model

    monkeypatch.setattr("studio.runner.build_model", build)

    async def tools(token: str) -> tuple[list[Any], Any]:
        del token
        return [inspect], lambda: None

    client = httpx.AsyncClient(transport=httpx.MockTransport(core.handle))
    ends = await run_turns("http://core:8080", "the-studio-key", settings(), 1, 10, client=client, tools=tools, poll=0)
    assert [e.state for e in ends] == ["done"]
    # the model of the runner's job, from the environment: Claude Haiku 5.5 at low effort when no model is named
    assert (chosen[0].job, chosen[0].model, chosen[0].effort) == ("answer", "claude-haiku-5-5", "low")
    printed = json.loads(capsys.readouterr().out.strip())
    assert printed["turn"] == 3
    assert printed["state"] == "done"
    assert printed["reply"] == "I have asked a person."
    assert core.ends[3]["state"] == "done"
    # the key is never printed
    assert "not-a-key" not in json.dumps(printed)


async def test_with_no_turn_it_stops_at_its_time_with_none() -> None:
    core = Core([])
    client = httpx.AsyncClient(transport=httpx.MockTransport(core.handle))

    async def tools(token: str) -> tuple[list[Any], Any]:
        del token
        return [], lambda: None

    assert await run_turns("http://core:8080", "k", settings(), 1, 0.05, client=client, tools=tools, poll=0.01) == []
