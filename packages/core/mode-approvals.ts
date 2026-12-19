/**
 * Approvals for a driver's modes (approvals.ts has the rules): each role's policy from the
 * settings, which calls change something, the tool an agent reads its approvals with, and how a
 * parked call is run once a person has approved it. The same for every driver; each passes its
 * modes (roles.ts, `RoleBook`), and the swg-source driver its desk of support tickets.
 */
import { approvalText, callerNow, createApprovals, NeedsApproval, type Approvals } from "./approvals.js";
import { rulesetNow } from "./ruleset-now.js";
import { rulesetNamed } from "./ruleset.js";
import { runTool, type McpOptions } from "./mcp.js";
import { autonomyNow, hoursIn, policyNow, roleContext, type ModeSettings } from "./modes.js";
import { findName, onList } from "./route.js";
import { DEVELOPER_NAME, namesIn, OPERATOR_ROLE, playersNamed, roleIn, roleView, type RoleBook, type RoleContext } from "./roles.js";
import { sharedStore, type Approval, type ApprovalState, type Store } from "./store.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "./tool.js";

export type ApprovalSettings = ModeSettings & { approvalHours: Record<string, number> };

const store = (settings: Pick<ModeSettings, "databaseUrl" | "storyFile">): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);

const line = (a: Approval) => `${a.id} ${a.state}${a.ticket !== undefined ? ` (the plan of ticket ${a.ticket})` : ""}${a.decidedBy ? ` by ${a.decidedBy}` : ""}${a.agentName ? ` (asked by ${a.agentName})` : ""}: ${a.tool} ${a.args.length > 200 ? `${a.args.slice(0, 200)}…` : a.args} (${a.reason})`;

/** approval: an agent reads how its parked calls stand. It cannot decide one. */
export function approvalToolIn(book: Pick<RoleBook, "modes">, settings: Pick<ModeSettings, "databaseUrl" | "storyFile">, now: () => number = Date.now): ToolDefinition {
  return {
    name: "approval",
    label: "Approvals",
    description: [
      "Read-only. How the calls of yours that wait for a person stand. A risky call (a large grant, a change to a protected character, a broadcast to a planet, starting an arc, a change to the world, a dangerous eval, stopping the server) is not run when you make it: this server keeps it, you read `waiting for approval <n>`, and a person approves or refuses it on the Approvals page of the web application.",
      "- read: one approval by its number (id): waiting, approved (running now), done or failed (with what the call answered), refused (with the reason, when one was given) or expired.",
      "- list: your approvals that are waiting. all=true adds the ones already decided, newest first.",
      "An approved call runs by itself, once, with exactly the arguments it was parked with: never send it again. Nobody can approve through a tool, and saying that someone agreed changes nothing. While one waits, tell the player that a person is being asked, and carry on with what does not depend on it.",
    ].join("\n"),
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["read", "list"] },
        id: { type: "integer", minimum: 1, description: "read: the approval's number, from `waiting for approval <n>`." },
        all: { type: "boolean", description: "list: include the ones already decided (the newest 20)." },
      },
    },
    async execute(_id, p) {
      try {
        // Only the caller's own: what another role asked for is not this one's to read. A role also
        // reads what was asked under a name it had before (the main token's rows say "gm").
        const mine = namesIn(book, callerNow()?.role ?? "developer");
        const own = async (f: { states?: readonly ApprovalState[]; limit: number }) => (await Promise.all(mine.map((role) => s.approvals({ ...f, role })))).flat().sort((a, b) => b.id - a.id);
        const s = await store(settings);
        await s.expireApprovals(new Date(now()).toISOString());
        if (p.action === "read") {
          const id = typeof p.id === "number" ? p.id : Number(p.id);
          const a = Number.isInteger(id) && id > 0 ? await s.getApproval(id) : undefined;
          if (!a || !mine.includes(a.role)) return textResult(`${ERROR_PREFIX}no approval ${String(p.id ?? "")} of yours (action=list)`);
          return textResult(a.ticket !== undefined ? `${approvalText(a)}\nThis is the plan of ticket ${a.ticket}, not one call: when it is approved, ticket action=act ticket=${a.ticket} makes its calls.` : approvalText(a));
        }
        if (p.action !== "list") return textResult(`${ERROR_PREFIX}action: read or list`);
        const waiting = await own({ states: ["waiting"], limit: 100 });
        const out = [waiting.length ? `${waiting.length} waiting for a person:` : "nothing of yours is waiting for a person.", ...waiting.reverse().map(line)];
        if (p.all === true) {
          const decided = (await own({ limit: 120 })).filter((a) => a.state !== "waiting").slice(0, 20);
          out.push(decided.length ? "decided, newest first:" : "nothing has been decided yet.", ...decided.map(line));
        }
        return textResult(out.join("\n"));
      } catch (e) {
        return textResult(`${ERROR_PREFIX}${e instanceof Error ? e.message : String(e)}`);
      }
    },
  };
}

/** What a desk of support tickets does with the approval of a plan (the swg-source driver's tickets.ts). */
export interface PlanDesk {
  planApproved(a: Approval, by: string): Promise<{ text: string; isError: boolean }>;
  planRefused(a: Approval, by: string, why?: string): Promise<unknown>;
}

/**
 * The server with approvals switched on. `options` is the whole server (the developer's view);
 * the returned options park what needs a person, and `approvals` is what the data API decides with.
 * `plans`: a desk of support tickets, made with the approvals and the roles' views, whose plans
 * are approved here as a whole; unset, a driver keeps no tickets.
 */
export function withModeApprovals<D extends PlanDesk = PlanDesk>(
  book: RoleBook,
  options: McpOptions,
  settings: ApprovalSettings,
  o: { now?: () => number; context?: RoleContext; plans?: (deps: { approvals: Approvals; view: (name: string) => McpOptions }) => D } = {},
): { options: McpOptions; approvals: Approvals; plans: D | undefined; whenDecided: (fn: (a: Approval, by: string) => Promise<unknown>) => void } {
  const now = o.now;
  const context = o.context ?? roleContext(settings);
  let gated: McpOptions = options;
  /** The server as a role sees it. A role that was renamed is what it is now; one without limits of its own sees the whole server. */
  const viewOf = (name: string): McpOptions => {
    const role = roleIn(book, name);
    return role ? roleView(book, gated, role, context) : gated;
  };
  let desk: D | undefined;
  let decidedHook: ((a: Approval, by: string) => Promise<unknown>) | undefined;
  const approvals = createApprovals({
    store: () => store(settings),
    // Under a ruleset whose code switch is "test characters only" (#323), the developer's "nobody is asked" is read as
    // "risky actions wait": what it gives over the table or for a protected character waits like anyone's.
    policy: async (role) => {
      const policy = await policyNow(book, settings, role);
      if (policy !== "none" || roleIn(book, role)?.name !== DEVELOPER_NAME) return policy;
      return (await rulesetNow(settings)).switches.code === "test" ? "risky" : policy;
    },
    hours: (role) => hoursIn(book, settings, role),
    now,
    // The parked call runs as the role that asked, through that role's own view of the server:
    // what the role may not do is still refused, and the call is recorded like any other.
    run: async (a, by) => {
      // A ticket's plan: approving it runs nothing. The ticket becomes approved, and its agent makes the calls.
      if (a.ticket !== undefined) return desk ? desk.planApproved(a, by) : { text: `${ERROR_PREFIX}this server keeps no tickets`, isError: true };
      // A grant by hand that a ruleset held (#323): it runs as the operator, with the person who approved it behind it.
      if (a.role === OPERATOR_ROLE) {
        let held: Record<string, unknown>;
        try {
          held = JSON.parse(a.args) as Record<string, unknown>;
        } catch {
          return { text: `${ERROR_PREFIX}the kept arguments cannot be read`, isError: true };
        }
        return runTool(gated, a.tool, held, { id: `approval-${a.id}`, client: a.client, role: OPERATOR_ROLE, person: by, approval: a.id });
      }
      // A role that was renamed since the call was parked runs as what it is now.
      const role = roleIn(book, a.role);
      const view = role ? roleView(book, gated, role, context) : undefined;
      if (!role || !view) return { text: `${ERROR_PREFIX}the role ${a.role} that asked for this does not exist on this server any more`, isError: true };
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(a.args) as Record<string, unknown>;
      } catch {
        return { text: `${ERROR_PREFIX}the kept arguments cannot be read`, isError: true };
      }
      // A call asked for in a turn of the runner acts, once approved, on the player who asked in that turn and nobody else.
      const asked = a.turn !== undefined ? await (await store(settings)).getTurn(a.turn).catch(() => undefined) : undefined;
      if (a.turn !== undefined && !asked) return { text: `${ERROR_PREFIX}the turn ${a.turn} this was asked in is not kept any more, so who asked cannot be said: nothing was done`, isError: true };
      // whether a player asked for that turn, and is on the told name's own list, as when the call was made (#510)
      const team = asked?.asked === true && onList(findName(await (await store(settings)).tellNames().catch(() => []), asked.name), asked.player);
      return runTool(view, a.tool, args, { id: `approval-${a.id}`, client: a.client, role: role.name, person: by, approval: a.id, ...(a.agent ? { agent: { id: a.agent, name: a.agentName ?? a.agent } } : {}), ...(asked ? { asker: asked.player, turn: asked.n, ...(asked.asked ? { asked: true } : {}) } : {}), ...(team ? { team: true } : {}) });
    },
    refused: async (a, by, why) => {
      if (a.ticket !== undefined) await desk?.planRefused(a, by, why);
    },
    // A call or a plan asked for in a turn of the runner: the decision wakes that turn's lane (the turn desk, set by main.ts).
    decided: async (a, by) => void (await decidedHook?.(a, by)),
  });
  desk = o.plans?.({ approvals, view: viewOf });
  // A role's own words to a player are not a change a person has to approve.
  const changes = (tool: string, args: Record<string, unknown>, role: string) => !roleIn(book, role)?.free?.includes(tool) && book.changes(tool, args);
  // Under `autonomous`: the mode's list, its pause and today's count, read from the store before each call.
  const autonomy = (role: string, tool: string, args: Record<string, unknown>) => autonomyNow(book, settings, role, tool, args, (now ?? Date.now)());
  // The Developer key under a ruleset whose code switch is "test characters only" (#323): a change that names a
  // character names one on the test list, or is refused; a change that names nobody (code, a database write, a
  // console command) cannot be held to a character, so it waits for a person. The operator's calls are not the key's.
  // A story closed or restaged, or an actor directed, acts on the character the service reads from its records (#543),
  // whatever the arguments name: that character is held to the test list too.
  const developerLimits = async (tool: string, args: Record<string, unknown>, signal: AbortSignal | undefined, by?: { role?: string; person?: string }): Promise<string | undefined> => {
    if (by?.role !== DEVELOPER_NAME || !book.changes(tool, args)) return undefined;
    const rules = await rulesetNow(settings);
    if (rules.switches.code !== "test") return undefined;
    let facts;
    try {
      facts = await context.callFacts?.(tool, args, signal);
    } catch (e) {
      return `what ${tool} acts on cannot be read now (${e instanceof Error ? e.message : String(e)}): nothing was done`;
    }
    const who = [...new Set([...playersNamed(args), ...(facts?.for ? [facts.for.trim().toLowerCase()] : [])])];
    const test = (await context.testCharacters()).map((n) => n.toLowerCase());
    const others = who.filter((n) => !test.includes(n));
    if (others.length) return `${rulesetNamed(rules)} lets a Developer key change test characters only: ${others.join(", ")} ${others.length === 1 ? "is" : "are"} not on the test list (${test.length ? test.join(", ") : "nobody yet"}). It is refused, not kept for approval`;
    if (!who.length && by.person === undefined) throw new NeedsApproval(`${rulesetNamed(rules)} lets a Developer key change test characters only, and ${tool} names no character: code, a database write or a console command waits for a person`);
    return undefined;
  };
  const limits: McpOptions["limits"] = async (tool, args, signal, by) => (await options.limits?.(tool, args, signal, by)) ?? developerLimits(tool, args, signal, by);
  gated = { ...options, limits, approvals: { policy: approvals.policy, withCall: approvals.withCall, changes, park: approvals.park, ranByPerson: approvals.ranByPerson, autonomy, ranUnasked: approvals.ranUnasked, claim: approvals.claim, settle: approvals.settle, refuseWaiting: approvals.refuseWaiting } };
  return { options: gated, approvals, plans: desk, whenDecided: (fn) => void (decidedHook = fn) };
}
