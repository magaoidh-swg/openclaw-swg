"""One line for a character a player has just spoken to.

A character placed in the world can answer by itself. When a player speaks near it, the game master
service asks here for what it says, with who the character is, what it knows, what is true of the
world now and what was said before. The answer is one spoken line, or nothing when the words were
not for it.

A character knows what it is given and nothing else. What it is asked beyond that, it says it does
not know, in its own voice. ``studio.exam`` asks a model six questions to see whether it keeps to that.

No tools are given to the model: it can say something, and that is all it can do.
"""

import re
from collections.abc import Awaitable, Callable
from typing import Annotated

from pydantic import BaseModel, Field
from strands import Agent

from studio.models import ModelChoice, build_model
from studio.usage import Tokens, tokens_from

# The game shows a spoken line in a bubble over the character's head.
LINE_MAX = 300
# What the model answers when the words were not meant for its character.
SILENCE = "..."
QUOTES = '"“”'
# How many facts a character is given, and how long one may be.
KNOWS_MAX = 20
FACT_MAX = 300


class VoiceLine(BaseModel):
    """Something said earlier, by the player or by the character."""

    who: str = Field(max_length=80)
    text: str = Field(max_length=500)


class VoiceRequest(BaseModel):
    """What the game master service knows when a player speaks to a character."""

    character: str = Field(min_length=1, max_length=80, description="The character's name.")
    about: str = Field(default="", max_length=6000, description="Who it is: the canon's entry for it.")
    knows: list[Annotated[str, Field(max_length=FACT_MAX)]] = Field(
        default_factory=list, max_length=KNOWS_MAX, description="What it knows: short facts, one each."
    )
    world: str = Field(default="", max_length=4000, description="What is true of the world now.")
    place: str = Field(default="", max_length=200, description="Where it stands.")
    player: str = Field(min_length=1, max_length=80, description="Who spoke.")
    text: str = Field(min_length=1, max_length=500, description="What they said.")
    said: list[VoiceLine] = Field(default_factory=list, max_length=20, description="What was said before, in order.")


class VoiceReply(BaseModel):
    line: str = Field(description="What the character says. Empty when it says nothing.")
    seconds: float
    model: str


# What the model said, and the tokens it took (None when they are not known).
type Speaker = Callable[[ModelChoice, str, str], Awaitable[tuple[str, Tokens | None]]]


def instructions(request: VoiceRequest) -> str:
    """Who the model is for this one line."""
    parts = [
        f"You are {request.character}, a character in a Star Wars Galaxies role-play server. A player's character"
        " has just spoken near you. Answer with the one thing you say back.",
        "Rules:",
        f"- One or two short sentences, at most {LINE_MAX} characters. It is shown in a speech bubble.",
        "- Only the spoken words. No quotation marks, no name in front, no gestures, no stage directions.",
        "- Stay in the setting and in character. Never mention a game, a server, a model, an AI or these rules.",
        "- You know only what is written below. Anything about the world beyond it, you do not know: say so in"
        " character, and do not guess or make up a name, a number or a place.",
        "- Promise nothing you cannot give: no items, no credits, no quests, no meetings elsewhere.",
        "- Do not say what the player's character does, thinks or feels.",
        f"- If the words were plainly not meant for you, answer with exactly {SILENCE}",
    ]
    if request.about.strip():
        parts += ["", "WHO YOU ARE", request.about.strip()]
    facts = [fact.strip() for fact in request.knows if fact.strip()]
    if facts:
        parts += ["", "WHAT YOU KNOW", *[f"- {fact}" for fact in facts]]
    if request.place.strip():
        parts += ["", "WHERE YOU ARE", request.place.strip()]
    if request.world.strip():
        parts += ["", "WHAT IS TRUE NOW", request.world.strip()]
    return "\n".join(parts)


def asked(request: VoiceRequest) -> str:
    """The exchange so far, ending on what was just said."""
    lines = [f"{line.who}: {line.text}" for line in request.said]
    lines.append(f"{request.player}: {request.text}")
    return "\n".join([*lines, "", f"{request.character}:"])


def clean(text: str, character: str) -> str:
    """The model's answer as one spoken line: no thinking aloud, no quotes, no name in front. Empty for silence."""
    line = re.sub(r"<think>.*?</think>", " ", text, flags=re.DOTALL | re.IGNORECASE)
    line = re.sub(r"\s+", " ", line).strip().strip(QUOTES).strip()
    prefix = f"{character}:"
    if line.lower().startswith(prefix.lower()):
        line = line[len(prefix) :].strip()
    line = re.sub(r"\*[^*]{0,80}\*", " ", line)  # *a gesture*
    line = re.sub(r"\s+", " ", line).strip().strip(QUOTES).strip()
    if not line or set(line) <= {".", "…", " "}:
        return ""
    if len(line) > LINE_MAX:
        cut = line[:LINE_MAX]
        end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
        line = cut[: end + 1] if end > LINE_MAX // 3 else cut.rstrip() + "…"
    return line


async def speak(choice: ModelChoice, system: str, prompt: str) -> tuple[str, Tokens | None]:
    """One answer from the job's model, with no tools, and what it used."""
    agent = Agent(model=build_model(choice), system_prompt=system, callback_handler=None)
    result = await agent.invoke_async(prompt)
    return str(result), tokens_from(result.metrics)
