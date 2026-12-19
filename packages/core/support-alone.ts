/**
 * A support plan that runs without a person (#144, slice 6): the rules in code that decide it.
 *
 * Under the approval policy `autonomous`, which a person chooses for the support mode on the Modes
 * page, a ticket's plan is approved by the mode's autonomy, with nobody asked, only when all of
 * this holds. Otherwise it waits for a person as a whole, as under every other policy, with the
 * reason it waits.
 *
 * - It was written in a turn of this application's runner, for the player who started that turn
 *   (the sender, said by the service from the turn's token), and the ticket is theirs.
 * - Every call is on the short list the owner approved: a warp to a place the catalog knows (a
 *   place on the planet's own map or a place of the lore, never bare coordinates), heal, revive,
 *   unfreeze, a waypoint, a quest granted again or cleared, a step of a game master's quest
 *   advanced, and one quest item. Completing a quest pays its rewards, which no budget sees: it
 *   waits.
 * - The quest item was not given to that character in the last 30 days, by anyone.
 * - The mode's autonomy is not paused, and the day's counts have room: 3 plans for one player and
 *   30 for one name.
 *
 * What is held (`needsPerson`: a protected character, the economy's caps and budgets) still waits
 * when the call runs: the plan stops at that call, which waits for an approval of its own. Before a
 * quest item is given, the service reads the inventory again (tickets.ts).
 *
 * No I/O here: the facts are handed in.
 */
import type { AutonomyDecision, AutonomyItem, Pause } from "./autonomy.js";

/** The limits the owner approved (#144, decision 3). */
export const SUPPORT_ALONE = {
  /** Plans run without a person for one player in a UTC day. */
  perPlayer: 3,
  /** Plans run without a person under one name in a UTC day. */
  perName: 30,
  /** The same quest item to the same character at most once in this many days. */
  itemDays: 30,
} as const;

/** What the support mode may do alone, for people (the Agents page) and for the check of each call that runs. */
export const SUPPORT_MAY: readonly AutonomyItem[] = [
  { tool: "player", action: "warp", words: "Move the player who asked to a place the catalog knows: a place on the planet's own map or a place of the lore, never bare coordinates." },
  { tool: "player", action: "heal", words: "Heal the player who asked." },
  { tool: "player", action: "revive", words: "Revive the player who asked." },
  { tool: "player", action: "unfreeze", words: "Unfreeze the player who asked." },
  { tool: "player", action: "waypoint", words: "Give the player who asked a waypoint." },
  { tool: "quest", action: "grant", words: "Grant a quest again to the player who asked." },
  { tool: "quest", action: "clear", words: "Clear a quest of the player who asked. Completing one waits for you: it pays the quest's rewards." },
  { tool: "chronicle", action: "advance", words: "Advance a step of a game master's quest of the player who asked." },
  {
    tool: "grant",
    words: `Give back one quest item (one a ground quest's task puts into the inventory or asks the player to hand in, as the game's quest tables say), one of it, when the inventory does not hold it and that character was not given it in the last ${SUPPORT_ALONE.itemDays} days.`,
  },
];

/** The rules that hold every plan, for the Agents page beside the list. */
export const SUPPORT_ALONE_RULES = `Only in a turn of a name answered here, for the player who asked and their own ticket, and the whole plan or nothing: one call off this list, and the plan waits for you. At most ${SUPPORT_ALONE.perPlayer} plans for one player in a day. Anything held (a protected character, the budgets and caps) still waits.`;

export interface PlannedCallLike {
  tool: string;
  args: Record<string, unknown>;
}

/** One plan that ran without a person today: whose, and under which name. */
export interface AloneToday {
  player: string;
  name?: string;
}

export interface PlanFacts {
  mode: string;
  /** The character of the turn the plan is written in (whose ticket it may be); undefined outside a turn. */
  asker?: string;
  /**
   * A player asked for that turn: their tell started it, or an answer or a decision continues one (#510), as the store
   * keeps it on the turn (`turn.asked`). A turn the game started about the character is no one asking.
   */
  asked: boolean;
  /** The name the turn answers as. */
  name?: string;
  /** The ticket's player. */
  player: string;
  calls: readonly PlannedCallLike[];
  pause?: Pause;
  /** The plans of the mode that ran without a person since the UTC day began. */
  today: readonly AloneToday[];
  /** Is the warp of this call to a place the catalog knows? Undefined: it could not be told. */
  placeKnown: (call: PlannedCallLike) => boolean | undefined;
  /** The quest items given to the ticket's player in the last 30 days (static item names). */
  itemsGiven: readonly string[];
}

const ACTIONS: Readonly<Record<string, readonly string[]>> = {
  player: ["warp", "heal", "revive", "unfreeze", "waypoint"],
  quest: ["grant", "clear"],
  chronicle: ["advance"],
};

/** Why this one call keeps the plan from running alone; undefined when it may. */
function callProblem(call: PlannedCallLike, f: PlanFacts): string | undefined {
  const action = typeof call.args.action === "string" ? call.args.action : undefined;
  if (call.tool === "grant") {
    if (call.args.kind !== "static_item") return "a grant other than one quest item by its static item name is not on the list";
    const count = call.args.count === undefined || call.args.count === null ? 1 : Number(call.args.count);
    if (count !== 1) return "a quest item is given back one at a time";
    const item = typeof call.args.name === "string" ? call.args.name.trim() : "";
    if (f.itemsGiven.includes(item)) return `${f.player} was given ${item} in the last ${SUPPORT_ALONE.itemDays} days: a second one waits for a person`;
    return undefined;
  }
  const allowed = ACTIONS[call.tool];
  if (!allowed) return `${call.tool} is not on the list`;
  if (!action || !allowed.includes(action)) return `${call.tool} action=${action ?? "(none)"} is not on the list${call.tool === "quest" && action === "complete" ? " (completing a quest pays its rewards)" : ""}`;
  if (call.tool === "player" && action === "warp") {
    const known = f.placeKnown(call);
    if (known === undefined) return "whether the warp goes to a place the catalog knows could not be read";
    if (!known) return "the warp goes to coordinates that are not a place the catalog knows (a place on the planet's map or of the lore)";
  }
  return undefined;
}

/**
 * May this plan run with nobody asked? `why` says, for the person who will decide it instead, why
 * it waits.
 */
export function planAlone(f: PlanFacts): AutonomyDecision {
  if (f.asker === undefined) return { ok: false, why: `a plan runs without a person only in a turn of a name answered here, for the player who asked` };
  if (!f.asked) return { ok: false, why: `the turn was started by the game about ${f.asker}, not by a tell of theirs: a plan runs without a person only when the player asked` };
  if (f.asker !== f.player) return { ok: false, why: `the ticket is ${f.player}'s, and the turn was started by ${f.asker}` };
  if (f.pause) return { ok: false, why: `the ${f.mode} mode's autonomy is paused (by ${f.pause.by}, ${f.pause.at}${f.pause.why ? `: ${f.pause.why}` : ""}); a person resumes it on the Agents page` };
  const items = f.calls.filter((c) => c.tool === "grant");
  if (items.length > 1) return { ok: false, why: "a plan gives back at most one quest item without a person" };
  for (const [i, call] of f.calls.entries()) {
    const problem = callProblem(call, f);
    if (problem) return { ok: false, why: `call ${i + 1}: ${problem}` };
  }
  const forPlayer = f.today.filter((t) => t.player === f.player).length;
  if (forPlayer >= SUPPORT_ALONE.perPlayer) return { ok: false, why: `${forPlayer} of ${SUPPORT_ALONE.perPlayer} plans for ${f.player} ran without a person today; more wait until the next UTC day` };
  if (f.name !== undefined) {
    const forName = f.today.filter((t) => t.name === f.name).length;
    if (forName >= SUPPORT_ALONE.perName) return { ok: false, why: `${forName} of ${SUPPORT_ALONE.perName} plans under the name ${f.name} ran without a person today; more wait until the next UTC day` };
  }
  return { ok: true };
}

/** Is a warp's point a place the catalog knows: within this many metres of one on the same planet. */
export const PLACE_MATCH_M = 2;

/** Does this warp go to one of these places? */
export function warpTo(call: PlannedCallLike, places: ReadonlyArray<{ planet: string; x: number; z: number }>): boolean {
  const scene = typeof call.args.scene === "string" ? call.args.scene : undefined;
  const x = Number(call.args.x);
  const z = Number(call.args.z);
  if (!scene || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  return places.some((p) => p.planet === scene && Math.hypot(p.x - x, p.z - z) <= PLACE_MATCH_M);
}
