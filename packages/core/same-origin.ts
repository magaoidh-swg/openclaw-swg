/**
 * Requests another web site makes in a person's browser (#415). A page on any site can send a POST to
 * this service's address without asking it first (a "simple" request: `text/plain`, a form, or no
 * content type), and the browser sends it; it only keeps the answer from that page. So every request
 * that changes something is taken only when it comes from this web application's own page, in every
 * access state (open, private, password):
 *
 * - **as JSON** (`content-type: application/json`): a browser sends that to another origin only after
 *   asking it first (a CORS preflight), and this service never says yes, so another site cannot send it;
 * - **from the same origin**: `Sec-Fetch-Site` (sent by every current browser) is `same-origin` or
 *   `none` (typed or bookmarked); without it, an `Origin` header names this host.
 *
 * GET and HEAD read and are never refused here: a page on another site can make them, and it cannot
 * read the answer (the service sends no CORS header). A request from a program, not a browser (the
 * Studio asking `/api/again`, curl), carries neither header and goes on as JSON.
 *
 * The router asks this before any route runs (`serveHttp` in mcp.ts), so a new route cannot forget
 * it. The paths with keys of their own (`/mcp`, the runner's) are its explicit list of exceptions: a
 * browser cannot send an `Authorization` header to another origin without a preflight either. No I/O.
 */

/** What a request that changes something gets from another web site, or from a program that does not send JSON. */
export const CROSS_SITE_REFUSAL =
  "This is done only from this web application's own page: a request that changes something must come from the page itself and be sent as JSON (content-type application/json). A request another web site makes in your browser cannot be.";

/** The headers the rule reads, as Node gives them (lower case). */
export interface RequestFacts {
  method?: string;
  host?: string;
  origin?: string;
  "sec-fetch-site"?: string;
  "content-type"?: string;
}

const READS = new Set(["GET", "HEAD"]);

/** Undefined when the request may go on; otherwise why it is refused (send 403 with it). */
export function crossSite(r: RequestFacts): string | undefined {
  if (READS.has((r.method ?? "GET").toUpperCase())) return undefined;
  const site = r["sec-fetch-site"]?.trim().toLowerCase();
  if (site !== undefined && site !== "same-origin" && site !== "none") return CROSS_SITE_REFUSAL;
  if (site === undefined && r.origin !== undefined && !sameHost(r.origin, r.host)) return CROSS_SITE_REFUSAL;
  const type = (r["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return CROSS_SITE_REFUSAL;
  return undefined;
}

/** The Origin header names the host the request was sent to. `null` (a sandboxed frame, a file) never does. */
function sameHost(origin: string, host: string | undefined): boolean {
  if (!host) return false;
  try {
    const u = new URL(origin);
    return (u.protocol === "http:" || u.protocol === "https:") && u.host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

/** Whether a path is one of the router's exceptions: it is a prefix of the list, or under one. */
export const keyedPath = (path: string, keyed: readonly string[]): boolean => keyed.some((k) => path === k || path.startsWith(`${k}/`));
