// The Arcs pages' rules about outcomes, without React: how an arc ended in words, what its last
// phase gives by rule, and a typed id for a new outcome. No imports, so it is tested as it is
// (packages/web/arcs.test.ts).

export interface Outcome {
  id: string;
  label: string;
}

/** How a run ended, in words for a person. */
export const END_CAUSE_WORDS: Record<string, string> = {
  last_phase: "after its last phase",
  expired: "on its end date",
  event: "when its event ended",
  cancelled: "cancelled",
  out_of_canon: "when it was taken out of the canon",
};

/** "Ended after its last phase: Anchorhead held", or undefined while it has not ended. */
export function endedWords(run: { state: string; endCause?: string; outcome?: string } | undefined, outcomes: readonly Outcome[]): string | undefined {
  if (!run || (run.state !== "ended" && run.state !== "cancelled")) return undefined;
  const how = END_CAUSE_WORDS[run.endCause ?? (run.state === "cancelled" ? "cancelled" : "")] ?? "";
  const label = run.outcome ? (outcomes.find((o) => o.id === run.outcome)?.label ?? run.outcome) : undefined;
  return `${run.state === "cancelled" ? "Cancelled" : `Ended${how ? ` ${how}` : ""}`}${label ? `: ${label}` : ""}`;
}

/** What the last phase gives by rule: "on its count: Anchorhead held; when its days run out: Anchorhead fell". */
export function byRuleWords(phase: { onCount?: string; onTime?: string } | undefined, outcomes: readonly Outcome[]): string | undefined {
  if (!phase) return undefined;
  const label = (id: string) => outcomes.find((o) => o.id === id)?.label ?? id;
  const parts = [phase.onCount ? `on its count: ${label(phase.onCount)}` : undefined, phase.onTime ? `when its days run out: ${label(phase.onTime)}` : undefined].filter((x): x is string => !!x);
  return parts.length ? parts.join("; ") : undefined;
}

/** An outcome's id from its words, as the canon editor suggests it: "Anchorhead held" -> "anchorhead-held". */
export function outcomeId(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
