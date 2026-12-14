// The swg ChannelPlugin. Shape follows extensions/a2a/src/channel.ts and
// channel-base.ts (direct-only chat channel built with createChatChannelPlugin).
import {
  buildChannelOutboundSessionRoute,
  createChatChannelPlugin,
  type ChannelPlugin,
} from "openclaw/plugin-sdk/channel-core";
import {
  createMessageReceiptFromOutboundResults,
  defineChannelMessageAdapter,
} from "openclaw/plugin-sdk/channel-outbound";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { normalizeSwgTarget } from "./client.js";
import {
  DEFAULT_ACCOUNT_ID,
  listSwgAccountIds,
  resolveSwgAccount,
  SWG_CHANNEL_ID,
  type ResolvedSwgAccount,
} from "./config.js";
import { channelSecrets } from "./secret-contract.js";
import { sendSwgText } from "./send.js";

export const SWG_FORMATTING_RULES = [
  "Replies are delivered as in-game /tells in Star Wars Galaxies.",
  "Use plain text only: no Markdown, code blocks, tables, bullet lists or links.",
  "Keep replies short, a sentence or two. Long text is split into several tells of about 240 characters.",
  "Nothing but text reaches the player: no images, files, reactions or buttons.",
];

const swgMessageAdapter = defineChannelMessageAdapter({
  id: SWG_CHANNEL_ID,
  durableFinal: { capabilities: { text: true } },
  send: {
    text: async (ctx: { cfg: OpenClawConfig; accountId?: string | null; to: string; text: string; sessionKey?: string | null }) => {
      const result = await sendSwgText({
        cfg: ctx.cfg,
        accountId: ctx.accountId,
        to: ctx.to,
        text: ctx.text,
        sessionKey: ctx.sessionKey,
      });
      return {
        messageId: result.messageId,
        receipt: createMessageReceiptFromOutboundResults({
          results: [{ channel: SWG_CHANNEL_ID, messageId: result.messageId }],
          kind: "text",
        }),
      };
    },
  },
});

export const swgChannelPlugin: ChannelPlugin<ResolvedSwgAccount> = createChatChannelPlugin<ResolvedSwgAccount>({
  base: {
    id: SWG_CHANNEL_ID,
    meta: {
      id: SWG_CHANNEL_ID,
      label: "Star Wars Galaxies",
      selectionLabel: "Star Wars Galaxies (in-game tells)",
      docsPath: "/channels/swg",
      docsLabel: "swg-emu-precu",
      blurb: "Staff talk to the agent with /tell on a SWGEmu server.",
      order: 200,
    },
    capabilities: {
      chatTypes: ["direct"],
      media: false,
      reactions: false,
      threads: false,
      polls: false,
      nativeCommands: false,
      blockStreaming: false,
    },
    reload: { configPrefixes: [`channels.${SWG_CHANNEL_ID}`] },
    config: {
      listAccountIds: listSwgAccountIds,
      resolveAccount: (cfg, accountId) => resolveSwgAccount(cfg, accountId),
      defaultAccountId: () => DEFAULT_ACCOUNT_ID,
      inspectAccount: (cfg, accountId) => {
        const account = resolveSwgAccount(cfg, accountId);
        return {
          accountId: account.accountId,
          enabled: account.enabled,
          configured: account.configured,
          tokenStatus: account.tokenStatus,
        };
      },
      isEnabled: (account) => account.enabled,
      isConfigured: (account) => account.configured,
      describeAccount: (account) => ({
        accountId: account.accountId,
        enabled: account.enabled,
        configured: account.configured,
        dmPolicy: "allowlist",
      }),
      resolveAllowFrom: ({ cfg, accountId }) => resolveSwgAccount(cfg, accountId).allowFrom,
    },
    secrets: channelSecrets,
    agentPrompt: {
      inboundFormattingHints: () => ({ text_markup: "plain_text", rules: SWG_FORMATTING_RULES }),
    },
    messaging: {
      targetPrefixes: [SWG_CHANNEL_ID],
      normalizeTarget: normalizeSwgTarget,
      inferTargetChatType: () => "direct",
      targetResolver: {
        looksLikeId: (raw: string) => normalizeSwgTarget(raw) !== undefined,
        hint: "<character first name>",
      },
      resolveOutboundSessionRoute: (params: {
        cfg: unknown;
        agentId: string;
        accountId?: string | null;
        target: string;
      }) => {
        const name = normalizeSwgTarget(params.target);
        if (!name) return null;
        return buildChannelOutboundSessionRoute({
          cfg: params.cfg,
          agentId: params.agentId,
          channel: SWG_CHANNEL_ID,
          accountId: params.accountId,
          recipientSessionExact: true,
          peer: { kind: "direct", id: name.toLowerCase() },
          chatType: "direct",
          from: `${SWG_CHANNEL_ID}:${params.accountId ?? DEFAULT_ACCOUNT_ID}`,
          to: name,
        });
      },
    },
    status: {
      defaultRuntime: { accountId: DEFAULT_ACCOUNT_ID, running: false },
      buildChannelSummary: ({ snapshot }: { snapshot: Record<string, unknown> }) => snapshot,
      buildAccountSnapshot: async ({
        account,
        runtime,
      }: {
        account: ResolvedSwgAccount;
        runtime?: Record<string, unknown>;
      }) => ({
        ...runtime,
        accountId: account.accountId,
        enabled: account.enabled,
        configured: account.configured,
        tokenStatus: account.tokenStatus,
        dmPolicy: "allowlist",
        allowFromCount: account.allowFrom.length,
        ...(account.problems.length > 0 ? { problems: account.problems } : {}),
      }),
    },
    gateway: {
      // Lazy import keeps setup and discovery loads free of the poll loop.
      startAccount: async (ctx) => (await import("./monitor.js")).startSwgAccount(ctx),
    },
    message: swgMessageAdapter,
  },
  outbound: {
    base: { deliveryMode: "direct" },
    attachedResults: {
      channel: SWG_CHANNEL_ID,
      sendText: (params) => sendSwgText(params),
    },
  },
});
