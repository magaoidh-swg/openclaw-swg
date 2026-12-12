// The inbox long-poll loop. Pure: the caller supplies the fetch, the admission
// into OpenClaw, and the allowFrom check, so the tests drive it with fakes.
//
// Acknowledgement is the `after` cursor: the server drops every message up to
// `after` when it receives the next poll. The cursor only moves past a message
// once `admit` has resolved (or the message was deliberately dropped), so a
// failed hand-off or a crash makes the server deliver it again.
import type { SwgInbox, SwgInboxMessage } from "./client.js";

export type PollStatus =
  | { kind: "connected"; agent?: string }
  | { kind: "error"; error: unknown; consecutiveFailures: number; retryInMs: number };

export type PollLoopOptions = {
  fetchInbox(after: number, signal: AbortSignal): Promise<SwgInbox>;
  /** Hand one message to OpenClaw. Resolving means it is safe to acknowledge. */
  admit(message: SwgInboxMessage): Promise<void>;
  /** Second gate on top of the server's admin check. */
  isAllowed(name: string): boolean;
  signal: AbortSignal;
  onStatus?(status: PollStatus): void;
  onDropped?(message: SwgInboxMessage, reason: string): void;
  onAdmitted?(message: SwgInboxMessage): void;
  initialAfter?: number;
  backoff?: { initialMs?: number; maxMs?: number };
  /** An empty reply faster than this is padded, so a server that ignores `wait` cannot spin the loop. */
  minEmptyPollMs?: number;
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
  now?(): number;
};

export const DEFAULT_BACKOFF = { initialMs: 1_000, maxMs: 60_000 } as const;

export function backoffDelay(failures: number, initialMs: number, maxMs: number): number {
  if (failures <= 0) return 0;
  const exponent = Math.min(failures - 1, 30);
  return Math.min(maxMs, initialMs * 2 ** exponent);
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Runs until `signal` aborts. Never throws for transport or admission errors. */
export async function runPollLoop(options: PollLoopOptions): Promise<{ after: number }> {
  const { signal } = options;
  const sleep = options.sleep ?? abortableSleep;
  const now = options.now ?? Date.now;
  const initialMs = options.backoff?.initialMs ?? DEFAULT_BACKOFF.initialMs;
  const maxMs = options.backoff?.maxMs ?? DEFAULT_BACKOFF.maxMs;
  const minEmptyPollMs = options.minEmptyPollMs ?? 1_000;
  let after = Math.max(0, options.initialAfter ?? 0);
  let failures = 0;
  let connected = false;

  const fail = async (error: unknown) => {
    failures += 1;
    connected = false;
    const retryInMs = backoffDelay(failures, initialMs, maxMs);
    options.onStatus?.({ kind: "error", error, consecutiveFailures: failures, retryInMs });
    await sleep(retryInMs, signal);
  };

  while (!signal.aborted) {
    const startedAt = now();
    let inbox: SwgInbox;
    try {
      inbox = await options.fetchInbox(after, signal);
    } catch (error) {
      if (signal.aborted) break;
      await fail(error);
      continue;
    }
    if (signal.aborted) break;
    if (!connected) {
      connected = true;
      options.onStatus?.({ kind: "connected", agent: inbox.agent });
    }

    // The server restarted and its ids began again. Everything up to its new
    // last id was already dropped by this poll, so carry on from there.
    if (typeof inbox.lastId === "number" && inbox.lastId < after) {
      after = Math.max(0, inbox.lastId);
    }

    let admissionFailed = false;
    for (const message of inbox.messages) {
      if (signal.aborted) break;
      if (message.id <= after) continue;
      if (!options.isAllowed(message.from)) {
        options.onDropped?.(message, "not in channels.swg.allowFrom");
        after = message.id;
        continue;
      }
      try {
        await options.admit(message);
      } catch (error) {
        if (signal.aborted) break;
        // Leave `after` before this message so the next poll delivers it again.
        admissionFailed = true;
        await fail(error);
        break;
      }
      after = message.id;
      options.onAdmitted?.(message);
    }
    if (!admissionFailed) failures = 0;

    if (!admissionFailed && inbox.messages.length === 0) {
      const elapsed = now() - startedAt;
      if (elapsed < minEmptyPollMs) await sleep(minEmptyPollMs - elapsed, signal);
    }
  }
  return { after };
}
