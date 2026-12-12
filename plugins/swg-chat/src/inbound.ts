// Inbound: one staff /tell becomes one direct-message turn. The route, ingress,
// context and dispatch calls follow extensions/a2a/src/inbound.ts (direct chat)
// and extensions/x/src/monitor.ts (durable-ingress lifecycle).
import { createChannelInboundEnvelopeBuilderAsync } from "openclaw/plugin-sdk/channel-inbound";
import {
  bindIngressLifecycleToReplyOptions,
  type ChannelIngressLifecycle,
} from "openclaw/plugin-sdk/channel-outbound";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { resolveAgentRoute } from "openclaw/plugin-sdk/routing";
import { isHostNoticePayload } from "openclaw/plugin-sdk/reply-payload";
import type { PluginLogger, PluginRuntimeChannel } from "openclaw/plugin-sdk/runtime-store";
import { sendChunkedReply, type SwgClient, type SwgInboxMessage } from "./client.js";
import { normalizeCharacterName, SWG_CHANNEL_ID, type ResolvedSwgAccount } from "./config.js";

/** Stable across redeliveries of the same tell, and distinct after a server id reset. */
export function swgEventId(message: SwgInboxMessage): string {
  return `${message.id}:${message.time ?? 0}:${normalizeCharacterName(message.from)}`;
}

export async function dispatchSwgMessage(params: {
  cfg: OpenClawConfig;
  account: ResolvedSwgAccount;
  channelRuntime: PluginRuntimeChannel;
  client: SwgClient;
  message: SwgInboxMessage;
  lifecycle: ChannelIngressLifecycle;
  log: PluginLogger;
  onOutbound?: () => void;
}): Promise<void> {
  const { cfg, account, channelRuntime, client, message, lifecycle, log } = params;
  const name = message.from;
  const peerId = normalizeCharacterName(name);
  const messageId = swgEventId(message);

  // One session per character, never the operator's main session.
  const route = resolveAgentRoute({
    cfg,
    channel: SWG_CHANNEL_ID,
    accountId: account.accountId,
    peer: { kind: "direct", id: peerId },
    dmScope: "per-account-channel-peer",
  });

  // The channel belongs to one agent. If routing ever points elsewhere (a binding
  // removed or changed), refuse rather than hand a staff tell to another agent.
  if (account.agentId && route.agentId?.toLowerCase() !== account.agentId) {
    log.warn(
      `tell id=${message.id} from=${name} routed to agent ${route.agentId}, not ${account.agentId}; not dispatched. ` +
        `Check the binding for channel ${SWG_CHANNEL_ID}.`,
    );
    await sendChunkedReply(client, {
      to: name,
      text: "The agent is not available on this channel right now. Your tell was not passed on.",
      signal: lifecycle.abortSignal,
    }).catch(() => undefined);
    return;
  }

  const ingress = await channelRuntime.inbound.ingress.resolveStable({
    channelId: SWG_CHANNEL_ID,
    accountId: account.accountId,
    cfg,
    identity: {
      key: "swg-character",
      normalize: normalizeCharacterName,
      entryIdPrefix: "swg-entry",
    },
    subject: { stableId: peerId },
    conversation: { kind: "direct", id: peerId },
    contextBinding: {
      agentId: route.agentId,
      sessionKey: route.sessionKey,
      messageId,
      inboundEventKind: "user_request",
    },
    event: { kind: "message", authMode: "inbound", mayPair: false },
    dmPolicy: "allowlist",
    allowFrom: account.allowFrom,
  });
  const admission = ingress.ingress?.admission;
  if (ingress.senderAccess?.allowed === false || (admission !== undefined && admission !== "dispatch")) {
    log.info(`tell id=${message.id} from=${name} dropped by channel ingress (${admission ?? "sender not allowed"})`);
    return;
  }

  const timestamp = typeof message.time === "number" ? message.time * 1000 : Date.now();
  const target = `${SWG_CHANNEL_ID}:${name}`;
  const buildEnvelope = await createChannelInboundEnvelopeBuilderAsync({ cfg, route });
  const body = buildEnvelope({ channel: "SWG", from: name, timestamp, body: message.text });
  const ctxPayload = channelRuntime.inbound.buildContext({
    channel: SWG_CHANNEL_ID,
    accountId: route.accountId ?? account.accountId,
    messageId,
    messageIdFull: messageId,
    timestamp,
    from: target,
    sender: { id: peerId, name },
    conversation: { kind: "direct", id: peerId, label: name },
    route: {
      agentId: route.agentId,
      dmScope: route.dmScope,
      accountId: route.accountId,
      routeSessionKey: route.sessionKey,
      dispatchSessionKey: route.sessionKey,
    },
    reply: { to: target, originatingTo: target },
    message: {
      body,
      bodyForAgent: message.text,
      rawBody: message.text,
      commandBody: message.text,
    },
    channelIngress: ingress,
  });

  log.info(`tell id=${message.id} from=${name} dispatched`);
  await channelRuntime.inbound.dispatch({
    cfg,
    channel: SWG_CHANNEL_ID,
    accountId: account.accountId,
    route: { agentId: route.agentId, dmScope: route.dmScope, sessionKey: route.sessionKey },
    ctxPayload,
    ...bindIngressLifecycleToReplyOptions(lifecycle),
    delivery: {
      deliver: async (payload: { text?: string }) => {
        // Host notices (model fallback, status, errors) are for operators, not
        // players: a tell is the character's answer only.
        if (isHostNoticePayload(payload)) {
          log.info(`host notice for ${name} not sent as a tell: ${payload.text?.slice(0, 120) ?? ""}`);
          return { visibleReplySent: false };
        }
        const text = payload.text?.trim();
        if (!text) return { visibleReplySent: false };
        const result = await sendChunkedReply(client, { to: name, text, signal: lifecycle.abortSignal });
        params.onOutbound?.();
        if (!result.delivered) {
          log.warn(`reply to ${name} not delivered (${result.reason ?? "unknown"})`);
        }
        return { visibleReplySent: (result.parts ?? 0) > 0, content: text };
      },
      onError: (error: unknown) => {
        log.warn(`reply to ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
      },
    },
  });
}
