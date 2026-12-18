"""The Studio with a scripted model in place of a real one, to try a form's turn in a browser (#433).

Not collected by pytest. Everything else is real: the database, the game master service and its tools over MCP,
the chat route, the stream. The scripted model reads the lore, then fills in the form with set_fields from what
the person typed, then says what it did. A request with the words "too long" first sets a title the form
refuses, so the refusal and the second try can be seen.

Run, with the settings the Studio needs in the environment (STUDIO_DATABASE_URL, STUDIO_CORE_URL, STUDIO_MCP_TOKEN)
and STUDIO_MODEL_PROVIDER=ollama STUDIO_MODEL_ID=scripted so that no key is asked for:

    uv run python tests/form_trial.py 8533
"""

import json
import sys
from collections.abc import AsyncGenerator, AsyncIterable
from typing import Any

import uvicorn
from strands.models import Model

from studio.agent import StrandsRunner
from studio.app import create_app
from studio.config import load_settings

USAGE = {"inputTokens": 1200, "outputTokens": 80, "totalTokens": 1280}
TITLE_MAX = 80


def asked(messages: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    """What the person typed last, and the results of the tools called since."""
    text = ""
    results: list[dict[str, Any]] = []
    for message in messages:
        blocks: list[dict[str, Any]] = message.get("content", [])
        said = " ".join(str(block["text"]) for block in blocks if "text" in block)
        if message.get("role") == "user" and said.strip():
            text, results = said.strip(), []
        results += [block["toolResult"] for block in blocks if "toolResult" in block]
    return text, results


def next_step(text: str, results: list[dict[str, Any]], tools: set[str]) -> tuple[str, dict[str, Any]] | str:
    """The scripted model's next move: a tool and its arguments, or its closing words."""
    if "set_fields" not in tools:
        return "This is the scripted model of a trial: it only fills in a form."
    if "Call no tool" in text:
        return "I filled in the form as far as I could."
    words = text.split()
    title = " ".join(words[:6]).rstrip(".,:;")[:TITLE_MAX] or "Untitled"
    fields = {
        "title": title,
        "summary": f"{text[:200].rstrip('.')}.",
        "text": f"{text}\n\nWritten by the scripted model.",
    }
    looked = "lore" not in tools or bool(results)
    if not looked:
        return ("lore", {})
    sets = [result for result in results if "form" in json.dumps(result).lower()]
    if "too long" in text and not sets:
        return ("set_fields", fields | {"title": "x" * (TITLE_MAX + 3)})
    if not sets or sets[-1].get("status") == "error":
        return ("set_fields", fields)
    return "I set the title, the summary and the text from what you described. Nothing is saved yet."


class ScriptedModel(Model):
    """A Strands model with no model behind it."""

    def __init__(self) -> None:
        self.config: dict[str, Any] = {"model_id": "scripted"}
        self.calls = 0

    def update_config(self, **model_config: Any) -> None:
        self.config.update(model_config)

    def get_config(self) -> dict[str, Any]:
        return self.config

    async def structured_output(self, *args: Any, **kwargs: Any) -> AsyncGenerator[dict[str, Any]]:
        del args, kwargs
        raise NotImplementedError
        yield {}

    async def stream(self, messages: Any, *args: Any, **kwargs: Any) -> AsyncIterable[Any]:
        self.calls += 1
        specs: list[dict[str, Any]] = (args[0] if args else kwargs.get("tool_specs")) or []
        text, results = asked(messages)
        step = next_step(text, results, {str(spec["name"]) for spec in specs})
        yield {"messageStart": {"role": "assistant"}}
        if isinstance(step, str):
            yield {"contentBlockStart": {"start": {}}}
            for word in step.split(" "):
                yield {"contentBlockDelta": {"delta": {"text": f"{word} "}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "end_turn"}}
        else:
            name, arguments = step
            yield {"contentBlockStart": {"start": {"toolUse": {"toolUseId": f"trial-{self.calls}", "name": name}}}}
            yield {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(arguments)}}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "tool_use"}}
        yield {"metadata": {"usage": USAGE, "metrics": {"latencyMs": 5}}}


def main(port: int) -> None:
    settings = load_settings()
    runner = StrandsRunner(settings, model=ScriptedModel())
    # the game master service is up already: its tools now, so that the page is told the agent is ready
    runner.connect()
    app = create_app(settings, runner=runner)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 8090)
