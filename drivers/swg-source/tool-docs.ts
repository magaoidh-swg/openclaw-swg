/**
 * Use case and worked examples for every tool of this driver. They are
 * appended to each tool's description (so every MCP client's agent reads
 * them), printed in docs/tools/swg-source.md, and checked against the tool's
 * own schema by tool-docs.test.ts: an example that no longer fits fails CI.
 */
export interface ToolExample {
  /** What someone asked for, in their words. */
  ask: string;
  /** The arguments to call the tool with. */
  args: Record<string, unknown>;
}

export interface ToolDoc {
  /** When to reach for this tool, and when not to. */
  when: string;
  examples: readonly ToolExample[];
}

export const TOOL_DOCS: Record<string, ToolDoc> = {
  nge_status: {
    when: "First call of a session, before a restart, and whenever something seems wrong with the server. Not for one character (nge_inspect).",
    examples: [{ ask: "Is the server up? When did it last save?", args: {} }],
  },
  nge_online: {
    when: "To see who is in the world before acting on someone, and before a restart (it must be empty). Not for a character's details (nge_inspect).",
    examples: [{ ask: "Who is on right now?", args: {} }],
  },
  nge_logs: {
    when: "To find out why something failed: a game server that stopped, a login that did not work, what a player said in a tell. Not for results of your own calls (nge_events).",
    examples: [
      { ask: "Did a game server crash in the last hour?", args: { since: "1h", grep: "FATAL|SIGSEGV|not ready" } },
      { ask: "When did kira last log in?", args: { source: "chat", grep: "kira", tail: 20 } },
    ],
  },
  nge_console: {
    when: "To ask CentralServer about the cluster itself: is it running, which scenes have a server. Read-only; it cannot change anything.",
    examples: [
      { ask: "Is Dathomir's server started?", args: { command: "hasPlanetServer dathomir" } },
      { ask: "Which game servers are running?", args: { command: "game enumerate" } },
    ],
  },
  nge_sql: {
    when: "For what is stored in the world database: accounts, characters, object positions, last login. Works for offline characters. Not for live state such as active quests or current buffs (nge_inspect, nge_quest).",
    examples: [
      { ask: "Which characters exist and when did they last play?", args: { query: "select character_full_name, to_char(last_login_time, 'YYYY-MM-DD HH24:MI') from players order by last_login_time desc" } },
      { ask: "What columns does the PLAYERS table have?", args: { query: "select column_name from user_tab_columns where table_name = 'PLAYERS'" } },
    ],
  },
  nge_find: {
    when: "To explore what the game contains: quest tables, item and creature names, script functions, config keys. This is how you look things up; never run code in the game to explore.",
    examples: [
      { ask: "Which quests belong to the Legacy line?", args: { pattern: "legacy", path: "dsrc/sku.0/sys.shared/compiled/game/datatables/questlist/quest", max: 80 } },
      { ask: "Which script function gives a player credits?", args: { pattern: "public static .* (deposit|transferBankCredits)", regex: true, path: "dsrc/sku.0/sys.server/compiled/game/script/base_class.java" } },
    ],
  },
  nge_read: {
    when: "To read a file nge_find pointed at: a quest table, a script, a config file.",
    examples: [
      { ask: "What does the quest legacy_head_start reward and require?", args: { path: "dsrc/sku.0/sys.shared/compiled/game/datatables/questlist/quest/legacy_head_start.tab" } },
      { ask: "Show the server's custom rules.", args: { path: "exe/linux/localOptions.cfg", from_line: 1, max_lines: 120 } },
    ],
  },
  nge_catalog: {
    when: "To turn what a player asked for (\"a good rifle\", \"a krayt\") into the exact name nge_grant or nge_spawn needs. Always look the name up; do not guess it.",
    examples: [
      { ask: "What rifles can I hand out?", args: { query: "rifle", kind: "item" } },
      { ask: "What is the creature name for a krayt dragon?", args: { query: "krayt", kind: "creature", max: 20 } },
    ],
  },
  nge_grant: {
    when: "To give an online character an item, credits, a skill, experience, a buff, or the character-builder terminal. Look the name up with nge_catalog first.",
    examples: [
      { ask: "Give kira a DLT-20 rifle.", args: { player: "kira", kind: "static_item", name: "weapon_rifle_02_01" } },
      { ask: "Give kira 50,000 credits.", args: { player: "kira", kind: "credits", count: 50000 } },
      { ask: "Give kira the blue frog.", args: { player: "kira", kind: "frog" } },
    ],
  },
  nge_inspect: {
    when: "First, whenever asked to help a character: it tells you they are online, where they are, their level, profession, faction and credits. Read-only.",
    examples: [{ ask: "What level is kira and where is she?", args: { player: "kira" } }],
  },
  nge_quest: {
    when: "For anything about a character's ground quests: what they have, whether one is done, starting, finishing or resetting one. Do not use nge_eval for quests.",
    examples: [
      { ask: "Which Legacy quests does kira have open?", args: { player: "kira", action: "list", match: "legacy" } },
      { ask: "Has kira finished legacy_head_start?", args: { player: "kira", action: "status", name: "legacy_head_start" } },
      { ask: "Finish kira's current Legacy quest; it is bugged.", args: { player: "kira", action: "complete", name: "legacy_head_start" } },
      { ask: "Let kira take that quest again.", args: { player: "kira", action: "clear", name: "legacy_head_start" } },
    ],
  },
  nge_player: {
    when: "To fix a character's body or place: heal, revive after death, move them, remove buffs, or strip skill trees that do not belong on this server.",
    examples: [
      { ask: "kira is dead and stuck, bring her back.", args: { player: "kira", action: "revive" } },
      { ask: "Move kira to Mos Eisley.", args: { player: "kira", action: "warp", scene: "tatooine", x: 3528, z: -4804 } },
      { ask: "Remove the old brawler skills from kira.", args: { player: "kira", action: "revoke_skills", prefixes: "combat_brawler" } },
    ],
  },
  nge_spawn: {
    when: "To put creatures or NPCs next to an online character, for an event or a test. They are journalled, so nge_undo removes them.",
    examples: [{ ask: "Spawn three womp rats near kira, level 5.", args: { player: "kira", mobile: "lesser_desert_womprat", count: 3, radius: 10, level: 5 } }],
  },
  nge_undo: {
    when: "When asked to take back what you just did, or to clean up after an event: removes granted items and spawned creatures, or runs an eval's undo.",
    examples: [
      { ask: "Undo that.", args: {} },
      { ask: "Remove the rats from earlier.", args: { id: "amxooz8diy28rum" } },
    ],
  },
  nge_journal: {
    when: "To see what has been changed through this server, by whom it was asked and whether it can be undone. Use it before nge_undo with an id, and when reporting what you did.",
    examples: [{ ask: "What have you changed today?", args: { limit: 30 } }],
  },
  nge_tell: {
    when: "To say something to a character in game as the game master. In a host that already delivers your replies as tells, use this only to message someone else.",
    examples: [{ ask: "Tell kira the event starts in five minutes.", args: { to: "kira", text: "The event starts in five minutes at the Mos Eisley starport." } }],
  },
  nge_events: {
    when: "To see logins and logouts, or to find the result of a call that answered \"no result within N s\".",
    examples: [
      { ask: "Who logged in during the last hour?", args: { since: "1h", types: ["login", "logout"] } },
      { ask: "Did my last grant arrive?", args: { types: ["result"], tail: 5 } },
    ],
  },
  nge_qatool: {
    when: "Only when a staff character with god mode on asks for a QA tool function on their look-at target that no typed tool covers.",
    examples: [{ ask: "Run the QA tool's help for me.", args: { player: "dele", command: "help" } }],
  },
  nge_eval: {
    when: "Last resort, when no typed tool can do the job. Never to look things up, never in a loop. Say what you are about to run first. The server must have eval switched on.",
    examples: [
      {
        ask: "Which skills does kira hold? (no typed tool lists them)",
        args: { player: "kira", mode: "read", code: 'String[] skills = getSkillListingForPlayer(self);\nreturn skills == null ? "none" : String.join(", ", skills);', summary: "list kira's skills" },
      },
      {
        ask: "Mark kira as having seen the event intro.",
        args: {
          player: "kira",
          mode: "change",
          code: 'setObjVar(self, "event.intro_seen", 1);\nreturn "set";',
          undo: 'removeObjVar(self, "event.intro_seen");\nreturn "removed";',
          summary: "set event.intro_seen on kira",
        },
      },
    ],
  },
  nge_guide: {
    when: "Before multi-step work you have not done in this conversation: a quest chain, looking something up, a server that misbehaves, a restart. Call it with no topic to see what guides exist.",
    examples: [
      { ask: "What guides are there?", args: {} },
      { ask: "How do I move a character along a quest line?", args: { topic: "swg-source-quests" } },
    ],
  },
  nge_backup: {
    when: "Before anything risky (the tools that require one take it themselves), before a restart, and when the owner asks for one.",
    examples: [{ ask: "Take a backup before the event.", args: { label: "pre-event" } }],
  },
  nge_restart: {
    when: "Only when the owner asks, with nobody online and a fresh backup. It stops the whole galaxy; it is never the fix for one character.",
    examples: [{ ask: "Restart the server now that everyone has logged off.", args: { action: "restart", confirmed_by_owner: true } }],
  },
};

/** The lines appended to a tool's description. */
export function docLines(name: string): string[] {
  const doc = TOOL_DOCS[name];
  if (!doc) return [];
  return [`Use when: ${doc.when}`, "Examples:", ...doc.examples.map((e) => `- "${e.ask}" → ${JSON.stringify(e.args)}`)];
}

interface Described {
  name: string;
  label?: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** The reference page (docs/tools/swg-source.md), from the tools as the server serves them. */
export function renderToolDocs(tools: readonly Described[]): string {
  const out: string[] = [
    "# Tools: SWG Source driver",
    "",
    "Generated from the tool definitions (`UPDATE_DOCS=1 npx vitest run drivers/swg-source/tool-docs.test.ts`). This is",
    "exactly what an agent reads: each tool's description, with its use case and examples, and its parameters.",
    "",
    "| Tool | Use when |",
    "|---|---|",
    ...tools.map((t) => `| [\`${t.name}\`](#${t.name}) | ${TOOL_DOCS[t.name]?.when ?? ""} |`),
    "",
  ];
  for (const t of tools) {
    const schema = t.parameters as { required?: string[]; properties?: Record<string, { type?: string; enum?: unknown[]; description?: string }> };
    out.push(`## ${t.name}`, "", `**${t.label ?? t.name}**`, "", "```text", t.description, "```", "");
    const props = Object.entries(schema.properties ?? {});
    if (!props.length) out.push("No parameters.", "");
    else {
      out.push("| Parameter | Type | Required | |", "|---|---|---|---|");
      for (const [key, p] of props) {
        const type = p.enum ? p.enum.map((v) => `\`${String(v)}\``).join(" / ") : (p.type ?? "");
        out.push(`| \`${key}\` | ${type} | ${schema.required?.includes(key) ? "yes" : ""} | ${(p.description ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")} |`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}
