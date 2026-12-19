/**
 * Feedback (issue #144): a person's comment on finished work, kept as a row about a row, with a
 * copy of what it is about made when it is written, so that it outlives the subject's own record.
 * A ticket, a story, a call an agent asked for (decided, or one that ran without asking), a reply
 * of the Studio and a turn of the runner. "Should have asked" on a call that ran without asking
 * pauses its mode's autonomy.
 *
 * No agent writes or edits feedback: no tool does. A person can change theirs, dismiss it, or
 * delete it.
 *
 * No I/O here.
 */
import { STORY_ID, type Approval, type Story, type StoryNote, type ToolCall, type Turn } from "./store.js";
import type { PlannedCall, Ticket, TicketEntry } from "./ticket.js";

export const FEEDBACK_KINDS = ["ticket", "story", "approval", "studio_turn", "turn"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const VERDICTS = ["good", "not_good", "should_have_asked"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const FEEDBACK_STATES = ["open", "used", "dismissed"] as const;
export type FeedbackState = (typeof FEEDBACK_STATES)[number];
export const FEEDBACK_TEXT_MAX = 1000;
/** The copy of the subject is cut to this many characters. */
export const FEEDBACK_CONTEXT_MAX = 8000;

/** One person's feedback on one subject (migration 25). */
export interface Feedback {
  n: number;
  kind: FeedbackKind;
  subject: string;
  /** The in-game name and the mode it concerns, when there is one: what a review groups by. */
  name?: string;
  mode?: string;
  verdict: Verdict;
  text: string;
  /** The copy of the subject, made when the feedback was written. */
  context: string;
  /** What the subject ran with, when known (turns of the runner, a later slice). */
  promptVersion?: string;
  lessons?: string;
  by: string;
  ts: string;
  updated: string;
  state: FeedbackState;
  proposal?: number;
}

export class FeedbackProblem extends Error {}

const SUBJECT: Record<FeedbackKind, RegExp> = {
  ticket: /^\d{1,9}$/,
  approval: /^\d{1,9}$/,
  // a turn of the runner (packages/core/turns.ts)
  turn: /^\d{1,12}$/,
  story: STORY_ID,
  // a Studio conversation and the number of the reply in it
  studio_turn: /^[a-f0-9]{32}:\d{1,12}$/,
};

/** What a person sends, checked. Throws FeedbackProblem with a sentence. */
export function checkFeedback(body: Record<string, unknown>): { kind: FeedbackKind; subject: string; verdict: Verdict; text: string } {
  const kind = body.kind;
  if (typeof kind !== "string" || !(FEEDBACK_KINDS as readonly string[]).includes(kind)) throw new FeedbackProblem(`kind: what it is about, one of ${FEEDBACK_KINDS.join(", ")}`);
  const subject = typeof body.subject === "number" ? String(body.subject) : body.subject;
  if (typeof subject !== "string" || !SUBJECT[kind as FeedbackKind].test(subject)) throw new FeedbackProblem(`subject: the ${kind.replace("_", " ")}'s id`);
  const verdict = body.verdict;
  if (typeof verdict !== "string" || !(VERDICTS as readonly string[]).includes(verdict)) throw new FeedbackProblem("verdict: good, not_good or should_have_asked");
  if (verdict === "should_have_asked" && kind !== "approval") throw new FeedbackProblem("should have asked is for a call that ran without asking");
  const text = typeof body.text === "string" ? body.text.replace(/\r\n?/g, "\n").trim() : "";
  if (body.text !== undefined && body.text !== null && typeof body.text !== "string") throw new FeedbackProblem("text: what you say about it");
  if (text.length > FEEDBACK_TEXT_MAX) throw new FeedbackProblem(`text: at most ${FEEDBACK_TEXT_MAX.toLocaleString("en-US")} characters`);
  if (!text && verdict !== "good") throw new FeedbackProblem("text: say what was not good, in a sentence or two. Only good needs no words");
  return { kind: kind as FeedbackKind, subject, verdict: verdict as Verdict, text };
}

/** Text cut to a length, marked when it was cut. */
export const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A call's arguments as lines a person reads: "player: kira". */
export function argLines(args: string | Record<string, unknown>): string {
  let v: unknown = args;
  if (typeof args === "string") {
    try {
      v = JSON.parse(args);
    } catch {
      return args;
    }
  }
  if (typeof v !== "object" || v === null) return String(v);
  return Object.entries(v as Record<string, unknown>)
    .map(([k, x]) => `${k}: ${typeof x === "string" ? x : JSON.stringify(x)}`)
    .join("\n");
}

const section = (title: string, body: string | undefined) => (body?.trim() ? `${title}\n${body.trim()}` : "");
const join = (...parts: string[]) => cut(parts.filter(Boolean).join("\n\n"), FEEDBACK_CONTEXT_MAX);

/** A ticket as feedback keeps it: the player's words, the plan, how it was closed, the summary. */
export function ticketContext(t: Ticket, entries: readonly TicketEntry[] = []): string {
  let plan: PlannedCall[] = [];
  try {
    plan = t.plan ? (JSON.parse(t.plan) as PlannedCall[]) : [];
  } catch {
    plan = [];
  }
  const answer = entries.filter((e) => e.kind === "confirmed").at(-1)?.text;
  return join(
    `TICKET ${t.id}, for ${t.player}, ${t.state}${t.closedAs ? ` (${t.closedAs.replaceAll("_", " ")})` : ""}`,
    section("THE PLAYER'S WORDS", cut(t.words, 1500)),
    section("THE PLAN", plan.map((c, i) => `${i + 1}. ${c.tool} ${argLines(c.args).replaceAll("\n", ", ")}`).join("\n")),
    section("THE PLAYER'S ANSWER", answer ? cut(answer, 500) : t.fixed === undefined ? undefined : t.fixed ? "fixed" : "not fixed"),
    section("SUMMARY", t.summary ? cut(t.summary, 1500) : undefined),
  );
}

/** A story as feedback keeps it: the brief, the last notes, the result. */
export function storyContext(s: Story, notes: readonly StoryNote[] = []): string {
  return join(
    `STORY ${s.id} "${s.title}", for ${s.player}, ${s.status}${s.result ? ` (${s.result})` : ""}`,
    section("BRIEF", cut(s.brief, 2000)),
    section(
      "LAST NOTES",
      notes
        .slice(-12)
        .map((n) => `${n.ts.slice(0, 16).replace("T", " ")} [${n.kind}] ${cut(n.text, 300)}`)
        .join("\n"),
    ),
  );
}

/** A call as feedback keeps it: the tool, its arguments in words, why it would have waited, what it answered, who decided. */
export function approvalContext(a: Approval): string {
  return join(
    `CALL ${a.id}: ${a.tool}, made by ${a.agentName ?? a.role} (the ${a.role} mode), ${a.how === "autonomy" ? "ran without asking" : `${a.state}${a.decidedBy ? `, decided by ${a.decidedBy}` : ""}`}`,
    section("ITS ARGUMENTS", cut(argLines(a.args), 2500)),
    section(a.how === "autonomy" ? "WHAT WOULD HAVE MADE IT WAIT" : "WHY IT NEEDED A PERSON", cut(a.reason, 1000)),
    section("WHAT IT ANSWERED", a.result ? cut(a.result, 2000) : undefined),
  );
}

/**
 * A turn of the runner as feedback keeps it: what the player wrote, the answer, the tools it called
 * by name with their results cut short (oldest first), how it ended, and the prompt and lessons it
 * ran with. A turn is kept thirty days; this copy outlives it.
 */
export function turnContext(t: Turn, calls: readonly Pick<ToolCall, "tool" | "args" | "result" | "isError">[] = []): string {
  const ran = [t.prompt ? `prompt ${t.prompt}` : "", t.lessons?.length ? `lessons ${t.lessons.join(", ")}` : ""].filter(Boolean).join("; ");
  return join(
    `TURN ${t.n} of ${t.name} (the ${t.mode} mode), for ${t.player}, ${t.state.replaceAll("_", " ")}${t.why ? `: ${cut(t.why, 200)}` : ""}${ran ? `. Ran with ${ran}` : ""}`,
    section("WHAT THE PLAYER WROTE", cut(t.text, 1500)),
    section(
      "THE TOOLS IT CALLED",
      // the log lists the newest first
      [...calls]
        .reverse()
        .map((c, i) => `${i + 1}. ${c.tool} ${cut(argLines(c.args).replaceAll("\n", ", "), 200)}${c.isError ? " (refused or failed)" : ""}: ${cut(c.result.replace(/\s+/g, " "), 200)}`)
        .join("\n"),
    ),
    section("ITS ANSWER", t.reply ? cut(t.reply, 2000) : undefined),
  );
}

/** A Studio reply as feedback keeps it: what the person asked and what the Studio answered, as the page gives them. */
export function studioContext(asked: unknown, answered: unknown): string {
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return join(section("WHAT WAS ASKED", cut(s(asked), 2500)), section("WHAT THE STUDIO ANSWERED", cut(s(answered), 5000)));
}

/** Why a mode's autonomy is paused by a person's "should have asked". */
export const pauseWhy = (f: Pick<Feedback, "n" | "text">, a: Pick<Approval, "id" | "tool">) => {
  // the pages end the reason with their own full stop
  const words = f.text.replace(/\s+/g, " ").replace(/[.!\s]+$/, "");
  return cut(`should have asked: feedback ${f.n} on call ${a.id} (${a.tool})${words ? `: ${words}` : ""}`, 300);
};
