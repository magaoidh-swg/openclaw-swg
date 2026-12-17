/**
 * A support ticket: a player's problem from the first message to "is it fixed?".
 *
 * A ticket has the shape of a story in play: a head (who, and what they say is wrong, in their
 * words) and a timeline. It moves through states in order: raised, verified, planned, approved
 * (or refused), done, confirmed, closed. This file holds the rules of those moves and nothing
 * else: no store, no game. The service (drivers/swg-source/tickets.ts) asks `move` before it
 * writes anything, so a ticket cannot be planned before something was verified, nothing can be
 * done before the plan is approved, and it cannot be closed as fixed before the player was asked.
 */

/** The client a ticket opened from a player's /report names (drivers/swg-source/tickets.ts). */
export const REPORT_CLIENT = "report";

export const TICKET_STATES = ["raised", "verified", "planned", "approved", "refused", "done", "confirmed", "closed"] as const;
export type TicketState = (typeof TICKET_STATES)[number];

/** How a ticket ended: it was fixed, nothing was wrong, it could not be fixed, or the player did not answer. */
export const CLOSED_AS = ["fixed", "not_a_fault", "cannot_fix", "no_answer"] as const;
export type ClosedAs = (typeof CLOSED_AS)[number];

/** `no`: nothing was read yet. `yes`: the agent found something by reading. `unverified`: it said that the claim could not be verified, and why. */
export type Verified = "no" | "yes" | "unverified";

/** One call of a plan: the tool and its arguments, exactly as it will be made. */
export interface PlannedCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface Ticket {
  /** A small number, counted up: what an agent, a person and the player's answer call it by. */
  id: number;
  opened: string;
  updated: string;
  /** The character it is about, lower case. */
  player: string;
  /** What they say is wrong, in their words. */
  words: string;
  state: TicketState;
  closedAs?: ClosedAs;
  /** Who opened it: the role the connection held and the client's own name. */
  role: string;
  client: string;
  verified: Verified;
  /** The plan as it stands: the calls, in order (JSON of PlannedCall[]). */
  plan?: string;
  /** The approval a person decides the plan with. None when the mode's policy asks nobody. */
  approval?: number;
  /** How many calls of the plan have run. */
  step: number;
  /** When the player was asked whether it is fixed, after the plan's last call. */
  asked?: string;
  /** The player's answer. */
  fixed?: boolean;
  /** The closing summary. */
  summary?: string;
  /** The newest entry of the activity log when the ticket last changed: the reads after it belong to the next `verify`. */
  mark: number;
  /** Counted up by every write: a move is written only while the ticket still has the version it was decided from (#410). */
  version: number;
}

/**
 * raised, verified, unverified, plan, approved, refused, expired, call, asked, confirmed, note,
 * closed: one line of a ticket's timeline.
 */
export interface TicketEntry {
  n: number;
  ticket: number;
  ts: string;
  kind: string;
  /** The role, or the person, who wrote it. */
  who: string;
  text: string;
  /** What belongs to the entry as data (JSON): the read calls of a verification, the calls of a plan, a call's result. */
  data?: string;
}

export const TICKET_WORDS_MAX = 1000;
export const TICKET_TEXT_MAX = 2000;
/** Most calls in one plan: a fix is a short list. */
export const PLAN_CALLS_MAX = 8;
/** Most open tickets for one character: a player who keeps writing does not bury the page. */
export const TICKET_OPEN_MAX = 5;

/** A move the rules do not allow, or an input that cannot be kept. Its message is read by the agent or the person who tried. */
export class TicketProblem extends Error {}

export type TicketMove =
  | { what: "verify"; unverified: boolean }
  | { what: "plan"; calls: number }
  | { what: "approve" }
  | { what: "refuse" }
  | { what: "expire" }
  /** The next call of the plan is about to run. */
  | { what: "act" }
  /** A call of the plan ran, and it worked. */
  | { what: "ran" }
  | { what: "ask"; at: string }
  | { what: "confirm"; fixed: boolean }
  | { what: "close"; as: ClosedAs };

/** What a move changes on the ticket. `null` takes a value away. */
export type TicketChange = Partial<Pick<Ticket, "state" | "verified" | "step" | "closedAs">> & { plan?: string | null; approval?: number | null; asked?: string | null; fixed?: boolean | null; summary?: string };

const no = (t: Ticket, why: string): never => {
  throw new TicketProblem(`ticket ${t.id} is ${stateText(t)}: ${why}`);
};

/** The state in words: "closed as fixed", "planned". */
export function stateText(t: Pick<Ticket, "state" | "closedAs">): string {
  return t.state === "closed" && t.closedAs ? `closed as ${closedText(t.closedAs)}` : t.state;
}

export const closedText = (as: ClosedAs): string => as.replace(/_/g, " ");

/**
 * What the approval of a plan keeps as its arguments: the ticket and the calls. An approval is a
 * plan's, and not one call's, when its tool is a ticket tool and its arguments are these: that is
 * how the store, the pages and the desk tell the two apart. Undefined for any other approval.
 */
export function planKept(tool: string, args: string): { ticket: number; calls: PlannedCall[] } | undefined {
  if (tool !== "ticket") return undefined;
  try {
    const v = JSON.parse(args) as { ticket?: unknown; calls?: unknown } | null;
    return typeof v === "object" && v !== null && typeof v.ticket === "number" && Number.isInteger(v.ticket) && Array.isArray(v.calls) ? { ticket: v.ticket, calls: v.calls as PlannedCall[] } : undefined;
  } catch {
    return undefined;
  }
}

/** The calls of a ticket's plan; none when it has no plan or it cannot be read. */
export function planOf(t: Pick<Ticket, "plan">): PlannedCall[] {
  if (!t.plan) return [];
  try {
    const v: unknown = JSON.parse(t.plan);
    return Array.isArray(v) ? (v as PlannedCall[]) : [];
  } catch {
    return [];
  }
}

/**
 * What a move makes of a ticket, or a TicketProblem saying why it is not allowed now. The rules:
 * - a plan is written only after something was verified, or was said to be unverifiable, with why;
 * - nothing is done before the plan is approved, and only the plan's calls are done, in order;
 * - the player is asked after the plan's last call, and their answer is recorded after they were asked;
 * - a ticket is closed as fixed only when the player was asked and said yes.
 */
export function move(t: Ticket, m: TicketMove): TicketChange {
  if (t.state === "closed") no(t, "nothing more is done on it. Open a new ticket if the problem is back");
  switch (m.what) {
    case "verify":
      if (t.state === "planned") no(t, `its plan waits for a person (approval ${t.approval ?? "?"}). Wait for the decision`);
      if (t.state === "approved") no(t, "its approved plan is being carried out. Run the next call (action=act), or write a new plan");
      if (t.state === "confirmed" && t.fixed) no(t, "the player says it is fixed. Close it (action=close closed_as=fixed)");
      // After the fix, reading again is how it is checked: the ticket stays done.
      if (t.state === "done") return {};
      return { state: "verified", verified: m.unverified ? "unverified" : "yes" };
    case "plan":
      if (t.verified === "no") no(t, "nothing was verified yet. Read the player's state first and record what you found (action=verify), or say that it could not be verified and why (action=verify unverified=true)");
      if (t.state === "planned") no(t, `a plan already waits for a person (approval ${t.approval ?? "?"}). Wait for the decision`);
      if (t.state === "confirmed" && t.fixed) no(t, "the player says it is fixed. Close it (action=close closed_as=fixed)");
      if (m.calls < 1) throw new TicketProblem("a plan needs at least one call");
      return { state: "planned", step: 0, asked: null, fixed: null };
    case "approve":
      if (t.state !== "planned") no(t, "no plan of it waits for a decision");
      return { state: "approved" };
    case "refuse":
      if (t.state !== "planned") no(t, "no plan of it waits for a decision");
      return { state: "refused" };
    case "expire":
      if (t.state !== "planned") no(t, "no plan of it waits for a decision");
      return { state: "verified", plan: null, approval: null };
    case "act":
      if (t.state === "planned") no(t, `its plan waits for a person (approval ${t.approval ?? "?"}), and nothing is done before it is approved. Tell the player a person is being asked`);
      if (t.state === "refused") no(t, "its plan was refused, so nothing of it is done. Write another plan, or close the ticket");
      if (t.state === "done" || t.state === "confirmed") no(t, "every call of its plan has run. Nothing else is done without a new plan");
      if (t.state !== "approved") no(t, "it has no approved plan. Verify, write the plan (action=plan), and wait for a person");
      if (t.step >= planOf(t).length) no(t, "every call of its plan has run");
      return {};
    case "ran": {
      if (t.state !== "approved") no(t, "it has no approved plan");
      const step = t.step + 1;
      return step >= planOf(t).length ? { step, state: "done" } : { step };
    }
    case "ask":
      if (t.state !== "done") no(t, t.state === "approved" ? "its plan has calls that have not run yet (action=act). Ask when the fix is made" : "the player is asked whether it is fixed after a plan's calls have run");
      return { asked: m.at, fixed: null };
    case "confirm":
      if (!t.asked || (t.state !== "done" && t.state !== "confirmed")) no(t, "the player was not asked whether it is fixed. Ask first (action=ask); their answer is their next tell");
      return { state: "confirmed", fixed: m.fixed };
    case "close":
      if (m.as === "fixed") {
        if (!t.asked) no(t, "it cannot be closed as fixed before the player was asked whether it is. Ask them (action=ask) and record their answer (action=confirm)");
        if (t.fixed === false) no(t, "the player said it is not fixed, so it cannot be closed as fixed");
        if (t.fixed !== true) no(t, "the player was asked and has not answered. Record their answer (action=confirm), or close it with closed_as=no_answer");
      }
      return { state: "closed", closedAs: m.as };
  }
}

/** A plan's calls as they were given: a list of 1 to PLAN_CALLS_MAX entries, each a tool name and an object of arguments. */
export function checkCalls(value: unknown): PlannedCall[] {
  const usage = `calls: the exact tool calls of the fix, in order, 1 to ${PLAN_CALLS_MAX}, each {"tool": "<name>", "args": {…}}`;
  if (!Array.isArray(value) || value.length < 1 || value.length > PLAN_CALLS_MAX) throw new TicketProblem(usage);
  return value.map((c: unknown, i) => {
    const call = c as { tool?: unknown; args?: unknown } | null;
    if (typeof call !== "object" || call === null || typeof call.tool !== "string" || !/^[a-z0-9_]{1,60}$/.test(call.tool)) throw new TicketProblem(`call ${i + 1} names no tool. ${usage}`);
    const args = call.args ?? {};
    if (typeof args !== "object" || args === null || Array.isArray(args)) throw new TicketProblem(`call ${i + 1} (${call.tool}): args must be an object of the tool's arguments`);
    return { tool: call.tool, args: args as Record<string, unknown> };
  });
}

const shown = (v: unknown): string => (typeof v === "string" ? (/^[\w.:/-]+$/.test(v) ? v : JSON.stringify(v)) : JSON.stringify(v));

/** A call on one line: `grant player=kira kind=static_item name=item_quest_datapad`. */
export function callLine(c: PlannedCall): string {
  const args = Object.entries(c.args).filter(([, v]) => v !== undefined);
  return [c.tool, ...args.map(([k, v]) => `${k}=${shown(v)}`)].join(" ");
}

/** What comes next on a ticket, for the agent that reads it. */
export function nextStep(t: Ticket): string {
  const id = `ticket=${t.id}`;
  switch (t.state) {
    case "raised":
      if (t.client === REPORT_CLIENT) {
        return `Next: this is a player's /report of another player. Read the chat the game attached (ticket action=read ${id}) and tell the reporter that a person reads it. No agent acts on the reported player: a person decides, on the ticket's page. Record what the chat shows: ticket action=verify ${id} unverified=true text=<what it shows>.`;
      }
      return `Next: verify by reading (inspect, inventory, quest action=status, events, history), then ticket action=verify ${id} text=<what the tools showed>. If it cannot be verified, say so: unverified=true with why.`;
    case "verified":
      return `Next: if something is to be put right, write the plan: ticket action=plan ${id} text=<what and why> calls=[…]. If nothing is wrong or nothing can be done, close it (closed_as=not_a_fault or cannot_fix) with a summary.`;
    case "planned":
      return `Next: wait. A person decides the plan (approval ${t.approval ?? "?"}). Tell the player that a person is being asked; do not promise. ticket action=read ${id} shows the decision.`;
    case "approved":
      return `Next: ticket action=act ${id} runs call ${t.step + 1} of ${planOf(t).length}, exactly as planned.`;
    case "refused":
      return `Next: tell the player it was not approved. Write another plan only if the reason given allows one; otherwise close it (closed_as=cannot_fix) with a summary.`;
    case "done":
      return t.asked
        ? `Next: the player was asked. Their answer is their next tell to you: ticket action=confirm ${id} fixed=true|false text=<their words>. When they were asked in a window, their click is recorded by itself and you confirm nothing. If they do not answer, close it with closed_as=no_answer.`
        : `Next: check by reading that the fix is there, then ask the player: ticket action=ask ${id}.`;
    case "confirmed":
      return t.fixed
        ? `Next: close it: ticket action=close ${id} closed_as=fixed text=<what was wrong and what was done>.`
        : `Next: the player says it is not fixed. Verify again and write a new plan, or close it (closed_as=cannot_fix) with a summary.`;
    case "closed":
      return "It is closed: nothing more is done on it.";
  }
}

/** The data of an entry; an empty object when it has none or it cannot be read. */
export function entryData(e: Pick<TicketEntry, "data">): Record<string, unknown> {
  if (!e.data) return {};
  try {
    const v: unknown = JSON.parse(e.data);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A read call as a verification keeps it. */
export interface ReadCall {
  n?: number;
  ts: string;
  tool: string;
  /** The arguments as they were sent (JSON). */
  args: string;
  ok: boolean;
  result: string;
}

const firstLine = (s: string, max = 200) => {
  const line = s.split("\n")[0] ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
};

function entryLines(e: TicketEntry): string[] {
  const d = entryData(e);
  const head = `  ${e.ts} `;
  switch (e.kind) {
    case "raised":
      return [`${head}raised by ${e.who}`];
    case "verified":
    case "unverified": {
      const reads = Array.isArray(d.calls) ? (d.calls as ReadCall[]) : [];
      return [
        `${head}${e.kind === "verified" ? "verified" : "NOT verified"} by ${e.who}: ${e.text}`,
        ...reads.map((r) => `      read: ${r.tool} ${r.args} ${r.ok ? "ok" : "FAILED"}: ${firstLine(r.result)}`),
        ...(e.kind === "verified" && !reads.length ? ["      (no read call belongs to this entry)"] : []),
      ];
    }
    case "plan": {
      const calls = Array.isArray(d.calls) ? (d.calls as PlannedCall[]) : [];
      return [`${head}plan by ${e.who}: ${e.text}`, ...calls.map((c, i) => `      ${i + 1}. ${callLine(c)}`)];
    }
    case "call":
      return [`${head}call ${String(d.step ?? "?")} of ${String(d.of ?? "?")} ${d.ok === false ? "FAILED" : "ran"}: ${e.text}`, `      answered: ${firstLine(typeof d.result === "string" ? d.result : "")}`];
    case "confirmed":
      return [`${head}the player ${d.fixed === true ? "says it is fixed" : "says it is NOT fixed"}: "${e.text}"`];
    case "asked":
      return [`${head}the player was asked by ${e.who}: "${e.text}"`];
    case "closed":
      return [`${head}closed as ${typeof d.as === "string" ? d.as.replace(/_/g, " ") : "?"} by ${e.who}: ${e.text}`];
    case "report": {
      // A player's /report: the chat the game attached is the evidence. Nothing is done to the reported player without a person.
      const lines = Array.isArray(d.lines) ? d.lines.filter((l): l is string => typeof l === "string") : [];
      return [`${head}${e.text}`, ...lines.map((l) => `      chat: ${l}`), "      Nothing is done to the reported player by an agent: a person decides."];
    }
    case "reason":
      return [`${head}the reporter's reason, in their words: "${e.text}"`];
    case "reason_asked":
      return [`${head}${e.text}`];
    default:
      // approved, refused, expired, note
      return [`${head}${e.kind} by ${e.who}${e.text ? `: ${e.text}` : ""}`];
  }
}

/** Who an open ticket waits on, in a few words: the agent ("you"), a person, or the player. */
export function waitsOn(t: Pick<Ticket, "state" | "approval" | "asked" | "fixed">): string {
  switch (t.state) {
    case "planned":
      return `waits for a person (approval ${t.approval ?? "?"})`;
    case "done":
      return t.asked ? "waits for the player's answer" : "waits for you to ask the player";
    case "confirmed":
      return t.fixed ? "the player says fixed: waits for you to close it" : "the player says not fixed: waits for you";
    case "closed":
      return "closed";
    default:
      return "waits for you";
  }
}

/** Most open tickets a turn is given (#410): a player may have TICKET_OPEN_MAX of their own and reports beside them. */
export const TURN_TICKETS_MAX = 8;

/**
 * A player's open tickets as a turn of the mode that works them is given them, read from the store as the turn starts
 * (#410, #383): the record, so that a summary of earlier turns is never the only source of what is open. Nothing when
 * the player has none. Short on purpose: it is paid on every such turn.
 */
export function openTicketsBlock(player: string, tickets: readonly Ticket[]): string | undefined {
  const open = tickets.filter((t) => t.state !== "closed").slice(0, TURN_TICKETS_MAX);
  if (!open.length) return undefined;
  const words = (s: string) => (s.length > 80 ? `${s.slice(0, 80)}…` : s);
  return [
    `${player}'s open tickets, read from this server as this turn started. This is the record: a summary of earlier turns is your memory, and where they differ this is right.`,
    ...open.map((t) => `- ${t.id} ${t.state}, ${waitsOn(t)}: "${words(t.words.replace(/\s+/g, " "))}"`),
  ].join("\n");
}

/** One ticket on one line, for a list. */
export function ticketLine(t: Ticket): string {
  const words = t.words.length > 100 ? `${t.words.slice(0, 100)}…` : t.words;
  return `${t.id} ${stateText(t)}${t.state === "done" && t.asked ? " (the player was asked)" : ""}, ${t.player}, opened ${t.opened}: "${words}"`;
}

/** A whole ticket as an agent reads it: the head, every entry of the timeline, and what comes next. */
export function ticketText(t: Ticket, entries: readonly TicketEntry[]): string {
  return [
    `ticket ${t.id} (${stateText(t)}) for ${t.player}, opened ${t.opened} by ${t.role}${t.client ? `/${t.client}` : ""}`,
    `They said: "${t.words}"`,
    "Timeline:",
    ...entries.flatMap(entryLines),
    nextStep(t),
  ].join("\n");
}
