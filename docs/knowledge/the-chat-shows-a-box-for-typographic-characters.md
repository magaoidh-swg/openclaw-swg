# The chat shows a box for typographic characters

**The fact.** A tell that contained a narrow no-break space (U+202F) and a non-breaking hyphen
(U+2011) showed each of them as a box in the game's chat window of the NGE client. A model writes
such characters on its own: between a number and its unit, in "north-east", in quotes and dashes.

**How it was found.** Seen in game, in the first answers a model gave a player through a name
answered here (issue #218, evidence on #177). Which other characters the client's chat font shows
is *unverified*: plain ASCII is shown; Latin-1 letters (é, ñ) are *unverified*; an emoji is not
expected to show.

**What it means for us.**

- Every text this service sends into the game's chat is made plain first, in the service, not by
  asking a model: `forGameChat` in `drivers/swg-source/bridge.ts`. A typographic space, hyphen,
  dash, quote, bullet or arrow becomes its plain one; anything else outside printable ASCII and
  Latin-1 is left out; line breaks stay. It is applied to tells (`sendTell`, which the runner's
  replies and every notice go through), to a character's spoken line (`spoken` in
  `drivers/swg-source/voice.ts`), and to a question in a window (`ask`).
- If a Latin-1 letter is seen as a box in game, narrow the kept range in `forGameChat` and its test
  in `drivers/swg-source/bridge.test.ts`.
