// The swg-source-nge ChannelPlugin, built like swg-emu-precu/chat/channel.ts:
// a direct-only chat channel with createChatChannelPlugin. No secrets: it
// reaches the server through the Docker socket the game master's tools use.
import { buildChannelOutboundSessionRoute, createChatChannelPlugin, type ChannelPlugin } from "openclaw/plugin-sdk/channel-core";
import { createMessageReceiptFromOutboundResults, defineChannelMessageAdapter } from "openclaw/plugin-sdk/channel-outbound";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { TELL_MAX } from "../../../drivers/swg-source/bridge.js";
import { DEFAULT_ACCOUNT_ID, listNgeAccountIds, NGE_CHANNEL_ID, normalizeNgeTarget, resolveNgeAccount, type ResolvedNgeAccount } from "./config.js";
import { sendNgeText } from "./send.js";

export const NGE_FORMATTING_RULES = [
  "Replies are delivered as in-game /tells in Star Wars Galaxies.",
  "Use plain text only: no Markdown, code blocks, tables, bullet lists or links.",
  `Keep replies short, a sentence or two. Long text is split into several tells of up to ${TELL_MAX} characters.`,
  "Nothing but text reaches the player: no images, files, reactions or buttons.",
];

const ngeMessageAdapter = defineChannelMessageAdapter({
  id: NGE_CHANNEL_ID,
  durableFinal: { capabilities: { text: true } },
  send: {
    text: async (ctx: { cfg: OpenClawConfig; accountId?: string | null; to: string; text: string; sessionKey?: string | null }) => {
      const result = await sendNgeText({ cfg: ctx.cfg, accountId: ctx.accountId, to: ctx.to, text: ctx.text, sessionKey: ctx.sessionKey });
      return {
        messageId: result.messageId,
        receipt: createMessageReceiptFromOutboundResults({ results: [{ channel: NGE_CHANNEL_ID, messageId: result.messageId }], kind: "text" }),
      };
    },
  },
});

export const ngeChannelPlugin: ChannelPlugin<ResolvedNgeAccount> = createChatChannelPlugin<ResolvedNgeAccount>({
  base: {
    id: NGE_CHANNEL_ID,
    meta: {
      id: NGE_CHANNEL_ID,
      label: "Star Wars Galaxies NGE",
      selectionLabel: "Star Wars Galaxies NGE (in-game tells)",
      docsPath: "/channels/swg-source-nge",
      docsLabel: "swg-source-nge",
      blurb: "Staff talk to the agent with /tell on a SWG Source NGE server.",
      order: 201,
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
    reload: { configPrefixes: [`channels.${NGE_CHANNEL_ID}`, `plugins.entries.${NGE_CHANNEL_ID}`] },
    config: {
      listAccountIds: listNgeAccountIds,
      resolveAccount: (cfg, accountId) => resolveNgeAccount(cfg, accountId),
      defaultAccountId: () => DEFAULT_ACCOUNT_ID,
      inspectAccount: (cfg, accountId) => {
        const account = resolveNgeAccount(cfg, accountId);
        return { accountId: account.accountId, enabled: account.enabled, configured: account.configured };
      },
      isEnabled: (account) => account.enabled,
      isConfigured: (account) => account.configured,
      describeAccount: (account) => ({
        accountId: account.accountId,
        enabled: account.enabled,
        configured: account.configured,
        dmPolicy: "allowlist",
      }),
      resolveAllowFrom: ({ cfg, accountId }) => resolveNgeAccount(cfg, accountId).allowFrom,
    },
    agentPrompt: {
      inboundFormattingHints: () => ({ text_markup: "plain_text", rules: NGE_FORMATTING_RULES }),
    },
    messaging: {
      targetPrefixes: [NGE_CHANNEL_ID],
      normalizeTarget: normalizeNgeTarget,
      inferTargetChatType: () => "direct",
      targetResolver: {
        looksLikeId: (raw: string) => normalizeNgeTarget(raw) !== undefined,
        hint: "<character first name>",
      },
      resolveOutboundSessionRoute: (params: { cfg: unknown; agentId: string; accountId?: string | null; target: string }) => {
        const name = normalizeNgeTarget(params.target);
        if (!name) return null;
        return buildChannelOutboundSessionRoute({
          cfg: params.cfg,
          agentId: params.agentId,
          channel: NGE_CHANNEL_ID,
          accountId: params.accountId,
          recipientSessionExact: true,
          peer: { kind: "direct", id: name.toLowerCase() },
          chatType: "direct",
          from: `${NGE_CHANNEL_ID}:${params.accountId ?? DEFAULT_ACCOUNT_ID}`,
          to: name,
        });
      },
    },
    status: {
      defaultRuntime: { accountId: DEFAULT_ACCOUNT_ID, running: false },
      buildChannelSummary: ({ snapshot }: { snapshot: Record<string, unknown> }) => snapshot,
      buildAccountSnapshot: async ({ account, runtime }: { account: ResolvedNgeAccount; runtime?: Record<string, unknown> }) => ({
        ...runtime,
        accountId: account.accountId,
        enabled: account.enabled,
        configured: account.configured,
        dmPolicy: "allowlist",
        allowFromCount: account.allowFrom.length,
        ...(account.problems.length > 0 ? { problems: account.problems } : {}),
      }),
    },
    gateway: {
      startAccount: async (ctx) => (await import("./monitor.js")).startNgeAccount(ctx),
    },
    message: ngeMessageAdapter,
  },
  outbound: {
    base: { deliveryMode: "direct" },
    attachedResults: {
      channel: NGE_CHANNEL_ID,
      sendText: (params) => sendNgeText(params),
    },
  },
});
