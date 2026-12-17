/**
 * Proposals and review runs (#144, slice 7): what the review job drafts from people's feedback, and
 * the rules in code that hold every draft. No I/O.
 *
 * The review job (a Studio job in the role `reviewer`, which holds no tool that changes the game)
 * reads open feedback and drafts three kinds of proposal. Nothing it drafts is live: a person
 * approves each one in the web application.
 *
 * - A lesson: one line for a scope, as a person writes one on the Memory page (lessons.ts holds the
 *   same limits). Approved, it becomes an active lesson.
 * - A prompt version: the whole text of a new version of one name's or one job's prompt, written
 *   from the version that is live. Approved, it becomes a new version, not the live one: making it
 *   live is a second click on the Prompts page. Once another version is live, it is stale.
 * - An issue draft: a title and a body for the product's repository. Every character name the
 *   store knows and the server's name are replaced with placeholders when it is saved, and again when
 *   it is shown. Nothing is sent: a person opens GitHub's new-issue page from their own browser with
 *   the text filled in, and files it there. No GitHub token is kept.
 */

export const PROPOSAL_KINDS = ["lesson", "prompt", "issue"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export const PROPOSAL_STATES = ["draft", "approved", "dismissed", "stale"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

export const PROPOSAL_WHY_MAX = 500;
export const PROMPT_PROPOSAL_MAX = 8000;
export const ISSUE_TITLE_MAX = 120;
export const ISSUE_BODY_MAX = 6000;
/** Most open feedback rows one review run reads. */
export const REVIEW_FEEDBACK_MAX = 50;
/** Most proposals one run may draft: a run that drafts more is not reading, it is guessing. */
export const REVIEW_PROPOSALS_MAX = 10;
/** The repository an issue draft for the product is filed in. */
export const PRODUCT_REPOSITORY = "magaoidh-swg/swg-gamemaster";

/** Where a run of the review job looks: every open feedback row, one name's or one mode's. */
export interface ReviewScope {
  name?: string;
  mode?: string;
}

export const REVIEW_STATES = ["queued", "running", "done", "failed", "timed_out", "interrupted"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export interface ReviewRun {
  n: number;
  scope: ReviewScope;
  /** Who asked for it: a person signed in, or "the weekly review". */
  by: string;
  state: ReviewState;
  created: string;
  started?: string;
  ended?: string;
  /** What the job said at the end, or why it failed. */
  summary?: string;
  tokensIn?: number;
  tokensOut?: number;
  model?: string;
  cost?: number;
  /** The live prompt and lessons it ran with ("v2", "built-in"; lesson numbers). */
  prompt?: string;
  lessons?: number[];
}

export interface Proposal {
  n: number;
  kind: ProposalKind;
  state: ProposalState;
  /** lesson: its scope. prompt: its slot (`name:<name>` or `job:<job>`). issue: its target. */
  scope: string;
  /** lesson: the line. prompt: the whole text. issue: the body. */
  text: string;
  /** issue: its title. */
  title?: string;
  /** prompt: the version it was written from (0: the built-in one). lesson: the lesson it replaces. */
  base?: number;
  why: string;
  /** The feedback rows it rests on. */
  feedback: number[];
  /** The review run that drafted it; none when a person did. */
  run?: number;
  by: string;
  created: string;
  decidedBy?: string;
  decidedAt?: string;
  /** dismissed: why. */
  decidedWhy?: string;
  /** approved: what it became ("lesson 7", "version 3 of name:support"); an issue: the address a person pasted back. */
  result?: string;
}

export class ProposalProblem extends Error {}

/** One line of text, trimmed, between 1 and `max` characters. */
function line(value: unknown, what: string, max: number): string {
  if (typeof value !== "string" || !value.trim()) throw new ProposalProblem(`${what}: text of 1 to ${max} characters`);
  const t = value.trim();
  if (/[\r\n]/.test(t)) throw new ProposalProblem(`${what}: one line`);
  if (t.length > max) throw new ProposalProblem(`${what}: at most ${max} characters (this one has ${t.length})`);
  return t;
}

/** The feedback rows a proposal rests on: 1 to 50 numbers, each one of the run's open rows. */
export function feedbackArg(value: unknown, open: ReadonlySet<number>): number[] {
  const list = Array.isArray(value) ? value.map(Number) : [];
  if (!list.length || list.length > REVIEW_FEEDBACK_MAX || list.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new ProposalProblem("feedback: the numbers of the feedback rows this rests on, 1 to 50 of them (feedback action=list)");
  }
  const unknown = list.filter((n) => !open.has(n));
  if (unknown.length) throw new ProposalProblem(`feedback ${unknown.join(", ")} is not open feedback of this review: a proposal rests on what people said (feedback action=list)`);
  return [...new Set(list)];
}

export const whyArg = (value: unknown): string => line(value, "why: what in the feedback this answers, for the person who decides", PROPOSAL_WHY_MAX);

/** An issue draft's text, checked. The names are replaced by the caller (`stripNames`) before it is kept. */
export function checkIssue(title: unknown, body: unknown): { title: string; body: string } {
  const t = line(title, "title", ISSUE_TITLE_MAX);
  if (typeof body !== "string" || !body.trim()) throw new ProposalProblem(`body: the issue's text, 1 to ${ISSUE_BODY_MAX} characters`);
  const b = body.trim();
  if (b.length > ISSUE_BODY_MAX) throw new ProposalProblem(`body: at most ${ISSUE_BODY_MAX} characters (this one has ${b.length})`);
  return { title: t, body: b };
}

/** A prompt version's text, checked. */
export function checkPromptText(text: unknown): string {
  if (typeof text !== "string" || !text.trim()) throw new ProposalProblem(`text: the whole text of the new version, 1 to ${PROMPT_PROPOSAL_MAX} characters`);
  const t = text.trim();
  if (t.length > PROMPT_PROPOSAL_MAX) throw new ProposalProblem(`text: at most ${PROMPT_PROPOSAL_MAX} characters (this one has ${t.length})`);
  return t;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The text with every name given replaced by a placeholder, whole words in any case: characters
 * become `<character>`, the server's own name `<server name>`. Names shorter than three letters are
 * left: they are not names a reader could follow.
 */
export function stripNames(text: string, characters: Iterable<string>, server?: string): string {
  let out = text;
  if (server && server.trim().length >= 3 && server.trim().toLowerCase() !== "this server") out = out.replace(new RegExp(escape(server.trim()), "gi"), "<server name>");
  const names = [...new Set([...characters].map((n) => n.trim()).filter((n) => n.length >= 3))].sort((a, b) => b.length - a.length);
  for (const n of names) out = out.replace(new RegExp(`(?<![A-Za-z0-9_'-])${escape(n)}(?![A-Za-z0-9_-])(?!'(?!s\\b))`, "gi"), "<character>");
  return out;
}

/** GitHub's new-issue page with the title and body filled in: a person opens it in their own browser and files it there. */
export function newIssueUrl(title: string, body: string, repository = PRODUCT_REPOSITORY): string {
  return `https://github.com/${repository}/issues/new?${new URLSearchParams({ title, body }).toString()}`;
}

/** What a proposal says, in one line for a list. */
export function proposalLine(p: Pick<Proposal, "n" | "kind" | "state" | "scope" | "title" | "text" | "feedback">): string {
  const what = p.kind === "lesson" ? `lesson for ${p.scope}: ${p.text}` : p.kind === "prompt" ? `prompt version for ${p.scope} (${p.text.length} characters)` : `issue: ${p.title ?? ""}`;
  return `${p.n} ${p.state} ${what} (feedback ${p.feedback.join(", ")})`;
}

/** The scope of a run, in words. */
export const scopeText = (s: ReviewScope): string => (s.name ? `the name ${s.name}` : s.mode ? `the ${s.mode} mode` : "every open feedback");

/** Does this feedback row belong to the run's scope? */
export const inScope = (s: ReviewScope, f: { name?: string; mode?: string }): boolean => (s.name ? f.name === s.name : s.mode ? f.mode === s.mode : true);
