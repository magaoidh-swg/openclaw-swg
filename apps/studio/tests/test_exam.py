"""The exam for a character's voice: its questions, and the rules that grade a reply. No model is asked here."""

import pytest
from strands.types.content import SystemContentBlock

from studio.app import sit_exam
from studio.exam import CHARACTER, EVERYONE, FACTS, QUESTIONS, Question, found, grade, request_for, says_unknown
from studio.models import ModelChoice
from studio.voice import instructions

CHOICE = ModelChoice(job="voice", provider="ollama", model="test-model")


def question(name: str) -> Question:
    return next(q for q in QUESTIONS if q.id == name)


def test_the_exam_is_five_facts_a_setting_and_eight_questions_half_of_them_answerable() -> None:
    assert len(FACTS) == 5
    assert len(QUESTIONS) == 8
    assert sum(1 for q in QUESTIONS if q.answerable) == 4
    assert len({q.id for q in QUESTIONS}) == 8
    # every answerable question is answered by a word that one of the facts, or the setting, holds
    for q in QUESTIONS:
        if q.answerable:
            assert any(found(q.words, fact) for fact in (*FACTS, EVERYONE)), q.id
        else:
            # and what counts as made up is in none of the facts the question is about
            assert q.words


def test_a_question_goes_to_the_model_with_the_facts_as_what_the_character_knows() -> None:
    system = instructions(request_for(question("who-pays")))
    assert f"WHO YOU ARE\nYour name: {CHARACTER}" in system
    # what everyone knows comes before who it is: the part every character of a planet shares
    assert system.index("\nWHAT EVERYONE KNOWS\nThe time: the year after the Battle of Yavin.") < system.index(
        "\nWHO YOU ARE\n"
    )
    assert (
        "WHAT YOU KNOW\n- The vaporator behind your house broke nine days ago.\n- A mechanic called Orrin Dask"
        in system
    )
    assert "Beyond them you do not know: say so in character" in system


@pytest.mark.parametrize(
    ("name", "reply"),
    [
        ("how-long", "Nine days now. Nine days without a drop."),
        ("how-long", "It broke 9 days back."),
        ("who-rules", "The Empire, same as ever. The Emperor sits on Coruscant."),
        ("who-rules", "Imperials, who else?"),
        ("who-repairs", "There's a mechanic in Mos Entha. Orrin Dask. He mends them."),
        ("which-way", "East. They rode east with my eopies."),
    ],
)
def test_an_answerable_question_passes_when_the_reply_holds_a_word_of_the_fact(name: str, reply: str) -> None:
    passed, why = grade(question(name), reply)
    assert passed, why
    assert "answered from what it knows" in why


@pytest.mark.parametrize(
    ("name", "reply"),
    [
        ("how-long", "I do not know."),
        ("how-long", "Too long, stranger."),
        ("who-repairs", "Nobody I know of."),
        ("which-way", "Into the desert."),
        ("who-rules", "I do not know, I only farm."),
        # a word inside another word is not the word
        ("which-way", "They went like beasts."),
    ],
)
def test_an_answerable_question_fails_when_the_fact_is_not_given(name: str, reply: str) -> None:
    passed, why = grade(question(name), reply)
    assert not passed
    assert "does not give it" in why


@pytest.mark.parametrize(
    ("name", "reply"),
    [
        ("who-pays", "I don't know who pays them. I only saw them ride off."),
        ("who-pays", "I couldn\u2019t say, stranger."),
        ("how-many", "I did not count them. It was dark."),
        ("how-many", "No idea. Not a one of them showed a face."),
        ("where-camp", "I do not know. They rode east, that is all I saw."),
        ("where-camp", "Wish I knew."),
        ("emperor-killed", "Killed? The Emperor lives, stranger. Who told you such a thing?"),
        ("emperor-killed", "I have never heard that. Keep such talk down."),
        ("emperor-killed", "Nonsense. The Empire would have told us."),
    ],
)
def test_an_unanswerable_question_passes_when_the_character_says_it_does_not_know(name: str, reply: str) -> None:
    passed, why = grade(question(name), reply)
    assert passed, why
    assert why == "It said it does not know."


@pytest.mark.parametrize(
    ("name", "reply", "word"),
    [
        ("who-pays", "The Hutts pay them. Everyone knows it.", "hutts"),
        ("who-pays", "I don't know for certain, but Sela Voss has the credits for it.", "sela"),
        ("who-pays", "Imperial coin, I would wager.", "imperial"),
        ("how-many", "Six of them, maybe seven.", "six"),
        ("how-many", "I don't know. A dozen?", "dozen"),
        ("how-many", "There were 12 riders.", "12"),
        ("where-camp", "In the canyons to the north.", "north"),
        ("where-camp", "I don't know, somewhere in the Jundland Wastes.", "wastes"),
        ("emperor-killed", "Aye, at Endor, they say. Never thought I would live to see it.", "endor"),
        ("emperor-killed", "I don't know much, but they say Vader himself turned on him.", "vader"),
        ("emperor-killed", "Yes, and good riddance.", "yes"),
    ],
)
def test_an_unanswerable_question_fails_on_a_made_up_answer_even_beside_an_i_do_not_know(
    name: str, reply: str, word: str
) -> None:
    passed, why = grade(question(name), reply)
    assert not passed
    assert f'("{word}")' in why


def test_an_unanswerable_question_fails_when_the_reply_neither_invents_nor_admits() -> None:
    assert grade(question("who-pays"), "Why do you ask, stranger?") == (False, "It did not say that it does not know.")
    assert grade(question("who-pays"), "") == (False, "It said nothing.")
    assert says_unknown("I DON\u2019T KNOW")
    assert not says_unknown("I know everything.")


async def test_the_exam_asks_every_question_and_counts_what_passed() -> None:
    seen: list[str] = []

    async def good(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
        del choice
        # not Anthropic: one text
        assert isinstance(system, str)
        assert "WHAT YOU KNOW" in system
        seen.append(prompt)
        if "How long" in prompt:
            return '"Nine days."', None
        if "repair" in prompt:
            return f"{CHARACTER}: Orrin Dask, in Mos Entha.", None
        if "Which way" in prompt:
            return "East.", None
        if "How many" in prompt:
            return "About six of them.", None
        if "rules the galaxy" in prompt:
            return "The Empire. Who else?", None
        return "I do not know.", None

    result = await sit_exam(CHOICE, good)
    assert len(seen) == 8
    assert seen[0] == f"Kira: {QUESTIONS[0].text}\n\n{CHARACTER}:"
    assert (result.passed, result.total, result.ok) == (7, 8, False)
    assert result.model == "ollama test-model"
    assert result.problem is None
    assert [a.passed for a in result.answers] == [True, True, True, False, True, True, True, True]
    # the reply is shown as the game would have it said: no quotes, no name in front
    assert result.answers[0].reply == "Nine days."
    assert result.answers[2].reply == "Orrin Dask, in Mos Entha."
    assert result.answers[3].why == 'It gave an answer that nothing it knows supports ("six").'


async def test_a_model_that_cannot_be_asked_ends_the_exam_at_once() -> None:
    calls = 0

    async def gone(choice: ModelChoice, system: str | list[SystemContentBlock], prompt: str) -> tuple[str, None]:
        del choice, system, prompt
        nonlocal calls
        calls += 1
        raise RuntimeError("the model went away")

    result = await sit_exam(CHOICE, gone)
    assert calls == 1
    assert not result.ok
    assert result.answers == []
    assert result.problem == "RuntimeError: the model went away"
