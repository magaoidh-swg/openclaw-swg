# What small local models could not do

**The fact.** The Studio's jobs were tried with a model on the owner's own machine before a hosted
one. Three things went wrong, each more than once.

- **A local 14B model could not hold a whole playable story** (issue #112): it lost track of the
  steps, the cast and the places between tool calls.
- **Smaller local models write tool calls the model server cannot read** when the content is long
  and structured (an arc with phases, a story with scenes).
- **A model that is refused does not stop.** One spent nine minutes and 28 attempts on a single
  draft, sending the same refused step again.

**How it was found.** On a live server, asking a local model for an arc and for a story
([changelog](../history/CHANGELOG.md), server 0.17.1 and 0.25.0; [AGENTS.md](../../AGENTS.md),
open questions). Which hosted model writes stories well is *unverified*: no real provider's usage
has been recorded yet.

**What it means for us.**

- A refusal says what is wrong in the model's own terms: "it has say and emote together", "it has
  none of … (it has: actor, text)". A refusal a model cannot act on is a bug.
- The Studio stops a turn when the same step is refused three times in a row for the same reason
  (`REPEATS_MAX` and `Refusals` in `apps/studio/src/studio/agent.py`).
- A tool's schema describes nested content (`draft` describes an arc's phases), and numbers sent
  as text ("3") are taken as numbers.
- The Studio explains a model's failure for a person, with what to try
  (`explain` in `apps/studio/src/studio/app.py`).
- Each job has its own model on the Settings page (`JOBS` in `apps/studio/src/studio/models.py`):
  the story job wants the strongest model, the voice job a fast and cheap one.
- The service decides, not the prompt: nothing above is fixed by telling the model to behave.
