// gateway.startAccount: long-poll the Core3 inbox and feed a durable ingress
// queue. This is the "awaited polling" transport class from
// docs/plugins/sdk-channel-plugins/durable-ingress.md: the remote cursor
// (`after`) moves only once the message is appended to OpenClaw's queue, and the
// queue's drain dispatches the agent turn. The poll loop therefore keeps polling
// while an agent run is in progress, which the server needs to keep the agent
// marked online. Pattern taken from extensions/x/src/monitor.ts.
import type { ChannelGatewayContext } from "openclaw/plugin-sdk/channel-contract";
import { createChannelIngressError, createChannelIngressMonitor } from "openclaw/plugin-sdk/channel-outbound";
import { createRuntimeConfigReader } from "openclaw/plugin-sdk/runtime-config-snapshot";
import type { PluginRuntimeChannel } from "openclaw/plugin-sdk/runtime-store";
import { parseInboxMessage, SwgApiError, type SwgInboxMessage } from "./client.js";
import { isCharacterAllowed, normalizeCharacterName, resolveSwgAccount, SWG_CHANNEL_ID, type ResolvedSwgAccount } from "./config.js";
import { dispatchSwgMessage, swgEventId } from "./inbound.js";
import { runPollLoop } from "./poll.js";
import { getSwgChatRuntime } from "./runtime.js";
import { createClientForAccount } from "./send.js";

type IngressPayload = { version: number; rawEvent: string };

const InvalidSwgEvent = createChannelIngressError("InvalidSwgEvent");

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function startSwgAccount(ctx: ChannelGatewayContext<ResolvedSwgAccount>): Promise<void> {
  const core = getSwgChatRuntime();
  const account = ctx.account;
  const accountId = account.accountId;
  const log = core.logging.getChildLogger({ channel: SWG_CHANNEL_ID, accountId });

  if (!account.configured || account.tokenStatus !== "available") {
    const problem = account.problems.join("; ") || "channels.swg-emu-precu is not configured";
    ctx.setStatus({
      ...ctx.getStatus(),
      accountId,
      running: false,
      configured: account.configured,
      lifecycle: "blocked",
      lastError: problem,
    });
    throw new Error(`swg channel cannot start: ${problem}`);
  }

  const readConfig = createRuntimeConfigReader(ctx.cfg);
  // SAFETY: as in extensions/a2a/src/channel.ts, the Gateway injects the full channel runtime.
  const channelRuntime = (ctx.channelRuntime ?? core.channel) as PluginRuntimeChannel;
  const client = createClientForAccount(account);
  const currentAccount = () => resolveSwgAccount(readConfig(), accountId);

  let lastConnectedAt: number | null = null;
  let lastDisconnect: { at: number } | null = null;
  const publish = (patch: Record<string, unknown>) => {
    ctx.setStatus({
      ...ctx.getStatus(),
      accountId,
      running: true,
      configured: true,
      enabled: account.enabled,
      lastConnectedAt,
      lastDisconnect,
      ...patch,
    });
  };

  if (account.allowFrom.length === 0) {
    log.warn("channels.swg-emu-precu.allowFrom is empty: every tell is dropped. Add character names, or \"*\".");
  }

  const queue = core.state.openChannelIngressQueue<IngressPayload>({ accountId });
  const ingress = createChannelIngressMonitor<SwgInboxMessage, string, IngressPayload>({
    queue,
    // One lane per character keeps each conversation in order.
    inspect: (message) => ({ eventId: swgEventId(message), laneKey: normalizeCharacterName(message.from) }),
    payload: {
      storage: "raw-event",
      version: 1,
      serialize: (message) => JSON.stringify(message),
      deserialize: (value) => {
        const message = parseInboxMessage(JSON.parse(value));
        if (!message) throw new InvalidSwgEvent("Invalid stored SWG tell");
        return message;
      },
      createClaimError: () => new InvalidSwgEvent("SWG tell identity changed after admission"),
    },
    pollIntervalMs: 5 * 60_000,
    retention: {
      completedMaxEntries: 2_000,
      completedTtlMs: 30 * 24 * 60 * 60 * 1_000,
      failedMaxEntries: 1_000,
    },
    abortSignal: ctx.abortSignal,
    deliver: async (message, lifecycle) => {
      const cfg = readConfig();
      const current = resolveSwgAccount(cfg, accountId);
      // allowFrom can change while a tell waits in the queue.
      if (!isCharacterAllowed(current.allowFrom, message.from)) {
        log.info(`tell id=${message.id} from=${message.from} dropped: not in channels.swg-emu-precu.allowFrom`);
        return;
      }
      publish({ lastInboundAt: Date.now() });
      await dispatchSwgMessage({
        cfg,
        account: current,
        channelRuntime,
        client,
        message,
        lifecycle,
        log,
        onOutbound: () => publish({ lastOutboundAt: Date.now() }),
      });
    },
    onError: (error) => {
      log.warn(`swg ingress failed; pending tells will retry: ${describeError(error)}`);
    },
    drain: {
      resolveNonRetryableFailure: (error: unknown) =>
        error instanceof InvalidSwgEvent ? { reason: "invalid-event", message: error.message } : null,
    },
  });

  ingress.start();
  publish({ lifecycle: "starting", connected: false });
  log.info(`polling ${account.baseUrl} (wait ${account.pollWaitSeconds}s)`);

  try {
    await runPollLoop({
      signal: ctx.abortSignal,
      fetchInbox: (after, signal) =>
        client.fetchInbox({ after, waitSeconds: currentAccount().pollWaitSeconds, signal }),
      admit: async (message) => {
        await ingress.admit(message);
      },
      isAllowed: (name) => isCharacterAllowed(currentAccount().allowFrom, name),
      onDropped: (message, reason) => log.info(`tell id=${message.id} from=${message.from} dropped: ${reason}`),
      onStatus: (status) => {
        if (status.kind === "connected") {
          lastConnectedAt = Date.now();
          lastDisconnect = null;
          log.info(`connected${status.agent ? ` as ${status.agent}` : ""}`);
          publish({ connected: true, lifecycle: "ready", lastError: null, agentName: status.agent });
          return;
        }
        const message = describeError(status.error);
        const authFailure = status.error instanceof SwgApiError && status.error.isAuthFailure;
        if (lastConnectedAt !== null && lastDisconnect === null) lastDisconnect = { at: Date.now() };
        if (status.consecutiveFailures === 1 || status.consecutiveFailures % 10 === 0) {
          log.warn(`inbox poll failed (${status.consecutiveFailures}x), retry in ${status.retryInMs} ms: ${message}`);
        }
        publish({
          connected: false,
          lifecycle: authFailure ? "blocked" : "recovering",
          lastError: message,
        });
      },
    });
  } finally {
    await ingress.stop();
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: false, connected: false, lifecycle: "stopped" });
  }
}
