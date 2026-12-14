// Outbound: POST /v1/chat/agent/reply/. Follows extensions/a2a/src/outbound.ts
// for the non-retryable refusal when config makes delivery impossible.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { PlatformMessageNotDispatchedError } from "openclaw/plugin-sdk/error-runtime";
import { createSwgClient, normalizeSwgTarget, sendChunkedReply, type SwgClient } from "./client.js";
import { checkSendAllowed, resolveSwgAccount, type ResolvedSwgAccount } from "./config.js";

export function createClientForAccount(account: ResolvedSwgAccount): SwgClient {
  if (!account.baseUrl || !account.token) {
    throw new PlatformMessageNotDispatchedError(
      `swg channel is not usable: ${account.problems.join("; ") || "not configured"}`,
      { cause: undefined, retryable: false },
    );
  }
  return createSwgClient({
    baseUrl: account.baseUrl,
    token: account.token,
    ca: account.caFile ? readFileSync(account.caFile) : undefined,
    insecureSkipVerify: account.insecureSkipVerify,
  });
}

export async function sendSwgText(params: {
  cfg: OpenClawConfig;
  accountId?: string | null;
  to: string;
  text: string;
  /** The session that produced the send, when OpenClaw supplies it. */
  sessionKey?: string | null;
  signal?: AbortSignal;
  client?: SwgClient;
}): Promise<{ to: string; messageId: string; parts: number }> {
  const account = resolveSwgAccount(params.cfg, params.accountId);
  const refused = checkSendAllowed(account.agentId, params.sessionKey);
  if (refused) {
    throw new PlatformMessageNotDispatchedError(refused, { cause: undefined, retryable: false });
  }
  const name = normalizeSwgTarget(params.to);
  if (!name) {
    throw new PlatformMessageNotDispatchedError(`not an SWG character name: ${params.to}`, {
      cause: undefined,
      retryable: false,
    });
  }
  const client = params.client ?? createClientForAccount(account);
  const result = await sendChunkedReply(client, { to: name, text: params.text, signal: params.signal });
  if (!result.delivered) {
    // Offline characters do not get the tell later; retrying would only replay it.
    throw new PlatformMessageNotDispatchedError(
      `tell to ${name} not delivered${result.reason ? ` (${result.reason})` : ""}`,
      { cause: undefined, retryable: false },
    );
  }
  return { to: `swg:${name}`, messageId: randomUUID(), parts: result.parts ?? 0 };
}
