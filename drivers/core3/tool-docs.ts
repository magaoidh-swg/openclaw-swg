/**
 * Use case and worked examples for every tool of the Core3 driver. Appended to
 * each tool's description, printed in docs/tools/core3.md, and checked against
 * the tool's own schema by tool-docs.test.ts.
 */
import { docLines as lines, type ToolDocs } from "../../packages/core/tool-docs.js";

export const TOOL_DOCS: ToolDocs = {
  precu_status: {
    when: "First call of a session, before a restart, and whenever something seems wrong with the server. Not for one character (precu_eval mode=read).",
    examples: [{ ask: "Is the server up and has it finished starting?", args: {} }],
  },
  precu_online: {
    when: "To see who is in the world and where, before acting on someone and before a restart (it must be empty).",
    examples: [{ ask: "Who is on right now?", args: {} }],
  },
  precu_logs: {
    when: "To find out why something failed: a Lua error, a crash, a screenplay that did not load. Not for the result of your own eval (that comes back from precu_eval).",
    examples: [
      { ask: "Any Lua errors in the last half hour?", args: { since: "30m", grep: "error|exception|failed" } },
      { ask: "Show the last lines of the server log.", args: { tail: 50 } },
    ],
  },
  precu_console: {
    when: "For a server console command that is not Lua, such as `info`. For Lua use precu_lua or precu_eval; to stop the server use precu_restart.",
    examples: [
      { ask: "What does the server say about itself?", args: { command: "info" } },
      { ask: "Which console commands are there?", args: { command: "help" } },
    ],
  },
  precu_find: {
    when: "To explore the server's scripts: mobile and object templates, screenplays, manager settings, and how existing Lua calls a function. This is how you find a name before you write Lua. The Lua API reference is not under scripts/: read it with precu_read.",
    examples: [
      { ask: "What is the mobile template for a rancor?", args: { pattern: "rancor", path: "mobile", max: 30 } },
      { ask: "How do existing screenplays give credits?", args: { pattern: "add(Cash|Bank)Credits", regex: true, path: "screenplays", max: 10 } },
    ],
  },
  precu_read: {
    when: "To read a file precu_find pointed at: a screenplay, a template, a manager, a page of the Lua API reference.",
    examples: [
      { ask: "Open the Lua API index.", args: { path: "doc/lua-api/index.md" } },
      { ask: "Show the server's rates documentation.", args: { path: "docs/systems/server-rates.md", from_line: 1, max_lines: 120 } },
    ],
  },
  precu_sql: {
    when: "For accounts and characters, which are in MariaDB. Most of the world (inventories, objects, buildings) is not in SQL: read that with precu_eval mode=read. A write needs the owner's yes.",
    examples: [
      { ask: "Which characters exist?", args: { query: "select firstname, surname, account_id from characters order by firstname" } },
      { ask: "Which tables does the database have?", args: { query: "show tables" } },
    ],
  },
  precu_lua: {
    when: "To call one named Lua function that already exists on the server, such as the dungeon-master module's spawn and sweep. For anything that needs your own code use precu_eval.",
    examples: [
      { ask: "Clean up everything spawned for the pit event.", args: { name: "DungeonMaster:sweep", args: ["pit"] } },
      { ask: "What has the dungeon master spawned?", args: { name: "DungeonMaster:list" } },
    ],
  },
  precu_eval: {
    when: "The main game-master tool on Core3: read or change the live game with a short Lua snippet. Read first (mode=read), then change with an undo. Find the API with precu_find and precu_read before writing it.",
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
  precu_undo: {
    when: "When asked to take back what you just did: runs the undo of the newest change, or of the change with that id.",
    examples: [
      { ask: "Undo that.", args: {} },
      { ask: "Undo the credits from earlier.", args: { id: "e42" } },
    ],
  },
  precu_journal: {
    when: "To see what has been changed through this server, with ids, and whether each can be undone. Use it before precu_undo with an id, and when reporting what you did.",
    examples: [{ ask: "What have you changed today?", args: { limit: 30 } }],
  },
  precu_script: {
    when: "To manage the agent's own Lua modules on the server: list them, read one, install or remove one. Not for a one-off change (precu_eval) and not for the game's own scripts (precu_override).",
    examples: [
      { ask: "Which agent scripts are installed?", args: { action: "list" } },
      { ask: "Show the dungeon-master module.", args: { action: "cat", name: "DungeonMaster.lua" } },
    ],
  },
  precu_override: {
    when: "For a lasting rule change (loot, XP, resources, a manager setting): an override file the server loads at start. It needs the owner's yes and a restart to take effect. For a change to the live game now, use precu_eval.",
    examples: [
      { ask: "Which rule overrides are in place?", args: { action: "list" } },
      { ask: "Show the loot override.", args: { action: "cat", path: "managers/loot_manager.lua" } },
    ],
  },
  precu_tell: {
    when: "To say something to a character in game as the game master. In a host that already delivers your replies as tells, use this only to message someone else.",
    examples: [{ ask: "Tell Ann the event starts in five minutes.", args: { name: "Ann", text: "The event starts in five minutes at the Mos Eisley starport." } }],
  },
  precu_save: {
    when: "To write the world to disk now, before something risky or when the owner asks. precu_backup saves by itself.",
    examples: [{ ask: "Save the world now.", args: {} }],
  },
  precu_backup: {
    when: "Before anything risky, before a restart, and when the owner asks for one. It can take several minutes and does not stop the server.",
    examples: [{ ask: "Take a backup before the event.", args: { label: "pre-event" } }],
  },
  precu_restart: {
    when: "Only when the owner asks, with nobody online and a fresh backup. It stops the whole galaxy; it is never the fix for one character.",
    examples: [{ ask: "Restart the server now that everyone has logged off.", args: { action: "restart", confirmed_by_owner: true } }],
  },
  precu_guide: {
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
