// Account resolution for channels.swg-source-nge. Pure: no OpenClaw runtime
// imports, so the tests can load it without the gateway.
//
// The channel has no server address or token of its own: it reaches the cluster
// container the way the game master's tools do, so it reads the plugin's config
// (plugins.entries.swg-source-nge.config: serverContainer, inboxFile,
// agentChatName, ...) next to its own section.

import { createHash } from "node:crypto";
import { DEFAULT_DENIED_TEXT, parseAccessMode, type AccessMode } from "./access.js";
import type { InboxTell } from "../../../drivers/swg-source/bridge.js";
import type { NgeSettings } from "../../../drivers/swg-source/server.js";
import { resolveSettings } from "../../../drivers/swg-source/tools.js";

export const NGE_CHANNEL_ID = "swg-source-nge" as const;
export const DEFAULT_ACCOUNT_ID = "default";
export const DEFAULT_POLL_MS = 2_000;
export const MIN_POLL_MS = 500;
/** On start, tells written this long before are still delivered (the queue drops repeats). */
export const STARTUP_REPLAY_BYTES = 64 * 1024;
/** Working notices (dm/activity.ts): defaults. 0 turns one off. */
export const DEFAULT_ACK_AFTER_MS = 6_000;
export const DEFAULT_ACK_TEXT = "On it, give me a moment...";
export const DEFAULT_STILL_WORKING_MS = 45_000;
export const DEFAULT_STILL_WORKING_TEXT = "Still working on it...";

export type NgeChannelConfig = {
  enabled?: boolean;
  allowFrom?: Array<string | number>;
  access?: string;
  accessDeniedText?: string;
  pollIntervalMs?: number;
  agentId?: string;
  ownerAgentId?: string;
  owners?: Array<string | number>;
  ackAfterMs?: number;
  ackText?: string;
  stillWorkingMs?: number;
  stillWorkingText?: string;
};

export type ResolvedNgeAccount = {
  accountId: string;
  enabled: boolean;
  /** The plugin config names a server container, so the inbox can be read. */
  configured: boolean;
  settings: NgeSettings;
  /** Lower-cased character names, or "*". */
  allowFrom: string[];
  /** Who may talk to the agent, on top of allowFrom: all, admins (account in the admin table) or godmode (god mode on now). */
  access: AccessMode;
  accessDeniedText: string;
  pollIntervalMs: number;
  agentId?: string;
  /** The agent that holds the developer's tools. Only a tell from one of `owners` may reach it. */
  ownerAgentId?: string;
  /** Lower-cased character names whose tells may reach `ownerAgentId`. */
  owners: string[];
  ackAfterMs: number;
  ackText: string;
  stillWorkingMs: number;
  stillWorkingText: string;
  problems: string[];
};

type ConfigLike = { channels?: Record<string, unknown> | null; [key: string]: unknown } | null | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readNgeSection(cfg: ConfigLike): NgeChannelConfig | undefined {
  const section = cfg?.channels?.[NGE_CHANNEL_ID];
  return isRecord(section) ? (section as NgeChannelConfig) : undefined;
}

/** plugins.entries.swg-source-nge.config, the dm tools' settings. */
export function readPluginConfig(cfg: ConfigLike): unknown {
  const plugins = cfg?.plugins;
  if (!isRecord(plugins) || !isRecord(plugins.entries)) return undefined;
  const entry = plugins.entries[NGE_CHANNEL_ID];
  return isRecord(entry) ? entry.config : undefined;
}

export function normalizeCharacterName(name: string): string {
  return name.trim().toLowerCase();
}

export function normalizeAllowFrom(entries: unknown): string[] {
  if (!Array.isArray(entries)) return [];
  const list = entries
    .map((e) => (typeof e === "string" || typeof e === "number" ? String(e) : ""))
    .map(normalizeCharacterName)
    .filter(Boolean);
  return [...new Set(list)];
}

export function isCharacterAllowed(allowFrom: readonly string[], name: string): boolean {
  if (allowFrom.includes("*")) return true;
  const n = normalizeCharacterName(name);
  return n !== "" && allowFrom.includes(n);
}

export function listNgeAccountIds(cfg: ConfigLike): string[] {
  return readNgeSection(cfg) ? [DEFAULT_ACCOUNT_ID] : [];
}

export function resolveNgeAccount(cfg: ConfigLike, accountId?: string | null): ResolvedNgeAccount {
  const section = readNgeSection(cfg) ?? {};
  const settings = resolveSettings(readPluginConfig(cfg));
  const problems: string[] = [];
  if (!settings.serverContainer) problems.push(`plugins.entries.${NGE_CHANNEL_ID}.config.serverContainer is not set`);
  const poll = typeof section.pollIntervalMs === "number" && Number.isFinite(section.pollIntervalMs) ? section.pollIntervalMs : DEFAULT_POLL_MS;
  const ms = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
  const txt = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : d);
  const agent = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined);
  // "*" would make every player an owner: it is not a name, and it is dropped.
  const owners = normalizeAllowFrom(section.owners).filter((n) => n !== "*");
  const ownerAgentId = agent(section.ownerAgentId);
  if (ownerAgentId && !owners.length) problems.push(`channels.${NGE_CHANNEL_ID}.ownerAgentId is set and owners is empty: no tell can reach agent ${ownerAgentId}`);
  if (ownerAgentId && ownerAgentId === agent(section.agentId)) problems.push(`channels.${NGE_CHANNEL_ID}.ownerAgentId and agentId name the same agent: the owner's agent must not be the one players reach`);
  return {
    accountId: accountId?.trim() || DEFAULT_ACCOUNT_ID,
    enabled: section.enabled !== false,
    configured: settings.serverContainer !== undefined,
    settings,
    allowFrom: normalizeAllowFrom(section.allowFrom),
    access: parseAccessMode(section.access),
    accessDeniedText: txt(section.accessDeniedText, DEFAULT_DENIED_TEXT),
    pollIntervalMs: Math.max(MIN_POLL_MS, poll),
    agentId: agent(section.agentId),
    ownerAgentId,
    owners,
    ackAfterMs: ms(section.ackAfterMs, DEFAULT_ACK_AFTER_MS),
    ackText: txt(section.ackText, DEFAULT_ACK_TEXT),
    stillWorkingMs: ms(section.stillWorkingMs, DEFAULT_STILL_WORKING_MS),
    stillWorkingText: txt(section.stillWorkingText, DEFAULT_STILL_WORKING_TEXT),
    problems,
  };
}

/** `swg-source-nge:Kira` or `Kira` -> `Kira`; undefined when it cannot be a character name. */
export function normalizeNgeTarget(raw: string): string | undefined {
  const name = raw.trim().replace(/^swg-source-nge:/i, "").trim();
  return /^[A-Za-z][A-Za-z'-]{0,39}$/.test(name) ? name : undefined;
}

/** Stable across re-reads of the same inbox line. */
export function tellEventId(tell: InboxTell): string {
  const h = createHash("sha256").update(`${tell.ts}\u0000${normalizeCharacterName(tell.from)}\u0000${tell.text}`).digest("hex").slice(0, 16);
  return `${tell.ts || "-"}:${normalizeCharacterName(tell.from)}:${h}`;
}

export function agentIdFromSessionKey(sessionKey: string): string | undefined {
  const match = /^agent:([^:]+):/.exec(sessionKey.trim());
  return match ? match[1]?.toLowerCase() : undefined;
}

/**
 * May a tell from this character be given to the agent the host routed it to? Undefined when it
 * may; else why not. The host's bindings choose the agent; this is the check that a mistake in
 * them cannot hand a player's words to the agent that holds the developer's tools:
 *  - the owner's agent (`ownerAgentId`) gets a tell only from a character in `owners`;
 *  - with `agentId` set, every other tell must be routed to that agent.
 * A wrong setting (the same agent under both names, or an owner's agent with no owners) refuses
 * every tell to the owner's agent.
 */
export function checkRoute(account: Pick<ResolvedNgeAccount, "agentId" | "ownerAgentId" | "owners">, sender: string, routedAgentId: string | undefined | null): string | undefined {
  const routed = routedAgentId?.trim().toLowerCase() ?? "";
  const from = normalizeCharacterName(sender);
  if (account.ownerAgentId && routed === account.ownerAgentId) {
    if (account.ownerAgentId === account.agentId) return `agent ${routed} is both ownerAgentId and agentId of channels.${NGE_CHANNEL_ID}: no tell is given to it until they differ`;
    if (from !== "" && account.owners.includes(from)) return undefined;
    return `routed to agent ${routed}, the owner's agent, and ${sender} is not in channels.${NGE_CHANNEL_ID}.owners: a player's tell never reaches it. Check the bindings for channel ${NGE_CHANNEL_ID}`;
  }
  if (account.agentId && routed !== account.agentId) return `routed to agent ${routed || "(none)"}, not ${account.agentId}. Check the bindings for channel ${NGE_CHANNEL_ID}`;
  return undefined;
}

/**
 * Same lock as swg-emu-precu: with agentId set, only that agent's sessions (or no session) may
 * send; the owner's agent may too.
 */
export function checkSendAllowed(agentId: string | undefined, sessionKey: string | undefined | null, ownerAgentId?: string): string | undefined {
  if (!agentId) return undefined;
  if (sessionKey === undefined || sessionKey === null || sessionKey.trim() === "") return undefined;
  const from = agentIdFromSessionKey(sessionKey);
  if (from === agentId || (ownerAgentId !== undefined && from === ownerAgentId)) return undefined;
  return `channels.${NGE_CHANNEL_ID} belongs to agent ${agentId}; refused a send from ${from ? `agent ${from}` : "an unrecognised session"}`;
}
