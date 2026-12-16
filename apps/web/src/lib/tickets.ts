// A support ticket in plain words: what each state means for the person reading the page, how the
// list is grouped, and where each call of a plan stands. No React and no imports, so it is tested as
// it is (packages/web/tickets.test.ts).

export type TicketState = "raised" | "verified" | "planned" | "approved" | "refused" | "done" | "confirmed" | "closed";
export type ClosedAs = "fixed" | "not_a_fault" | "cannot_fix" | "no_answer";

/** One call of a ticket's plan: the tool and its arguments, exactly as it will be made. */
export interface PlannedCall {
  tool: string;
  args: Record<string, unknown>;
}

/** The little of a ticket and of a timeline entry these rules read. */
interface Standing {
  state: TicketState;
  closedAs?: ClosedAs;
  step: number;
}
interface Entry {
  kind: string;
  data: { step?: number; ok?: boolean };
}

/** The states in the order a ticket takes them, each with what it means for a person. */
export const TICKET_STATES: Array<{ state: TicketState; label: string; about: string }> = [
  { state: "planned", label: "Waiting for you", about: "The agent wrote a plan. Nothing is done until you approve it." },
  { state: "raised", label: "Raised", about: "A player reported a problem. The agent has not recorded what it found yet." },
  { state: "verified", label: "Verified", about: "The agent read the game and recorded what it found. No plan is waiting." },
  { state: "approved", label: "Approved, being carried out", about: "You approved the plan. The agent is making its calls." },
  { state: "refused", label: "Plan refused", about: "The plan was refused. The agent writes another, or closes the ticket." },
  { state: "done", label: "Done, the player is asked", about: "Every call of the plan has run. The player is asked whether it is fixed." },
  { state: "confirmed", label: "Answered by the player", about: "The player answered. The agent closes the ticket, or looks again." },
  { state: "closed", label: "Closed", about: "Finished, with a summary." },
];

export const CLOSED_AS: Array<{ value: ClosedAs; label: string; about: string }> = [
  { value: "fixed", label: "Fixed", about: "The player was asked and said yes" },
  { value: "not_a_fault", label: "Not a fault", about: "Nothing was wrong" },
  { value: "cannot_fix", label: "Cannot fix", about: "It is wrong and cannot be put right here" },
  { value: "no_answer", label: "No answer", about: "The player did not answer" },
];

/** A ticket's state as a page shows it: "closed as fixed", "waiting for you". */
export function stateLabel(t: Pick<Standing, "state" | "closedAs">): string {
  if (t.state === "closed") return t.closedAs ? `closed as ${t.closedAs.replace(/_/g, " ")}` : "closed";
  return (TICKET_STATES.find((s) => s.state === t.state)?.label ?? t.state).toLowerCase();
}

/** Tickets by state, in the order of TICKET_STATES; a state with none is left out. */
export function byState<T extends Pick<Standing, "state">>(tickets: readonly T[]): Array<{ state: TicketState; label: string; about: string; tickets: T[] }> {
  return TICKET_STATES.map((s) => ({ ...s, tickets: tickets.filter((t) => t.state === s.state) })).filter((g) => g.tickets.length);
}

/** A call on one line: `grant · player kira · kind static_item`. */
export function callText(c: PlannedCall): string {
  const parts = Object.entries(c.args ?? {}).map(([k, v]) => `${k.replace(/_/g, " ")} ${typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v)}`);
  return [c.tool, ...parts].join(" · ");
}

export type CallStanding = "ran" | "failed, not made" | "next" | "not made yet" | "waits for approval" | "will not be made";

/**
 * Where each call of the ticket's current plan stands: the first `step` have run; the next one is
 * `next` when the plan is approved (or `failed, not made` when its last try failed); the rest wait.
 */
export function callStandings(t: Pick<Standing, "state" | "step">, calls: readonly PlannedCall[], entries: readonly Entry[]): CallStanding[] {
  // the tries of the current plan: the call entries after the last plan entry
  const from = entries.map((e) => e.kind).lastIndexOf("plan");
  const tries = entries.slice(from + 1).filter((e) => e.kind === "call");
  return calls.map((_, i) => {
    if (i < t.step) return "ran";
    if (t.state === "planned") return "waits for approval";
    if (t.state !== "approved") return "will not be made";
    if (i > t.step) return "not made yet";
    const last = [...tries].reverse().find((e) => e.data.step === i + 1);
    return last && last.data.ok === false ? "failed, not made" : "next";
  });
}

/** The newest entry of a kind, or of one of several kinds. */
export function lastEntry<E extends { kind: string }>(entries: readonly E[], ...kinds: string[]): E | undefined {
  return [...entries].reverse().find((e) => kinds.includes(e.kind));
}

/** A player's /report kept on its ticket: whom they reported and the chat the game attached (issue #210). */
export interface AttachedReport {
  ts: string;
  text: string;
  reported: string;
  scene?: string;
  lines: string[];
  linesLeftOut: number;
}

/**
 * The reports on a ticket, oldest first, from its "report" entries. A line the game wrote is
 * `<time> [<channel>] <from>[ -> <to>]: <text>`; it is shown as it is.
 */
export function reportsOf(entries: ReadonlyArray<{ kind: string; ts: string; text: string; data: unknown }>): AttachedReport[] {
  return entries
    .filter((e) => e.kind === "report")
    .map((e) => {
      const d = (typeof e.data === "object" && e.data !== null ? e.data : {}) as { reported?: unknown; scene?: unknown; lines?: unknown; linesLeftOut?: unknown };
      return {
        ts: e.ts,
        text: e.text,
        reported: typeof d.reported === "string" ? d.reported : "?",
        ...(typeof d.scene === "string" ? { scene: d.scene } : {}),
        lines: Array.isArray(d.lines) ? d.lines.filter((l): l is string => typeof l === "string") : [],
        linesLeftOut: typeof d.linesLeftOut === "number" ? d.linesLeftOut : 0,
      };
    });
}

/** Whether a chat line is the reported player's: the game names them `SWG.<galaxy>.<name>`, lower case. */
export function saidBy(line: string, reported: string): boolean {
  const from = /\] (\S+?)(?: -> \S+)?:/.exec(line)?.[1] ?? "";
  const name = from.split(".").pop() ?? "";
  return name !== "" && name.toLowerCase() === (reported.split(/\s+/)[0] ?? "").toLowerCase();
}
