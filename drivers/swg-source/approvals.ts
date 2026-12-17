/**
 * Approvals for this driver (packages/core/approvals.ts has the rules): each role's policy from the
 * settings, which calls change something, the tool an agent reads its approvals with, and how a
 * parked call is run once a person has approved it.
 */
import { APPROVAL_HOURS_DEFAULT, approvalText, callerNow, createApprovals, type ApprovalPolicy, type Approvals } from "../../packages/core/approvals.js";
import { runTool, type McpOptions } from "../../packages/core/mcp.js";
import { sharedStore, type Approval, type ApprovalState, type Store } from "../../packages/core/store.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "../../packages/core/tool.js";
import { changesSomething } from "./changes.js";
import { autonomyNow, policyFrom, policyNow, roleContext } from "./modes.js";
import { namesOf, roleNamed, roleOptions, type RoleContext } from "./roles.js";
import { openDesk, type TicketDesk } from "./tickets.js";
import type { NgeSettings } from "./server.js";

export { changesSomething };

type ApprovalSettings = Pick<NgeSettings, "approvalPolicy" | "approvalHours" | "testCharacters" | "protectedCharacters" | "databaseUrl" | "storyFile">;

/** A role's policy from the settings file, or its built-in one: what stands until a person saves another on the Modes page. */
export function policyOf(settings: Pick<NgeSettings, "approvalPolicy">, role: string): ApprovalPolicy {
  return policyFrom(settings, role).policy;
}

/** How long a role's approval waits: its own entry (under its name or one it had before), or the one for every role. */
export function hoursOf(settings: Pick<NgeSettings, "approvalHours">, role: string): number {
  for (const n of namesOf(role)) {
    const own = settings.approvalHours[n];
    if (own !== undefined) return own;
  }
  return settings.approvalHours.default ?? APPROVAL_HOURS_DEFAULT;
}

const store = (settings: ApprovalSettings): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);

const line = (a: Approval) => `${a.id} ${a.state}${a.ticket !== undefined ? ` (the plan of ticket ${a.ticket})` : ""}${a.decidedBy ? ` by ${a.decidedBy}` : ""}${a.agentName ? ` (asked by ${a.agentName})` : ""}: ${a.tool} ${a.args.length > 200 ? `${a.args.slice(0, 200)}…` : a.args} (${a.reason})`;

/** approval: an agent reads how its parked calls stand. It cannot decide one. */
export function approvalTool(settings: ApprovalSettings, now: () => number = Date.now): ToolDefinition {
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
        const mine = namesOf(callerNow()?.role ?? "developer");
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
  let gated: McpOptions = options;
  /** The server as a role sees it. A role that was renamed is what it is now; one without limits of its own sees the whole server. */
  const viewOf = (name: string): McpOptions => {
    const role = roleNamed(name);
    return role ? roleOptions(gated, role, context) : gated;
  };
  let desk: TicketDesk | undefined;
  let decidedHook: ((a: Approval, by: string) => Promise<unknown>) | undefined;
  const approvals = createApprovals({
    store: () => store(settings),
    policy: (role) => policyNow(settings, role),
    hours: (role) => hoursOf(settings, role),
    now,
    // The parked call runs as the role that asked, through that role's own view of the server:
    // what the role may not do is still refused, and the call is recorded like any other.
    run: async (a, by) => {
      // A ticket's plan: approving it runs nothing. The ticket becomes approved, and its agent makes the calls.
      if (a.ticket !== undefined) return desk ? desk.planApproved(a, by) : { text: `${ERROR_PREFIX}this server keeps no tickets`, isError: true };
      // A role that was renamed since the call was parked runs as what it is now.
      const role = roleNamed(a.role);
      const view = role ? roleOptions(gated, role, context) : undefined;
      if (!role || !view) return { text: `${ERROR_PREFIX}the role ${a.role} that asked for this does not exist on this server any more`, isError: true };
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(a.args) as Record<string, unknown>;
      } catch {
        return { text: `${ERROR_PREFIX}the kept arguments cannot be read`, isError: true };
      }
      return runTool(view, a.tool, args, { id: `approval-${a.id}`, client: a.client, role: role.name, person: by, approval: a.id, ...(a.agent ? { agent: { id: a.agent, name: a.agentName ?? a.agent } } : {}) });
    },
    refused: async (a, by, why) => {
      if (a.ticket !== undefined) await desk?.planRefused(a, by, why);
    },
    // A call or a plan asked for in a turn of the runner: the decision wakes that turn's lane (the turn desk, set by main.ts).
    decided: async (a, by) => void (await decidedHook?.(a, by)),
  });
  desk = openDesk(settings, { store: () => store(settings), approvals, view: viewOf, now });
  // A role's own words to a player are not a change a person has to approve.
  const changes = (tool: string, args: Record<string, unknown>, role: string) => !roleNamed(role)?.free?.includes(tool) && changesSomething(tool, args);
  // Under `autonomous`: the mode's list, its pause and today's count, read from the store before each call.
  const autonomy = (role: string, tool: string, args: Record<string, unknown>) => autonomyNow(settings, role, tool, args, (now ?? Date.now)());
  gated = { ...options, approvals: { policy: approvals.policy, changes, park: approvals.park, ranByPerson: approvals.ranByPerson, autonomy, ranUnasked: approvals.ranUnasked } };
  return { options: gated, approvals, tickets: desk, whenDecided: (fn) => void (decidedHook = fn) };
}
