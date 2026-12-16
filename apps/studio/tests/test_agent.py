"""The guard that stops a turn going round in a circle."""

from studio.agent import REPEATS_MAX, Refusals


def test_the_same_refusal_in_a_row_stops_the_turn() -> None:
    refusals = Refusals()
    why = "error: beat 3: it has say and emote together"
    assert [refusals.stuck("nge_draft", why, failed=True) for _ in range(REPEATS_MAX)] == [False, False, True]


def test_a_different_reason_or_a_success_starts_the_count_again() -> None:
    refusals = Refusals()
    assert not refusals.stuck("nge_draft", "error: no such creature", failed=True)
    assert not refusals.stuck("nge_draft", "error: no such creature", failed=True)
    # another reason: the model is getting somewhere
    assert not refusals.stuck("nge_draft", "error: no such planet", failed=True)
    assert not refusals.stuck("nge_draft", "error: no such planet", failed=True)
    # a call that worked
    assert not refusals.stuck("nge_catalog", "12 rows", failed=False)
    assert not refusals.stuck("nge_draft", "error: no such planet", failed=True)
    # the same words from another tool are another refusal
    assert not refusals.stuck("nge_canon", "error: no such planet", failed=True)
