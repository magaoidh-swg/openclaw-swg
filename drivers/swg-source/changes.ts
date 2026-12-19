/**
 * Which calls change something, and which characters a call names. Both are read from a call's
 * arguments alone, before anything runs: a role's approval policy (approvals.ts) and a role's
 * limits (roles.ts) are decided with them. No I/O.
 */

/** Tools that only read, whatever their arguments. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  "status", "online", "logs", "console", "sql", "find", "read", "catalog", "inspect", "inventory",
  "journal", "events", "lore", "activity", "history", "situation", "scene_events", "guide", "approval",
  // The audit report reads the store, the game's database and its configuration (#333): nothing changes.
  "audit",
  // What the bridge left in the game (#540): read only.
  "handback",
  // The resource report reads the game's database and writes the service's own readings: nothing in the game changes.
  "resources",
  // A draft changes nothing until a person approves it on the Server lore page: that is its approval.
  "draft",
  // A ticket is the service's record. Its plan waits for a person as a whole, and `act` makes each
  // planned call through runTool, where the call is guarded and recorded as itself.
  "ticket",
  // Notes about a player are the service's own record, a person reads and deletes every one, and nothing in the game changes.
  "notes",
  // The review job's: what people said, and drafts a person approves or dismisses (#144, slice 7). Nothing in the game changes.
  "feedback",
  "proposal",
]);

/**
 * Tools of READ_TOOLS that write the service's own records (a ticket, a note, a draft, a reading): a call of one is
 * something a player can be told was done. The others only look (#383).
 */
const RECORD_TOOLS: ReadonlySet<string> = new Set(["ticket", "notes", "draft", "feedback", "proposal", "resources"]);

/**
 * Does this tool only look, whatever its arguments? A turn whose answer says something was done, with calls of such
 * tools alone, made no call that does it (#383, the runner's check of an answer against its calls).
 */
export function onlyLooks(tool: string): boolean {
  return READ_TOOLS.has(tool) && !RECORD_TOOLS.has(tool);
}

/**
 * The actions of a tool that change nothing in the game and nothing a player sees. A story's
 * memory and an arc's notes are the agent's own notebook, kept by the service.
 */
const READ_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  quest: ["list", "status"],
  faction: ["get"],
  badge: ["has"],
  collection: ["status", "slot"],
  objvar: ["get", "list"],
  chronicle: ["status"],
  // closing a story the server runs ends its run (its quest abandoned, what it placed taken out): not a read (#543)
  story: ["open", "note", "read", "list", "brief", "archive"],
  arc: ["list", "read", "note", "roadmap"],
  world: ["list", "gcw_status"],
  news: ["read", "login_read"],
  // A question's answer, and the list of a datapad's waypoints, are read.
  ask: ["answer", "list"],
  player: ["waypoints"],
  effect: ["list"],
};

/**
 * Does this call change something? Anything not known to be a read counts as a change: a new tool
 * is treated as one until it is listed here.
 */
export function changesSomething(tool: string, args: Record<string, unknown>): boolean {
  if (READ_TOOLS.has(tool)) return false;
  if (tool === "lots") return args.delta !== undefined && args.delta !== null;
  // with no action these two list, or read
  if ((tool === "world" || tool === "news") && (args.action === undefined || args.action === null)) return false;
  // An eval in read mode is refused by the service when its code calls anything that changes the game.
  if (tool === "eval") return args.mode !== "read";
  // effect lists the game's effects with no name (#542)
  if (tool === "effect" && (args.action === undefined || args.action === null || args.action === "") && (args.name === undefined || args.name === null || args.name === "")) return false;
  const reads = READ_ACTIONS[tool];
  return !(reads && typeof args.action === "string" && reads.includes(args.action));
}

// Which characters a call names is the same in every driver (packages/core/roles.ts): roles.test.ts
// fails when a tool grows an argument that looks like one and is not listed there.
export { PLAYER_ARGS, playersNamed } from "../../packages/core/roles.js";
