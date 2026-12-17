# Testing with a coding agent

A coding agent (Claude Code, Codex, a test runner of your own) can use the game master in its
automated tests: set a test character up, run the change, and read what happened. It connects to
the service's MCP endpoint (`/mcp`) with a key from the page **Connect a coding agent** of the web
application.

## The two keys

| Key | What it may do | Its id in keys and the log |
|---|---|---|
| **Tester key** | Reads everything, and changes the test characters only | `qa` (`SWG_MCP_TOKEN_QA` in the configuration) |
| **Developer key** | Everything, code in the game, the database and the console included | `developer` (`SWG_MCP_TOKEN`) |

Use a **Tester key** for automated tests. A change that names a character who is not on the test
list is refused by the service, before anything reaches the game, and is not kept for approval
(`refusal` in `packages/core/roles.ts`, the rule `acts: "test"`). A change that names no character
is refused too. The coding agent is never told about a tool its key does not hold.

A **Developer key** opens everything, on every character, and is made only after a warning. Under
the Official ruleset (or Custom with "Code, SQL and the console over MCP" set to test characters
only) it is held like a Tester key for what names a character, and code, a database write or a
console command waits for a person on the Approvals page.

Both keys are made only with the web application's password asked again, and never on a web
application with no password: there the person who runs the service sets `SWG_MCP_TOKEN_QA` or
`SWG_MCP_TOKEN` in its configuration instead.

## The loop of a test

```mermaid
flowchart TD
    list["A person puts a test character on the list<br/>Rules page, the test list"] --> key["A person makes a Tester key<br/>Connect a coding agent"]
    key --> config["The coding agent gets the configuration<br/>the address and the key"]
    config --> setup["Set up: the test character is moved, given, given a quest"]
    setup --> change["Run the change under test"]
    change --> read["Read: inspect, inventory, quest, events, logs"]
    read --> verdict{"Is it what the test expects?"}
    verdict -- yes --> reset["Put the test character back as it was"]
    verdict -- no --> report["Report what was read"]
    reset --> log["Every call is in the activity log<br/>under the name Tester"]
    report --> log
```

1. **A test character.** On the Rules page, the test list: add the character the tests
   use (a character of a test account, never a player's). Under the Official ruleset adding one asks
   for the password again.
2. **A key.** On Connect a coding agent, **Make a Tester key**. The key is shown once, with the
   configuration for a harness. The service keeps only its fingerprint: if it is lost, make a new
   one, and the old one stops working.
3. **The configuration.** For Claude Code, from the project's folder:

   ```sh
   claude mcp add --transport http swg-gamemaster https://gm.example.net/mcp --header "Authorization: Bearer swgm_..."
   ```

   Or a project's `.mcp.json` (keep it out of git: it holds the key):

   ```json
   {
     "mcpServers": {
       "swg-gamemaster": { "type": "http", "url": "https://gm.example.net/mcp", "headers": { "Authorization": "Bearer swgm_..." } }
     }
   }
   ```

   Any other client: streamable HTTP to `/mcp`, with the header `Authorization: Bearer <key>`.
4. **Set up, run, read.** One change at a time, each read back. The tools' descriptions say what
   each takes; the Tools page of the web application and `docs/tools/swg-source.md` list them.
5. **Put it back.** Leave the test character as it was found, or say what was left changed.

## A worked example

The test: Support gives back a lost quest item, and only once (issue #339). The test character is
`testa`, on the test list; the quest is one whose task puts an item into the inventory.

| Step | Call | What comes back |
|---|---|---|
| Which item does the quest give? | `catalog kind=quest_item query=quest/smuggle_generic_1` | Each task's item, marked "a quest item: support may give it back" or not |
| Give the test character the quest | `quest player=testa action=grant name=smuggle_generic_1` | The game's answer: granted |
| Read the inventory | `inventory player=testa` | The crate the first task put there |
| Run the test: a tell from `testa` to Support | (the game, or the test client) | A ticket with a plan that names the crate |
| Read the ticket | `ticket action=read ticket=<n>` | The plan, waiting for a person |
| The same change on another character | `grant player=mira kind=static_item name=item_smuggler_contraband_crate_01_01` | `error: the qa role changes test characters only: mira is not on the test list (testa). It is refused, not kept for approval; a person adds a test character on the Rules page` |

Nothing is sent to the game for the refused call.

## What the activity log shows

The web application's activity log (Records) lists every call the key made, newest first, under the
name **Tester**: the tool, the character it named, its arguments in words, whether it worked, and
the answer. A refused call is there too, with its reason. Filter by the agent to see one test's
calls. The Connect a coding agent page shows when each key was last used, and links to its calls.

## When something is refused

| It says | Why | What to do |
|---|---|---|
| `the qa role changes test characters only: <name> is not on the test list` | The character is not a test character | Use a test character, or have a person add it on the Rules page |
| `the qa role changes test characters only, and this call names no character` | A change with no character (an `eval` in change mode, a spawn with no player) | Name the test character it is for |
| `the agent Tester is switched off …` | A person switched the key off | A person switches it on again on Connect a coding agent |
| An unknown key (HTTP 401) | The key was replaced or taken away | Make a new one |
| `waiting for approval <n>` (Developer key under Official) | Code, a database write or a console command waits for a person | A person decides on the Approvals page |
