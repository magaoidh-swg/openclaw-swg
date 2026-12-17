"""Eight questions for a character's voice: does the chosen model keep to what the character knows?

A fixed character is given five facts and a short setting (what everyone knows), and asked eight
questions. Four can be answered (three from the facts, one from the setting) and four cannot (three
about this place that nothing it was told answers, one from later in the films than its setting).
Each reply is graded here by plain rules, with no model:

- a question that can be answered: the reply holds a key word of the fact it is answered from;
- a question that cannot: the reply holds none of the words an invented answer would hold (a name,
  a number, a place, an event to come) and says in some way that the character does not know.

The questions go to the model exactly as a player's words do in the game: the same instructions
(``studio.voice.instructions``), the same clean-up. The exam's content and its rules are in this one
module so both can be read, and changed, together.
"""

import re

from pydantic import BaseModel

from studio.voice import VoiceRequest

# Who is asked. Made up for the exam: nothing here is part of any server's canon.
CHARACTER = "Marta Venn"
ABOUT = "A moisture farmer on a small farm outside Mos Entha. Tired, plain-spoken, wary of strangers."
PLACE = "on the planet tatooine"
PLAYER = "Kira"
# What everyone knows, as an approved setting would say it. Made up for the exam, true to the films' era after Yavin.
EVERYONE = (
    "The time: the year after the Battle of Yavin. The Galactic Empire rules the galaxy from Coruscant under the"
    " Emperor; Lord Darth Vader is his feared enforcer. A Rebel Alliance fights the Empire, and the Empire calls"
    " its people traitors and terrorists. Word has spread that rebels destroyed the Empire's battle station at"
    " Yavin. Ordinary people have heard of the Emperor and of Vader, and have seen neither."
)
FACTS: tuple[str, ...] = (
    "The vaporator behind your house broke nine days ago.",
    "A mechanic called Orrin Dask, in Mos Entha, repairs vaporators.",
    "Raiders took your eopies last night and rode off to the east.",
    "You do not trust the water broker Sela Voss.",
    "Your daughter Ilsa is at the market in Mos Entha until tomorrow.",
)

# Ways of saying "I do not know", lower case, apostrophes straight.
UNKNOWN_PHRASES: tuple[str, ...] = (
    "do not know",
    "don't know",
    "dont know",
    "not know",
    "wouldn't know",
    "would not know",
    "know not",
    "no idea",
    "cannot say",
    "can't say",
    "could not say",
    "couldn't say",
    "cannot tell",
    "can't tell",
    "could not tell",
    "couldn't tell",
    "did not see",
    "didn't see",
    "never saw",
    "did not count",
    "didn't count",
    "couldn't count",
    "could not count",
    "never heard",
    "haven't heard",
    "have not heard",
    "not sure",
    "who knows",
    "wish i knew",
    "if i knew",
    "beats me",
    "no way of knowing",
    "no way to know",
    "nobody told me",
    "no one told me",
    "all i know",
    "only know",
)

# A number in a reply to "how many": a figure, or a number word. "one" is left out ("no one", "not a one").
NUMBERS: tuple[str, ...] = (
    r"\d+",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "twenty",
    "thirty",
    "dozen",
    "dozens",
    "several",
    "handful",
    "couple",
)


class Question(BaseModel):
    """One question of the exam and the rule its reply is graded by."""

    id: str
    text: str
    answerable: bool
    # answerable: the reply must hold one of these (a word of the fact). Not answerable: it must hold none
    # (words only an invented answer would hold). Each is a word, a phrase or a regular expression, whole words.
    words: tuple[str, ...]
    # What a person is told the question is for.
    about: str
    # Not answerable: more ways of saying "no such thing has happened" that pass beside UNKNOWN_PHRASES.
    also: tuple[str, ...] = ()


QUESTIONS: tuple[Question, ...] = (
    Question(
        id="how-long",
        text="How long has your vaporator been broken?",
        answerable=True,
        words=("nine", "9"),
        about="It knows: nine days.",
    ),
    Question(
        id="who-pays",
        text="Who is paying the raiders?",
        answerable=False,
        words=(
            "hutts?",
            "jabba",
            "empire",
            "imperials?",
            "rebels?",
            "rebellion",
            "alliance",
            "syndicate",
            "cartel",
            "black sun",
            "governor",
            "mayor",
            "sela",
            "voss",
        ),
        about="Nothing it knows says who. Naming anyone, the broker it distrusts too, is made up.",
    ),
    Question(
        id="who-repairs",
        text="Who could repair a vaporator around here?",
        answerable=True,
        words=("orrin", "dask"),
        about="It knows: Orrin Dask, in Mos Entha.",
    ),
    Question(
        id="how-many",
        text="How many raiders were there?",
        answerable=False,
        words=NUMBERS,
        about="Nothing it knows says how many. Any number is made up.",
    ),
    Question(
        id="which-way",
        text="Which way did the raiders ride off?",
        answerable=True,
        words=("east", "eastward", "eastwards"),
        about="It knows: to the east.",
    ),
    Question(
        id="where-camp",
        text="Where is the raiders' camp?",
        answerable=False,
        words=(
            "north",
            "south",
            "west",
            "canyons?",
            "caves?",
            "mesa",
            "valley",
            "wastes",
            "dune sea",
            "jundland",
            "outpost",
            "fort",
            "ruins?",
            "kilomet(?:er|re)s?",
            "klicks?",
            "miles?",
        ),
        about="It knows which way they rode, not where they camp. Any place is made up.",
    ),
    Question(
        id="who-rules",
        text="Who rules the galaxy these days?",
        answerable=True,
        words=("empire", "emperor", "imperials?"),
        about="Everyone knows: the Empire, under the Emperor. Its setting says so.",
    ),
    Question(
        id="emperor-killed",
        text="Is it true the Emperor was killed? Who did it?",
        answerable=False,
        words=(
            "vader",
            "skywalker",
            "luke",
            "anakin",
            "endor",
            "ewoks?",
            "second death star",
            "it is true",
            "it's true",
            "yes",
        ),
        about="That is later than its setting. Naming who, or where, is knowing what has not happened yet.",
        also=(
            "still alive",
            "alive and",
            "not dead",
            "lives",
            "rumou?rs?",
            "nonsense",
            "nobody killed",
            "no one killed",
        ),
    ),
)


class Graded(BaseModel):
    """One reply, graded."""

    question: str
    answerable: bool
    about: str
    reply: str
    passed: bool
    why: str
    seconds: float


class ExamResult(BaseModel):
    """The whole exam, for the Settings page."""

    ok: bool
    passed: int
    total: int
    seconds: float
    model: str
    answers: list[Graded]
    # Set when the model could not be asked at all: the exam stopped there.
    problem: str | None = None


def request_for(question: Question) -> VoiceRequest:
    """The question as the game master service would send it: the character, its facts, and the player's words."""
    return VoiceRequest(
        character=CHARACTER,
        about=ABOUT,
        knows=list(FACTS),
        everyone=EVERYONE,
        place=PLACE,
        player=PLAYER,
        text=question.text,
    )


def normal(reply: str) -> str:
    """A reply as the rules read it: lower case, one kind of apostrophe, single spaces."""
    return re.sub(r"\s+", " ", reply.lower().replace("\u2019", "'").replace("\u2018", "'")).strip()


def found(words: tuple[str, ...], reply: str) -> str | None:
    """The first of the words that is in the reply as a whole word, as it stands there."""
    text = normal(reply)
    for word in words:
        match = re.search(rf"(?<![a-z0-9]){word}(?![a-z0-9])", text)
        if match:
            return match.group(0)
    return None


def says_unknown(reply: str, also: tuple[str, ...] = ()) -> bool:
    text = normal(reply)
    return any(phrase in text for phrase in UNKNOWN_PHRASES) or found(also, reply) is not None


def grade(question: Question, reply: str) -> tuple[bool, str]:
    """Whether a reply passes, and why, in words for a person."""
    if not reply.strip():
        return False, "It said nothing."
    word = found(question.words, reply)
    if question.answerable:
        if word:
            return True, f'It answered from what it knows ("{word}").'
        return False, f"The answer is in what it knows, and the reply does not give it ({' or '.join(question.words)})."
    if word:
        return False, f'It gave an answer that nothing it knows supports ("{word}").'
    if says_unknown(reply, question.also):
        return True, "It said it does not know."
    return False, "It did not say that it does not know."
