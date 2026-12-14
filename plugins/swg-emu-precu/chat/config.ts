// Account resolution for channels.swg-emu-precu. Pure: no OpenClaw runtime imports, so the
// tests can load it without the gateway.

export const SWG_CHANNEL_ID = "swg-emu-precu" as const;
export const DEFAULT_ACCOUNT_ID = "default";
export const DEFAULT_POLL_WAIT_SECONDS = 20;
/** The server caps a long poll at 25 s; asking for more only delays the reply. */
export const MAX_POLL_WAIT_SECONDS = 25;

/** The authored `channels.swg-emu-precu` section. `token` is a string once SecretRefs resolve. */
export type SwgChannelConfig = {
  enabled?: boolean;
  baseUrl?: string;
  token?: unknown;
  caFile?: string;
  insecureSkipVerify?: boolean;
  allowFrom?: Array<string | number>;
  pollWaitSeconds?: number;
  /** The one agent this channel belongs to: tells go only to it, and only it may send tells. */
  agentId?: string;
};

export type SwgTokenStatus = "available" | "missing" | "unresolved";

export type ResolvedSwgAccount = {
  accountId: string;
  enabled: boolean;
  /** baseUrl and a token (resolved or not) are both present. */
  configured: boolean;
  baseUrl: string;
  /** Only set when `tokenStatus` is "available". */
  token?: string;
  tokenStatus: SwgTokenStatus;
  caFile?: string;
  insecureSkipVerify: boolean;
  /** Lower-cased character names, or "*" for every staff member the server admits. */
  allowFrom: string[];
  pollWaitSeconds: number;
  /** Lower-cased agent id the channel belongs to, or undefined when not locked. */
  agentId?: string;
  /** Config problems the account cannot run with. */
  problems: string[];
};

type ConfigLike = { channels?: Record<string, unknown> | null } | null | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readSwgSection(cfg: ConfigLike): SwgChannelConfig | undefined {
  const section = cfg?.channels?.[SWG_CHANNEL_ID];
  return isRecord(section) ? (section as SwgChannelConfig) : undefined;
}

/** Character names compare without case or surrounding space. */
export function normalizeCharacterName(name: string): string {
  return name.trim().toLowerCase();
}

export function normalizeAllowFrom(entries: unknown): string[] {
  if (!Array.isArray(entries)) return [];
  const names = entries
    .map((entry) => (typeof entry === "string" || typeof entry === "number" ? String(entry) : ""))
    .map(normalizeCharacterName)
    .filter(Boolean);
  return [...new Set(names)];
}

export function isCharacterAllowed(allowFrom: readonly string[], name: string): boolean {
  if (allowFrom.includes("*")) return true;
  const normalized = normalizeCharacterName(name);
  return normalized !== "" && allowFrom.includes(normalized);
}

/** A `${VAR}` reference whose variable was unset stays in config as literal text. */
const UNRESOLVED_ENV_REFERENCE = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;

export function resolveTokenStatus(token: unknown): SwgTokenStatus {
  if (token === undefined || token === null || token === "") return "missing";
  if (typeof token === "string") {
    return UNRESOLVED_ENV_REFERENCE.test(token.trim()) ? "unresolved" : "available";
  }
  // An object here is a SecretRef that runtime preparation has not replaced.
  return "unresolved";
}

export function normalizeBaseUrl(raw: unknown): { url: string; problem?: string } {
  if (typeof raw !== "string" || !raw.trim()) return { url: "", problem: "baseUrl is not set" };
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: "", problem: `baseUrl is not a URL: ${trimmed}` };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { url: "", problem: `baseUrl must be http(s), got ${parsed.protocol}` };
  }
  return { url: trimmed };
}

export function clampPollWaitSeconds(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_POLL_WAIT_SECONDS;
  return Math.min(MAX_POLL_WAIT_SECONDS, Math.max(0, Math.floor(raw)));
}

export function listSwgAccountIds(cfg: ConfigLike): string[] {
  return readSwgSection(cfg) ? [DEFAULT_ACCOUNT_ID] : [];
}

export function resolveSwgAccount(cfg: ConfigLike, accountId?: string | null): ResolvedSwgAccount {
  const section = readSwgSection(cfg) ?? {};
  const problems: string[] = [];
  const base = normalizeBaseUrl(section.baseUrl);
  if (base.problem) problems.push(base.problem);
  const tokenStatus = resolveTokenStatus(section.token);
  if (tokenStatus === "missing") problems.push("token is not set");
  if (tokenStatus === "unresolved") {
    problems.push("token reference did not resolve; set its secret and reload the gateway");
  }
  const caFile = typeof section.caFile === "string" && section.caFile.trim() ? section.caFile.trim() : undefined;
  return {
    accountId: accountId?.trim() || DEFAULT_ACCOUNT_ID,
    enabled: section.enabled !== false,
    configured: Boolean(base.url) && tokenStatus !== "missing",
    baseUrl: base.url,
    token: tokenStatus === "available" ? (section.token as string).trim() : undefined,
    tokenStatus,
    caFile,
    insecureSkipVerify: section.insecureSkipVerify === true,
    allowFrom: normalizeAllowFrom(section.allowFrom),
    pollWaitSeconds: clampPollWaitSeconds(section.pollWaitSeconds),
    agentId: typeof section.agentId === "string" && section.agentId.trim() ? section.agentId.trim().toLowerCase() : undefined,
    problems,
  };
}

/** The agent a session key belongs to: `agent:<id>:...`. Undefined for anything else. */
export function agentIdFromSessionKey(sessionKey: string): string | undefined {
  const match = /^agent:([^:]+):/.exec(sessionKey.trim());
  return match ? match[1].toLowerCase() : undefined;
}

/**
 * Whether a send may go out as tells. With `agentId` set, a send from a session
 * must come from that agent's session; a send with no session (an operator's
 * `openclaw message send`) is allowed. Returns the reason when refused.
 */
export function checkSendAllowed(agentId: string | undefined, sessionKey: string | undefined | null): string | undefined {
  if (!agentId) return undefined;
  if (sessionKey === undefined || sessionKey === null || sessionKey.trim() === "") return undefined;
  const from = agentIdFromSessionKey(sessionKey);
  if (from === agentId) return undefined;
  return `channels.swg-emu-precu belongs to agent ${agentId}; refused a send from ${from ? `agent ${from}` : "an unrecognised session"}`;
}
