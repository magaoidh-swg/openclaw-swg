// Outbound: the agent's replies and `message` sends to swg-source-nge:<Name>
// become /tells from agentChatName through the bridge.
import { randomUUID } from "node:crypto";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { PlatformMessageNotDispatchedError } from "openclaw/plugin-sdk/error-runtime";
import { checkSendAllowed, normalizeNgeTarget, resolveNgeAccount } from "./config.js";
import { createTransport, sendTells, type NgeTransport } from "./transport.js";

export async function sendNgeText(params: {
  cfg: OpenClawConfig;
  accountId?: string | null;
  to: string;
  text: string;
  sessionKey?: string | null;
  signal?: AbortSignal;
  transport?: NgeTransport;
}): Promise<{ to: string; messageId: string; parts: number }> {
  const account = resolveNgeAccount(params.cfg, params.accountId);
  const refused = checkSendAllowed(account.agentId, params.sessionKey, account.ownerAgentId);
  if (refused) throw new PlatformMessageNotDispatchedError(refused, { cause: undefined, retryable: false });
  const name = normalizeNgeTarget(params.to);
  if (!name) {
    throw new PlatformMessageNotDispatchedError(`not an SWG character name: ${params.to}`, { cause: undefined, retryable: false });
  }
  if (!account.configured) {
    throw new PlatformMessageNotDispatchedError(`swg-source-nge channel is not usable: ${account.problems.join("; ")}`, {
      cause: undefined,
      retryable: false,
    });
  }
  const transport = params.transport ?? createTransport(account.settings);
  let parts: number;
  try {
    parts = await sendTells(transport, name, params.text, params.signal);
  } catch (e) {
    // The bridge refused or the console did not answer; a retry could repeat tells already sent.
    throw new PlatformMessageNotDispatchedError(`tell to ${name} not sent: ${e instanceof Error ? e.message : String(e)}`, {
      cause: e,
      retryable: false,
    });
  }
  return { to: `${"swg-source-nge"}:${name}`, messageId: randomUUID(), parts };
}
