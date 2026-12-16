/**
 * The activity log: every tool call, written to the store the stories are in. When a person stood
 * behind a call that needed one, the entry says who, before the call's own answer.
 */
import type { McpOptions } from "./mcp.js";
import { sharedStore } from "./store.js";

type Call = Parameters<NonNullable<McpOptions["onCall"]>>[0];

/** What the log says before a call's result when a person stood behind it. */
export function approvedNote(call: Pick<Call, "person" | "approval" | "unasked" | "role">): string {
  if (call.unasked) return `[ran without asking, by the ${call.role} mode's autonomy] `;
  if (call.person === undefined) return "";
  return call.approval !== undefined ? `[approval ${call.approval}: approved by ${call.person}] ` : `[made by ${call.person}, a person: no approval was waited for] `;
}

/** The `onCall` of this server. `written` is for tests: it resolves when the entry is in the store. */
export function callLog(settings: { databaseUrl?: string; storyFile?: string }, written?: (done: Promise<void>) => void): NonNullable<McpOptions["onCall"]> {
  return (call) => {
    const args = call.args;
    // A call to the ticket tool belongs to the ticket it names, or the one it opened; a call of a plan to the plan's ticket.
    const opened = call.tool === "ticket" && !call.isError ? /^ticket (\d+) opened/.exec(call.result)?.[1] : undefined;
    const ticket = call.ticket ?? (call.tool === "ticket" ? (Number.isInteger(args.ticket) ? (args.ticket as number) : opened ? Number(opened) : undefined) : undefined);
    const named = (key: string) => (typeof args[key] === "string" && /^[A-Za-z0-9'-]{1,48}$/.test(args[key] as string) ? (args[key] as string).toLowerCase() : undefined);
    const done = sharedStore({ databaseUrl: settings.databaseUrl, file: settings.storyFile }, settings)
      .then((store) =>
        store.recordCall({ ts: new Date().toISOString(), role: call.role, client: call.client, tool: call.tool, args: JSON.stringify(args), result: approvedNote(call) + call.result, isError: call.isError, ms: call.ms, story: named("story"), player: named("player"), ...(call.agent ? { agent: call.agent.id } : {}), ...(ticket !== undefined ? { ticket } : {}), ...(call.turn !== undefined ? { turn: call.turn } : {}) }),
      )
      .catch((e) => console.error(`[swg-gamemaster] cannot record the call to ${call.tool}: ${e instanceof Error ? e.message : String(e)}`));
    written?.(done);
  };
}
