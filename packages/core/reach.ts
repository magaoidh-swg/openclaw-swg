/**
 * Who may reach the web application (#419): the client addresses its pages, its data API and the
 * Studio's routes are served to (`SWG_MCP_WEB_ALLOW`), set in the service's environment only.
 *
 * The address judged is the TCP peer's. A request that comes through one of the stack's own
 * containers (`SWG_MCP_WEB_PROXIES`: the web container, which proxies `/api` and asks `/api/reach`
 * for the pages and `/studio`; the Studio, which asks `/api/me` and `/api/again` for a person) is
 * judged by the address that container forwarded: the rightmost `X-Forwarded-For`, the one it wrote
 * itself (Caddy replaces what a client sent). From any other peer the header is never read, so a
 * client cannot forge its way in; with a list set, a request that carries one from any other peer is
 * refused outright, so a proxy that is not named (a wrong SWG_MCP_WEB_PROXIES) fails closed instead of
 * being judged by its own address. A proxy's own request, with no forwarded address, goes on.
 *
 * `/mcp`, `/healthz` and the paths with keys of their own (`/runner`) are not covered: the router
 * does not ask. No I/O here but the resolver it is given.
 */
import { BlockList, isIP } from "node:net";

/** What a request from an address outside the list gets (403, plain text). */
export const NOT_SERVED = (client: string) =>
  `This web application is not served to ${client}: the person who runs it lists the addresses it is served to (SWG_MCP_WEB_ALLOW).\n`;

/** What a request that carries a forwarded address from a peer that is not one of the stack's proxies gets (403). */
export const NOT_A_PROXY = (peer: string) =>
  `This web application is not served through ${peer}: a forwarded address (X-Forwarded-For) is read only from this stack's own containers (SWG_MCP_WEB_PROXIES).\n`;

/** An address as Node gives it, with an IPv4 address in IPv6 form (`::ffff:192.0.2.1`) made plain. */
export function plainAddress(a: string | undefined): string {
  const s = (a ?? "").trim().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  return mapped ? (mapped[1] as string) : s;
}

export interface AllowList {
  /** The entries as written, for the log and the Settings page. */
  entries: string[];
  has(address: string): boolean;
}

/**
 * The list from `SWG_MCP_WEB_ALLOW`: addresses and CIDR ranges, IPv4 or IPv6, separated by commas or
 * spaces. Undefined when it is empty. Throws on an entry that is neither, so the service does not start.
 */
export function parseAllow(text: string | undefined): AllowList | undefined {
  const entries = (text ?? "").split(/[\s,]+/).filter(Boolean);
  if (!entries.length) return undefined;
  const list = new BlockList();
  for (const e of entries) {
    const [address = "", bits, more] = e.split("/");
    const plain = plainAddress(address);
    const family = isIP(plain);
    const max = family === 4 ? 32 : 128;
    const prefix = bits === undefined ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : Number.NaN;
    if (!family || more !== undefined || !(prefix >= 0 && prefix <= max))
      throw new Error(`SWG_MCP_WEB_ALLOW: "${e}" is not an address or a range (examples: 192.168.1.0/24, 100.64.0.0/10, 192.0.2.7, fd00::/8)`);
    list.addSubnet(plain, prefix, family === 4 ? "ipv4" : "ipv6");
  }
  return {
    entries,
    has: (address) => {
      const a = plainAddress(address);
      const family = isIP(a);
      return family !== 0 && list.check(a, family === 4 ? "ipv4" : "ipv6");
    },
  };
}

/** `SWG_MCP_WEB_PROXIES`: names or addresses of the stack's own containers. `none`: no proxy (the port is reached directly). */
export function parseProxies(text: string | undefined): string[] | undefined {
  const raw = (text ?? "").trim();
  if (!raw) return undefined;
  if (raw.toLowerCase() === "none") return [];
  const names = raw.split(/[\s,]+/).filter(Boolean);
  for (const n of names) if (!isIP(plainAddress(n)) && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(n)) throw new Error(`SWG_MCP_WEB_PROXIES: "${n}" is not a container's name or an address`);
  return names;
}

export interface ReachVerdict {
  ok: boolean;
  /** The address judged: the peer's, or the one the stack's proxy forwarded. */
  client: string;
  /** The peer is one of the stack's own containers. */
  viaProxy: boolean;
  /** Refused because a peer that is not one of them sent a forwarded address. */
  forged?: true;
  /**
   * The peer passed the request on (it sent a forwarded address) and is not named in SWG_MCP_WEB_PROXIES: `client` is
   * that proxy's address, not the person's. With no list it goes on, and the pages say so; with one it is refused.
   */
  unnamedProxy?: true;
}

/**
 * The rule. `resolve` gives a proxy's name its addresses (DNS on the stack's network); its answers
 * are kept for `ttlMs`, and a name that does not resolve is trusted for nothing.
 */
export function createReach(o: { allow: AllowList | undefined; proxies: readonly string[]; resolve: (name: string) => Promise<string[]>; now?: () => number; ttlMs?: number; warn?: (line: string) => void }) {
  const now = o.now ?? Date.now;
  const ttl = o.ttlMs ?? 10_000;
  const cache = new Map<string, { at: number; addresses: string[] }>();
  const warned = new Set<string>();
  const addressesOf = async (name: string): Promise<string[]> => {
    if (isIP(plainAddress(name))) return [plainAddress(name)];
    const kept = cache.get(name);
    if (kept && now() - kept.at < ttl) return kept.addresses;
    const addresses = (await o.resolve(name).catch(() => [] as string[])).map(plainAddress);
    if (!addresses.length && !warned.has(name)) {
      warned.add(name);
      o.warn?.(`SWG_MCP_WEB_PROXIES: ${name} does not resolve: a request through it is refused while it does not`);
    }
    cache.set(name, { at: now(), addresses });
    return addresses;
  };
  const isProxy = async (peer: string) => {
    for (const p of o.proxies) if ((await addressesOf(p)).includes(peer)) return true;
    return false;
  };
  return async (peerAddress: string | undefined, forwardedFor: string | string[] | undefined): Promise<ReachVerdict> => {
    const peer = plainAddress(peerAddress);
    const viaProxy = o.proxies.length > 0 && (await isProxy(peer));
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor;
    // the rightmost address is the one the proxy itself wrote; what a client sent sits to its left, if anywhere
    const forwarded = viaProxy ? plainAddress(header?.split(",").pop()) : "";
    const client = forwarded || peer;
    if (!o.allow) return { ok: true, client, viaProxy, ...(!viaProxy && header?.trim() ? { unnamedProxy: true as const } : {}) };
    if (viaProxy && !forwarded) return { ok: true, client, viaProxy };
    if (!viaProxy && header?.trim()) return { ok: false, client, viaProxy, forged: true };
    return { ok: o.allow.has(client), client, viaProxy };
  };
}

export type Reach = ReturnType<typeof createReach>;

/** The address the router judged for a request, for `/api/me` (set by `serveHttp`, read by the data API). */
export const seenFrom = new WeakMap<object, ReachVerdict>();
