// Who may talk to the agent in game (channels.swg-source-nge.access), on top of
// allowFrom. The game knows who is staff, not the chat server, so the check asks
// the GM bridge (`inspect` reports god= and admin=) and remembers the answer for
// a minute. Pure apart from the injected `inspect` and clock, so it is testable.

export const ACCESS_MODES = ["all", "admins", "godmode"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const ACCESS_CACHE_MS = 60_000;
/** One refusal tell per sender in this long, so a refused player cannot make the agent spam. */
export const DENIED_NOTICE_MS = 5 * 60_000;
export const DEFAULT_DENIED_TEXT = "I only answer staff on this server.";

export function parseAccessMode(value: unknown): AccessMode {
  return typeof value === "string" && (ACCESS_MODES as readonly string[]).includes(value) ? (value as AccessMode) : "all";
}

/** `god=true admin=false` out of the bridge's inspect line; a missing field is false. */
export function parseStaffFlags(inspectText: string): { god: boolean; admin: boolean } {
  return { god: /(^|\s)god=true(\s|$)/.test(inspectText), admin: /(^|\s)admin=true(\s|$)/.test(inspectText) };
}

export interface AccessChecker {
  /** True when this character may talk to the agent under `mode`. Anything that cannot be confirmed is refused. */
  allowed(mode: AccessMode, name: string): Promise<boolean>;
  /** True once per DENIED_NOTICE_MS per character: whether to tell them they were refused. */
  shouldNotify(name: string): boolean;
}

export function createAccessChecker(deps: { inspect: (name: string) => Promise<string>; now?: () => number }): AccessChecker {
  const now = deps.now ?? Date.now;
  const flags = new Map<string, { at: number; god: boolean; admin: boolean }>();
  const notified = new Map<string, number>();
  return {
    async allowed(mode, name) {
      if (mode === "all") return true;
      const key = name.trim().toLowerCase();
      let known = flags.get(key);
      if (!known || now() - known.at > ACCESS_CACHE_MS) {
        try {
          known = { at: now(), ...parseStaffFlags(await deps.inspect(key)) };
        } catch {
          // offline, unknown, or the bridge is down: cannot confirm, so refuse (and do not cache the failure)
          return false;
        }
        flags.set(key, known);
      }
      return mode === "godmode" ? known.god : known.admin;
    },
    shouldNotify(name) {
      const key = name.trim().toLowerCase();
      const last = notified.get(key);
      if (last !== undefined && now() - last < DENIED_NOTICE_MS) return false;
      notified.set(key, now());
      return true;
    },
  };
}
