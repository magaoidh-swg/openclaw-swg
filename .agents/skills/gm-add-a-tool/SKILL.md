---
name: gm-add-a-tool
description: Every place a new MCP tool, a new action or a new argument of the swg-source driver touches - the definition, its documentation and examples, the roles that hold it, the list of reads the approvals use, the names check, budgets, the form the Tools page draws, tests, guides and counts. Use when adding or changing a tool or one of its arguments.
---

# Adding a tool, an action or an argument

A tool that is only defined is not finished: the roles, the approvals and the pages all read it.
Go down this list in order.

A tool's name says what it does (`grant`, `world`, `scene_events`) and carries no prefix for the
driver or the era: one instance offers one driver's tools, and an MCP host names them
`<server name>__<tool>` by itself. Both drivers may have a tool of the same name (`status`,
`eval`). A name is in prompts, roles, ticket plans, parked approvals, lessons (`name:<name>:<tool>`)
and the activity log, so renaming one later needs its old name in `RENAMED_TOOLS`
(`packages/core/mcp.ts`, read by `toolName`, so an old caller is answered) and a store migration for
what is stored by tool name (migration 40 moved the lessons of `canon` to `lore`): choose it once. `tests/eras.test.ts` refuses a prefixed name.

## 1. Ask first

- Is it a new tool at all? Forty-odd tools is already a lot for an agent to hold
  ([design review](../../../docs/proposals/design-review.md), F11). An action or an argument of
  an existing tool is usually better.
- Does the game already have the system ([AGENTS.md](../../../AGENTS.md) section 7)?
- Does it need a bridge verb the game does not have? Then it also needs skill
  `swg-source-bridge`, a new game image and a restart.
- Does it need a verb that only a newer bridge has? Call `verbs.need("<verb>")`
  (`drivers/swg-source/verbs.ts`) before anything is sent: a game with an older bridge gets one
  sentence that names both versions, never a guess from silence.

## 2. The places

| # | Place | What to do |
|---|---|---|
| 1 | `drivers/swg-source/tools.ts`, `createTools` | The definition: name, description, a JSON schema with `additionalProperties: false`. The work itself goes in `drivers/swg-source/gm.ts` (or `packages/core/` for a rule with no I/O) |
| 2 | `drivers/swg-source/tool-docs.ts`, `TOOL_DOCS` | `when` (the use case, 20 characters or more) and at least one example whose arguments fit the schema. `docProblems` in `packages/core/tool-docs.ts` checks it |
| 3 | `docs/tools/swg-source.md` | Generated. `UPDATE_DOCS=1 bun run test drivers/swg-source/tool-docs.test.ts`, and commit it |
| 4 | `drivers/swg-source/roles.ts` | Add the tool to each role that holds it (`tools`). The developer holds all. A value of an argument only some roles may use goes in `only`; what a role may never do with it goes in the driver's `BOOK.more` (the rules every driver's modes share are `refusal` in `packages/core/roles.ts`), never in the role's prompt. The support role needs nothing more to be held to its ticket: `refusal` refuses every change of its that is not a call of a ticket's approved plan (`packages/core/ticket.ts`), and a plan is checked against `refusal` when it is written. A tool as good as a shell goes in `OPERATOR_BLOCKED` |
| 4a | The same file, `TOOL_GROUP` | What the tool is, for the heading it stands under in an agent's list of tools on the Rules page (issue #427; the headings are `TOOL_GROUPS` in `packages/core/agent-tools.ts`). Not needed for a tool that gives (`BOOK.gives`) or that only reads (step 5): `groupOf` knows those. `roles.test.ts` fails on a tool of an agent that reads as "Other". A person can switch the tool off for an agent under the Custom profile: nothing to write for that, `roleView` in `packages/core/roles.ts` holds it for every tool. A tool an agent cannot work without goes into `mustStay` in `packages/core/agent-tools.ts`, with the reason the page shows |
| 5 | `drivers/swg-source/changes.ts` | A tool is a **change** until it is listed as a read: `READ_TOOLS` for a tool that only reads, `READ_ACTIONS` for its reading actions. Until then it is parked under the policy "all", QA may use it on test characters only, and support may make it only as a call of a ticket's plan |
| 6 | The same file, `PLAYER_ARGS` | Name the character it acts on `player`, `to` or `target`. A role's target rule reads those three; `roles.test.ts` fails on an argument that looks like one and is not |
| 7 | `drivers/swg-source/names.ts`, `TOOL_NAMES`, and `NAMES_CHECKED` in `tools.ts` | A tool that names game data (a creature, an item, a quest, a template) gets a function that lists the names it uses, and a line saying which. They are then looked up in the game's tables before the tool runs. Do not look a name up inside the tool, and do not leave it to the game's refusal. A kind of name the game has no table for is said so in the design document ("A name is checked before anything is sent"). `names.test.ts` holds the two lists together |
| 8a | `HELD` in `drivers/<driver>/held.ts` (`CORE_HELD` in `packages/core/held.ts` for a reason of the service's own) | Every reason given to `needsApproval`, `needsPerson` or a `new NeedsApproval` has an entry: `what` as a person reads it in a list on the Approvals page (an action, no sentence, no term the Glossary lacks; `{creditsCap}` and the like are this server's numbers), `kind` (`held` for `needsPerson`, `risky` for `needsApproval`, `setting` for a rule that waits only under a policy or a switch of the ruleset), `tools` (it is listed only on a server that has one), and `says`: a piece of the reason exactly as the code writes it. `tests/held.test.ts` reads the sources with the TypeScript parser and fails on a reason with no entry of its kind, and on an entry with no reason behind it. An example of what runs with nobody asked (`UNASKED`) is made as a real call by `story.test.ts` and `staff.test.ts`: give it a tool the made-up game answers |
| 8 | `needsApproval(reason)` or `needsPerson(reason)` from `packages/core/approvals.ts` | A risky action calls one before it sends anything to the game. A reason that touches the economy, a protected character or everyone on a planet is held: `needsPerson`, which a mode's autonomy never passes. Only a reason a mode may be trusted with alone is `needsApproval`, and a mode passes it only when the call is on its `autonomy` list in `roles.ts`. It never takes an argument that says someone agreed |
| 9 | `grant` in `drivers/swg-source/gm.ts` | Anything that gives a character something goes through it, so that it is counted against the reward table and the budgets (`packages/core/budget.ts`) and recorded. Never send your own grant to the game |
| 10 | `packages/core/placecheck.ts` | Anything placed at a planet, x and z asks the game first |
| 11 | The journal | A change to the game is journaled, with an undo where there is one (see how `gm.ts` records the others) |

## 3. The description is the form

The Tools page of the web application draws a tool's form from its schema
(`apps/web/src/lib/schema.ts`, tested in `packages/web/form.test.ts`). So:

- A tool with several jobs has an `action` (or `kind`) with an `enum`.
- A field that belongs to some actions only **opens its description with those actions and a
  colon**: `"note, close: the story id."`, `"open: the character the story is for. list: only this
  character"`. The form then shows the field for those actions only, and sends nothing a person
  cannot see. A description that opens any other way belongs to every action.
- Say what a field is for and give one example value. The description is all an agent has.
- **A field that takes one of the game's names says which catalog kind**, in brackets:
  `"hunt: the creature to defeat (catalog kind=creature)."`. The agent reads where to look the name
  up, and the form draws a select that searches that kind, with no code for the field. When the kind
  depends on the group's `kind`, write one part for each value:
  `"static_item: the item (catalog kind=item). xp: the xp type (catalog kind=xp)."`.
  `packages/web/catalog.test.ts` reads every tool's schema and fails when a description names a kind
  the route does not answer. A new kind of name goes into `LOOKUP_KINDS` (`packages/core/catalog.ts`),
  `drivers/swg-source/lookup.ts`, `CATALOG_KINDS` (`apps/web/src/lib/catalog.ts`) and the `catalog`
  tool's `kind`.
- An approval shows a call's arguments as lines to read (`apps/web/src/lib/readable.ts`): name
  arguments in plain words.

## 4. Tests

- The made-up game answers your verb: skill `gm-checks`. Assert on what was sent and on the text
  the agent reads.
- The role tests: `drivers/swg-source/roles.test.ts` (who holds it, what is refused),
  `drivers/swg-source/story.test.ts` for a path through approvals.
- A guarded function called directly in a test is wrapped in `asPerson`.

## 5. Guides and counts

- When the order of work across tools changes: the guide in `skills/swg-source/` (those are served
  to in-game agents, not to you), `drivers/swg-source/instructions.ts`, then `bun run gen`.
- A role's `prompt` in `roles.ts` when the role should use the tool.
- `README.md`: the tool table and the number of tools; the same number in `site/index.html`.
- `docs/design/game-master.md` for a new flow; the changelog.

## 6. Core3

`drivers/core3/tools.ts` (or `drivers/core3/staff.ts` for a typed tool a turn may hold) and
`drivers/core3/tool-docs.ts` follow steps 1 to 3; then `drivers/core3/roles.ts` (`STAFF.tools`,
`changesSomething` for a tool that only reads, and `TOOL_GROUP` as in step 4a), `needsApproval` or `needsPerson` for a risky
action, and the gift keeper (`packages/core/gifts.ts`) for anything given. Core3 has no lore,
stories, tickets or arcs. Two drivers give a tool the same name only when it behaves the same
([architecture](../../../docs/design/architecture.md)).
