// The Human approvals page's rules, without React: how the service's list of what waits is grouped and headed, the
// steps of an approval, and the heading of what runs with nobody asked. The lists themselves are the service's
// (GET /api/approvals: `waits`, `runs`), never written here. No imports, so it is tested as it is
// (packages/web/approvals.test.ts).

/** When an action waits, as the service says it: held (under every policy but "nothing waits"), risky, or under a setting. */
export const WAITS_KINDS = ["held", "risky", "setting"] as const;
export type WaitsKind = (typeof WAITS_KINDS)[number];

export interface Waits {
  what: string;
  kind: WaitsKind;
}

export interface Runs {
  what: string;
  /** The service counts it as a read: it waits under no policy. */
  reads: boolean;
}

/** The heading of each group of the list. */
export const WAITS_WORDS: Record<WaitsKind, string> = {
  held: "From every agent",
  risky: "Unless its agent acts alone inside its list",
  setting: "Only while a setting says so",
};

/** What waits, as groups in the page's order; a group this server has nothing for is left out. A kind the page does not know is shown with what is held. */
export function waitsGroups(waits: readonly Waits[]): Array<{ kind: WaitsKind; title: string; items: string[] }> {
  const kindOf = (w: Waits): WaitsKind => ((WAITS_KINDS as readonly string[]).includes(w.kind) ? w.kind : "held");
  return WAITS_KINDS.map((kind) => ({ kind, title: WAITS_WORDS[kind], items: waits.filter((w) => kindOf(w) === kind).map((w) => w.what) })).filter((g) => g.items.length > 0);
}

/** What runs with nobody asked, as groups: what only reads, then what changes something. */
export function runsGroups(runs: readonly Runs[]): Array<{ title: string; items: string[] }> {
  return [
    { title: "Under every policy", items: runs.filter((r) => r.reads).map((r) => r.what) },
    { title: "Unless its agent is set to \"every change waits\"", items: runs.filter((r) => !r.reads).map((r) => r.what) },
  ].filter((g) => g.items.length > 0);
}

/** An approval, from the call to its end. */
export const HOW_IT_WORKS: readonly string[] = [
  "An agent calls something on the list below. Nothing is sent to the game.",
  "The call shows under Waiting for you, and the agent tells the player a person is being asked.",
  "Approve: it runs once, with exactly the arguments shown. Refuse: it never runs.",
  "Nobody decides: it expires at the time on its card.",
];
