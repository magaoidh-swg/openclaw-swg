/**
 * Approvals for this driver (packages/core/approvals.ts has the rules): each role's policy from the
 * settings, which calls change something, the tool an agent reads its approvals with, and how a
 * parked call is run once a person has approved it.
 */
import { APPROVAL_HOURS_DEFAULT, APPROVAL_POLICY_DEFAULT, approvalText, callerNow, createApprovals, type ApprovalPolicy, type Approvals } from "../../packages/core/approvals.js";
import { runTool, type McpOptions } from "../../packages/core/mcp.js";
import { sharedStore, type Approval, type Store } from "../../packages/core/store.js";
import { ERROR_PREFIX, textResult, type ToolDefinition } from "../../packages/core/tool.js";
import { roleNamed, roleOptions } from "./roles.js";
import type { NgeSettings } from "./server.js";

type ApprovalSettings = Pick<NgeSettings, "approvalPolicy" | "approvalHours" | "databaseUrl" | "storyFile">;

/** A role's policy: its own, or the one for every role. */
export function policyOf(settings: Pick<NgeSettings, "approvalPolicy">, role: string): ApprovalPolicy {
  return settings.approvalPolicy[role] ?? settings.approvalPolicy.default ?? APPROVAL_POLICY_DEFAULT;
}

export function hoursOf(settings: Pick<NgeSettings, "approvalHours">, role: string): number {
  return settings.approvalHours[role] ?? settings.approvalHours.default ?? APPROVAL_HOURS_DEFAULT;
}

/** Tools that only read, whatever their arguments. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  "nge_status", "nge_online", "nge_logs", "nge_console", "nge_sql", "nge_find", "nge_read", "nge_catalog", "nge_inspect", "nge_inventory",
  "nge_journal", "nge_events", "nge_canon", "nge_activity", "nge_history", "nge_situation", "nge_scene_events", "nge_guide", "nge_approval",
  // A draft changes nothing until a person approves it on the Canon page: that is its approval.
  "nge_draft",
]);

/**
 * The actions of a tool that change nothing in the game and nothing a player sees. A story's
 * memory and an arc's notes are the agent's own notebook, kept by the service.
 */
const READ_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  nge_quest: ["list", "status"],
  nge_faction: ["get"],
  nge_badge: ["has"],
  nge_collection: ["status", "slot"],
  nge_objvar: ["get", "list"],
  nge_chronicle: ["status"],
  nge_story: ["open", "note", "read", "list", "brief", "close", "archive"],
  nge_arc: ["list", "read", "note"],
  nge_world: ["list"],
  nge_news: ["read"],
};

/**
 * Does this call change something? Asked when a role's policy is `all`. Anything not known to be
 * a read counts as a change: a new tool is parked until it is listed here.
 */
export function changesSomething(tool: string, args: Record<string, unknown>): boolean {
  if (READ_TOOLS.has(tool)) return false;
  if (tool === "nge_lots") return args.delta !== undefined && args.delta !== null;
  // with no action these two list, or read
  if ((tool === "nge_world" || tool === "nge_news") && (args.action === undefined || args.action === null)) return false;
  const reads = READ_ACTIONS[tool];
  return !(reads && typeof args.action === "string" && reads.includes(args.action));
}

const store = (settings: ApprovalSettings): Promise<Store> => sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings);

const line = (a: Approval) => `${a.id} ${a.state}${a.decidedBy ? ` by ${a.decidedBy}` : ""}: ${a.tool} ${a.args.length > 200 ? `${a.args.slice(0, 200)}…` : a.args} (${a.reason})`;

/** nge_approval: an agent reads how its parked calls stand. It cannot decide one. */
export function approvalTool(settings: ApprovalSettings, now: () => number = Date.now): ToolDefinition {
  return {
    name: "nge_approval",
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
        // Only the caller's own: what another role asked for is not this one's to read.
        const role = callerNow()?.role ?? "gm";
        const s = await store(settings);
        await s.expireApprovals(new Date(now()).toISOString());
        if (p.action === "read") {
          const id = typeof p.id === "number" ? p.id : Number(p.id);
          const a = Number.isInteger(id) && id > 0 ? await s.getApproval(id) : undefined;
          if (!a || a.role !== role) return textResult(`${ERROR_PREFIX}no approval ${String(p.id ?? "")} of yours (action=list)`);
          return textResult(approvalText(a));
        }
        if (p.action !== "list") return textResult(`${ERROR_PREFIX}action: read or list`);
        const waiting = await s.approvals({ states: ["waiting"], role, limit: 100 });
        const out = [waiting.length ? `${waiting.length} waiting for a person:` : "nothing of yours is waiting for a person.", ...waiting.reverse().map(line)];
        if (p.all === true) {
          const decided = (await s.approvals({ role, limit: 120 })).filter((a) => a.state !== "waiting").slice(0, 20);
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
 * The server with approvals switched on. `options` is the whole server (the main token's view);
 * the returned options park what needs a person, and `approvals` is what the data API decides with.
 */
export function withApprovals(options: McpOptions, settings: ApprovalSettings, now?: () => number): { options: McpOptions; approvals: Approvals } {
  let gated: McpOptions = options;
  const approvals = createApprovals({
    store: () => store(settings),
    policy: (role) => policyOf(settings, role),
    hours: (role) => hoursOf(settings, role),
    now,
    // The parked call runs as the role that asked, through that role's own view of the server:
    // what the role may not do is still refused, and the call is recorded like any other.
    run: async (a, by) => {
      const role = roleNamed(a.role);
      const view = a.role === "gm" ? gated : role ? roleOptions(gated, role) : undefined;
      if (!view) return { text: `${ERROR_PREFIX}the role ${a.role} that asked for this does not exist on this server any more`, isError: true };
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(a.args) as Record<string, unknown>;
      } catch {
        return { text: `${ERROR_PREFIX}the kept arguments cannot be read`, isError: true };
      }
      return runTool(view, a.tool, args, { id: `approval-${a.id}`, client: a.client, role: a.role, person: by, approval: a.id });
    },
  });
  gated = { ...options, approvals: { policy: approvals.policy, changes: changesSomething, park: approvals.park, ranByPerson: approvals.ranByPerson } };
  return { options: gated, approvals };
}
