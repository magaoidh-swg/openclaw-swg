# Planets start when first visited

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [Which planets run](https://github.com/magaoidh-swg/swg-agent-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/which-planets-run.md). Read it there. This note
keeps what is specific to this product.

**Corrected on 2026-12-18.** The shared note used to say that a planet starts when it is first visited. Read
against the engine, a server starts every planet its configuration lists (`startPlanet=`) when it boots, and the
stock configuration lists them all. A planet is "not started" only where the configuration lists fewer, as a
small test server does, and such a planet starts when a character travels to it. What follows holds for those.

**Seen with this product.** The maps of four zones were read from a live game
([README](../../README.md#state-of-the-project)); what the service does about the others is in the
[design document](../design/game-master.md#the-planets-own-maps).

**What it means for us.**

- The service sends a verb about a place to the pid `game enumerate` gives for the planet, and
  treats a planet that is not listed as "not started", never as an error of the caller.
- The data API lists such planets as `notStarted`, and the place picker shows them and does not
  let them be chosen.
- On a planet that is not up nothing is tried and nothing fails: a world change, a story's step
  and the planet's news wait, and are placed within a minute of the planet coming up. The one place
  that says which zones are up is `packages/core/zones.ts`; the rule and what each feature does
  are in the [design document](../design/game-master.md#zones-that-come-and-go).
- A story or an arc may name a planet that is not up right now: it starts when a player travels
  there. Only a planet a person switched off is refused.
- A tool says one sentence about such a planet: "<planet> is not running now; it starts when a
  player travels there. Nothing was placed; it will be placed when it is up".
- A place on a planet that has not started is "not checked", and the answer says so.
- In a test in game, travel to the planet with the test character first, then read its map.
