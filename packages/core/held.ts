/**
 * What waits for a person, declared: the list the Approvals page shows before any call was made.
 *
 * A reason is written where a call is checked (`needsPerson`, `needsApproval`, `new NeedsApproval`
 * in approvals.ts), as a sentence with that call's names and numbers. This file, and the table of
 * each driver beside its reasons (`drivers/<driver>/held.ts`), say the same things as a person
 * reads them in a list. `tests/held.test.ts` reads the sources: a reason in code that no entry
 * stands for fails it, and so does an entry with no reason behind it, so the page cannot drift
 * from what the service holds.
 *
 * No I/O.
 */

/**
 * held: it waits under every policy but "nothing waits" (`needsPerson`; `needsAPerson` waits under that one too,
 * and its entry says so). risky: it waits unless its
 * agent acts alone and this is on its list (`needsApproval`, a ticket's plan). setting: it waits only
 * while a setting a person chose is in force (an approval policy, a switch of the ruleset).
 */
export const HELD_KINDS = ["held", "risky", "setting"] as const;
export type HeldKind = (typeof HELD_KINDS)[number];

export interface Held {
  /** The action, as a person reads it in a list. `{name}` is a number of this server (`HeldNumbers`). */
  what: string;
  kind: HeldKind;
  /** The tools whose call raises it: it is listed only on a server that has one of them. Empty: on every server. */
  tools: readonly string[];
  /** A piece of each reason in code this entry stands for, as it is written there. */
  says: readonly string[];
  /** A reward cap or a budget: not held, and so not listed, while the ruleset's switch `caps` is off. */
  caps?: true;
}

/** Something that runs with nobody asked, as an example: the tool, and what of its arguments decides whether it is a change. */
export interface Unasked {
  what: string;
  tool: string;
  args: Record<string, unknown>;
}

/** The numbers of this server an entry names: its caps and its budgets, from its settings. */
export type HeldNumbers = Readonly<Record<string, number>>;

/** A change to a protected character: both drivers hold more than one reason for it. */
export const PROTECTED_WAITS = "Any change to a protected character";

/** What both drivers hold, and what the service holds for every driver. */
export const CORE_HELD: readonly Held[] = [
  { what: "A grant of more than {creditsCap} credits at once", kind: "held", tools: ["grant"], says: ["above the cap of"], caps: true },
  { what: "A grant of more than {bulkCount} objects at once", kind: "held", tools: ["grant"], says: ["is a bulk grant"], caps: true },
  { what: PROTECTED_WAITS, kind: "held", tools: [], says: ["is a protected character"] },
  { what: "A reward above the reward table for the character's level", kind: "held", tools: ["grant"], says: ["the game's own quests pay at most"], caps: true },
  { what: "A gift that takes one character past {characterDay} credits' worth in a day", kind: "held", tools: ["grant"], says: ["the budget for one character in a day"], caps: true },
  { what: "A gift that takes what one agent gave past {agentDay} credits' worth in a day", kind: "held", tools: ["grant"], says: ["the budget for one agent in a day"], caps: true },
  { what: "A gift that takes one arc past {arc} credits' worth in all", kind: "held", tools: ["arc"], says: ["the budget for one arc in all"], caps: true },
  { what: "Every change, for an agent set to \"every change waits\"", kind: "setting", tools: [], says: ["a person approves every change this role makes"] },
  { what: "A Developer key's change that names no character, while the ruleset lets it change test characters only", kind: "setting", tools: [], says: ["lets a Developer key change test characters only, and"] },
  { what: "Your story or quest above its payout budget", kind: "setting", tools: ["story", "chronicle"], says: ["the story or quest payout bound is over budget"], caps: true },
  { what: "Your own grant to a character who is not on the test list, while the ruleset holds a grant by hand", kind: "setting", tools: ["grant"], says: ["a grant by hand to"] },
  { what: "A running story closed or restaged, or an actor directed, by a key that no turn binds: whom it acts on is the service's to read, and a person decides", kind: "setting", tools: ["story", "actor"], says: ["and it came from outside a turn of the game or of a player's tell"] },
];

/** What the Approvals page is given: what waits, by kind, and examples of what does not. */
export interface WaitsView {
  waits: Array<{ what: string; kind: HeldKind }>;
  /** `reads`: the service counts it as a read, so it waits under no policy. */
  runs: Array<{ what: string; reads: boolean }>;
}

const filled = (what: string, numbers: HeldNumbers): string =>
  what.replace(/\{([A-Za-z]+)\}/g, (all, name: string) => {
    const n = numbers[name];
    return n === undefined ? all : n.toLocaleString("en-US");
  });

/**
 * The lists for this server: only what one of its tools can raise, with its own numbers, each
 * action once (the first entry's kind), held first. Whether an example is a read is asked of the
 * same function the approval policy asks (`changes`).
 */
export function waitsView(held: readonly Held[], unasked: readonly Unasked[], server: { tools: readonly string[]; numbers: HeldNumbers; changes: (tool: string, args: Record<string, unknown>) => boolean; capped?: boolean }): WaitsView {
  const has = (tool: string) => server.tools.includes(tool);
  const seen = new Set<string>();
  const waits: WaitsView["waits"] = [];
  for (const kind of HELD_KINDS) {
    for (const h of held) {
      if (h.kind !== kind || (h.tools.length > 0 && !h.tools.some(has)) || (h.caps && server.capped === false)) continue;
      const what = filled(h.what, server.numbers);
      if (seen.has(what)) continue;
      seen.add(what);
      waits.push({ what, kind });
    }
  }
  const runs = unasked.filter((u) => has(u.tool)).map((u) => ({ what: u.what, reads: !server.changes(u.tool, u.args) }));
  return { waits, runs: [...runs.filter((r) => r.reads), ...runs.filter((r) => !r.reads)] };
}
