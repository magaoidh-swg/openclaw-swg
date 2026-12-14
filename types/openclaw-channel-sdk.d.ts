/**
 * Minimal type shim for the channel parts of the OpenClaw plugin SDK, so CI can
 * typecheck the channel plugins without the `openclaw` package (which ships JS only).
 *
 * Every declaration here mirrors a call made by a bundled channel in OpenClaw
 * 2026.12.3: `extensions/a2a` (small direct-message channel) and `extensions/x`
 * (polling channel with a durable ingress queue). Shapes are deliberately loose
 * where the plugin only passes values through; they describe what the swg-emu-precu channel
 * uses, not the full SDK surface.
 */

declare module "openclaw/plugin-sdk/config-contracts" {
  export type OpenClawConfig = {
    channels?: Record<string, any> | null;
    [key: string]: unknown;
  };
}

declare module "openclaw/plugin-sdk/runtime-store" {
  export type PluginLogger = {
    info(message: string): void;
    warn(message: string): void;
    error?(message: string): void;
    debug?(message: string): void;
  };

  export type ChannelIngressQueue<TPayload = unknown> = {
    purge?(params?: { signal?: AbortSignal }): Promise<number>;
    readonly __payload?: TPayload;
    [key: string]: unknown;
  };

  export type PluginRuntime = {
    version?: string;
    logging: {
      getChildLogger(bindings: Record<string, unknown>): PluginLogger;
    };
    state: {
      /** extensions/x/src/monitor.ts */
      openChannelIngressQueue<TPayload>(params: { accountId: string }): ChannelIngressQueue<TPayload>;
    };
    channel: PluginRuntimeChannel;
    [key: string]: unknown;
  };

  export type PluginRuntimeChannel = {
    inbound: {
      ingress: {
        /** extensions/a2a/src/inbound.ts, extensions/x/src/ingress.ts */
        resolveStable(params: Record<string, unknown>): Promise<ChannelIngressResult>;
      };
      /** extensions/a2a/src/inbound.ts, extensions/x/src/monitor.ts */
      buildContext(params: Record<string, unknown>): unknown;
      /** extensions/a2a/src/inbound.ts, extensions/x/src/monitor.ts */
      dispatch(params: Record<string, unknown>): Promise<unknown>;
    };
    [key: string]: unknown;
  };

  export type ChannelIngressResult = {
    senderAccess?: { allowed?: boolean; reason?: string };
    ingress?: { admission?: string };
    [key: string]: unknown;
  };

  export function createPluginRuntimeStore<T>(params: { pluginId: string; errorMessage: string }): {
    setRuntime(runtime: T): void;
    getRuntime(): T;
  };
}

declare module "openclaw/plugin-sdk/channel-contract" {
  import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
  import type { PluginRuntimeChannel } from "openclaw/plugin-sdk/runtime-store";

  export type ChannelAccountStatus = Record<string, unknown>;

  export type ChannelGatewayContext<TAccount = unknown> = {
    cfg: OpenClawConfig;
    accountId: string;
    account: TAccount;
    abortSignal: AbortSignal;
    setStatus(next: ChannelAccountStatus): void;
    getStatus(): ChannelAccountStatus;
    channelRuntime?: PluginRuntimeChannel;
    [key: string]: unknown;
  };
}

declare module "openclaw/plugin-sdk/channel-core" {
  import type { ChannelGatewayContext } from "openclaw/plugin-sdk/channel-contract";
  import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
  import type { PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

  export type ChannelSendTextParams = {
    cfg: OpenClawConfig;
    accountId?: string | null;
    to: string;
    text: string;
    assertDirectAdapterHandoff?: () => void;
    [key: string]: unknown;
  };

  export type ChannelPlugin<TAccount = any> = {
    id: string;
    meta?: Record<string, unknown>;
    capabilities?: Record<string, unknown>;
    reload?: { configPrefixes?: string[]; noopPrefixes?: string[] };
    config: {
      listAccountIds(cfg: OpenClawConfig): string[];
      resolveAccount(cfg: OpenClawConfig, accountId?: string | null): TAccount;
      defaultAccountId?(cfg: OpenClawConfig): string;
      inspectAccount?(cfg: OpenClawConfig, accountId?: string | null): Record<string, unknown>;
      isEnabled?(account: TAccount): boolean;
      isConfigured?(account: TAccount): boolean;
      describeAccount?(account: TAccount): Record<string, unknown>;
      resolveAllowFrom?(params: { cfg: OpenClawConfig; accountId?: string | null }): string[];
      [key: string]: unknown;
    };
    secrets?: unknown;
    agentPrompt?: {
      inboundFormattingHints?(params?: unknown): { text_markup: string; rules: string[] };
      messageToolHints?(params?: unknown): string[];
      [key: string]: unknown;
    };
    messaging?: Record<string, unknown>;
    status?: Record<string, unknown>;
    gateway?: {
      startAccount?(ctx: ChannelGatewayContext<TAccount>): Promise<unknown>;
      [key: string]: unknown;
    };
    message?: unknown;
    outbound?: Record<string, unknown>;
    [key: string]: unknown;
  };

  /** extensions/a2a/src/channel.ts */
  export function createChatChannelPlugin<TAccount>(params: {
    base: ChannelPlugin<TAccount>;
    outbound?: {
      base?: Record<string, unknown>;
      attachedResults?: {
        channel: string;
        sendText(params: ChannelSendTextParams): Promise<{ to?: string; messageId: string }>;
      };
    };
    [key: string]: unknown;
  }): ChannelPlugin<TAccount>;

  /** extensions/a2a/src/channel.ts */
  export function buildChannelOutboundSessionRoute(params: Record<string, unknown>): unknown;

  /** docs/plugins/sdk-entrypoints/define-channel-plugin-entry.md */
  export function defineChannelPluginEntry<TAccount>(params: {
    id: string;
    name: string;
    description: string;
    plugin: ChannelPlugin<TAccount>;
    setRuntime?: (runtime: PluginRuntime) => void;
    registerCliMetadata?: (api: unknown) => void;
    registerFull?: (api: unknown) => void;
    configSchema?: unknown;
  }): unknown;
}

declare module "openclaw/plugin-sdk/channel-outbound" {
  /** extensions/a2a/src/channel.ts */
  export function defineChannelMessageAdapter(params: Record<string, unknown>): unknown;
  /** extensions/a2a/src/channel.ts */
  export function createMessageReceiptFromOutboundResults(params: {
    results: Array<{ channel: string; messageId: string }>;
    kind: string;
  }): unknown;

  export type ChannelIngressLifecycle = {
    abortSignal: AbortSignal;
    [key: string]: unknown;
  };

  export type ChannelIngressMonitor<TRaw> = {
    start(): void;
    admit(raw: TRaw): Promise<unknown>;
    stop(): Promise<void>;
  };

  /** extensions/x/src/monitor.ts; docs/plugins/sdk-channel-outbound.md */
  export function createChannelIngressMonitor<TRaw, TLane = string, TPayload = unknown>(params: {
    queue: unknown;
    inspect(raw: TRaw): { eventId: string; laneKey: TLane } | null;
    payload: {
      storage: "raw-event";
      version: number;
      serialize(value: TRaw): string;
      deserialize(value: string): TRaw;
      createClaimError(): Error;
    };
    pollIntervalMs: number;
    retention: { completedMaxEntries: number; completedTtlMs: number; failedMaxEntries: number };
    abortSignal: AbortSignal;
    deliver(raw: TRaw, lifecycle: ChannelIngressLifecycle): Promise<unknown>;
    onError?(error: unknown): void;
    drain?: Record<string, unknown>;
    readonly __payload?: TPayload;
  }): ChannelIngressMonitor<TRaw>;

  /** extensions/x/src/monitor.ts */
  export function bindIngressLifecycleToReplyOptions(lifecycle: ChannelIngressLifecycle): Record<string, unknown>;

  /** extensions/x/src/monitor.ts */
  export function createChannelIngressError(name: string): new (message: string) => Error;
}

declare module "openclaw/plugin-sdk/channel-inbound" {
  import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
  /** extensions/a2a/src/inbound.ts */
  export function createChannelInboundEnvelopeBuilderAsync(params: {
    cfg: OpenClawConfig;
    route: unknown;
  }): Promise<(params: { channel: string; from: string; timestamp: number; body: string }) => string>;
}

declare module "openclaw/plugin-sdk/routing" {
  import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
  export type ResolvedAgentRoute = {
    agentId: string;
    sessionKey: string;
    accountId?: string;
    dmScope?: string;
    [key: string]: unknown;
  };
  /** extensions/a2a/src/inbound.ts */
  export function resolveAgentRoute(params: {
    cfg: OpenClawConfig;
    channel: string;
    accountId: string;
    peer: { kind: "direct" | "group"; id: string };
    dmScope?: string;
  }): ResolvedAgentRoute;
}

declare module "openclaw/plugin-sdk/runtime-config-snapshot" {
  import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
  /** extensions/x/src/monitor.ts */
  export function createRuntimeConfigReader(cfg: OpenClawConfig): () => OpenClawConfig;
}

declare module "openclaw/plugin-sdk/error-runtime" {
  /** extensions/a2a/src/outbound.ts */
  export class PlatformMessageNotDispatchedError extends Error {
    constructor(message: string, options: { cause: unknown; retryable: boolean });
  }
}

declare module "openclaw/plugin-sdk/channel-secret-basic-runtime" {
  /** docs/plugins/sdk-channel-plugins.md (secret-contract-api) */
  export function createSimpleChannelSecretContract(params: {
    channelKey: string;
    label: string;
    accountFields: string[];
    channelFields: string[];
    mode: string;
  }): {
    secretTargetRegistryEntries: unknown;
    collectRuntimeConfigAssignments: unknown;
    [key: string]: unknown;
  };
}

declare module "openclaw/plugin-sdk/reply-payload" {
  /** docs/plugins/sdk-channel-plugins.md: host errors, status notices and metadata-only diagnostics. */
  export function isHostNoticePayload(payload: unknown): boolean;
}
