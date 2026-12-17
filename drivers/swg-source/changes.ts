/**
 * Which calls change something, and which characters a call names. Both are read from a call's
 * arguments alone, before anything runs: a role's approval policy (approvals.ts) and a role's
 * limits (roles.ts) are decided with them. No I/O.
 */

/** Tools that only read, whatever their arguments. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  "status", "online", "logs", "console", "sql", "find", "read", "catalog", "inspect", "inventory",
  "journal", "events", "canon", "activity", "history", "situation", "scene_events", "guide", "approval",
  // The resource report reads the game's database and writes the service's own readings: nothing in the game changes.
  "resources",
  // A draft changes nothing until a person approves it on the Canon page: that is its approval.
  "draft",
  // A ticket is the service's record. Its plan waits for a person as a whole, and `act` makes each
  // planned call through runTool, where the call is guarded and recorded as itself.
  "ticket",
  // Notes about a player are the service's own record, a person reads and deletes every one, and nothing in the game changes.
  "notes",
]);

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
  story: ["open", "note", "read", "list", "brief", "close", "archive"],
  arc: ["list", "read", "note"],
  world: ["list"],
  news: ["read", "login_read"],
  // A question's answer, and the list of a datapad's waypoints, are read.
  ask: ["answer", "list"],
  player: ["waypoints"],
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
