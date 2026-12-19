/**
 * Approvals: a risky action waits for a person.
 *
 * A tool does not take anyone's word that "the owner said yes". Where it used to ask for that
 * argument it now calls `needsApproval(reason)`. What happens then depends on who is calling,
 * which the tool cannot be told by its arguments: `runTool` (mcp.ts) sets the caller for the
 * length of the call.
 *
 *   - An agent: the call stops there, before anything is sent to the game. The service keeps it
 *     (the store's `approval` table) and the agent reads "waiting for approval 17".
 *   - A person (the operator in the web application, or the run of a call a person approved):
 *     the call goes on, and the reason is noted for the record.
 *   - The service itself, doing what approved content says (a story's steps, a phase's rewards):
 *     the call goes on. Code says so with `asService`.
 *   - Nobody (a call that came through neither): it stops. Forgetting to say who calls is safe.
 *
 * No I/O here but the store.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { autonomyBy } from "./autonomy.js";
import type { Approval, ApprovalFilter, ApprovalTx, Store } from "./store.js";

/**
 * What of a role's calls waits for a person: nothing (the developer's and QA's only); the held
 * reasons and the risky ones that are not on the mode's list of what it may do alone
 * (`autonomous`); every risky and held reason; or every call that changes something.
 */
export const APPROVAL_POLICIES = ["none", "autonomous", "risky", "all"] as const;
export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];
export const APPROVAL_POLICY_DEFAULT: ApprovalPolicy = "risky";
/** How long a waiting approval can still be approved. */
export const APPROVAL_HOURS_DEFAULT = 24;
/** Most approvals one role can have waiting: an agent that keeps asking does not bury the page. */
export const APPROVALS_WAITING_MAX = 50;
/** Longest arguments (as JSON) that are parked. */
export const APPROVAL_ARGS_MAX = 64 * 1024;

/** Thrown where a call must wait for a person. `runTool` parks the call; nothing else should catch it. */
export class NeedsApproval extends Error {
  constructor(readonly reason: string) {
    super(`this needs a person's approval: ${reason}`);
    this.name = "NeedsApproval";
  }
}

/** An agent as a call carries it: the id the records keep, and the name a person reads. */
export interface AgentRef {
  id: string;
  name: string;
}

/** Who is behind the call that is running. */
export interface Caller {
  tool: string;
  args: Record<string, unknown>;
  role: string;
  client: string;
  /** The agent whose token the call came with. Unset for a token of the server's configuration, and for a person. */
  agent?: AgentRef;
  /** The role's policy. */
  policy: ApprovalPolicy;
  /** A person stands behind this run: the operator acting themselves, or whoever approved the parked call. */
  person?: string;
  /** The parked call this is the run of, when a person approved one. */
  approval?: number;
  /** The reasons that would have parked this call, had a person not stood behind it. */
  passed: string[];
  /** Stable identities of held reasons whose displayed numbers can change. */
  reasonKeys?: Record<string, readonly string[]>;
  /**
   * Under the policy `autonomous`: whether this call may pass its risky reasons with nobody asked
   * (on the mode's list, inside its counts, not paused), as the service decided before it ran.
   */
  autonomy?: { ok: true } | { ok: false; why: string };
  /** The risky reasons this call passed by the mode's autonomy: it is recorded as ran without asking. */
  unasked?: string[];
  /**
   * The player whose tell started the turn this call is made in (packages/core/turns.ts), lower
   * case. Only a turn's token sets it: the service then holds that the call acts on this player only.
   */
  asker?: string;
  /** The turn this call is made in. */
  turn?: number;
  /**
   * That turn was started by the asker's own tell, or continues one (#510): the asker asked. Only the service sets it;
   * a turn the game or the clock started has an asker who asked for nothing.
   */
  asked?: boolean;
}

const current = new AsyncLocalStorage<Caller | "service">();

/** Run `work` as this caller. Everything it awaits sees the caller. */
export function asCaller<T>(caller: Caller, work: () => T): T {
  return current.run(caller, work);
}

/**
 * Run `work` as the service itself: what it does was approved before it began (a story a person
 * approved, a reward of a phase of an approved arc) and is not asked about again.
 */
export function asService<T>(work: () => T): T {
  return current.run("service", work);
}

/** Run `work` with a person behind it, outside a tool call: for tests and for scripts a person runs. */
export function asPerson<T>(person: string, work: () => T): T {
  return current.run({ tool: "", args: {}, role: person, client: "", policy: APPROVAL_POLICY_DEFAULT, person, passed: [] }, work);
}

/** The caller of the running call; undefined for the service and outside any call. */
export function callerNow(): Caller | undefined {
  const c = current.getStore();
  return c === "service" ? undefined : c;
}

/** Whether the running work is the service's own (inside `asService`): nobody is asked about it. */
export function isService(): boolean {
  return current.getStore() === "service";
}

/**
 * This action is risky: it goes on with a person behind it, under the policy `none`, or under
 * `autonomous` when the mode may make this call alone (it is then recorded as ran without asking).
 * Call it before anything is sent to the game. `reason` is read by the person who decides: say
 * what is risky about it. A reason that touches the economy, a protected character or everyone on
 * a planet is not risky but held: `needsPerson`.
 */
export function needsApproval(reason: string): void {
  const c = current.getStore();
  if (c === "service") return;
  if (c && (c.person !== undefined || c.policy === "none")) {
    c.passed.push(reason);
    return;
  }
  if (c?.policy === "autonomous" && c.autonomy?.ok) {
    (c.unasked ??= []).push(reason);
    return;
  }
  throw new NeedsApproval(c?.policy === "autonomous" && c.autonomy && !c.autonomy.ok ? `${reason}; it waits because ${c.autonomy.why}` : reason);
}

/**
 * This action is held: it goes on only with a person behind it (or under the developer's and QA's
 * `none`), whatever else the mode's policy waives. The economy (the reward table, the budgets, the
 * caps), a protected character, an arc's start and end, a change to the world by hand, anything
 * every player on a planet sees, the stop switch, a restart and a dangerous eval are held.
 */
export function needsPerson(reason: string, keys?: readonly string[]): void {
  const c = current.getStore();
  if (c === "service") return;
  if (c && (c.person !== undefined || c.policy === "none")) {
    c.passed.push(reason);
    if (keys) (c.reasonKeys ??= {})[reason] = keys;
    return;
  }
  throw new NeedsApproval(reason);
}

/**
 * Held for a person under EVERY policy (#566), the developer's and QA's `none` included: it goes on only with a person
 * behind it (the operator acting, or whoever approved the parked call), or in the service's own run. For what no mode
 * may do alone whatever its policy: creatures that drop their own loot while the ruleset holds caps.
 */
export function needsAPerson(reason: string, keys?: readonly string[]): void {
  const c = current.getStore();
  if (c === "service") return;
  if (c && c.person !== undefined) {
    c.passed.push(reason);
    if (keys) (c.reasonKeys ??= {})[reason] = keys;
    return;
  }
  throw new NeedsApproval(reason);
}

/**
 * Is the running call a character's request for itself (#511): made in a turn that character's own tell started (or an
 * answer that continues one), on that character? The guard of protected characters asks it. A protected character is
 * guarded against others, another player's request or an agent acting with nobody asking; what it asks for itself is
 * held by the ruleset's switch "What a player may ask for themselves", as anyone's is, before the tool runs
 * (packages/core/roles.ts). Who asked is the service's to say, from the game's own record of the tell
 * (packages/core/turns.ts), never from the text of a call.
 */
export function ownRequest(player: string): boolean {
  const c = current.getStore();
  if (c === undefined || c === "service" || c.asked !== true || c.asker === undefined) return false;
  return c.asker.trim().toLowerCase() === player.trim().toLowerCase();
}

/** A problem a person or an agent can fix: no such approval, already decided. */
export class ApprovalProblem extends Error {}

export interface ApprovalCall {
  tool: string;
  args: Record<string, unknown>;
  role: string;
  client: string;
  agent?: AgentRef;
  /** The turn of the runner the call was made in (runTool sets it from the turn's token). */
  turn?: number;
}

export interface ApprovalsOptions {
  store: () => Promise<Store>;
  /** A role's policy, as it stands now. */
  policy: (role: string) => ApprovalPolicy | Promise<ApprovalPolicy>;
  /** How many hours a role's waiting approval can still be approved. */
  hours: (role: string) => number;
  /**
   * Run a parked call, as the role that asked and with the person who approved behind it. It must
   * go the way every call goes (`runTool`), so it is guarded and recorded.
   */
  run: (approval: Approval, by: string) => Promise<{ text: string; isError: boolean }>;
  /** Told when a person refused an approval, after it was recorded. A ticket's plan uses it to move its ticket. */
  refused?: (approval: Approval, by: string, why?: string) => Promise<void>;
  /** Told when a person approved (after the call ran) or refused an approval: a turn that asked for it is woken (issue #211). Never fails the decision. */
  decided?: (approval: Approval, by: string) => Promise<void>;
  now?: () => number;
}

export interface Approvals {
  policy(role: string): ApprovalPolicy | Promise<ApprovalPolicy>;
  /** Run identical agent calls one at a time, including the gap between claim and park or settle. */
  withCall<T>(call: ApprovalCall, run: () => Promise<T>): Promise<T>;
  /** Keep a call for a person (after `claim`, with what it claimed). Returns what the agent reads. */
  park(call: ApprovalCall, reason: string, claimed?: Claim): Promise<string>;
  /**
   * Keep a call, or a ticket's plan, for a person. Returns the approval: the one already waiting when the same was asked
   * before for the same reason, or the new one. Not waiting when a person decided the one it would have replaced first.
   */
  ask(call: ApprovalCall, reason: string, claimed?: Claim): Promise<Approval>;
  /** Record a risky call a person made themselves: it ran at once. */
  ranByPerson(call: ApprovalCall, person: string, reasons: readonly string[], result: { text: string; isError: boolean }): Promise<void>;
  /** Record a risky call that ran without asking, by its mode's autonomy: the Approvals page lists it, and the counts read it. */
  ranUnasked(call: ApprovalCall, reasons: readonly string[], result: { text: string; isError: boolean }): Promise<void>;
  /**
   * Before an agent's call runs: the approvals of the same call (`callKey`) that wait are claimed, closed so that no
   * person can approve them any more, in one conditional step each. A call a person approved and that is running now, or
   * one a person decided while it was claimed, is the person's decision: `decided`, and the call is not run again.
   */
  claim(call: ApprovalCall): Promise<Claim>;
  /** The claimed call ran (or failed) under the rules in force now: each claimed approval says so, and stays closed. */
  settle(call: ApprovalCall, claim: Claim, result: { text: string; isError: boolean }): Promise<void>;
  /**
   * Preflight refused this call: every waiting approval of the same call is closed with the refusal, oldest first,
   * so none stays on the Approvals page for a call the rules in force now refuse.
   */
  refuseWaiting(call: ApprovalCall, why: string): Promise<void>;
  get(id: number): Promise<Approval | undefined>;
  list(filter?: ApprovalFilter): Promise<Approval[]>;
  /** A person says yes: the parked call runs now, once, with its parked arguments. */
  approve(id: number, by: string): Promise<Approval>;
  /** A person says no: it never runs. */
  refuse(id: number, by: string, why?: string): Promise<Approval>;
  /** Expire what has waited too long. */
  sweep(): Promise<number>;
  /** At start: a call that was running when the service stopped is marked failed. It is never run again. */
  recover(): Promise<number>;
}

/** Why a waiting call of a withdrawn agent is not run. */
export function withdrawnText(a: Pick<Approval, "id" | "agent" | "agentName" | "agentWithdrawn">): string {
  return `approval ${a.id} was asked for by the agent ${a.agentName ?? a.agent ?? "?"}, whose token was withdrawn at ${a.agentWithdrawn ?? "?"}: it is not run. Refuse it, or let it expire`;
}

/** Who closes a waiting approval the rules no longer ask for (`Store.closeApproval`): the service, never a person. */
export const APPROVAL_CLOSER = "the service";

/** Arguments in one form whatever the order their keys came in: keys sorted, at every depth. Two calls match by it. */
export function canonicalArgs(value: unknown): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]));
    return v;
  };
  return JSON.stringify(sorted(value)) ?? "null";
}

/** Whether arguments kept as JSON are these, in canonical form. */
const sameArgs = (kept: string, canonical: string): boolean => {
  try {
    return canonicalArgs(JSON.parse(kept)) === canonical;
  } catch {
    return kept === canonical;
  }
};

/** The lock's name of one call: its role, tool, agent and canonical arguments. */
export const callKey = (call: Pick<ApprovalCall, "role" | "tool" | "agent" | "args">): string => `approval:${JSON.stringify([call.role, call.tool, call.agent?.id ?? "", canonicalArgs(call.args)])}`;

/** What `claim` came to: the approvals it closed (each with the words it closed it with), or a person's decision. */
export type Claim = { claimed: Array<{ id: number; reason: string; said: string }> } | { decided: Approval };

/** What the agent reads when its call is not run because a person decided the same call first. */
export function decidedFirstText(a: Approval): string {
  return [`not run again: a person decided approval ${a.id} of this same call first, so it is not run by itself now.`, approvalText(a)].join("\n");
}

/** The first line of a call's answer, short: what a closed approval says the call answered. */
const firstLine = (text: string) => (text.split("\n")[0] ?? "").slice(0, 200);

/** A sentence's end, when the text has none. */
const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** What an agent reads when its call is parked. */
export function parkedText(a: Approval): string {
  return [
    `waiting for approval ${a.id}: a person has to approve this in the web application (Approvals). Nothing was done and nothing was sent to the game.`,
    `Why: ${ended(a.reason)}`,
    `Tell the player that a person is being asked; do not promise that it will happen. Do not send this call again: it runs by itself, with exactly these arguments, when a person approves it.`,
    `Read its state with approval action=read id=${a.id}. It waits until ${a.expires}.`,
  ].join("\n");
}

/** One approval as an agent reads it. */
export function approvalText(a: Approval): string {
  const head = `approval ${a.id}: ${a.state}. ${a.tool} ${a.args}`;
  const why = `Why it needs a person: ${ended(a.reason)}`;
  switch (a.state) {
    case "waiting":
      return [head, why, `Asked ${a.created}. No person has decided yet; it waits until ${a.expires}. Nothing has been done.`].join("\n");
    case "approved":
      return [head, why, `Approved by ${a.decidedBy ?? "a person"} at ${a.decidedAt ?? "?"}; it is running now.`].join("\n");
    case "refused":
      return [head, why, `Refused by ${a.decidedBy ?? "a person"} at ${a.decidedAt ?? "?"}${a.result ? `: ${ended(a.result)}` : "."} It was not done and will not be. Do not ask again unless the person asks you to.`].join("\n");
    case "expired":
      if (a.decidedBy === APPROVAL_CLOSER && a.result) return [head, why, `Closed by ${a.decidedBy} at ${a.decidedAt ?? "?"}, before anybody decided: ${ended(a.result)} It was not done under this approval.`].join("\n");
      return [head, why, `Nobody decided before ${a.expires}. It was not done. Ask again only if it is still wanted.`].join("\n");
    case "done":
      if (a.how === "autonomy") return [head, `What would have made it wait: ${ended(a.reason)}`, `Nobody was asked: it ran at ${a.decidedAt ?? "?"} by ${a.decidedBy ?? "its mode's autonomy"}. The call answered:`, a.result ?? ""].join("\n");
      return [head, why, `Approved by ${a.decidedBy ?? "a person"} at ${a.decidedAt ?? "?"} and done. The call answered:`, a.result ?? ""].join("\n");
    case "failed":
      return [head, why, `Approved by ${a.decidedBy ?? "a person"} at ${a.decidedAt ?? "?"}, but the call failed. It answered:`, a.result ?? ""].join("\n");
  }
}

export function createApprovals(o: ApprovalsOptions): Approvals {
  const calls = new Map<string, Promise<unknown>>();
  const now = o.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();

  const sweep = async () => (await o.store()).expireApprovals(iso());

  /** The approvals of this call, in these states (a ticket's plan is never one of another call's). */
  const ofCall = async (tx: Pick<ApprovalTx, "of">, call: ApprovalCall, states: Parameters<ApprovalTx["of"]>[1]) => {
    const canonical = canonicalArgs(call.args);
    return (await tx.of({ role: call.role, tool: call.tool, ...(call.agent ? { agent: call.agent.id } : {}) }, states)).filter((a) => sameArgs(a.args, canonical));
  };

  const ask: Approvals["ask"] = async (call, reason, claim) => {
    const args = JSON.stringify(call.args);
    if (args.length > APPROVAL_ARGS_MAX) throw new ApprovalProblem(`this needs a person's approval (${reason}), and its arguments are too long to keep for one`);
    const store = await o.store();
    await store.expireApprovals(iso());
    const claimed = claim && "claimed" in claim ? claim.claimed[0] : undefined;
    // One waiting approval per call: what is read here and what is written below are one step under the call's lock.
    return store.approvalsOfCall(callKey(call), async (tx) => {
      const t = iso();
      const why = reason.replace(/[.\s]+$/, "");
      const same = (await ofCall(tx, call, ["waiting"]))[0];
      // The same call asked again, for the same reason, is the same approval: an agent that retries does not fill the page.
      if (same && (same.reason === reason || same.ticket !== undefined)) {
        if (claimed) await tx.reword(claimed.id, APPROVAL_CLOSER, claimed.said, `the retry still needed a person when checked at ${t}. Approval ${same.id} asks for it. This approval was not run`, t);
        return same;
      }
      if (same) {
        // The same call, asked for another reason: the rules that asked for the waiting one no longer apply (the ruleset, a
        // policy, a budget changed). It is closed first, and only if it still waits: a person who decided it meanwhile
        // decided this call, and no new approval is made beside their decision.
        const said = `under the current rules, the retry still needed a person when checked at ${t}, for another reason (${why}). This one is not run`;
        const closed = await tx.close(same.id, APPROVAL_CLOSER, said, t);
        const was = closed ? undefined : await tx.get(same.id);
        // decided by a person (not run out of time): that decision is this call's
        if (was && was.state !== "expired") return was;
        const fresh = await addFor(tx, call, reason, await tx.waiting(call.role));
        const pointed = `under the current rules, the retry still needed a person when checked at ${t}, for another reason (${why}). Approval ${fresh.id} asks for it with that reason; this one is not run`;
        if (closed) await tx.reword(same.id, APPROVAL_CLOSER, said, pointed, t);
        if (claimed) await tx.reword(claimed.id, APPROVAL_CLOSER, claimed.said, pointed, t);
        return fresh;
      }
      // Claimed for this call a moment ago and still needed for the same reason: the same approval waits again.
      if (claimed && claimed.reason === reason && (await tx.reopen(claimed.id, APPROVAL_CLOSER, claimed.said, t))) return (await tx.get(claimed.id)) as Approval;
      const fresh = await addFor(tx, call, reason, await tx.waiting(call.role));
      if (claimed) await tx.reword(claimed.id, APPROVAL_CLOSER, claimed.said, `under the current rules, the retry still needed a person when checked at ${t}, for another reason (${why}). Approval ${fresh.id} asks for it with that reason; this one is not run`, t);
      return fresh;
    });
  };

  /** A new waiting approval of this call, unless the role has too many waiting already. */
  const addFor = async (tx: ApprovalTx, call: ApprovalCall, reason: string, waitingCount: number): Promise<Approval> => {
    if (waitingCount >= APPROVALS_WAITING_MAX) {
      throw new ApprovalProblem(`this needs a person's approval (${reason}), and ${waitingCount} approvals of yours are waiting already: no more are kept until a person has decided some (approval action=list)`);
    }
    const hours = o.hours(call.role);
    const expires = new Date(now() + hours * 60 * 60 * 1000).toISOString();
    // Asked in a turn of the runner: the decision starts a turn in that lane, and the agent tells the player.
    const turn = call.turn ?? callerNow()?.turn;
    return tx.add({ role: call.role, client: call.client, ...(call.agent ? { agent: call.agent.id } : {}), tool: call.tool, args: JSON.stringify(call.args), reason, expires, ...(turn !== undefined ? { turn } : {}) }, iso());
  };

  return {
    policy: o.policy,

    async withCall(call, run) {
      // A claim closes the waiting row until the tool runs or parks again. Another retry must
      // wait for that outcome. Each store transaction can still end before any tool work runs.
      const key = callKey(call);
      const previous = calls.get(key) ?? Promise.resolve();
      const next = previous.then(run, run);
      calls.set(key, next);
      try {
        return await next;
      } finally {
        if (calls.get(key) === next) calls.delete(key);
      }
    },

    park: async (call, reason, claimed) => {
      const a = await ask(call, reason, claimed);
      return a.state === "waiting" ? parkedText(a) : decidedFirstText(a);
    },

    ask,

    async ranByPerson(call, person, reasons, result) {
      const store = await o.store();
      const t = iso();
      await store.addApproval({ role: call.role, client: call.client, ...(call.agent ? { agent: call.agent.id } : {}), tool: call.tool, args: JSON.stringify(call.args), reason: reasons.join("; "), expires: t }, t, { state: result.isError ? "failed" : "done", by: person, result: result.text });
    },

    async claim(call) {
      const store = await o.store();
      // Most calls have no approval: they are not made to wait for the lock.
      if (!(await ofCall({ of: (c, states) => store.callApprovals(c, states) }, call, ["waiting", "approved"])).some((a) => a.ticket === undefined)) return { claimed: [] };
      return store.approvalsOfCall(callKey(call), async (tx): Promise<Claim> => {
        const live = (await ofCall(tx, call, ["waiting", "approved"])).filter((a) => a.ticket === undefined);
        // A person approved it and it runs now: that is this call, and it is not run a second time beside it.
        const running = live.find((a) => a.state === "approved");
        if (running) return { decided: running };
        const t = iso();
        const claimed: Array<{ id: number; reason: string; said: string }> = [];
        for (const a of live) {
          const said = `the retry is being checked under the current rules. This approval was closed before the retry could run`;
          if (await tx.close(a.id, APPROVAL_CLOSER, said, t)) {
            claimed.push({ id: a.id, reason: a.reason, said });
            continue;
          }
          // A person decided it between the read and the claim: their decision stands, and what was claimed waits again.
          const now = (await tx.get(a.id)) ?? a;
          if (now.state === "expired") continue;
          for (const c of claimed) await tx.reopen(c.id, APPROVAL_CLOSER, c.said, t);
          return { decided: now };
        }
        return { claimed };
      });
    },

    async settle(call, claim, result) {
      if (!("claimed" in claim) || !claim.claimed.length) return;
      const store = await o.store();
      const t = iso();
      const ran = `the retry finished at ${t}${result.isError ? " with an error" : " without waiting for approval"}. It answered: ${firstLine(result.text)}. This approval was not run`;
      await store.approvalsOfCall(callKey(call), async (tx) => {
        for (const c of claim.claimed) await tx.reword(c.id, APPROVAL_CLOSER, c.said, ran, t);
      });
    },

    async refuseWaiting(call, why) {
      const store = await o.store();
      // Most calls have no approval: they are not made to wait for the lock.
      if (!(await ofCall({ of: (c, states) => store.callApprovals(c, states) }, call, ["waiting"])).some((a) => a.ticket === undefined)) return;
      const t = iso();
      const said = `closed by a rule-profile change when checked at ${t}: ${ended(why)} This approval was not run`;
      await store.approvalsOfCall(callKey(call), async (tx) => {
        const waiting = (await ofCall(tx, call, ["waiting"])).filter((a) => a.ticket === undefined).sort((a, b) => a.created.localeCompare(b.created) || a.id - b.id);
        for (const a of waiting) await tx.close(a.id, APPROVAL_CLOSER, said, t);
      });
    },

    async ranUnasked(call, reasons, result) {
      const store = await o.store();
      const t = iso();
      await store.addApproval({ role: call.role, client: call.client, ...(call.agent ? { agent: call.agent.id } : {}), tool: call.tool, args: JSON.stringify(call.args), reason: reasons.join("; "), expires: t }, t, { state: result.isError ? "failed" : "done", by: autonomyBy(call.role), result: result.text, how: "autonomy" });
    },

    async get(id) {
      await sweep();
      return (await o.store()).getApproval(id);
    },

    async list(filter) {
      await sweep();
      return (await o.store()).approvals(filter);
    },

    async approve(id, by) {
      const store = await o.store();
      await store.expireApprovals(iso());
      const before = await store.getApproval(id);
      if (!before) throw new ApprovalProblem(`no approval ${id}`);
      // A withdrawn agent does nothing more, not even what it asked for before: its waiting calls can only be refused.
      if (before.state === "waiting" && before.agentWithdrawn) throw new ApprovalProblem(withdrawnText(before));
      // Run only by the one who wins this conditional step: a claim of the agent's same call, or another person, loses it or wins it whole.
      if (!(await store.decideApproval(id, "approved", by, iso()))) {
        const is = (await store.getApproval(id)) ?? before;
        if (is.decidedBy === APPROVAL_CLOSER && is.result) throw new ApprovalProblem(`approval ${id} was closed by the service before anybody decided: ${ended(is.result)} It cannot be approved`);
        throw new ApprovalProblem(`approval ${id} is ${is.state}, not waiting: it cannot be approved`);
      }
      let done: { text: string; isError: boolean };
      try {
        done = await o.run(before, by);
      } catch (e) {
        done = { text: `it could not be run: ${e instanceof Error ? e.message : String(e)}`, isError: true };
      }
      await store.finishApproval(id, done.isError ? "failed" : "done", done.text, iso());
      const decided = (await store.getApproval(id)) as Approval;
      await Promise.resolve(o.decided?.(decided, by)).catch(() => undefined);
      return decided;
    },

    async refuse(id, by, why) {
      const store = await o.store();
      await store.expireApprovals(iso());
      if (!(await store.getApproval(id))) throw new ApprovalProblem(`no approval ${id}`);
      if (!(await store.decideApproval(id, "refused", by, iso(), why?.trim() ? why.trim().slice(0, 500) : undefined))) {
        throw new ApprovalProblem(`approval ${id} is ${(await store.getApproval(id))?.state}, not waiting: it cannot be refused`);
      }
      const refused = (await store.getApproval(id)) as Approval;
      await o.refused?.(refused, by, why?.trim() || undefined);
      await Promise.resolve(o.decided?.(refused, by)).catch(() => undefined);
      return refused;
    },

    sweep,

    async recover() {
      return (await o.store()).failInterruptedApprovals(iso(), "the service stopped while this call ran. Whether it reached the game is not known: read the journal and the activity log before asking for it again. It is not run a second time.");
    },
  };
}
