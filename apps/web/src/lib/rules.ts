// The Rules page's rules, without React: where the ruleset came from, in one line, what a profile's card lists, and
// how the switches are grouped. No imports of the application's, so it is tested as it is (packages/web/ruleset.test.ts).

/** A profile's name: the four of packages/core/ruleset.ts. */
export type Profile = "official" | "relaxed" | "developer" | "custom";

/** One line of a list: a tick for what is allowed, a cross for what is refused. */
export interface RuleLine {
  switch: string;
  allowed: boolean;
  text: string;
}

/** The ruleset as /api/ruleset answers it. */
export interface RulesView {
  actions: boolean;
  /** The web application has no password: loosening is refused, and set in the configuration. */
  open: boolean;
  /** How the web application is reached (#386): declared private, a looser ruleset is chosen here with nothing asked. */
  access?: "password" | "private" | "open";
  ruleset: Profile;
  from: "saved" | "configuration" | "unset";
  by?: string;
  at?: string;
  configured?: Profile;
  /** The name the profile was saved under before an update wrote it out as Custom, every switch as it was (#426): `relaxed`. */
  renamedFrom?: string;
  /** While the configuration is the source and names a profile whose meaning changed: what changed. */
  configNote?: string;
  /** What this server's driver says about the ruleset on it. */
  notes?: string[];
  /** `means`: who the profile is for, in one line. `lines`: what it allows and refuses. `holds`: what Developer still holds. */
  rulesets: Array<{ id: Profile; label: string; means: string; lines?: RuleLine[]; holds?: string[] }>;
  /** The headings the switches stand under, in order. */
  groups?: Array<{ id: string; title: string }>;
  switches: Array<{
    id: string;
    title: string;
    group?: string;
    whenRefused?: string;
    held: boolean;
    value: string;
    values: Array<{ value: string; label: string; means: string; allowed?: boolean; line?: string }>;
    sets?: Partial<Record<Profile, string>>;
  }>;
  /** After a save: what it set, in one line. */
  line?: string;
}

const label = (v: Pick<RulesView, "rulesets">, id: Profile) => v.rulesets.find((r) => r.id === id)?.label ?? id;

/** Whether this server holds gifts to the reward caps and the budgets, and the profile that says so. */
export interface Caps {
  held: boolean;
  /** The profile's name as the Rules page shows it ("Developer"); none when the ruleset could not be read. */
  profile?: string;
}

/**
 * What a page that words a cap or a budget asks first (#426): the ruleset's switch `caps`, as the service's own
 * `capsHeld` reads it (packages/core/ruleset.ts). A ruleset that could not be read, or a server with none: held.
 */
export function capsOf(v: Pick<RulesView, "ruleset" | "rulesets" | "switches"> | undefined): Caps {
  if (!v?.switches) return { held: true };
  return { held: v.switches.find((s) => s.id === "caps")?.value !== "off", profile: label(v, v.ruleset) };
}

/** Why nothing is cut, once, for a page whose caps are off: the sentence before its link to the Rules page. */
export const capsOffLine = (caps: Caps): string => `Nothing is cut on this server: ${caps.profile ? `its ${caps.profile} profile turns` : "its rules turn"} the reward caps and budgets off.`;

/** Where the ruleset as it stands came from, in one line. `when` formats a time. */
export function rulesSource(v: RulesView, when: (iso: string) => string): string {
  if (v.from === "unset") return "Nobody has chosen yet: held to Official.";
  if (v.from === "configuration") return "Set in the server's configuration (SWG_MCP_RULESET).";
  const at = v.at ? ` on ${when(v.at)}` : "";
  if (v.by === "upgrade") return `Set by the update that brought rulesets${at}: every switch as this server behaved before.`;
  const by = v.by ?? "a person";
  return `Saved by ${by}${at}.${v.configured ? ` The configuration says ${label(v, v.configured)}.` : ""}`;
}

/**
 * The one line for a server an update wrote out as Custom because the profile it had chosen means something else now
 * (#426, store migration 43); undefined for every other server.
 */
export function upgradeNote(v: Pick<RulesView, "renamedFrom" | "ruleset">): string | undefined {
  if (!v.renamedFrom || v.ruleset !== "custom") return undefined;
  const was = `${v.renamedFrom[0]?.toUpperCase()}${v.renamedFrom.slice(1)}`;
  return `This server had the old ${was}. Its switches are unchanged and shown as Custom. Choose Developer for no caps, or ${was} for the new milder set.`;
}

/** What a looser rule asks for on this web application, in one line. */
export function looserLine(v: Pick<RulesView, "open" | "access">): string {
  if (v.open) return "No password is set: a rule is made stricter here, never looser. A looser one is set with SWG_MCP_RULESET, then “Use the configuration”.";
  if (v.access === "private") return "Declared private: a looser rule asks for nothing more.";
  return "A looser rule asks for the password again.";
}

/**
 * The list on a profile's card: what it allows and refuses, for the switches this server shows. Custom has no list of
 * its own: while it is this server's, its list is each switch's value now.
 */
export function profileLines(v: RulesView, r: RulesView["rulesets"][number]): RuleLine[] {
  const shown = new Set(v.switches.map((s) => s.id));
  if (r.id !== "custom") return (r.lines ?? []).filter((l) => shown.has(l.switch));
  if (v.ruleset !== "custom") return [];
  return grouped(v).flatMap((g) => g.switches.flatMap((s) => valueLine(s, s.value)));
}

function valueLine(s: RulesView["switches"][number], value: string): RuleLine[] {
  const x = s.values.find((y) => y.value === value);
  return x?.line !== undefined && x.allowed !== undefined ? [{ switch: s.id, allowed: x.allowed, text: x.line }] : [];
}

/** The switches under their headings, in the page's order; a heading with no switch on this server is left out. */
export function grouped(v: RulesView): Array<{ id: string; title: string; switches: RulesView["switches"] }> {
  const groups = v.groups?.length ? v.groups : [{ id: "", title: "Switches" }];
  const known = new Set(groups.map((g) => g.id));
  return groups.map((g, i) => ({ ...g, switches: v.switches.filter((s) => s.group === g.id || (i === 0 && !known.has(s.group ?? ""))) })).filter((g) => g.switches.length);
}

/**
 * The button of a profile's card (#364): "Choose" one this server does not have, and "Keep" the one it is held to while
 * nobody has chosen (a store with no ruleset is held to Official, and keeping it saves the choice; it loosens nothing, so
 * it asks for no password). None while running tools from the pages is off.
 */
export function choiceButton(v: Pick<RulesView, "actions" | "ruleset" | "from">, r: { id: RulesView["ruleset"]; label: string }): string | undefined {
  if (!v.actions) return undefined;
  if (v.ruleset !== r.id) return `Choose ${r.label}`;
  return v.from === "unset" ? `Keep ${r.label}` : undefined;
}

/** Would this value loosen the switch: further toward Developer's than the one it has? */
export function loosens(s: Pick<RulesView["switches"][number], "values" | "value">, value: string): boolean {
  const at = (x: string) => s.values.findIndex((v) => v.value === x);
  return at(value) > at(s.value);
}
