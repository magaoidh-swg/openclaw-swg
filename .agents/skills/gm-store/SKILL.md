---
name: gm-store
description: The game master's own store - migrations by number in packages/core/store.ts, the two backends (PostgreSQL and SQLite), the Studio's separate schema, and how to test a schema change on both. Use when a change adds or alters a table or a column, or reads or writes the store in a new way.
---

# The store

Everything the game master knows that the game does not: stories, arcs, the lore, the activity
log, approvals, tickets, gifts, agents, the news, the planets' maps. One store for one game
server. The game's own database is read on request and never written.

## Facts

- **One file**: `packages/core/store.ts`. The `Store` interface, both backends, and `MIGRATIONS`.
- **Three backends, one behaviour**: PostgreSQL (`SWG_MCP_DATABASE_URL`, the stack), a SQLite file
  (`SWG_MCP_STATE_DIR`, the service alone), or memory (no state folder: lost at a restart).
- **A migration is `{ id, sqlite: [...], postgres: [...] }`**: the same change written twice.
  Types differ: `integer primary key autoincrement` against `bigserial primary key`, `integer`
  against `bigint` for large numbers. Times are ISO text in both.
- **Applied by number, each when its number is missing** from the table `schema_migration`, in
  the order of the numbers, at the first start. On PostgreSQL under an advisory lock
  (`MIGRATION_LOCK`), so several processes starting together apply each once.
- `SCHEMA_VERSION` is the highest number; the data API reports it.
- **A write decided from a read checks the read in the same statement**: `decideApproval` writes `where state =
  'waiting'`, `updateTicket` `where version = ?` when it is given the version it read (`was`), and each answers
  whether it wrote. A model sends several calls in one message and they run side by side: a close and a verify of
  one ticket both read it, and the later write left it "verified" and "closed" at once (#410). Read, check, write
  with no check in the write is that race. The clock's own writes follow it too: `moveContentState(id, from, to, by,
  now)` moves an entry's state only from the state it was read in (`update … where id = ? and state = ? returning`)
  and writes the history line only when it moved, so two clocks in one minute end an event once (#495).
  `setContentState` is a person's move and checks nothing.
- Queries are written once with `?` placeholders; `numbered` turns them into PostgreSQL's `$1`.
- **A list the pages read to its end is paged here** (#455): `callsPage`, `eventsPage`, `turnsPage`, `tellsPage`,
  `giftsPage`, `approvalsPage` (#465), each on `pageOf`, with `…Choices` for the selects. The row's own number is the last key of every
  order, so rows that sort alike are never repeated or skipped between pages; a row with no value sorts last in
  both directions (`(expr is null), expr, n desc`), the same on both backends. `scope` is what the page asked
  for, `narrow` the table's own filters: `total` counts the first, `matched` both. The text filter is
  `lower(coalesce(col, '')) like ? escape '!'` for each word (`lower` folds only a to z on SQLite). None of it
  has an index of its own: a text filter, a count and a sort other than by number read the table. An index is
  a migration; take a number for it only with a measurement from a store with real volume.
  The methods the tools read (`calls`, `events`, `tells`, `turns`, `gifts`) are built from the same conditions
  and answer as they did: never change one to suit a page.
- Small, loose state goes in the key-value table (`kvGet`, `kvSet`): a story's run, a planet's
  map. A thing people list, filter or count gets a table.
- **The Studio has its own schema**, `studio`, in the same PostgreSQL, with its own numbered
  `MIGRATIONS` in `apps/studio/src/studio/db.py` (conversations, settings, model calls). It has no
  SQLite.

## Adding a migration

1. **Take a number in the issue first.** Say "this change takes migration N" in the issue before
   you write it. Two branches must not take the same number; the module throws at load when two
   migrations share one.
2. Add the entry at the end of `MIGRATIONS`, both lists. Never edit or renumber a migration that
   has merged: a running server has already applied it.
3. **A migration that adds a column to a table must have a higher number than the one that
   creates the table.** Order is by number, not by position in the file.
4. Branches may merge in any order: a store made by either gets the other's migration when it
   meets the code. That is why a gap in the numbers is allowed while a branch holds one.
5. **A migration that writes rows** (a running server's default, as 35 writes its ruleset) writes its values out
   literally in the statement, never imported from a module that may change later, and says in its
   `where` which stores it is for (35: only one that holds something already; a fresh store gets no row).
   Test it as an upgrade: open a store, delete its number from `schema_migration`, put a row in, and open it
   again (`packages/core/store.test.ts`, "migration 35"), on SQLite and on PostgreSQL.
   **A migration for a choice whose meaning changes** (43: the ruleset `relaxed`, when Relaxed was given
   narrower values) writes the choice out as what it was: `custom`, a row for every switch with the old
   value, each with who saved the choice and when, and a row saved by `upgrade` that says what the server
   had, which the page reads and the next profile chosen takes away. It moves the server to no other
   profile: nothing looser, nothing narrower. One SQL list serves both backends (`relaxedUpgrade`); only
   the expression for the time differs. The same name in the configuration cannot be migrated: the service
   says in its log and on the page what the name means now (`configuredNote` in `packages/core/ruleset.ts`).
   **A kind of lore that is retired** (46: the three template kinds) is never deleted or renamed in the
   store: its rows are archived, and its name stays readable (`RETIRED_KINDS` beside `CONTENT_KINDS`, and
   the type `ContentKind` holds both, so a row read back still type-checks). Write the history line first,
   then the move, in one list: the line reads the state the row is leaving (`templatesRetired`). Test it
   with a row of every kind in every state the old release allowed, and check that only the retired
   kind's rows that were not archived moved, each by one line, with their words and versions as they were.
6. Add the methods to the `Store` interface and to the one implementation behind it; keep SQL out
   of every other file. **A column is read back where it is listed**: a reader names its columns
   (`select c.n, c.ts, …`) and maps each row by hand, so a new column written but not added to the
   select and the mapping reads back as nothing, without an error. A `turn` of `tool_call` left out
   of `calls` kept the Turns page's "rehearsal" badge from ever showing (#357). The test writes
   the column and reads it back through the method a page uses.
7. Write the changelog line: "**Store migration N**: …; applied at the first start", under "Read
   this before you update a running server".
8. Say in the design document where the new state lives and what survives a restart
   ([section 5](../../../docs/design/game-master.md#5-where-state-lives)).

## Testing it

- `packages/core/store.test.ts` runs one set of tests (`behaves`) on a SQLite file, in memory, and
  on PostgreSQL when `TEST_DATABASE_URL` is set. Add your cases there, so that all three run them.
- **The tests of `behaves` share one store for each backend**, and the PostgreSQL database keeps its rows
  from one run to the next. A new case never closes the store it was given (every case after it fails),
  never expects an empty table, and makes its own rows findable by a value only it has: a role or an id
  built from `run`, and the ids the writes returned. A locally aborted run leaves rows behind: a failure in
  a case you did not touch is first answered by emptying your throwaway database.
- **Without `TEST_DATABASE_URL` the PostgreSQL run is skipped** and the summary still looks green.
  CI sets it. Locally, start a throwaway `postgres:17-alpine` and set the variable (skill
  `gm-checks`). A statement that SQLite accepts and PostgreSQL refuses is the usual failure.
- **A test that counts every row of a table** (the clock's limit of arcs at once counts every run)
  cannot share the PostgreSQL database with the other test files, which run at the same time: it
  opens its store in a schema of its own (`search_path` in the URL's `options`), as
  `packages/core/arc-clock.test.ts` does.
- The test "are applied once when several processes start on an empty database together" opens six
  stores at once on a fresh schema and compares `schema_migration` with `MIGRATION_IDS`.
- A test that needs a service started again on the same store opens the store twice (the second
  argument of `behaves`); `drivers/swg-source/story.test.ts` does it for approvals and tickets.
- The Studio's: `apps/studio/tests/test_app.py`, with the same variable.

## Do not

- Do not add a table to the game's database, or write to it
  ([AGENTS.md](../../../AGENTS.md), principle 4).
- Do not keep a token or a prompt: the store holds a token's hash (`packages/core/agents.ts`),
  and a model call is recorded with its tokens counted, never its text. A provider's API key is
  kept by the Studio only, encrypted (`Vault` in `apps/studio/src/studio/models.py`), and no API
  answer returns it.
