"""The Studio with a scripted model in place of a real one, to try a form's turn in a browser (#433).

Not collected by pytest. Everything else is real: the database, the game master service and its tools over MCP,
the chat route, the stream. The scripted model reads the lore, then fills in the form with set_fields from what
the person typed (every field the form's tool offers: a lore entry's, or the News page's headline), then says what
it did. Words in the request choose what is shown: see ``next_step``.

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


PLANETS = ("tatooine", "naboo", "corellia", "rori", "talus", "dantooine", "lok", "yavin4", "endor", "dathomir")


def wanted(text: str, fields: set[str]) -> dict[str, Any]:
    """What the scripted model sets from what the person typed: every field the form's tool offers."""
    if "days" in fields:  # the News page's headline form
        named = [planet for planet in PLANETS if planet in text.lower()]
        return {"text": text[:200], "planet": named[0] if named else "", "days": 3}
    title = " ".join(text.split()[:6]).rstrip(".,:;")[:TITLE_MAX] or "Untitled"
    values: dict[str, Any] = {
        "title": title,
        "summary": f"{text[:200].rstrip('.')}.",
        "text": f"{text}\n\nWritten by the scripted model.",
    }
    named = [planet for planet in PLANETS if planet in text.lower()]
    if "planets" in fields and named:
        values["planets"] = named
    if "starts" in fields and "ends" in fields and "audience" not in fields:
        values |= {"starts": "2027-01-08T18:00:00Z", "ends": "2027-01-10T18:00:00Z"}
    if "mobile" in fields:
        values |= {"mobile": "krayt_dragn" if "unknown creature" in text else "noble", "knows": [f"{title}."]}
    if "x" in fields:
        values |= {"planet": named[0] if named else "tatooine", "x": 3900, "z": -4600}
    if "audience" in fields:
        values["audience"] = "Everyone on the planet"
    return {name: value for name, value in values.items() if name in fields}


def properties(spec: dict[str, Any]) -> set[str]:
    """The names of a tool's arguments."""
    return set(spec.get("inputSchema", {}).get("json", {}).get("properties", {}))


def next_step(text: str, results: list[dict[str, Any]], tools: dict[str, set[str]]) -> tuple[str, dict[str, Any]] | str:
    """The scripted model's next move: a tool and its arguments, or its closing words.

    Words in the request choose what is shown: "too long" (a title the form refuses, then the right one),
    "two steps" (the title in one call, the rest in another), "only the summary" (one field of a saved entry),
    "unknown creature" (a creature the game does not have, for a character).
    """
    if "set_fields" not in tools:
        return "This is the scripted model of a trial: it only fills in a form."
    if "Call no tool" in text:
        return "I filled in the form as far as I could."
    fields = wanted(text, tools["set_fields"])
    looked = "lore" not in tools or bool(results)
    if not looked:
        return ("lore", {})
    sets = [result for result in results if "form" in json.dumps(result).lower()]
    taken = [result for result in sets if result.get("status") != "error"]
    if "too long" in text and not sets:
        return ("set_fields", fields | {"title": "x" * (TITLE_MAX + 3)})
    if "only the summary" in text:
        return (
            "I changed the summary. Nothing is saved yet." if taken else ("set_fields", {"summary": fields["summary"]})
        )
    if "two steps" in text and len(taken) < 2:
        first = {"title": fields["title"]}
        rest = {name: value for name, value in fields.items() if name != "title"}
        return ("set_fields", rest if taken else first)
    if "unknown creature" in text and sets and not taken:
        return "The form refused the creature I chose, so I set nothing. Pick one from the list."
    if len(sets) > 1 and not taken:
        return "The form refused what I set twice, so I stopped. Nothing was set."
    if not taken:
        # after a refusal: once more without where it applies (a server with no game has no planets to name)
        return ("set_fields", {name: value for name, value in fields.items() if name != "planets"} if sets else fields)
    return "I filled in the form from what you described. Nothing is saved yet."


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
        step = next_step(text, results, {str(spec["name"]): properties(spec) for spec in specs})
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
