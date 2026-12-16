// gateway.startAccount: follow the ChatServer's agent inbox file and feed a
// durable ingress queue, as swg-emu-precu/chat/monitor.ts does with the Core3
// REST inbox. The queue's drain runs the agent turn, so reading never waits for
// the agent.
import type { ChannelGatewayContext } from "openclaw/plugin-sdk/channel-contract";
import { createChannelIngressError, createChannelIngressMonitor } from "openclaw/plugin-sdk/channel-outbound";
import { createRuntimeConfigReader } from "openclaw/plugin-sdk/runtime-config-snapshot";
import type { PluginRuntimeChannel } from "openclaw/plugin-sdk/runtime-store";
import { parseInboxLine, type InboxTell } from "../../../drivers/swg-source/bridge.js";
import {
  isCharacterAllowed,
  NGE_CHANNEL_ID,
  normalizeCharacterName,
  resolveNgeAccount,
  STARTUP_REPLAY_BYTES,
  tellEventId,
  type ResolvedNgeAccount,
} from "./config.js";
import { createAccessChecker } from "./access.js";
import { dispatchNgeTell } from "./inbound.js";
import { abortableSleep, runInboxLoop } from "./poll.js";
import { getNgeChatRuntime } from "./runtime.js";
import { isSceneMessage, sceneMessages } from "./scene.js";
import { createTransport, sendTells } from "./transport.js";

type IngressPayload = { version: number; rawEvent: string };

const InvalidNgeEvent = createChannelIngressError("InvalidNgeEvent");

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function startNgeAccount(ctx: ChannelGatewayContext<ResolvedNgeAccount>): Promise<void> {
  const core = getNgeChatRuntime();
  const account = ctx.account;
  const accountId = account.accountId;
  const log = core.logging.getChildLogger({ channel: NGE_CHANNEL_ID, accountId });

  if (!account.configured) {
    const problem = account.problems.join("; ") || `channels.${NGE_CHANNEL_ID} is not configured`;
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: false, configured: false, lifecycle: "blocked", lastError: problem });
    throw new Error(`swg-source-nge channel cannot start: ${problem}`);
  }

  const readConfig = createRuntimeConfigReader(ctx.cfg);
  const channelRuntime = (ctx.channelRuntime ?? core.channel) as PluginRuntimeChannel;
  const transport = createTransport(account.settings);
  const currentAccount = () => resolveNgeAccount(readConfig(), accountId);
  // access = admins | godmode: ask the game who the sender is (the chat server does not know)
  const access = createAccessChecker({ inspect: (name) => transport.server.gm.inspect({ player: name }) });

  const publish = (patch: Record<string, unknown>) => {
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: true, configured: true, enabled: account.enabled, ...patch });
  };

  if (account.allowFrom.length === 0) {
    log.warn(`channels.${NGE_CHANNEL_ID}.allowFrom is empty: every tell is dropped. Add character names, or "*".`);
  }

  /** Players whose turn is running: that turn reads its scene itself, so it is not woken again. */
  const inTurn = new Set<string>();

  const queue = core.state.openChannelIngressQueue<IngressPayload>({ accountId });
  const ingress = createChannelIngressMonitor<InboxTell, string, IngressPayload>({
    queue,
    inspect: (tell) => ({ eventId: tellEventId(tell), laneKey: normalizeCharacterName(tell.from) }),
    payload: {
      storage: "raw-event",
      version: 1,
      serialize: (tell) => JSON.stringify({ type: "tell", ...tell }),
      deserialize: (value) => {
        const tell = parseInboxLine(value);
        if (!tell) throw new InvalidNgeEvent("Invalid stored SWG tell");
        return tell;
      },
      createClaimError: () => new InvalidNgeEvent("SWG tell identity changed after admission"),
    },
    pollIntervalMs: 5 * 60_000,
    retention: { completedMaxEntries: 2_000, completedTtlMs: 30 * 24 * 60 * 60 * 1_000, failedMaxEntries: 1_000 },
    abortSignal: ctx.abortSignal,
    deliver: async (tell, lifecycle) => {
      const cfg = readConfig();
      const current = resolveNgeAccount(cfg, accountId);
      if (!isCharacterAllowed(current.allowFrom, tell.from)) {
        log.info(`tell from=${tell.from} dropped: not in channels.${NGE_CHANNEL_ID}.allowFrom`);
        return;
      }
      if (!(await access.allowed(current.access, tell.from))) {
        log.info(`tell from=${tell.from} refused: channels.${NGE_CHANNEL_ID}.access is ${current.access}`);
        // A scene message was not sent by the player: they are not told about it.
        if (!isSceneMessage(tell.text) && access.shouldNotify(tell.from)) {
          await sendTells(transport, tell.from, current.accessDeniedText, lifecycle.abortSignal).catch((error: unknown) =>
            log.warn(`could not tell ${tell.from} they were refused: ${describeError(error)}`),
          );
        }
        return;
      }
      publish({ lastInboundAt: Date.now() });
      const peer = normalizeCharacterName(tell.from);
      inTurn.add(peer);
      try {
        await dispatchNgeTell({
          cfg,
          account: current,
          channelRuntime,
          transport,
          tell,
          lifecycle,
          log,
          onOutbound: () => publish({ lastOutboundAt: Date.now() }),
        });
      } finally {
        inTurn.delete(peer);
      }
    },
    onError: (error) => log.warn(`swg-source-nge ingress failed; pending tells will retry: ${describeError(error)}`),
    drain: {
      resolveNonRetryableFailure: (error: unknown) =>
        error instanceof InvalidNgeEvent ? { reason: "invalid-event", message: error.message } : null,
    },
  });

  ingress.start();
  publish({ lifecycle: "starting", connected: false });
  log.info(`reading ${account.settings.inboxFile} in ${account.settings.serverContainer} every ${account.pollIntervalMs} ms`);

  try {
    await runInboxLoop({
      signal: ctx.abortSignal,
      agentName: account.settings.agentChatName,
      read: async (signal) => {
        // Tells written while the gateway was down are still in the last few KB;
        // the queue drops any it has already handled.
        if (!transport.inbox.primed) await transport.inbox.prime(STARTUP_REPLAY_BYTES, signal);
        const tells = await transport.inbox.read(signal);
        // What scene actors sensed since the last round wakes the agent for the player who caused
        // it. Nothing from before this start is replayed, and a failure here never holds up a tell.
        let sensed: string[] = [];
        try {
          if (!transport.events.primed) await transport.events.prime("end", signal);
          else sensed = sceneMessages(await transport.events.read(signal), account.settings.agentChatName, (player) => inTurn.has(normalizeCharacterName(player)));
        } catch (error) {
          log.warn(`scene events not read: ${describeError(error)}`);
        }
        return [...tells, ...sensed];
      },
      admit: async (tell) => {
        await ingress.admit(tell);
      },
      isAllowed: (name) => isCharacterAllowed(currentAccount().allowFrom, name),
      intervalMs: () => currentAccount().pollIntervalMs,
      sleep: abortableSleep,
      onDropped: (tell, reason) => log.info(`tell from=${tell.from} dropped: ${reason}`),
      onConnected: () => {
        log.info("inbox readable");
        publish({ connected: true, lifecycle: "ready", lastError: null, lastConnectedAt: Date.now() });
      },
      onError: (error, failures) => {
        if (failures === 1 || failures % 10 === 0) log.warn(`inbox read failed (${failures}x): ${describeError(error)}`);
        publish({ connected: false, lifecycle: "recovering", lastError: describeError(error) });
      },
    });
  } finally {
    await ingress.stop();
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: false, connected: false, lifecycle: "stopped" });
  }
}
