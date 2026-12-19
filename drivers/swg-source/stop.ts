/**
 * The service's graceful stop (SIGTERM, SIGINT): one deadline from the signal. The HTTP server stops
 * taking requests at once; the news is cleared in the time the deadline leaves (gm.clearNews: the
 * send under way, then each planet), and beside it every countdown bar the service opened is closed
 * (gm.closeBars, #396); every line they answer is logged, and the process exits. It exits
 * by the deadline whatever the game does: a backstop of STOP_GRACE_MS past it ends the wait for a
 * clear that does not return.
 */

/** How long past the deadline the stop waits for a clear that did not return by it, before it exits anyway. */
export const STOP_GRACE_MS = 250;

export interface StopDeps {
  /** How long the stop takes at most, from now. */
  waitMs: number;
  /** Clears the news by the deadline (gm.clearNews); undefined when the service has no game. */
  clear?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** Closes the countdown bars the service opened, by the deadline (gm.closeBars); undefined when the service has no game. */
  bars?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** Stops the HTTP server taking requests; it is not waited for. */
  close: () => void;
  log: (line: string) => void;
  exit: (code: number) => void;
}

export async function gracefulStop(o: StopDeps): Promise<void> {
  const deadline = Date.now() + o.waitMs;
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const backstop = new Promise<"late">((resolve) => {
    timer = setTimeout(() => {
      ac.abort();
      resolve("late");
    }, o.waitMs + STOP_GRACE_MS);
  });
  try {
    try {
      o.close();
    } catch {
      // a server already closed: the stop goes on
    }
    // the bars beside the news, by the same deadline: neither waits for the other
    const bars = o.bars ? Promise.race([o.bars(ac.signal, deadline).catch((e: unknown) => [`the bars could not be closed: ${e instanceof Error ? e.message : String(e)}`]), backstop]) : undefined;
    if (!o.clear) o.log("news: this service has no game: nothing to clear");
    else {
      const lines = await Promise.race([o.clear(ac.signal, deadline).catch((e: unknown) => [`the editions could not be cleared: ${e instanceof Error ? e.message : String(e)}`]), backstop]);
      if (lines === "late") o.log("news: the clear did not return by the deadline; each planet's edition ends by itself within its ttl");
      else for (const line of lines) o.log(`news: ${line}`);
    }
    if (bars) {
      const lines = await bars;
      if (lines === "late") o.log("countdown bar: the close did not return by the deadline; each bar closes at zero or at logout");
      else for (const line of lines) o.log(`countdown bar: ${line}`);
    }
  } finally {
    clearTimeout(timer);
    o.exit(0);
  }
}
