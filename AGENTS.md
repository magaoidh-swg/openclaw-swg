# swg-gamemaster: instructions for agents

Read this before you change anything. It says what the product is for, what every change is held
to, and how work is done here. It is also the place where what we learn goes: when a decision is
made or a mistake teaches something that the next agent needs, change this file in the same pull
request.

## 1. What this is

A service that lets AI agents work inside a running Star Wars Galaxies server, through the
systems the game already has, with a person in control.

It has **two uses**. They share the service, the log and the web application. They do not share
trust.

| | **Operations** | **Living world** |
|---|---|---|
| For whom | The people who run the server, and players with a problem | Every player |
| What an agent does | Looks things up, tests, fixes, supports | Tells stories: quests, scenes, arcs, characters who answer, a town that changes |
| Succeeds when | The problem is verified, fixed exactly, and recorded | Players have something to do that feels written for them, and the world's economy and rules are as they were |
| Fails when | It gives a player more than they lost, or changes something nobody approved | It hands out wealth, places something broken, or says something the world does not hold |
| Its modes | **Developer** (everything, for the owner alone), **QA** (test characters only), **Support** (read, propose, fix after approval) | **Game master** (stories inside what is approved and inside a budget), **Author** (drafts only), **Narrator** (words only), and **a character's voice** (words only, and no token: it is not a mode) |

One instance of the application serves one game server. A second server gets a second instance.

## 2. What every change is held to

1. **The service decides, not the prompt.** A limit that matters is code in the service: who may
   do it, how much, to whom. A sentence in a prompt is advice. Never add a rule an agent is
   merely told to follow where the service could refuse instead.
2. **A person approves what matters, by acting, not by being quoted.** Content is approved in the
   web application before it reaches the game. A risky action waits for a person: the service
   parks the call and runs it when someone approves it on the Approvals page. An agent's claim
   that "the owner said yes" is not an approval, and no tool takes one as an argument (the
   `confirmed_by_owner` argument is gone from the `swg-source` driver; Core3, which has no store,
   still has it). A new risky action calls `needsApproval(reason)` before it sends anything to
   the game; it never adds an argument. A support fix is approved as a whole: the plan of a
   ticket is one approval, and only the plan's calls are made.
3. **A mode is a role: tools, limits, an approval policy, and who it may act on.** One token is
   one agent: an agent holds a token of its own, the token carries one role, and the agent is
   never told about tools outside it. The log, the approvals and the budgets name the agent, and
   its token can be withdrawn alone. The service keeps a token's hash, never the token
   (`packages/core/agents.ts`). Text from a player must never reach an agent that holds
   administrator tools. The roles are in
   `drivers/swg-source/roles.ts`: what a role may never do goes into `refusal` there (it is asked
   before the approval policy, so it is refused and not parked), never into the role's prompt.
4. **Use the game's own systems.** Quests are the game's Chronicles. Places come from the game's
   map. A reward is the game's item, a creature the game's creature. Before building something
   new, find what the game already has (section 6) and drive that. Nothing is added to the
   client, and no table to the game's database.
5. **Nothing is invented.** A name, an item, a creature, a coordinate is checked against the
   running game before it is saved or used. A place must be somewhere a player can stand.
6. **The economy is not ours to spend.** A reward is small, fits the character's level, and is
   counted against a budget. When in doubt the answer is no reward. The service holds this, not
   the prompt (`packages/core/budget.ts`): everything given is recorded, a gift above the reward
   table for the character's level or over a budget (a character's day, an agent's day, an arc)
   waits for a person, and an arc's payout stops at the arc's budget. A new way of giving
   something goes through `grant` in `drivers/swg-source/gm.ts`, so that it is checked and
   recorded; it never sends its own grant to the game.
7. **Everything is recorded, and what can be undone has an undo.** Every tool call is in the
   activity log with who made it: the agent, when its token named one. A change to the game is in
   the journal. Every model call the application makes is recorded with its tokens, never with
   its prompt or its reply (`apps/studio/src/studio/usage.py`).
8. **Features are settings.** What a server uses (which models, which modes, what needs approval,
   which budgets) is chosen on a page, not in a file, and the web application shows only what
   this server has.
9. **A model is used where judgement is needed and nowhere else.** A story that is approved runs
   by rule. A character's voice gets words and no tools.
10. **Plain words for people.** No page asks a person for JSON. Every term a page uses is on
    "What the words mean", with an example.

When a change conflicts with one of these, stop and say so in the pull request. Do not work
around it.

## 3. How it is built

| Part | Where | Notes |
|---|---|---|
| Game master service | `packages/core`, `packages/web`, `drivers/swg-source` (SWG Source, NGE), `drivers/core3` (SWGEmu Pre-CU) | TypeScript on Node. The MCP endpoint, the guards, the store (PostgreSQL or SQLite, migrations in `packages/core/store.ts`), the data API |
| Web application | `apps/web` | React, shadcn/ui, built with Bun. Words and navigation in `src/lib/words.ts` |
| Studio service | `apps/studio` | Python 3.15, FastAPI, Strands Agents. Holds the models and their keys; the authoring agent and a character's voice |
| OpenClaw channel plugins | `plugins/` | In-game tells to an agent. No tools |
| Guides for agents | `skills/`, `prompts/` | Served with the tools. `npm run gen` after editing |
| The game's side | Not in this repository: the GM bridge scripts live with the game's scripts | A change there needs a new game image and a restart |

Read next, in this order: `README.md` (what is built and how far each part has been tried),
`docs/design/game-master.md` (layers, state, flows, what happens across a restart),
`docs/stack.md` (running it), `docs/proposals/design-review.md` (what is weak, and the issues
that fix it). History is only in `docs/history/`; every other file describes the present.

## 4. How work is done

1. **Work comes from a GitHub issue** in this repository. Read the issue and what it links to.
   An issue says why, what, and when it is done. If it does not, write that into it first.
2. **A branch and a pull request for each issue.** The pull request says why, what, how, and
   what was checked, and ends with `Closes #n`. Squash merge.
3. **Tests with the change.** Rules go in a file without React or I/O and get unit tests. The
   made-up game in `drivers/swg-source/story.test.ts` plays the game's part.
4. **Every check passes before you ask for a merge**: `npx vitest run`, `npx tsc --noEmit`, and
   in `apps/studio` `ruff format --check`, `ruff check`, `ty check`, `pytest`, and the web build.
   Read the whole output: a check that printed an error above the last line has failed.
5. **Try it for real** when it touches the game, a model or a page: against the stack built from
   your branch, in a browser, or in the game with a test character. Say in the pull request what
   you saw, and what you could not try.
6. **Documents with the change.** `README.md` status table, the design document (with a diagram
   for a new flow, and the answers to "what survives a restart"), `docs/stack.md`,
   `docs/history/CHANGELOG.md`. A new term goes into `apps/web/src/lib/words.ts`.
7. **A release for a change to the service**: `node scripts/bump-version.mjs <version>`, the
   changelog entry, tag `v<version>` after the merge.

### Rules that have cost us before

- This repository is public. No address or name of a real server, no real player's character,
  no key, no private text of the owner's in a commit, a test, an issue or a picture.
- Never act on the owner's own character. Test with the test character on the test server.
- Never ask a live agent to call a destructive tool to see it refuse. Test guards in code.
- The game is restarted only with nobody online and after a backup.
- A price is data with a date, and an unknown price is shown as unknown. Never write a price
  into `PRICES` (`apps/studio/src/studio/usage.py`) from memory: take it from the provider's own
  list, and change `PRICES_WRITTEN`.
- A migration that adds a column to a table must have a higher number than the one that creates
  the table: migrations are applied in the order of their numbers.
- A store migration has a number. Two branches must not take the same one: say in the issue
  which number a change takes. Migrations are applied by number, each when its number is missing,
  so branches can merge in any order; never renumber one that has merged.
- A tool names the character it acts on with `player`, `to` or `target`. A role's target rule
  reads those three; an argument with another name would slip past it (a test fails on one that
  looks like it).
- A new tool is a change until `drivers/swg-source/changes.ts` lists it as a read: under the
  policy "all" it is parked, QA may use it on test characters only, and the support role may make
  it only as a call of a ticket's approved plan.
- A support fix is a call of a ticket's plan (`packages/core/ticket.ts`, `nge_ticket`), never a
  call the agent makes directly: the role's `refusal` refuses every change that `runTool` did not
  mark as the plan's. A new tool for the support role needs nothing else to be held to that, and
  what the role may never do with it still goes into `refusal`, which a plan is checked against
  when it is written.
- A new default must not make a running server less safe without saying so at the top of the
  changelog entry: the developer mode's "nobody is asked" is such a one.
- The service's own work (a story's steps, a phase's rewards) calls a guarded tool inside
  `asService`. A call with nobody known behind it stops at `needsApproval`: that is the safe
  default, and a test that calls a guarded function directly wraps it in `asPerson`.
- A new tool, or a new argument, is described for the agent that will read it: what it is for,
  when to use it, one example. The Tools page draws its form from that description.
- A tool that names game data (a creature, an item, a quest, a template) gets a function in
  `TOOL_NAMES` (`drivers/swg-source/names.ts`) and a line in `NAMES_CHECKED` (`tools.ts`): the
  name is then looked up in the game's tables before the tool runs, and an unknown one is refused
  with close names. Do not look a name up inside the tool, and do not leave it to the game's
  refusal. A kind of name the game has no table for is said so in the design document.
- A coordinate a few metres off can be inside a wall. Place things relative to something known
  to be good, and look. The service asks the game before it places (`packages/core/placecheck.ts`),
  but "inside a building" is an estimate, and scenery that is not an object is not seen at all:
  on a live game two points believed to be in a palace wall read like the open plaza. A native
  that sounds like the answer may be a stub, so read its C++ (SWG-Source `src`,
  `ScriptMethods*.cpp`) before you trust it, and run it against a live game before you claim it.
- The game starts some planets at boot and the others when a player first travels there. A
  planet that has not started has no game server: no map to read, nothing to check or place.
- The game's tables have Windows line endings.

## 5. Done means

- The issue's "done when" is true, and you watched it be true.
- The checks pass, in CI too.
- A person could use it without reading the code: the page explains itself, the tool's
  description is enough for an agent.
- The principle it touches in section 2 is stronger, or at least not weaker.
- The documents say what is true now.

## 6. The game's systems, and what uses them

Before adding a feature, look here for the system the game already has. When you find and use a
new one, add a row. This table is the index. Where each system is in the game's files, what it
would need, the numbers the game pays by level, and where the product built its own are in
`docs/proposals/game-systems.md`: change that document in the same pull request.

| In the game | Used for | Not used yet |
|---|---|---|
| Chronicles (player-made quests): tasks, waypoints, relics, the journal | Quests the game master writes; the steps of a playable story | A perform task |
| Ground quests the game ships (1,699), space quests | Support: list, grant, complete, clear a ground quest | Restoring one step; a shipped quest as a step of a story; space quests |
| What the game pays: quest experience by level and tier, mission pay by level, each quest's own credits | A chronicle's experience | The reward table a budget needs (issue #137) |
| Named money accounts (48: `customerService`, `groundQuest`, ...) | Every credit is paid from `betaTest` | The account that fits the use (issue #137) |
| Comm messages with a speaker's face | A story's calls | |
| Spatial chat, speech bubbles, moods, animations | Scenes; characters who answer | |
| Creature and NPC spawning, the game's own combat AI | Scenes, hunts, patrols of an arc | Theaters (a camp from one table), lairs and spawners that respawn by themselves |
| The planetary map (banks, cantinas, starports, trainers, points of interest, player cities) | Picking a place; `catalog kind=place` | Registering the game master's own places on a player's map (`addPlanetaryMapLocation`) |
| A player's waypoints (`createWaypointInDatapad`) | A chronicle task's waypoint | A waypoint without a quest |
| Regions and cities | Names of places | A timed region that spawns from a table (`createCircleRegionWithSpawn`); news of player cities |
| Terrain: `getHeightAtLocation`, `isBelowWater`, `getWaterTableHeight` (exact) | Checking a place: height, water, slope (heights 3 m around) | |
| Collision: `getCoverAtLocation` is the only script native that runs a real collision query (a 4 m sphere at ground level; 100 when it hits). `isValidLocation` always answers true and `getCollidesWithObject` always false: do not use them | Checking a place: is something solid on every side | A query with a radius of our choosing needs a change to the game |
| Objects near a point: `getNonCreaturesInRange` (by bounding sphere), `getObjectCollisionRadius`, `getGameObjectType` with `GOT_building` | Checking a place: which building's bounds reach it, and how near its centre | |
| `getGoodLocation`, `getGoodLocationAvoidCollidables`, `locations.getGoodLocationAroundLocation` (no water, no slope, a free building lot; a random cell of a rectangle) | | Not for towns: they also refuse every point inside a building's no-build radius (`noBuildRadius` in its shared template, 64 m and more for some), so a plaza beside a palace fails. Good for the wilderness (camps, treasure) |
| The Galactic Civil War score by region | An arc's push on the war | Bases; the schedule of city invasions |
| Shipped events: four holidays, city raids, city invasions | | Switching them on for an event of the canon. Each needs its key in the game's configuration at start |
| Event perks (lottery, scavenger hunt, race, flag game), Storyteller props and effects | | A fair's games; effects for a scene |
| Collections, badges, factions, experience, buffs, static items | Rewards (items, credits, experience, buffs); support fixes | A badge or standing as a story's reward; collections as a story's progress |
| The game's reward tables: what a mission pays by level (`missions/destroy/destroy_rewards.tab`), what a quest pays in experience by level and tier (`quest/quest_experience.tab`), what each quest pays in credits (`QUEST_REWARD_BANK_CREDITS` in `questlist/quest/`) | The reward table by level that every gift is held to; the defaults of the caps and budgets | The game's money accounts (every credit is paid from `betaTest`: a story reward and a support compensation look the same in the game's economy log) |
| Loot tables (`loot.makeLootInContainer`) | | A cache filled by the game at the character's level |
| Message windows (SUI): OK, yes/no, a list, text input, a transfer box | A letter that is found (OK only; the answer is not heard) | A choice in a story; "is it fixed?" on a ticket, which is asked by tell today (issue #151); a player's yes before a story |
| NewsNet terminals in starports | | The server's own news. The service keeps it and sends each planet its edition (`nge_news`, the News page); the game's side, a script on the terminal and a bridge verb, is step 2 of issue #131 |
| Mail | Narration worth keeping | A ticket's outcome for an offline player; a waypoint in a mail |
| The galaxy's login message (`cmdSetGalaxyMessage`) | | Restart notices; an arc's current phase |
| Mission terminals, bounty and delivery missions | | Missions that belong to an arc |
| Player cities, structures, vendors; credits held (the game's database) | By hand, with `nge_sql` | A daily reading of the economy for budgets (issue #137) |
| Resources: the class tree (`resource_tree.tab`), and the named types the game spawns for one to three weeks and replaces by itself. Every type, its planets, attributes and the moment it ends are in the database table `resource_types`; no script can read how long one has left, and nothing announces that one ended | By hand, with `sql` | The resource report for a planet; headlines when a rare type arrives or leaves; an arc's phase that ends when the game ends the type; the richest point of a type (a read-only bridge verb). Never given, spawned, ended or renamed by the game master. See `docs/proposals/resources.md` |
| Harvesting: survey tools, sampling, players' harvesters (`harvester_installation_objects`) | | Harvesters counted in aggregate from the database, never fewer than three owners in a line, never a position or a name; a survey as a step of a story (`OnSurveyDataReceived`). A harvester is a player's property: no verb touches one |
| The bazaar and vendors: the commodities server, `market_auctions`, `auction_locations`. Asking prices only; the game keeps no history of sales, and no script can list a listing | By hand, with `sql` | Asking prices a unit by planet, in the report, the news and a character's answers, with no seller named. The game master never lists, bids, buys or removes |
| Groups, instances | A group's kill counts for a quest | A story for a group; a private place for a last act |
| Space zones | | Everything |
| The client's ticket and knowledge base window | | Not possible: it needs an external service the game does not ship. Support tickets are the service's own (`nge_ticket`, the Tickets page): the game has nothing to hold one |
| `/report` (raises `OnPlayerReportedChat` with the chat log; no script handles it) | | A report opens a support ticket. The ticket is built (issue #136) and is opened by the agent from a tell; the handler in the bridge's script is the step that is left |
| The game's GM commands (`gm/cmd.java`), the QA tool | Kill, freeze, invulnerable, faction, lots, as the bridge's own verbs; `nge_qatool` | Regrant a quest, lift a city ban, clear an instance lockout |
| The customer service log (`CustomerServiceLog`) | | A line for each change the bridge makes |

## 7. Open questions for the owner

Keep this list short and current. Remove a question when it is answered, and write the answer
into the section it belongs to.

- Which model writes playable stories on the live server? A local 14B model could not hold a
  whole story (issue #112). A hosted model needs a key entered on the Settings page.
- Should characters be named in the news, or described ("a smuggler")? Until this is answered they
  are named, and the News page has the switch.
- May a ticket be closed as fixed when the player was asked and never answered? Until this is
  answered, no: `fixed` needs the player's yes, for an agent and for a person alike, and a ticket
  with no answer is closed as `no_answer` with a summary that says what was done.
- May an agent's words reach every player unread? A headline an agent writes waits for a person.
  The outcome it gives when it advances a phase does not: it is printed in that phase's headline.
