/**
 * Approvals for this driver (packages/core/mode-approvals.ts holds them for every driver, and
 * packages/core/approvals.ts has the rules), bound to this driver's modes (roles.ts) and its desk
 * of support tickets, whose plans are approved as a whole.
 */
import type { ApprovalPolicy, Approvals, Caller } from "../../packages/core/approvals.js";
import type { McpOptions } from "../../packages/core/mcp.js";
import { approvalToolIn, withModeApprovals } from "../../packages/core/mode-approvals.js";
import { hoursIn, roleContext } from "../../packages/core/modes.js";
import { sharedStore, type Approval } from "../../packages/core/store.js";
import type { ToolDefinition } from "../../packages/core/tool.js";
import { changesSomething } from "./changes.js";
import { policyFrom } from "./modes.js";
import { findName, onList } from "../../packages/core/route.js";
import { OPERATOR_ROLE, roleIn, roleView } from "../../packages/core/roles.js";
import { Refusal } from "./parse.js";
import { BOOK, type RoleContext } from "./roles.js";
import { openDesk, type TicketDesk } from "./tickets.js";
import type { NgeSettings } from "./server.js";

export { changesSomething };

type ApprovalSettings = Pick<NgeSettings, "approvalPolicy" | "approvalHours" | "testCharacters" | "protectedCharacters" | "databaseUrl" | "storyFile">;

/** A role's policy from the settings file, or its built-in one: what stands until a person saves another on the Agents page. */
export function policyOf(settings: Pick<NgeSettings, "approvalPolicy">, role: string): ApprovalPolicy {
  return policyFrom(settings, role).policy;
}

/** How long a role's approval waits: its own entry (under its name or one it had before), or the one for every role. */
export function hoursOf(settings: Pick<NgeSettings, "approvalHours">, role: string): number {
  return hoursIn(BOOK, settings, role);
}

/** approval: an agent reads how its parked calls stand. It cannot decide one. */
export function approvalTool(settings: ApprovalSettings, now: () => number = Date.now): ToolDefinition {
  return approvalToolIn(BOOK, settings, now);
}

/**
 * The server with approvals switched on. `options` is the whole server (the developer's view);
 * the returned options park what needs a person, and `approvals` is what the data API decides with.
 * `tickets` is the desk of the support tickets, whose plans are approved here as a whole.
 */
export function withApprovals(
  options: McpOptions,
  settings: ApprovalSettings,
  now?: () => number,
  context: RoleContext = roleContext(settings),
): { options: McpOptions; approvals: Approvals; tickets: TicketDesk; refreshStoryCaller: (saved: Caller, signal?: AbortSignal) => Promise<Caller>; whenDecided: (fn: (a: Approval, by: string) => Promise<unknown>) => void } {
  const made = withModeApprovals(BOOK, options, settings, {
    ...(now ? { now } : {}),
    context,
    plans: ({ approvals, view }) => openDesk(settings, { store: () => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings), approvals, view, now, context }),
  });
  async function refreshStoryCaller(saved: Caller, signal?: AbortSignal): Promise<Caller> {
    const store = await sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);
    const agent = saved.agent && await store.getAgent(saved.agent.id);
    if (saved.agent && (!agent || agent.off || agent.revoked)) throw new Refusal(`the agent ${saved.agent.name} is unavailable`);
    const role = roleIn(BOOK, agent?.role ?? saved.role);
    if (!role && (agent || saved.role !== OPERATOR_ROLE)) throw new Refusal("the role that queued the story is unavailable");
    const view = role ? roleView(BOOK, made.options, role, context) : made.options;
    if (!view.tools.some((tool) => tool.name === "story")) throw new Refusal("the current role cannot start stories");
    const turn = saved.turn === undefined ? undefined : await store.getTurn(saved.turn);
    if (saved.turn !== undefined && !turn) throw new Refusal("the turn that queued the story is no longer kept");
    const team = turn?.asked === true && onList(findName(await store.tellNames(), turn.name), turn.player);
    const name = role?.name ?? OPERATOR_ROLE;
    const why = await view.limits?.("story", saved.args, signal, {
      role: name, person: saved.person, asker: turn?.player ?? saved.asker, turn: turn?.n, asked: turn?.asked ?? saved.asked, team,
    });
    if (why) throw new Refusal(why);
    const policy = await made.approvals.policy(name);
    if (policy === "all" && saved.person === undefined) throw new Refusal("the current policy requires approval for every change");
    const autonomy = policy === "autonomous" && saved.person === undefined
      ? await view.approvals?.autonomy?.(name, "story", saved.args)
      : undefined;
    return { ...saved, role: name, policy, autonomy, asker: turn?.player ?? saved.asker, asked: turn?.asked ?? saved.asked, agent: agent ? { id: agent.id, name: agent.name } : undefined };
  }

  return { options: made.options, approvals: made.approvals, tickets: made.plans as TicketDesk, refreshStoryCaller, whenDecided: made.whenDecided };
}
