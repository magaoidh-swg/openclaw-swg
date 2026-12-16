"""The authoring agent's system prompt, and the guard that stops a turn going round in a circle."""

from studio.agent import HEADER, LESSONS_HEADING, REPEATS_MAX, Refusals, builtin_prompt, system_prompt


def test_the_system_prompt_is_the_services_header_then_the_live_text_or_the_built_in_one() -> None:
    built = system_prompt("Test Server")
    assert built.startswith(HEADER)
    assert builtin_prompt("Test Server") in built
    assert "Test Server" in builtin_prompt("Test Server")
    edited = system_prompt("Test Server", "Write every story as a ballad.")
    # the header stays above whatever a version says, and the built-in text is not sent with it
    assert edited.startswith(f"{HEADER}\n\nWrite every story as a ballad.\n\nNow: ")
    assert builtin_prompt("Test Server") not in edited
    # an empty version is not sent: the built-in text stands
    assert system_prompt("Test Server", "   ").split("Now: ")[0] == built.split("Now: ")[0]


def test_the_lessons_come_after_the_text_and_before_the_time() -> None:
    built = system_prompt("Test Server", "Ballads.", ["Keep scenes short.", "Name the starport."])
    assert built.startswith(
        f"{HEADER}\n\nBallads.\n\n{LESSONS_HEADING}\n- Keep scenes short.\n- Name the starport.\n\nNow: "
    )
    assert LESSONS_HEADING not in system_prompt("Test Server", "Ballads.")


def test_the_same_refusal_in_a_row_stops_the_turn() -> None:
    refusals = Refusals()
    why = "error: beat 3: it has say and emote together"
    assert [refusals.stuck("draft", why, failed=True) for _ in range(REPEATS_MAX)] == [False, False, True]


def test_a_different_reason_or_a_success_starts_the_count_again() -> None:
    refusals = Refusals()
    assert not refusals.stuck("draft", "error: no such creature", failed=True)
    assert not refusals.stuck("draft", "error: no such creature", failed=True)
    # another reason: the model is getting somewhere
    assert not refusals.stuck("draft", "error: no such planet", failed=True)
    assert not refusals.stuck("draft", "error: no such planet", failed=True)
    # a call that worked
    assert not refusals.stuck("catalog", "12 rows", failed=False)
    assert not refusals.stuck("draft", "error: no such planet", failed=True)
    # the same words from another tool are another refusal
    assert not refusals.stuck("canon", "error: no such planet", failed=True)
