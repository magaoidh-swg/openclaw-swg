/**
 * Use case and worked examples for every tool of the Core3 driver. Appended to
 * each tool's description, printed in docs/tools/core3.md, and checked against
 * the tool's own schema by tool-docs.test.ts.
 */
import { docLines as lines, type ToolDocs } from "../../packages/core/tool-docs.js";

export const TOOL_DOCS: ToolDocs = {
  status: {
    when: "First call of a session, before a restart, and whenever something seems wrong with the server. Not for one character (eval mode=read).",
    examples: [{ ask: "Is the server up and has it finished starting?", args: {} }],
  },
  online: {
    when: "To see who is in the world and where, before acting on someone and before a restart (it must be empty).",
    examples: [{ ask: "Who is on right now?", args: {} }],
  },
  logs: {
    when: "To find out why something failed: a Lua error, a crash, a screenplay that did not load. Not for the result of your own eval (that comes back from eval).",
    examples: [
      { ask: "Any Lua errors in the last half hour?", args: { since: "30m", grep: "error|exception|failed" } },
      { ask: "Show the last lines of the server log.", args: { tail: 50 } },
    ],
  },
  console: {
    when: "For a server console command that is not Lua, such as `info`. For Lua use lua or eval; to stop the server use restart.",
    examples: [
      { ask: "What does the server say about itself?", args: { command: "info" } },
      { ask: "Which console commands are there?", args: { command: "help" } },
    ],
  },
  find: {
    when: "To explore the server's scripts: mobile and object templates, screenplays, manager settings, and how existing Lua calls a function. This is how you find a name before you write Lua. The Lua API reference is not under scripts/: read it with read.",
    examples: [
      { ask: "What is the mobile template for a rancor?", args: { pattern: "rancor", path: "mobile", max: 30 } },
      { ask: "How do existing screenplays give credits?", args: { pattern: "add(Cash|Bank)Credits", regex: true, path: "screenplays", max: 10 } },
    ],
  },
  read: {
    when: "To read a file find pointed at: a screenplay, a template, a manager, a page of the Lua API reference.",
    examples: [
      { ask: "Open the Lua API index.", args: { path: "doc/lua-api/index.md" } },
      { ask: "Show the server's rates documentation.", args: { path: "docs/systems/server-rates.md", from_line: 1, max_lines: 120 } },
    ],
  },
  sql: {
    when: "For accounts and characters, which are in MariaDB. Most of the world (inventories, objects, buildings) is not in SQL: read that with eval mode=read. A write waits for a person on the Approvals page.",
    examples: [
      { ask: "Which characters exist?", args: { query: "select firstname, surname, account_id from characters order by firstname" } },
      { ask: "Which tables does the database have?", args: { query: "show tables" } },
    ],
  },
  lua: {
    when: "To call one named Lua function that already exists on the server, such as the game-master module's spawn and sweep. For anything that needs your own code use eval.",
    examples: [
      { ask: "Clean up everything spawned for the pit event.", args: { name: "GameMaster:sweep", args: ["pit"] } },
      { ask: "What has the game master spawned?", args: { name: "GameMaster:list" } },
    ],
  },
  eval: {
    when: "The main game-master tool on Core3: read or change the live game with a short Lua snippet. Read first (mode=read), then change with an undo. Find the API with find and read before writing it.",
    examples: [
      { ask: "What does Ann carry, and how much money?", args: { mode: "read", code: 'return inspect("Ann", 2)' } },
      {
        ask: "Give Ann 5,000 credits.",
        args: {
          mode: "change",
          code: 'local c = CreatureObject(find("Ann"))\nc:addCashCredits(5000, true)\nreturn c:getCashCredits()',
          undo: 'CreatureObject(find("Ann")):subtractCashCredits(5000)\nreturn "taken back"',
        },
      },
    ],
  },
  undo: {
    when: "When asked to take back what you just did: runs the undo of the newest change, or of the change with that id.",
    examples: [
      { ask: "Undo that.", args: {} },
      { ask: "Undo the credits from earlier.", args: { id: "e42" } },
    ],
  },
  journal: {
    when: "To see what has been changed through this server, with ids, and whether each can be undone. Use it before undo with an id, and when reporting what you did.",
    examples: [{ ask: "What have you changed today?", args: { limit: 30 } }],
  },
  script: {
    when: "To manage the agent's own Lua modules on the server: list them, read one, install or remove one. Not for a one-off change (eval) and not for the game's own scripts (override).",
    examples: [
      { ask: "Which agent scripts are installed?", args: { action: "list" } },
      { ask: "Show the game-master module.", args: { action: "cat", name: "GameMaster.lua" } },
    ],
  },
  override: {
    when: "For a lasting rule change (loot, XP, resources, a manager setting): an override file the server loads at start. It waits for a person on the Approvals page and takes effect at the next restart. For a change to the live game now, use eval.",
    examples: [
      { ask: "Which rule overrides are in place?", args: { action: "list" } },
      { ask: "Show the loot override.", args: { action: "cat", path: "managers/loot_manager.lua" } },
    ],
  },
  tell: {
    when: "To say something to a character in game as the game master. In a turn that answers a player, your answer is sent to them as the reply: use this only to message someone else.",
    examples: [{ ask: "Tell Ann the event starts in five minutes.", args: { name: "Ann", text: "The event starts in five minutes at the Mos Eisley starport." } }],
  },
  save: {
    when: "To write the world to disk now, before something risky or when the owner asks. backup saves by itself.",
    examples: [{ ask: "Save the world now.", args: {} }],
  },
  backup: {
    when: "Before anything risky, before a restart, and when the owner asks for one. It can take several minutes and does not stop the server.",
    examples: [{ ask: "Take a backup before the event.", args: { label: "pre-event" } }],
  },
  restart: {
    when: "Only when the owner asks, with nobody online and a fresh backup. It stops the whole galaxy; it is never the fix for one character.",
    examples: [{ ask: "Restart the server now that everyone has logged off.", args: { action: "restart" } }],
  },
  approval: {
    when: "After a call of yours answered `waiting for approval <n>`: to see whether a person has approved or refused it, and what the call answered when it ran. At the start of a session, to see what is still waiting. It only reads: nobody approves through a tool.",
    examples: [
      { ask: "Has anyone decided on the backup write I asked for?", args: { action: "read", id: 17 } },
      { ask: "What of mine is waiting for a person?", args: { action: "list" } },
    ],
  },
  inspect: {
    when: "To see where a character is and how they stand before you act on them: planet, position, outdoors or inside, level, credits, HAM. They must be online.",
    examples: [{ ask: "Where am I right now?", args: { player: "Ann" } }],
  },
  player: {
    when: "When a member of the team asks to be moved on their planet or to another one, or revived.",
    examples: [
      { ask: "Put me at x 3500, y -4800.", args: { action: "warp", player: "Ann", x: 3500, y: -4800 } },
      { ask: "Take me to Theed on Naboo.", args: { action: "warp", player: "Ann", planet: "naboo", x: -4858, y: 4164 } },
      { ask: "Revive me.", args: { action: "revive", player: "Ann" } },
    ],
  },
  grant: {
    when: "When a member of the team asks for credits or an item for their own character. Find an item's template first (find path=object). Over the cap, a bulk grant or over a day's budget waits for a person.",
    examples: [
      { ask: "Give me 5,000 credits.", args: { kind: "credits", player: "Ann", amount: 5000 } },
      { ask: "Give me two bofa treats.", args: { kind: "item", player: "Ann", template: "object/tangible/food/crafted/dessert_bofa_treat.iff", count: 2 } },
    ],
  },
  spawn: {
    when: "When a member of the team asks for creatures to fight around them, and to clear them away after. Find the creature's name first (find path=mobile).",
    examples: [
      { ask: "Spawn three rancors around me.", args: { action: "place", player: "Ann", template: "rancor", count: 3 } },
      { ask: "Clear the creatures you spawned for me.", args: { action: "clear", player: "Ann" } },
    ],
  },
  guide: {
    when: "Before multi-step work you have not done in this conversation: gearing a character, granting skills, spawning an encounter, a server event. Call it with no topic to see what guides exist.",
    examples: [
      { ask: "What guides are there?", args: {} },
      { ask: "How do I act as game master here?", args: { topic: "game-master" } },
    ],
  },
};

/** The lines appended to a tool's description. */
export function docLines(name: string): string[] {
  return lines(TOOL_DOCS, name);
}
