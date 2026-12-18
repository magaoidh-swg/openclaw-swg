// A list the service pages (issue #455), as the shared table asks for it. The rules are in table.ts
// and the lists in served.ts; this file only joins them to the data API.
import { api } from "@/lib/api";
import type { ServedList } from "@/lib/served";
import type { Served, ServedChoice } from "@/lib/table";

/**
 * How a table reads a record that grows with the game's traffic: one page at a time, with the text filter, the
 * selects and the sort applied by the service to the whole record.
 */
export interface Serve<T> {
  /** The list's entry in served.ts: only the sorts and selects its route takes are offered. */
  list: ServedList;
  /** Asks the service for a page: `ask` holds offset, limit, q, sort and each select's value. */
  page: (ask: URLSearchParams) => Promise<Served & { rows: T[] }>;
  /** Asks it for the selects' choices, counted over the whole record. */
  choices?: () => Promise<Record<string, readonly ServedChoice[]>>;
  /** What else the requests depend on (the page's own parameters, as it sends them): asked again when it changes. */
  scope: string;
  /** A number the page counts up after an action of its own that changes the list: asked again when it changes. */
  again?: number;
}

/** `serve` for a list of served.ts: its route, asked within the page's own parameters (`scope`, as a query). */
export const serveOf = <T>(list: ServedList, scope: string): Serve<T> => ({
  list,
  scope,
  page: (ask) => api.paged<T>(list.route, scope, ask),
  ...(list.filters.length ? { choices: () => api.choices(list.route, scope) } : {}),
});
