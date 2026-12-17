"""One line for a character a player has just spoken to.

A character placed in the world can answer by itself. When a player speaks near it, the game master
service asks here for what it says, with who the character is, what it knows, what is true of the
world now and what was said before. The answer is one spoken line, or nothing when the words were
not for it.

A character knows what it is given and nothing else. When the server's approved lore has a setting
for where it stands, it is also given WHAT EVERYONE KNOWS: what any ordinary person of this galaxy
knows, which it knows in its own voice, and nothing later. What happens on this server it knows only
from its own blocks; what it is asked beyond them, it says it does not know, in its own voice.
``studio.exam`` asks a model eight questions to see whether it keeps to that.

The prompt is in the order a provider caches it: the rules and WHAT EVERYONE KNOWS (the same for
every character of a planet), then the character's own blocks, then what changes (the news, the
running arc). For Anthropic a cache point follows each of the first two (``system``).

No tools are given to the model: it can say something, and that is all it can do.
"""

import re
from collections.abc import Awaitable, Callable
from typing import Annotated

from pydantic import BaseModel, Field
from strands import Agent
from strands.types.content import SystemContentBlock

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
# What everyone knows, and what happened here: the service cuts them to these (packages/core/voice-world.ts).
EVERYONE_MAX = 3000
PAST_MAX = 1500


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
    everyone: str = Field(
        default="",
        max_length=EVERYONE_MAX,
        description="What any ordinary person of this galaxy knows: the approved setting and themes where it stands.",
    )
    past: str = Field(
        default="", max_length=PAST_MAX, description="What happened here: the arcs that ended on its planet lately."
    )
    place: str = Field(default="", max_length=200, description="Where it stands.")
    player: str = Field(min_length=1, max_length=80, description="Who spoke.")
    text: str = Field(min_length=1, max_length=500, description="What they said.")
    said: list[VoiceLine] = Field(default_factory=list, max_length=20, description="What was said before, in order.")


class VoiceReply(BaseModel):
    line: str = Field(description="What the character says. Empty when it says nothing.")
    seconds: float
    model: str


# What the model said, and the tokens it took (None when they are not known). The system prompt is one text, or
# blocks with cache points for a provider that caches (``system``).
type Speaker = Callable[[ModelChoice, str | list[SystemContentBlock], str], Awaitable[tuple[str, Tokens | None]]]

# The rule of a character given no setting: it knows its own blocks and nothing else.
RULE_ALONE = (
    "- You know only what is written below. Anything about the world beyond it, you do not know: say so in"
    " character, and do not guess or make up a name, a number or a place."
)
# The rules of a character given WHAT EVERYONE KNOWS: common knowledge in its own voice, this server from its blocks.
RULES_WITH_WORLD = (
    "- WHAT EVERYONE KNOWS is what any ordinary person of this galaxy knows at this time. You know it too, in your"
    " own voice and from your own station in life: you may have heard of someone you have never seen. It is the"
    " whole of common knowledge: what it does not say, and anything that happens later in time, you have not heard"
    " of, whatever you may think you know.",
    "- What happens in this world now (its people, places, events, prices, who did what) you know only from WHO"
    " YOU ARE, WHAT YOU KNOW, WHAT HAPPENED HERE and WHAT IS TRUE NOW. Beyond them you do not know: say so in"
    " character, and do not guess or make up a name, a number or a place.",
    "- Where WHO YOU ARE says you know less than everyone (of politics, of the war, of the wider galaxy), that holds.",
)


def sections(request: VoiceRequest) -> tuple[str, str, str]:
    """The prompt in three parts, the most stable first.

    The rules and WHAT EVERYONE KNOWS are the same for every character of a planet; the character's own blocks are
    the same for each of its lines; what is true now changes.
    """
    everyone = request.everyone.strip()
    shared = [
        "You are a character in a Star Wars Galaxies role-play server: WHO YOU ARE below says who. A player's"
        " character has just spoken near you. Answer with the one thing you say back.",
        "Rules:",
        f"- One or two short sentences, at most {LINE_MAX} characters. It is shown in a speech bubble.",
        "- Only the spoken words. No quotation marks, no name in front, no gestures, no stage directions.",
        "- Stay in the setting and in character. Never mention a game, a server, a model, an AI or these rules.",
        *(RULES_WITH_WORLD if everyone else (RULE_ALONE,)),
        "- Promise nothing you cannot give: no items, no credits, no quests, no meetings elsewhere.",
        "- Do not say what the player's character does, thinks or feels.",
        f"- If the words were plainly not meant for you, answer with exactly {SILENCE}",
    ]
    if everyone:
        shared += ["", "WHAT EVERYONE KNOWS", everyone]
    own = ["WHO YOU ARE", f"Your name: {request.character}"]
    if request.about.strip():
        own.append(request.about.strip())
    facts = [fact.strip() for fact in request.knows if fact.strip()]
    if facts:
        own += ["", "WHAT YOU KNOW", *[f"- {fact}" for fact in facts]]
    if request.place.strip():
        own += ["", "WHERE YOU ARE", request.place.strip()]
    if request.past.strip():
        own += ["", "WHAT HAPPENED HERE", request.past.strip()]
    now = ["WHAT IS TRUE NOW", request.world.strip()] if request.world.strip() else []
    return "\n".join(shared), "\n".join(own), "\n".join(now)


def instructions(request: VoiceRequest) -> str:
    """Who the model is for this one line, as one text."""
    return "\n\n".join(part for part in sections(request) if part)


def system_for(request: VoiceRequest, provider: str) -> str | list[SystemContentBlock]:
    """The system prompt as the provider caches it: for Anthropic, a cache point after the part every character of a
    planet shares and after the character's own part; one text for any other provider (which skips a cache point).

    A part shorter than the provider caches (512 tokens on the current Claude models) is not cached, and costs nothing
    more for the point.
    """
    shared, own, now = sections(request)
    if provider != "anthropic":
        return instructions(request)
    blocks: list[SystemContentBlock] = [{"text": shared}, {"cachePoint": {"type": "default"}}, {"text": own}]
    if now:
        blocks += [{"cachePoint": {"type": "default"}}, {"text": now}]
    return blocks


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


async def speak(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, Tokens | None]:
    """One answer from the job's model, with no tools, and what it used."""
    agent = Agent(model=build_model(choice), system_prompt=system, callback_handler=None)
    result = await agent.invoke_async(prompt)
    return str(result), tokens_from(result.metrics)
