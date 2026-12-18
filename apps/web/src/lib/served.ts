// The lists the service pages (issues #455, #465, #489): for each, the sorts and the select filters its route takes.
// A served table makes a column sortable, and draws a select, only when it is listed here, and
// packages/web/served.test.ts holds each list to its route: a sort or a filter the service cannot do
// over the whole record is never offered. No imports.

export interface ServedList {
  /** The route under /api. */
  route: string;
  /** The ids of the sorts the route takes. The first is the order when none is chosen, newest first. */
  sorts: readonly string[];
  /** The ids of the select filters the route takes: each is a parameter of the request and of the address. */
  filters: readonly string[];
}

export const SERVED = {
  calls: { route: "calls", sorts: ["when", "tool", "took", "for"], filters: ["who", "tool", "result"] },
  events: { route: "events", sorts: ["when", "type", "character", "scene"], filters: ["type"] },
  turns: { route: "turns", sorts: ["when"], filters: ["kind"] },
  tells: { route: "tells", sorts: ["when", "from", "to"], filters: [] },
  gifts: { route: "gifts", sorts: ["when", "to", "worth"], filters: ["source", "state"] },
  approvals: { route: "approvals", sorts: ["no", "when"], filters: ["who", "tool", "ended"] },
  ledger: { route: "ledger", sorts: ["when", "character", "counted", "phase"], filters: ["phase", "paid"] },
} as const satisfies Record<string, ServedList>;

/** The page's own parameters of the address that are set, as the query a served list is asked within. */
export function scopeOf(params: URLSearchParams, names: readonly string[]): string {
  const scope = new URLSearchParams();
  for (const name of names) {
    const value = params.get(name);
    if (value) scope.set(name, value);
  }
  return scope.toString();
}

/**
 * The address before these lists were paged by the service, as it is asked for now: Activity's `agent` is the
 * select "Who", and its "Failed only" is the select "Result". Undefined when the address needs no change.
 */
export function activityAddress(params: URLSearchParams): URLSearchParams | undefined {
  if (!params.has("agent") && !params.has("errors")) return undefined;
  const next = new URLSearchParams(params);
  const agent = next.get("agent");
  if (agent && !next.has("who")) next.set("who", agent);
  if (next.get("errors") === "1" && !next.has("result")) next.set("result", "failed");
  next.delete("agent");
  next.delete("errors");
  return next;
}
