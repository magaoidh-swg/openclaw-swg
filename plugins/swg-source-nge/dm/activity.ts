// Keeps a player informed while the agent works. The agent's reply to a /tell only goes out when
// its run ends, which can take a minute or more (many lookups, an eval); in game that silence
// reads as "Holocron is broken". So while a tell is being handled:
//   - after ackAfterMs with nothing sent to that player yet, send ackText once;
//   - then every stillWorkingMs without any tell to that player, send stillWorkingText (capped).
// "Sent" means any tell to that character from agentChatName: the channel's replies and the
// agent's own nge_tell progress lines both go through gm.sendTell, which records it here.

const lastSent = new Map<string, number>();

function key(name: string): string {
  return name.trim().toLowerCase();
}

/** Record that a tell went to this character (called from gm.sendTell). */
export function noteTellSent(name: string, at: number = Date.now()): void {
  lastSent.set(key(name), at);
}

/** When the last tell to this character went out, epoch ms (0: never in this process). */
export function lastTellSent(name: string): number {
  return lastSent.get(key(name)) ?? 0;
}

export interface WorkingNoticeOptions {
  name: string;
  ackAfterMs: number;
  ackText: string;
  stillWorkingMs: number;
  stillWorkingText: string;
  /** Most "still working" lines per tell (default 5). */
  maxStillWorking?: number;
  send: (text: string) => Promise<unknown>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onError?: (error: unknown) => void;
}

/** Start the notices for one tell; call the returned stop() when the agent's run ends. */
export function startWorkingNotices(o: WorkingNoticeOptions): () => void {
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const maxStill = o.maxStillWorking ?? 5;
  const start = now();
  let stopped = false;
  let handle: unknown;
  let stillSent = 0;

  const send = (text: string) => {
    o.send(text).catch((e) => o.onError?.(e));
  };

  const scheduleStill = () => {
    if (stopped || o.stillWorkingMs <= 0 || stillSent >= maxStill) return;
    handle = setTimer(() => {
      if (stopped) return;
      if (now() - lastTellSent(o.name) >= o.stillWorkingMs) {
        stillSent += 1;
        send(o.stillWorkingText);
      }
      scheduleStill();
    }, o.stillWorkingMs);
  };

  if (o.ackAfterMs > 0) {
    handle = setTimer(() => {
      if (stopped) return;
      if (lastTellSent(o.name) < start) send(o.ackText);
      scheduleStill();
    }, o.ackAfterMs);
  } else {
    scheduleStill();
  }

  return () => {
    stopped = true;
    if (handle !== undefined) clearTimer(handle);
  };
}
