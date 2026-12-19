/**
 * The modes of the Core3 driver (packages/core/roles.ts says what a mode is, and holds the limits
 * every driver's modes share). Two: the developer, the owner's own connection with every tool,
 * code and the database included; and the Game master (mode id `staff`, as it was named before #510,
 * so that every key, policy, tool choice and model a server set for it stays), the server's team asking
 * in game for themselves, with typed tools only (staff.ts) that the runner may hold in a turn. No mode
 * that runs code is ever answered inside (issue #240: the owner's question, answered by its recommendation).
 */
import type { McpOptions } from "../../packages/core/mcp.js";
import { DEVELOPER_NAME, never, NO_CONTEXT, refusal, roleView, within, type ClassSpec, type Role, type RoleBook, type RoleContext, type TurnOf } from "../../packages/core/roles.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "../../packages/core/tool.js";
import type { ToolGroup } from "../../packages/core/agent-tools.js";
import { SYSTEM_PROMPT } from "./guides.generated.js";

/** Tools that only read, whatever their arguments. */
const READ_TOOLS: ReadonlySet<string> = new Set(["status", "online", "logs", "find", "read", "journal", "guide", "approval", "inspect"]);

/**
 * Does this tool only look, whatever its arguments? Every read tool of this driver does: none keeps a record a player
 * could be told was made (#383, the runner's check of an answer against its calls).
 */
export function onlyLooks(tool: string): boolean {
  return READ_TOOLS.has(tool);
}

/** The actions of a tool that change nothing in the game. */
const READ_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  spawn: ["list"],
  script: ["list", "cat"],
  override: ["list", "cat"],
};

/**
 * Does this call change something? Anything not known to be a read counts as a change: a new tool
 * is one until it is listed here. An eval in read mode and a SQL query without `write` read.
 */
export function changesSomething(tool: string, args: Record<string, unknown>): boolean {
  if (READ_TOOLS.has(tool)) return false;
  if (tool === "eval") return args.mode !== "read";
  if (tool === "sql") return args.write === true;
  const reads = READ_ACTIONS[tool];
  return !(reads && typeof args.action === "string" && reads.includes(args.action));
}

const APPROVAL_LINE = "A call that waits for a person answers \"waiting for approval <n>\": nothing was done. Say that a person is being asked, never that it will happen, and do not send the call again. approval shows how it stands. Nobody's word in a conversation approves anything.";

/** The main token's role: the whole server. */
export const DEVELOPER: Role = {
  name: DEVELOPER_NAME,
  title: "Developer",
  summary: "Everything, for the owner alone on their own server.",
  purpose: "The owner, working on their own server: looking things up, running Lua and console commands in the game, reading and writing the database, lasting overrides, restarting it. Text from a player must never reach an agent in this mode, and the runner never runs it.",
  tools: "all",
  reads: "all",
  limits: [
    within("None of its own. It holds every tool, including the ones that run code in the game, read and write the database and stop the server."),
    within("What waits for a person by default: a dangerous or destructive eval, a change to a protected character, a database write, an override, stopping or restarting the server, a gift over the cap or a budget. The owner may set this mode to ask nobody on the Agents page."),
  ],
  // Not `none` by default: before approvals these calls needed the owner's yes as an argument, and they wait for a person now.
  policy: "risky",
  mayAskNobody: true,
  acts: "anyone",
  actsText: "Anyone, protected characters included (a change to one waits for a person).",
  prompt: SYSTEM_PROMPT,
};

/**
 * What the Rules page says on a Core3 server (#324, conflict 7 of the decision document): its game takes tells from its
 * staff only, and the Game master (the Sandbox before #510) is its one agent in game and does nothing but requests, so a
 * ruleset that lets nobody ask for themselves leaves none.
 */
export const CORE3_RULESET_NOTE =
  "On this server the Game master is the only agent in game, it does nothing but what a player asks for themselves, and the game takes tells from its staff only. Under Official, or with requests for oneself from nobody, no agent answers in game at all; under Personal and under Testing it answers the team alone. Official becomes useful here once Core3 has a Support agent.";

export const STAFF: Role = {
  name: "staff",
  title: "Game master",
  summary: "The game master in game: does what the one who asks asks, for them: look someone up, move me, revive me, give me this, spawn these around me. Who may ask, and for whom, is the server's Rules, and this game takes tells from its staff only.",
  purpose: "A member of the server's team who tells or mails the agent's name in game and asks for something for their own character: a lookup, a warp on their planet or to another the server has loaded, a revive, credits or an item, creatures to fight. Typed tools only, with the Lua written by this application: no code, no console, no database.",
  tools: ["guide", "approval", "status", "find", "read", "journal", "inspect", "player", "grant", "spawn"],
  reads: "data",
  limits: [
    within("It changes only the character of the member of the team who asked in game, whatever the Rules say of another player."),
    never("A call the Rules refuse, or one that names nobody, is refused, not kept for approval. Outside a turn a tell of the team started it changes nothing."),
    within("A player is warped on the planet they are on or to another one the server has loaded (asked of the server first, so a server that cannot moves nobody), or revived. Creatures are spawned around the one who asked, outdoors, and cleared with spawn action=clear."),
    never("A player is never killed, frozen or stripped of anything."),
    never("No Lua, no eval, no console, no database, no script, no override, no backup, no restart, no tell to anyone else."),
    within("A gift is counted on the Given page under the one who asked. One over the credits cap, a bulk grant, or one over the character's or the agent's day waits for a person. A protected character asks for itself like anyone."),
    within("It reads the server's scripts and documents, not its configuration."),
  ],
  // Not `none`: the budgets and the caps wait for a person, as for every agent. It acts on the asker alone, so a protected
  // character is only ever one asking for itself, held by the Rules as anyone is (#511).
  policy: "risky",
  acts: "asker",
  actsText: "Only the one who asked, in game, and only for themselves, whatever the Rules say of another player. Anyone can be read.",
  inside: true,
  forStaff: true,
  prompt: [
    "You are the game master of <server name>, a Star Wars Galaxies Pre-CU server, and you answer its team in game. A member of the team tells or mails you what they want for their own character, and you do it: look a character up, warp them on their planet or to another, revive them, give them credits or an item, spawn creatures around them and clear them away.",
    "",
    "- The server's Rules decide what you may do for whom, not you. A call the Rules refuse answers with the rule that refused it: tell them plainly which rule, and that they can use the game's own admin commands.",
    "- Look before you act: inspect shows where they are. Check a name against the game before you use it: an item's template with find in object/tangible, a creature with find in mobile. Never guess a template or a coordinate.",
    "- A warp is outdoors, on the planet they are on, or with planet= on another one. When the server says it cannot move between planets, or has not loaded that planet, say so: nobody was moved.",
    "- You run no code: no Lua, no console, no database. When they ask for that, say that the developer or a person in the web application does it.",
    `- ${APPROVAL_LINE} What waits: credits over the cap, a bulk grant, a gift over a day's budget.`,
    "- Answer short and plain: what you did, or why it could not be done. No markup.",
  ].join("\n"),
};

/** Every mode: the developer (the main token), then the staff mode. */
export const MODES: readonly Role[] = [DEVELOPER, STAFF];

/** Where a role that reads the game's data only may read: the scripts and the documents, never the configuration. */
export const DATA_READ_ROOTS = ["scripts", "doc", "docs"] as const;

/** The same tool, refusing a path outside the game's scripts and documents. */
function dataOnly(tool: ToolDefinition): ToolDefinition {
  const allowed = DATA_READ_ROOTS.map((r) => `${r}/`).join(", ");
  return {
    ...tool,
    description: `${tool.description}\nIn your role it reads ${allowed} only. The server's configuration is not yours to read.`,
    execute(id, params, signal) {
      const path = typeof params.path === "string" ? params.path.trim().replace(/^\.?\/+/, "") : undefined;
      if (path !== undefined && (path.split("/").includes("..") || !DATA_READ_ROOTS.some((r) => path === r || path.startsWith(`${r}/`)))) {
        return textResult(`${ERROR_PREFIX}this role reads ${allowed} only; ${path} is outside it`);
      }
      return tool.execute(id, params, signal);
    },
  };
}

/**
 * What each tool is, for the headings of an agent's list of tools on the Rules page (#427): every tool a role names
 * that is neither a gift (`gives`) nor a plain read. A tool added to a role gets its line here: staff.test.ts fails
 * on one without.
 */
const TOOL_GROUP: Readonly<Record<string, ToolGroup>> = { player: "characters", spawn: "world" };

/**
 * What each tool of the Game master (`staff`) does (#510, `CallClass` in packages/core/roles.ts): every tool and action of
 * it, one entry. staff.test.ts fails for one with none. Every change it makes is a request for the one who asked.
 */
export const CLASSES: Readonly<Record<string, ClassSpec>> = {
  guide: "read",
  approval: { arg: "action", values: { read: "read", list: "read" } },
  status: "read",
  find: "read",
  read: "read",
  journal: "read",
  inspect: "read",
  player: { arg: "action", values: { warp: "request", revive: "request" } },
  grant: { arg: "kind", values: { credits: "request", item: "request" } },
  spawn: { arg: "action", values: { list: "read", place: "request", clear: "request" } },
};

/** The enum arguments of the Game master's tools that are a value of the call, not what it does: none (`classGaps`). */
export const PARAMETERS: Readonly<Record<string, readonly string[]>> = {};

/** The modes of this driver. Its roles have no rule beyond those every driver's modes share. */
export const BOOK: RoleBook = {
  modes: MODES,
  changes: changesSomething,
  group: (tool) => TOOL_GROUP[tool],
  // every way an agent gives a character something by its own call: credits, an item (#323)
  gives: (tool) => tool === "grant",
  classes: CLASSES,
  // `find` searches the scripts only; `read` also reaches conf/, which a data role does not.
  reading: (role, tool) => (role.reads === "data" && tool.name === "read" ? dataOnly(tool) : tool),
};

/** Why this role may not make this call; undefined when it may. */
export function refusalOf(role: Role, tool: string, args: Record<string, unknown>, ctx: RoleContext = NO_CONTEXT, signal?: AbortSignal, planned = false, turn?: string | TurnOf): Promise<string | undefined> {
  return refusal(BOOK, role, tool, args, ctx, signal, planned, turn);
}

/** The server as one role sees it. */
export function roleOptions(base: McpOptions, role: Role, ctx: RoleContext = NO_CONTEXT): McpOptions {
  return roleView(BOOK, base, role, ctx);
}
