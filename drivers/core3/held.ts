/**
 * What waits for a person on this driver, declared (packages/core/held.ts has the rules and what
 * every driver holds): each reason this driver's tools give `needsPerson` or `needsApproval`
 * (gm.ts, staff.ts, tools.ts), as a person reads it in a list. `tests/held.test.ts` fails when a
 * reason in this folder has no entry here.
 *
 * A new reason: add its entry, with a piece of its words in `says`. No I/O.
 */
import { CORE_HELD, PROTECTED_WAITS, waitsView, type Held, type Unasked, type WaitsView } from "../../packages/core/held.js";
import { changesSomething } from "./roles.js";
import type { SwgSettings } from "./server.js";

export const HELD: readonly Held[] = [
  { what: PROTECTED_WAITS, kind: "held", tools: [], says: ["an eval that may change a protected character"] },
  { what: "Code run in the game that can reach its files or delete from its database", kind: "held", tools: ["eval"], says: ["it can use os and io on the game server"] },
  { what: "A write to the game's database", kind: "held", tools: ["sql"], says: ["a write to the game's database"] },
  { what: "Stopping or restarting the game server", kind: "held", tools: ["restart"], says: ["it ends every player's session"] },
  { what: "A lasting change to the server's rules, applied at its next restart", kind: "risky", tools: ["override"], says: ["it changes how the server plays from its next restart"] },
];

/** Examples of what runs with nobody asked. `staff.test.ts` makes each call under "risky actions wait" and sees it run. */
export const UNASKED: readonly Unasked[] = [
  { what: "Reading a character: where they are, their level and credits", tool: "inspect", args: {} },
  { what: "A message to a player", tool: "tell", args: {} },
  { what: "A grant under the cap and inside every budget", tool: "grant", args: { kind: "credits" } },
];

/** The lists for this server: what its tools can raise, with its caps and budgets; without them while the ruleset holds none (`capped` false). */
export const waitsFor = (tools: readonly string[], s: Pick<SwgSettings, "creditsCap" | "bulkCount" | "budgetCharacterDay" | "budgetAgentDay">, capped = true): WaitsView =>
  waitsView([...CORE_HELD, ...HELD], UNASKED, { tools, numbers: { creditsCap: s.creditsCap, bulkCount: s.bulkCount, characterDay: s.budgetCharacterDay, agentDay: s.budgetAgentDay }, capped, changes: changesSomething });
