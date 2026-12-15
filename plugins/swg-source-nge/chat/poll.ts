// The inbox read loop. Pure: the caller supplies the read, the admission into
// OpenClaw and the allowFrom check, so the tests drive it with fakes.
//
// Unlike swg-emu-precu's REST inbox there is no server-side cursor: the file is
// append-only and the tailer's byte offset is the cursor. A line whose admission
// fails is retried on the next round (kept in `pending`), so a failed hand-off
// does not lose the tell; the ingress queue drops repeats by event id.
import { parseInboxLine, type InboxTell } from "../../../drivers/swg-source/bridge.js";

export type InboxLoopOptions = {
  read(signal: AbortSignal): Promise<string[]>;
  admit(tell: InboxTell): Promise<void>;
  isAllowed(name: string): boolean;
  signal: AbortSignal;
  intervalMs(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  onDropped?(tell: InboxTell, reason: string): void;
  onError?(error: unknown, consecutiveFailures: number): void;
  onConnected?(): void;
  /** Tells addressed to someone else are not the agent's (the ChatServer writes only its own; this is a second check). */
  agentName?: string;
};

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

/** One round: read new lines, admit each allowed tell. Returns the tells still pending. */
export async function inboxRound(opts: InboxLoopOptions, pending: InboxTell[]): Promise<InboxTell[]> {
  const queue = [...pending];
  for (const line of await opts.read(opts.signal)) {
    const tell = parseInboxLine(line);
    if (tell) queue.push(tell);
  }
  const left: InboxTell[] = [];
  for (let i = 0; i < queue.length; i++) {
    const tell = queue[i] as InboxTell;
    if (opts.signal.aborted) return queue.slice(i);
    if (opts.agentName && tell.to && tell.to.trim().toLowerCase() !== opts.agentName.trim().toLowerCase()) {
      opts.onDropped?.(tell, `addressed to ${tell.to}, not ${opts.agentName}`);
      continue;
    }
    if (!opts.isAllowed(tell.from)) {
      opts.onDropped?.(tell, "not in channels.swg-source-nge.allowFrom");
      continue;
    }
    try {
      await opts.admit(tell);
    } catch (error) {
      // Keep order: this one and everything after it wait for the next round.
      left.push(...queue.slice(i));
      throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { pending: left });
    }
  }
  return left;
}

/** Runs until `signal` aborts. Never throws for read or admission errors. */
export async function runInboxLoop(opts: InboxLoopOptions): Promise<void> {
  let pending: InboxTell[] = [];
  let failures = 0;
  let connected = false;
  while (!opts.signal.aborted) {
    try {
      pending = await inboxRound(opts, pending);
      failures = 0;
      if (!connected) {
        connected = true;
        opts.onConnected?.();
      }
    } catch (error) {
      if (opts.signal.aborted) break;
      const kept = (error as { pending?: InboxTell[] }).pending;
      if (kept) pending = kept;
      failures += 1;
      connected = false;
      opts.onError?.(error, failures);
    }
    await opts.sleep(failures ? Math.min(60_000, opts.intervalMs() * 2 ** Math.min(failures, 5)) : opts.intervalMs(), opts.signal);
  }
}
