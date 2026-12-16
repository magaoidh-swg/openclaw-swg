/**
 * Which calls change something, and which characters a call names. Both are read from a call's
 * arguments alone, before anything runs: a role's approval policy (approvals.ts) and a role's
 * limits (roles.ts) are decided with them. No I/O.
 */

/** Tools that only read, whatever their arguments. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  "nge_status", "nge_online", "nge_logs", "nge_console", "nge_sql", "nge_find", "nge_read", "nge_catalog", "nge_inspect", "nge_inventory",
  "nge_journal", "nge_events", "nge_canon", "nge_activity", "nge_history", "nge_situation", "nge_scene_events", "nge_guide", "nge_approval",
  // A draft changes nothing until a person approves it on the Canon page: that is its approval.
  "nge_draft",
  // A ticket is the service's record. Its plan waits for a person as a whole, and `act` makes each
  // planned call through runTool, where the call is guarded and recorded as itself.
  "nge_ticket",
]);

/**
 * The actions of a tool that change nothing in the game and nothing a player sees. A story's
 * memory and an arc's notes are the agent's own notebook, kept by the service.
 */
const READ_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  nge_quest: ["list", "status"],
  nge_faction: ["get"],
  nge_badge: ["has"],
  nge_collection: ["status", "slot"],
  nge_objvar: ["get", "list"],
  nge_chronicle: ["status"],
  nge_story: ["open", "note", "read", "list", "brief", "close", "archive"],
  nge_arc: ["list", "read", "note"],
  nge_world: ["list"],
  nge_news: ["read"],
};

/**
 * Does this call change something? Anything not known to be a read counts as a change: a new tool
 * is treated as one until it is listed here.
 */
export function changesSomething(tool: string, args: Record<string, unknown>): boolean {
  if (READ_TOOLS.has(tool)) return false;
  if (tool === "nge_lots") return args.delta !== undefined && args.delta !== null;
  // with no action these two list, or read
  if ((tool === "nge_world" || tool === "nge_news") && (args.action === undefined || args.action === null)) return false;
  // An eval in read mode is refused by the service when its code calls anything that changes the game.
  if (tool === "nge_eval") return args.mode !== "read";
  const reads = READ_ACTIONS[tool];
  return !(reads && typeof args.action === "string" && reads.includes(args.action));
}

/**
 * The arguments that name a character a tool acts on. Every tool uses one of these; a tool that
 * named a character any other way would slip past a role's target rule, so roles.test.ts fails
 * when a tool grows an argument that looks like one and is not listed here.
 */
export const PLAYER_ARGS = ["player", "to", "target"] as const;

/** The characters a call names, lower case, without repeats. */
export function playersNamed(args: Record<string, unknown>): string[] {
  const out = new Set<string>();
  for (const key of PLAYER_ARGS) {
    const v = args[key];
    if (typeof v === "string" && v.trim()) out.add(v.trim().toLowerCase());
  }
  return [...out];
}
