// Inbound: one /tell to agentChatName becomes one direct-message turn. Same
// route, ingress, context and dispatch calls as swg-emu-precu/chat/inbound.ts;
// replies go back through the bridge's `tell` verb.
import { createChannelInboundEnvelopeBuilderAsync } from "openclaw/plugin-sdk/channel-inbound";
import { bindIngressLifecycleToReplyOptions, type ChannelIngressLifecycle } from "openclaw/plugin-sdk/channel-outbound";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { isHostNoticePayload } from "openclaw/plugin-sdk/reply-payload";
import { resolveAgentRoute } from "openclaw/plugin-sdk/routing";
import type { PluginLogger, PluginRuntimeChannel } from "openclaw/plugin-sdk/runtime-store";
import type { InboxTell } from "../../../drivers/swg-source/bridge.js";
import { checkRoute, NGE_CHANNEL_ID, normalizeCharacterName, tellEventId, type ResolvedNgeAccount } from "./config.js";
import { isSceneMessage } from "./scene.js";
import { sendTells, type NgeTransport } from "./transport.js";
import { startWorkingNotices } from "../../../drivers/swg-source/activity.js";

export async function dispatchNgeTell(params: {
  cfg: OpenClawConfig;
  account: ResolvedNgeAccount;
  channelRuntime: PluginRuntimeChannel;
  transport: NgeTransport;
  tell: InboxTell;
  lifecycle: ChannelIngressLifecycle;
  log: PluginLogger;
  onOutbound?: () => void;
}): Promise<void> {
  const { cfg, account, channelRuntime, transport, tell, lifecycle, log } = params;
  const name = tell.from;
  const peerId = normalizeCharacterName(name);
  const messageId = tellEventId(tell);

  const route = resolveAgentRoute({
    cfg,
    channel: NGE_CHANNEL_ID,
    accountId: account.accountId,
    peer: { kind: "direct", id: peerId },
    dmScope: "per-account-channel-peer",
  });

  // The host's bindings chose the agent. A player's tell is never given to the owner's agent.
  const misrouted = checkRoute(account, name, route.agentId);
  if (misrouted) {
    log.warn(`tell from=${name} ${misrouted}; not dispatched.`);
    await sendTells(transport, name, "The agent is not available on this channel right now. Your tell was not passed on.", lifecycle.abortSignal).catch(
      () => undefined,
    );
    return;
  }

  const ingress = await channelRuntime.inbound.ingress.resolveStable({
    channelId: NGE_CHANNEL_ID,
    accountId: account.accountId,
    cfg,
    identity: { key: "swg-character", normalize: normalizeCharacterName, entryIdPrefix: "swg-entry" },
    subject: { stableId: peerId },
    conversation: { kind: "direct", id: peerId },
    contextBinding: { agentId: route.agentId, sessionKey: route.sessionKey, messageId, inboundEventKind: "user_request" },
    event: { kind: "message", authMode: "inbound", mayPair: false },
    dmPolicy: "allowlist",
    allowFrom: account.allowFrom,
  });
  const admission = ingress.ingress?.admission;
  if (ingress.senderAccess?.allowed === false || (admission !== undefined && admission !== "dispatch")) {
    log.info(`tell from=${name} dropped by channel ingress (${admission ?? "sender not allowed"})`);
    return;
  }

  const parsed = Date.parse(tell.ts);
  const timestamp = Number.isNaN(parsed) ? Date.now() : parsed;
  const target = `${NGE_CHANNEL_ID}:${name}`;
  const buildEnvelope = await createChannelInboundEnvelopeBuilderAsync({ cfg, route });
  const body = buildEnvelope({ channel: "SWG", from: name, timestamp, body: tell.text });
  const ctxPayload = channelRuntime.inbound.buildContext({
    channel: NGE_CHANNEL_ID,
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
    message: { body, bodyForAgent: tell.text, rawBody: tell.text, commandBody: tell.text },
    channelIngress: ingress,
  });

  // What an actor sensed is not a tell: the player gets no notices and no automatic reply for it.
  // The agent answers through its actors (and can still send a tell with its own tool).
  const sensed = isSceneMessage(tell.text);
  log.info(`${sensed ? "scene message for" : "tell from"}=${name} dispatched`);
  // Tell the player we are working when the agent is slow to answer (see dm/activity.ts).
  const stopNotices = sensed
    ? () => undefined
    : startWorkingNotices({
    name,
    ackAfterMs: account.ackAfterMs,
    ackText: account.ackText,
    stillWorkingMs: account.stillWorkingMs,
    stillWorkingText: account.stillWorkingText,
    send: (text) => sendTells(transport, name, text, lifecycle.abortSignal),
        onError: (e) => log.warn(`working notice to ${name} failed: ${e instanceof Error ? e.message : String(e)}`),
      });
  try {
    await channelRuntime.inbound.dispatch({
      cfg,
      channel: NGE_CHANNEL_ID,
      accountId: account.accountId,
      route: { agentId: route.agentId, dmScope: route.dmScope, sessionKey: route.sessionKey },
      ctxPayload,
      ...bindIngressLifecycleToReplyOptions(lifecycle),
      delivery: {
        deliver: async (payload: { text?: string }) => {
          // Host notices are for operators, not players.
          if (isHostNoticePayload(payload)) {
            log.info(`host notice for ${name} not sent as a tell: ${payload.text?.slice(0, 120) ?? ""}`);
            return { visibleReplySent: false };
          }
          const text = payload.text?.trim();
          if (!text) return { visibleReplySent: false };
          if (sensed) {
            log.info(`answer to a scene message for ${name} not sent as a tell: ${text.slice(0, 120)}`);
            return { visibleReplySent: false };
          }
          const parts = await sendTells(transport, name, text, lifecycle.abortSignal);
          params.onOutbound?.();
          return { visibleReplySent: parts > 0, content: text };
        },
        onError: (error: unknown) => {
          log.warn(`reply to ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
        },
      },
    });
  } finally {
    stopNotices();
  }
}
