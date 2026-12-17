// The Rules page's rules, without React: where the ruleset came from, in a sentence, and which
// switches differ from a ruleset. No imports of the application's, so it is tested as it is
// (packages/web/ruleset.test.ts).

/** The ruleset as /api/ruleset answers it. */
export interface RulesView {
  actions: boolean;
  /** The web application has no password: loosening is refused, and set in the configuration. */
  open: boolean;
  /** How the web application is reached (#386): declared private, a looser ruleset is chosen here with nothing asked. */
  access?: "password" | "private" | "open";
  ruleset: "official" | "relaxed" | "custom";
  from: "saved" | "configuration" | "unset";
  by?: string;
  at?: string;
  configured?: "official" | "relaxed" | "custom";
  /** What this server's driver says about the ruleset on it. */
  notes?: string[];
  rulesets: Array<{ id: "official" | "relaxed" | "custom"; label: string; means: string }>;
  switches: Array<{
    id: string;
    title: string;
    what: string;
    refuses: string;
    heldWhere: string;
    held: boolean;
    value: string;
    values: Array<{ value: string; label: string; means: string }>;
    official: string;
    relaxed: string;
  }>;
  /** After a save: what it set, in one line. */
  line?: string;
}

const label = (v: RulesView, id: RulesView["ruleset"]) => v.rulesets.find((r) => r.id === id)?.label ?? id;

/** Where the ruleset as it stands came from, in one sentence. `when` formats a time. */
export function rulesSource(v: RulesView, when: (iso: string) => string): string {
  if (v.from === "unset") return "Nobody has chosen a ruleset for this server yet, so it is held to Official, the strictest. Choose one below.";
  if (v.from === "configuration") return `Set in this application's configuration (SWG_MCP_RULESET, or ruleset in the settings file). A choice saved here takes its place.`;
  const at = v.at ? ` on ${when(v.at)}` : "";
  if (v.by === "upgrade") return `Set by the update that brought rulesets${at}: Custom, with every switch as this server behaved before, so that the update changed nothing. Official and Relaxed are your choice.`;
  return `Saved here by ${v.by ?? "a person"}${at}.${v.configured ? ` The configuration says ${label(v, v.configured)}: "Use the configuration" lets it stand.` : ""}`;
}

/** The switches whose value differs from what a ruleset sets: what choosing it would change. */
export function wouldChange(v: RulesView, to: "official" | "relaxed"): Array<{ title: string; from: string; to: string }> {
  return v.switches
    .filter((s) => s.value !== s[to])
    .map((s) => ({ title: s.title, from: s.values.find((x) => x.value === s.value)?.label ?? s.value, to: s.values.find((x) => x.value === s[to])?.label ?? s[to] }));
}

/**
 * The button of a ruleset's card (#364): "Choose" one this server does not have, and "Keep" the one it is held to while
 * nobody has chosen (a store with no ruleset is held to Official, and keeping it saves the choice; it loosens nothing, so
 * it asks for no password). None while running tools from the pages is off.
 */
export function choiceButton(v: Pick<RulesView, "actions" | "ruleset" | "from">, r: { id: RulesView["ruleset"]; label: string }): string | undefined {
  if (!v.actions) return undefined;
  if (v.ruleset !== r.id) return `Choose ${r.label}`;
  return v.from === "unset" ? `Keep ${r.label}` : undefined;
}

/** Would this value loosen the switch: further toward Relaxed's than the one it has? */
export function loosens(s: RulesView["switches"][number], value: string): boolean {
  const at = (x: string) => s.values.findIndex((v) => v.value === x);
  return at(value) > at(s.value);
}
