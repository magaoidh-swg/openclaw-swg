/**
 * The review job's runs and its tools (#144, slice 7). The rules of a proposal are proposals.ts.
 *
 * A run is asked for by a person (Review on the Feedback page) or by the weekly review when a person
 * switched it on (off by default). It waits as `queued`; the Studio claims it with its key
 * (`/runner/reviews/claim`), gets a token that opens the `reviewer` role's tools at `/mcp` while the
 * run lasts, reads the open feedback (tool `feedback`) and drafts proposals (tool `proposal`), then
 * says how it ended. One run at a time. Nothing a run does is live: each proposal waits for a person.
 *
 * Across a restart of the service a run that was running is ended as interrupted, and its drafts
 * stay drafts. A queued one is claimed when the Studio asks again.
 */
import { createHash, randomBytes } from "node:crypto";
import { callerNow } from "./approvals.js";
import { checkLesson, isScope, LessonProblem } from "./lessons.js";
import type { McpOptions } from "./mcp.js";
import { liveOf } from "./prompts.js";
import { isNameSlot, isSlot } from "./prompts.js";
import {
  checkIssue,
  checkPromptText,
  feedbackArg,
  inScope,
  proposalLine,
  ProposalProblem,
  REVIEW_FEEDBACK_MAX,
  REVIEW_PROPOSALS_MAX,
  scopeText,
  stripNames,
  whyArg,
  type ReviewRun,
  type ReviewScope,
} from "./proposals.js";
import type { Store } from "./store.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "./tool.js";

/** A review run's token: it opens the reviewer's tools while the run lasts. */
export const REVIEW_TOKEN_PREFIX = "swgr_";
export const reviewTokenHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
/** How long a run may take before its token dies. */
export const REVIEW_MINUTES = 20;
/** Most tool calls of one run. */
export const REVIEW_CALLS_MAX = 80;
/** The weekly review: the setting that switches it on, and how often it runs. */
export const REVIEW_WEEKLY_KEY = "review.weekly";
export const REVIEW_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const WEEKLY_BY = "the weekly review";
/** The mode the review job's token opens. */
export const REVIEWER = "reviewer";

export class ReviewProblem extends Error {}

export interface ReviewDeskDeps {
  store: () => Promise<Store>;
  /** The reviewer role's view of the server: its tools and limits. Undefined on a driver without it. */
  view: () => McpOptions | undefined;
  now?: () => number;
}

export interface ClaimedReview {
  n: number;
  scope: ReviewScope;
  /** In words, for the job's first message. */
  about: string;
  token: string;
  limits: { calls: number; seconds: number };
}

export interface ReviewDesk {
  /** A person (or the weekly review) asks for a run. Refused while one is queued or running, or when nothing is open in its scope. */
  start(scope: ReviewScope, by: string): Promise<ReviewRun>;
  /** The Studio takes the oldest queued run. */
  claim(ran?: { prompt?: string; lessons?: number[]; server?: string }): Promise<ClaimedReview | undefined>;
  /** The server's own name as the Studio knows it (said when it claims): replaced in an issue draft. */
  serverName(): string | undefined;
  /** The role's view for a run's token, while it runs. */
  open(token: string): Promise<{ options: McpOptions } | undefined>;
  /** How it ended, said by the Studio. */
  report(n: number, r: { state: "done" | "failed" | "timed_out"; summary?: string; tokensIn?: number; tokensOut?: number; model?: string; cost?: number }): Promise<ReviewRun | undefined>;
  /** At the service's start: a run that was running is ended as interrupted. */
  recover(): Promise<number>;
  /** The weekly review, from the service's clock: a run when it is switched on, a week has passed, and feedback is open. */
  weekly(): Promise<ReviewRun | undefined>;
  get(n: number): Promise<ReviewRun | undefined>;
}

const open = async (store: Store, scope: ReviewScope) => (await store.listFeedback({ states: ["open"], limit: 1000 })).filter((f) => inScope(scope, f));

export function createReviewDesk(deps: ReviewDeskDeps): ReviewDesk {
  const now = deps.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  const calls = new Map<number, number>();
  let server: string | undefined;

  const desk: ReviewDesk = {
    async start(scope, by) {
      const store = await deps.store();
      if (!deps.view()) throw new ReviewProblem("this server has no reviewer role, so it has no review job");
      const busy = await store.listReviewRuns({ states: ["queued", "running"], limit: 1 });
      if (busy[0]) throw new ReviewProblem(`review ${busy[0].n} is ${busy[0].state}: one review runs at a time`);
      const rows = await open(store, scope);
      if (!rows.length) throw new ReviewProblem(`no open feedback for ${scopeText(scope)}: there is nothing to review`);
      return store.addReviewRun({ scope, by }, iso());
    },

    async claim(ran = {}) {
      const store = await deps.store();
      const token = `${REVIEW_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
      const run = await store.claimReviewRun(reviewTokenHash(token), new Date(now() + REVIEW_MINUTES * 60 * 1000).toISOString(), iso(), { ...(ran.prompt !== undefined ? { prompt: ran.prompt } : {}), ...(ran.lessons ? { lessons: ran.lessons } : {}) });
      if (ran.server?.trim()) server = ran.server.trim().slice(0, 100);
      if (!run) return undefined;
      const rows = await open(store, run.scope);
      calls.set(run.n, 0);
      return {
        n: run.n,
        scope: run.scope,
        about: `Review ${run.n}, asked by ${run.by}: ${Math.min(rows.length, REVIEW_FEEDBACK_MAX)} open feedback row(s) for ${scopeText(run.scope)}.`,
        token,
        limits: { calls: REVIEW_CALLS_MAX, seconds: REVIEW_MINUTES * 60 },
      };
    },

    async open(token) {
      const store = await deps.store();
      const run = await store.reviewRunByToken(reviewTokenHash(token));
      if (!run) return undefined;
      if (Date.parse(run.expires) < now()) {
        await store.endReviewRun(run.n, "timed_out", iso(), { summary: `its ${REVIEW_MINUTES} minutes ran out` });
        return undefined;
      }
      const view = deps.view();
      if (!view) return undefined;
      return {
        options: {
          ...view,
          limits: async (tool, args, signal, by) => {
            const made = (calls.get(run.n) ?? 0) + 1;
            calls.set(run.n, made);
            if (made > REVIEW_CALLS_MAX) {
              await store.endReviewRun(run.n, "failed", iso(), { summary: `it made more than its ${REVIEW_CALLS_MAX} tool calls` });
              return `review ${run.n} has made its ${REVIEW_CALLS_MAX} tool calls, and it is over: this call was not made`;
            }
            return view.limits?.(tool, args, signal, by);
          },
        },
      };
    },

    async report(n, r) {
      const store = await deps.store();
      calls.delete(n);
      await store.endReviewRun(n, r.state, iso(), { ...(r.summary !== undefined ? { summary: r.summary.slice(0, 2000) } : {}), ...(r.tokensIn !== undefined ? { tokensIn: r.tokensIn } : {}), ...(r.tokensOut !== undefined ? { tokensOut: r.tokensOut } : {}), ...(r.model !== undefined ? { model: r.model } : {}), ...(r.cost !== undefined ? { cost: r.cost } : {}) });
      return store.getReviewRun(n);
    },

    async recover() {
      const store = await deps.store();
      const running = await store.listReviewRuns({ states: ["running"], limit: 50 });
      for (const r of running) await store.endReviewRun(r.n, "interrupted", iso(), { summary: "the service stopped while it ran: its drafts are kept, and nothing it drafted is live" });
      return running.length;
    },

    async weekly() {
      const store = await deps.store();
      if ((await store.settings())[REVIEW_WEEKLY_KEY]?.value !== "on") return undefined;
      const last = (await store.listReviewRuns({ limit: 20 })).find((r) => r.by === WEEKLY_BY);
      if (last && now() - Date.parse(last.created) < REVIEW_WEEK_MS) return undefined;
      return desk.start({}, WEEKLY_BY).catch(() => undefined);
    },

    get: async (n) => (await deps.store()).getReviewRun(n),

    serverName: () => server,
  };
  return desk;
}

const servers = new WeakMap<object, () => string | undefined>();
/** The server's name a desk heard from the Studio, for the proposal tool of the same server (keyed by its settings). */
export const setReviewServer = (settings: object, name: () => string | undefined) => void servers.set(settings, name);
export const reviewServerOf = (settings: object): string | undefined => servers.get(settings)?.();

/** The running review, whose scope the tools read; undefined when none runs (a person's developer token, say). */
async function running(store: Store): Promise<ReviewRun | undefined> {
  return (await store.listReviewRuns({ states: ["running"], limit: 1 }))[0];
}

const failed = (e: unknown) => textResult(`${ERROR_PREFIX}${e instanceof Error ? e.message : String(e)}`);

/**
 * feedback: what people said about finished work, for the review job. Read only.
 */
export function feedbackTool(store: () => Promise<Store>): ToolDefinition {
  return {
    name: "feedback",
    label: "Feedback",
    description: [
      "Read-only. What the people who run this server said about finished work: a ticket, a story, a call, a turn of a name answered here, a Studio reply. Each row has a verdict (good, not_good, should_have_asked), the person's words, and a copy of what it was about as it stood then.",
      `- list: the open rows of the review that runs (all of them outside a review), newest first, at most ${REVIEW_FEEDBACK_MAX}: number, what it is about, the name and mode, the verdict and the words.`,
      "- read: one row (n) with its copy of the subject, and the prompt version and lessons the subject ran with, when known.",
      "Use it to find what went wrong more than once, and draft a proposal (proposal) that rests on the rows that show it.",
    ].join("\n"),
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["list", "read"] },
        n: { type: "integer", minimum: 1, description: "read: the feedback row's number, from action=list." },
      },
    },
    async execute(_id, p) {
      try {
        const s = await store();
        if (p.action === "read") {
          const f = typeof p.n === "number" ? await s.getFeedback(p.n) : undefined;
          if (!f) return textResult(`${ERROR_PREFIX}no feedback ${String(p.n ?? "")} (feedback action=list)`);
          return textResult(
            [
              `feedback ${f.n} (${f.state}): ${f.verdict} on ${f.kind} ${f.subject}${f.name ? `, name ${f.name}` : ""}${f.mode ? `, mode ${f.mode}` : ""}, by a person on ${f.ts.slice(0, 10)}`,
              `What they said: ${f.text || "(nothing more)"}`,
              ...(f.promptVersion || f.lessons ? [`It ran with prompt ${f.promptVersion ?? "not recorded"}${f.lessons ? ` and lessons ${f.lessons}` : ""}.`] : []),
              "What it was about, as it stood then:",
              f.context,
            ].join("\n"),
          );
        }
        if (p.action !== "list") return textResult(`${ERROR_PREFIX}action: list or read`);
        const run = await running(s);
        const rows = (await open(s, run?.scope ?? {})).slice(0, REVIEW_FEEDBACK_MAX);
        if (!rows.length) return textResult(`no open feedback${run ? ` for ${scopeText(run.scope)}` : ""}.`);
        return textResult([`${rows.length} open feedback row(s)${run ? ` for ${scopeText(run.scope)}` : ""}, newest first:`, ...rows.map((f) => `${f.n}. ${f.verdict} on ${f.kind} ${f.subject}${f.name ? ` (${f.name}, ${f.mode ?? "?"})` : ""}: ${f.text ? f.text.slice(0, 300) : "(no words)"}`)].join("\n"));
      } catch (e) {
        return failed(e);
      }
    },
  };
}

export interface ProposalToolDeps {
  store: () => Promise<Store>;
  /** The server's own name, replaced in an issue draft. */
  serverName?: () => string | undefined;
  now?: () => number;
}

/**
 * proposal: the review job drafts what people's feedback asks for. A draft changes nothing: a person
 * approves it in the web application.
 */
export function proposalTool(deps: ProposalToolDeps): ToolDefinition {
  const now = deps.now ?? Date.now;
  return {
    name: "proposal",
    label: "Proposals",
    description: [
      "Draft what people's feedback asks for. A draft changes nothing: a person reads it and approves or dismisses it on the Feedback page. Each draft rests on the feedback rows that show the problem (feedback, the numbers from feedback action=list) and says why.",
      "- lesson: one line (text, at most 200 characters) of how to work, for a scope: all (every Studio job and every name), names (every name in game), job:chat, job:story, job:arc, name:<name>, or name:<name>:<tool>. One behaviour, said short, with no character's name: a fact about the world belongs in the canon, not in a lesson.",
      "- prompt: the whole text of a new version of one prompt (slot: name:<name> or job:<job>), written from the version that is live now (action=live shows it). At most 8000 characters. A person makes it live after reading the difference.",
      "- issue: a title and a body for the product's repository, when the problem is in the product (a tool, a limit, a page) and no lesson or prompt can fix it. Every character name and the server's name are replaced with placeholders before it is kept. Nothing is sent: a person files it from their own browser.",
      "- live: the live text of a prompt slot and the active lessons of its scope, to write from.",
      `- list: the drafts of this review. At most ${REVIEW_PROPOSALS_MAX} drafts in one review: draft what several rows show, not one for each row.`,
      "A limit of a mode (what it may do, who it acts on, what waits for a person) cannot be changed by a lesson or a prompt: a problem with a limit is an issue.",
    ].join("\n"),
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["lesson", "prompt", "issue", "live", "list"] },
        text: { type: "string", description: "lesson: the line. prompt: the whole new text." },
        scope: { type: "string", description: "lesson: all, names, job:story, name:support or name:support:ticket." },
        slot: { type: "string", description: "prompt, live: the prompt's slot, such as name:support or job:story." },
        title: { type: "string", description: "issue: the title, one line." },
        body: { type: "string", description: "issue: the body: what people saw, what was expected, which feedback shows it." },
        why: { type: "string", description: "lesson, prompt, issue: what in the feedback this answers, one line for the person who decides." },
        feedback: { type: "array", items: { type: "integer", minimum: 1 }, description: "lesson, prompt, issue: the feedback rows it rests on, such as [12, 15]." },
      },
    },
    async execute(_id, p) {
      try {
        const s = await deps.store();
        const run = await running(s);
        const at = new Date(now()).toISOString();
        const by = callerNow()?.agent?.name ?? callerNow()?.role ?? REVIEWER;
        if (p.action === "list") {
          const drafts = await s.listProposals(run ? { run: run.n } : { states: ["draft"] });
          return textResult(drafts.length ? drafts.map(proposalLine).join("\n") : "no drafts yet.");
        }
        if (p.action === "live") {
          const slot = typeof p.slot === "string" ? p.slot.trim().toLowerCase() : "";
          if (!isSlot(slot) && !isNameSlot(slot)) throw new ProposalProblem("slot: name:<name> (a name answered here) or job:chat, job:story, job:arc");
          const live = liveOf(await s.settings(), slot);
          const version = live ? await s.getPromptVersion(slot, live.version) : undefined;
          const lessons = (await s.listLessons({ states: ["active"] })).filter((l) => l.scope === "all" || l.scope === slot || (slot.startsWith("name:") && (l.scope === "names" || l.scope.startsWith(`${slot}:`))));
          return textResult(
            [
              version ? `${slot}: version ${version.version} is live. Its text:` : `${slot}: the built-in prompt is live (version 0). Write a new version from it as you know it: a person reads the difference before it is made live.`,
              ...(version ? [version.text] : []),
              lessons.length ? `Active lessons of its scope:\n${lessons.map((l) => `${l.n}. (${l.scope}) ${l.text}`).join("\n")}` : "No active lesson of its scope.",
            ].join("\n"),
          );
        }
        if (!run) throw new ProposalProblem("no review is running: a proposal is drafted in a review a person asked for (Review on the Feedback page)");
        const ids = new Set((await open(s, run.scope)).map((f) => f.n));
        const feedback = feedbackArg(p.feedback, ids);
        const why = whyArg(p.why);
        if ((await s.listProposals({ run: run.n, limit: REVIEW_PROPOSALS_MAX + 1 })).length >= REVIEW_PROPOSALS_MAX) throw new ProposalProblem(`this review has drafted ${REVIEW_PROPOSALS_MAX} proposals, the most one review may: stop here and say what you drafted`);
        const known = (await s.characters()).map((c) => c.player);
        if (p.action === "lesson") {
          if (!isScope(p.scope)) throw new ProposalProblem("scope: all, names, job:chat, job:story, job:arc, name:<name> or name:<name>:<tool>");
          const l = checkLesson(p.text, p.scope, known);
          const made = await s.addProposal({ kind: "lesson", scope: l.scope, text: l.text, why, feedback, run: run.n, by }, at);
          return textResult(`proposal ${made.n} drafted: a lesson for ${l.scope}. A person approves or dismisses it on the Feedback page.`);
        }
        if (p.action === "prompt") {
          const slot = typeof p.slot === "string" ? p.slot.trim().toLowerCase() : "";
          if (!isSlot(slot) && !isNameSlot(slot)) throw new ProposalProblem("slot: name:<name> (a name answered here) or job:chat, job:story, job:arc");
          const text = checkPromptText(p.text);
          const live = liveOf(await s.settings(), slot);
          const made = await s.addProposal({ kind: "prompt", scope: slot, text, base: live?.version ?? 0, why, feedback, run: run.n, by }, at);
          return textResult(`proposal ${made.n} drafted: a new version of ${slot}, written from ${live ? `version ${live.version}` : "the built-in one"}. A person reads the difference and approves it; making it live is their second step.`);
        }
        if (p.action === "issue") {
          const raw = checkIssue(p.title, p.body);
          const title = stripNames(raw.title, known, deps.serverName?.());
          const body = stripNames(raw.body, known, deps.serverName?.());
          const made = await s.addProposal({ kind: "issue", scope: "product", title, text: body, why, feedback, run: run.n, by }, at);
          return textResult(`proposal ${made.n} drafted: an issue "${title}". Character names and the server's name were replaced with placeholders. Nothing was sent: a person files it from their own browser.`);
        }
        return textResult(`${ERROR_PREFIX}action: lesson, prompt, issue, live or list`);
      } catch (e) {
        if (e instanceof LessonProblem) return failed(new ProposalProblem(e.message));
        return failed(e);
      }
    },
  };
}
