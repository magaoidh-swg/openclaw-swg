"""A headline in a NewsNet bulletin's voice.

The game master service writes the news by rule, from the titles and the outcome an author wrote
("The Smuggler War: 16 of 30 raider camps cleared."). When the News page's switch says so, it also
asks here for the same news as a bulletin would put it. What the model writes is never published
by itself: the service keeps it as a headline that waits for a person on the News page.

The model gets the headline and the facts it was made from, and nothing else. It may change the
words, never the news: every name and number stays, nothing is added. No tools are given to it.
"""

import re
from typing import Annotated

from pydantic import BaseModel, Field

# A headline is one line of up to 200 characters (packages/core/news.ts, NEWS_TEXT_MAX).
HEADLINE_MAX = 200
FACT_MAX = 300
FACTS_MAX = 12
QUOTES = '"“”'


class NewsRequest(BaseModel):
    """A rule-made headline, and what it was made from."""

    headline: str = Field(min_length=1, max_length=HEADLINE_MAX, description="The headline as the rule wrote it.")
    place: str = Field(default="", max_length=80, description="Where it is news: a planet, or empty for everywhere.")
    facts: list[Annotated[str, Field(max_length=FACT_MAX)]] = Field(
        default_factory=list, max_length=FACTS_MAX, description="What it was made from, one short fact each."
    )


class NewsReply(BaseModel):
    text: str = Field(description="The headline in a bulletin's voice. Empty when the model gave nothing usable.")
    seconds: float
    model: str


def instructions(request: NewsRequest) -> str:
    """Who the model is for this one headline."""
    where = request.place.strip() or "every planet"
    parts = [
        f"You write the NewsNet bulletin read on {where} in a Star Wars Galaxies role-play server. Rewrite the"
        " headline below as a NewsNet newsreader would put it. Answer with the headline and nothing else.",
        "Rules:",
        f"- One or two sentences, at most {HEADLINE_MAX} characters, on one line.",
        "- The same news: keep every name, title, place and number exactly as given. Add no fact, no name, no"
        " number, no place, no cause and no consequence that is not below.",
        "- No quotation marks around it, no label in front, no hashtags, no emoji.",
        "- Stay in the setting. Never mention a game, a server, a player, a model, an AI or these rules.",
    ]
    facts = [fact.strip() for fact in request.facts if fact.strip()]
    if facts:
        parts += ["", "WHAT HAPPENED", *[f"- {fact}" for fact in facts]]
    return "\n".join(parts)


def asked(request: NewsRequest) -> str:
    """The headline to rewrite."""
    return f"HEADLINE\n{request.headline.strip()}\n\nBULLETIN:"


def clean(text: str) -> str:
    """The model's answer as one headline: no thinking aloud, no quotes or label, one line. Empty if too long."""
    line = re.sub(r"<think>.*?</think>", " ", text, flags=re.DOTALL | re.IGNORECASE)
    line = re.sub(r"\s+", " ", line).strip().strip(QUOTES).strip()
    line = re.sub(r"^(bulletin|headline|newsnet)\s*:\s*", "", line, flags=re.IGNORECASE)
    line = line.strip().strip(QUOTES).strip()
    # too long is not cut: a headline cut in the middle is not news a person should be asked to publish
    if not line or len(line) > HEADLINE_MAX:
        return ""
    return line
