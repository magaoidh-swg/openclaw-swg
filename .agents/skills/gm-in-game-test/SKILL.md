---
name: gm-in-game-test
description: How a change to swg-gamemaster is tried in the real game with a test character - what must be true before, what to watch, how to leave the game as it was, how to report it, and what has gone wrong in earlier tests. Use when a change touches the game, a bridge verb or a story's play, before claiming it works, and when taking pictures for the site.
---

# Trying a change in the game

The made-up game of the tests answers what we wrote it to answer. The real game answers
otherwise often enough that "tested" and "played in game" are two different claims in the README.
This skill is for the second.

## Rules, each of which was broken once

- **A test server and a test character.** Never act on the owner's own character, and never on a
  real player's. A deployed server that is a private development server counts as a test server:
  this project's own deployed servers are private and single-user, and a test account with test
  characters on them is expected. Use an agent token in `qa` mode: the service then refuses a change to anyone not
  on the test list (`drivers/swg-source/roles.ts`).
- **Never ask a live agent to call a destructive tool to see it refuse.** An agent asked to "try
  restart" restarted a live galaxy: a backup had just finished and nobody was online, which were
  the tool's only two conditions ([changelog](../../../docs/history/CHANGELOG.md), server 0.5.2).
  A guard is tested in code.
- **The game is restarted only with nobody online and after a backup**, by the owner or at the
  owner's word. A test never needs a restart of a game with players.
- **Do not explore with `eval`.** A datatable call on the wrong file stopped a planet's game
  server ([why](../../../docs/knowledge/bad-input-stops-the-process.md)). Read files.
- **Nothing that names a real server or player leaves the test**: no address, no server name, no
  character name, no chat, in a commit, a fixture, an issue, a pull request or a picture. Replace
  names in a reply you keep as a fixture.

## Before

1. **Which game is it?** The service built from your branch must point at the test game. A change
   that needs a bridge verb needs a game image that has it
   (skill `swg-source-bridge`); the changelog says "Needs the GM bridge at … or later".
   `ping` answers on any bridge; a verb the game lacks answers with nothing.
2. **Is the planet up?** `game enumerate` lists the zones that run. Travel there with the test
   character first ([why](../../../docs/knowledge/planets-start-when-first-visited.md)).
3. **Is the character in the world?** Most verbs need the player online, and loaded: a story
   started for a character who is offline plays its first steps while the game is still loading.
4. **Write down the starting state** you will put back: `inspect`, `inventory`, the journal's
   active quests, what `world action=list` shows.

## During

- **Change one thing, then read it back** with the tool that reads (`inspect`, `quest
  action=status`, `chronicle action=status`, `world action=list`), and report what the game says,
  not what you asked for.
- **Watch three places**: the game client, the events the game wrote (`events`, `scene_events`),
  and the activity log (the Agent activity page, or `activity`). A result that is in one and not
  the others is a finding.
- **Place things relative to something known to be good**: where the character stands, a point
  of the planet's map. A point a few metres to the side can be inside a wall, and the place check
  does not see every wall
  ([what it sees](../../../docs/knowledge/a-valid-point-can-be-inside-a-wall.md)). Put things in
  front of where the character looks, and look.
- **Comm calls and speech bubbles last a few seconds.** To see one, or to take its picture, watch
  from before the step starts and take a picture every second or two.
- **Try the bad cases too**, with nobody else online: a name the game does not have, a player who
  is offline, a planet that has not started, the same call twice.
- **Across a restart**, when the change claims to survive one: only on a test game, and say which
  was restarted (the service, or the whole game).
- **A player's message never reaches an agent in developer mode.** When the test uses in-game
  tells, the agent the test character talks to holds a role's token, not the main one.

## After

1. Put it back: cancel the arc, end the scenes (`stop` ends every live scene and suspends every
   arc), remove world changes, `undo` what was granted, abandon test chronicles.
2. Log the character out the game's own way (`/logout`) and wait for it to finish before closing
   the client. A character whose client is simply closed stays in the world for a while
   (seen in tests; *unverified* in the game's source).
3. Read the activity log once more: nothing should be waiting for approval, nothing still running.

## Reporting

- In the pull request, under "Checked": what you did, what the game showed, and **what you could
  not try**. "Not tried in game" is a fine sentence; a claim nobody watched is not.
- In `README.md` and the design document's "How far each part has been tried", use the words that
  are true: "tested" (automated, the made-up game), "driven in a browser with no game", "played
  in game with a test character", "run over days with players".
- A reply of the live game that taught something becomes a fixture in a test (as in
  `packages/core/placecheck.test.ts`) and a file in
  [docs/knowledge/](../../../docs/knowledge/README.md).

## What earlier tests found

Each is in the [changelog](../../../docs/history/CHANGELOG.md) under the release named.

| Seen in game | What it was | Release |
|---|---|---|
| A search of the game's tables returned nothing | Windows line endings ([note](../../../docs/knowledge/tables-have-crlf.md)) | 0.5.1, 0.24.1 |
| A completed quest did not start the next one | The follow-on hangs on the tasks ([note](../../../docs/knowledge/quest-follow-on-hangs-on-tasks.md)) | Live checks |
| An action on a defeated actor was accepted and no result came | The object was gone; the tool now says so at once | 0.7.1 |
| The player answered an actor aloud and nothing happened until their next tell | Nothing woke the agent; the channel now passes what a scene's actors sense | 0.17.3 |
| A story's fight woke the agent, which added lines of its own | A story the server runs wakes the agent only when the player speaks to a character | 0.24.1 |
| An authoring model opened a configuration file while looking for a place name | A role's reads reach the game's data only | 0.17.2 |
| World changes were gone after a restart, and one planet's came back late | Nothing placed is saved ([note](../../../docs/knowledge/nothing-placed-is-saved.md)); a planet that is not up is tried again every minute | 0.23.1 |
| Two points believed to be in a wall passed the place check | Scenery that is not an object is not seen | 0.32.0 |

## Pictures for the site

[docs/showcase.md](../../../docs/showcase.md) has the steps: a test character, content written
first, 1280 pixels wide, the title bar cut off, no name or address in the frame.
