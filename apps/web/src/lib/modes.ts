// The Agents page's rules, without React: what each approval policy means in plain words, where a
// policy comes from, and how a typed list of names is read. No imports, so it is tested as it is
// (packages/web/modes.test.ts).

export const POLICIES = ["none", "autonomous", "risky", "all"] as const;
export type Policy = (typeof POLICIES)[number];

/** Each policy as a person chooses it. */
export const POLICY_WORDS: Record<Policy, { label: string; means: string }> = {
  none: { label: "Nothing waits", means: "Every call runs at once. Nobody is asked. Only the Tester key and the Developer key are offered this." },
  autonomous: {
    label: "Acts alone inside its list",
    means: "What is on its list below runs with nobody asked, up to its counts for the day, and is listed on the Approvals page under Ran without asking. Everything else that is risky waits for you, and so does everything held: large rewards, protected characters, arcs, broadcasts, headlines.",
  },
  risky: { label: "Risky actions wait", means: "What is large or reaches past one player waits for you: a large grant, a change to a protected character, anything that reaches everyone. The rest runs at once." },
  all: { label: "Every change waits", means: "Reading runs at once. Anything that changes the game waits for you on the Approvals page." },
};

/** The sentence a person confirms before an agent acts alone: its list, in words. */
export function autonomyConfirm(title: string, may: readonly string[], counts: ReadonlyArray<{ words: string; perDay: number }>): string {
  return [`${title} will do this with nobody asked:`, ...may.map((m) => `- ${m}`), ...counts.map((c) => `At most ${c.perDay} ${c.words} in a day; more wait for you.`), "Everything held still waits for you. Go on?"].join("\n");
}

/** A count of a mode's autonomy and today's use, as a line: "1 of 3 world changes placed by hand today". */
export const countLine = (c: { words: string; perDay: number; used: number }) => `${c.used} of ${c.perDay} ${c.words} today`;

export const policyWords = (policy: string) => POLICY_WORDS[(POLICIES as readonly string[]).includes(policy) ? (policy as Policy) : "risky"];

/** Where the policy in force comes from, as a sentence. */
export function policySource(mode: { policyFrom: string; policySavedBy?: string; policySavedAt?: string }, when: (iso: string) => string): string {
  if (mode.policyFrom === "saved") return `Chosen here${mode.policySavedBy ? ` by ${mode.policySavedBy}` : ""}${mode.policySavedAt ? `, ${when(mode.policySavedAt)}` : ""}.`;
  if (mode.policyFrom === "file") return "Set in this server's settings file. Choosing another here replaces it.";
  return "Its default. Choosing another here replaces it.";
}

/** Who a mode may act on, in one word for a badge. */
export const ACTS_WORDS: Record<string, string> = { anyone: "anyone", test: "test characters only", nobody: "nobody", asker: "the one who asked, only" };

/**
 * A typed list of first names (commas, spaces or new lines between them) as names, with the ones
 * that cannot be a character's first name set apart. Repeats are dropped, whatever their case.
 */
export function parseNames(text: string): { names: string[]; bad: string[] } {
  const names = new Map<string, string>();
  const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const name = raw.trim();
    if (!name) continue;
    if (/^[A-Za-z][A-Za-z'-]{0,39}$/.test(name)) names.set(name.toLowerCase(), names.get(name.toLowerCase()) ?? name);
    else bad.push(name);
  }
  return { names: [...names.values()], bad };
}

/** A tool's plain label for an agent's list of tools: the label the Tools page uses, or the name in words. */
export function toolLabel(name: string, labels: ReadonlyMap<string, string | undefined>): string {
  return labels.get(name) ?? name.replace(/_/g, " ");
}

/** A mode's title (Game master) from its id (gamemaster), as the Agents page names it; the id when the server did not say. */
export function modeTitle(name: string, modes: ReadonlyArray<{ name: string; title: string }> | undefined): string {
  return modes?.find((m) => m.name === name)?.title ?? name;
}

/**
 * Who can use a tool, in words for a tool's page: the Developer key always (it holds every tool, so it is named once), then
 * the others it is marked with, in the pages' words (`word`, roleWord in team.ts), else by title.
 */
export function heldBy(roles: readonly string[], modes: ReadonlyArray<{ name: string; title: string; everyTool?: boolean }> | undefined, word: (role: string, title: string) => string = (_r, t) => t): string {
  const everyRole = modes?.find((m) => m.everyTool)?.name ?? "developer";
  const others = roles.filter((r) => r !== everyRole && r !== "developer");
  const everyTitle = modes?.find((m) => m.everyTool)?.title ?? "Developer";
  return [`${word(everyRole, everyTitle)} (every tool)`, ...others.map((r) => word(r, modeTitle(r, modes)))].join(", ");
}
