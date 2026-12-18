/**
 * Approvals for this driver (packages/core/mode-approvals.ts holds them for every driver, and
 * packages/core/approvals.ts has the rules), bound to this driver's modes (roles.ts) and its desk
 * of support tickets, whose plans are approved as a whole.
 */
import type { ApprovalPolicy, Approvals } from "../../packages/core/approvals.js";
import type { McpOptions } from "../../packages/core/mcp.js";
import { approvalToolIn, withModeApprovals } from "../../packages/core/mode-approvals.js";
import { hoursIn, roleContext } from "../../packages/core/modes.js";
import { sharedStore, type Approval } from "../../packages/core/store.js";
import type { ToolDefinition } from "../../packages/core/tool.js";
import { changesSomething } from "./changes.js";
import { policyFrom } from "./modes.js";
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
): { options: McpOptions; approvals: Approvals; tickets: TicketDesk; whenDecided: (fn: (a: Approval, by: string) => Promise<unknown>) => void } {
  const made = withModeApprovals(BOOK, options, settings, {
    ...(now ? { now } : {}),
    context,
    plans: ({ approvals, view }) => openDesk(settings, { store: () => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings), approvals, view, now, context }),
  });
  return { options: made.options, approvals: made.approvals, tickets: made.plans as TicketDesk, whenDecided: made.whenDecided };
}
