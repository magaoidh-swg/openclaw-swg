/**
 * The service's graceful stop (SIGTERM, SIGINT): one deadline from the signal. The very first thing is
 * the lease's latch (lease.ts `latch`): from that moment no renewal of the lease starts, from the clock,
 * a recovery or a round under way. The HTTP server then stops taking requests; in the time the deadline
 * leaves, and at the same time, the news is cleared (gm.clearNews: the send under way, then each
 * planet), what the lease does not take back is given back (gm.giveBackAtStop: the weather, the war
 * score and the login message this service set) and the lease is given up on every game server process
 * (bridge 10, `lease action=off`, lease.ts `offAll`, each after its renewal in flight): the game then
 * observes no player and removes what the bridge placed within 30 s. Beside them every countdown bar the
 * service opened is closed (gm.closeBars, #396). Every line they answer is logged, and the process exits.
 * It exits by the deadline whatever the game does: a backstop of STOP_GRACE_MS past it ends the wait
 * for a clear or an off that does not return; a process that did not hear the off loses the lease at
 * its ttl (15 minutes at most).
 */

/** How long past the deadline the stop waits for a clear that did not return by it, before it exits anyway. */
export const STOP_GRACE_MS = 250;

export interface StopDeps {
  /** How long the stop takes at most, from now. */
  waitMs: number;
  /** Clears the news by the deadline (gm.clearNews); undefined when the service has no game. */
  clear?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** The lease's latch (lease.ts latch): called first, before any other part of the stop. */
  latch?: () => void;
  /** Gives the lease up on every game server process by the deadline (lease.ts offAll); undefined when the service has no game. */
  leaseOff?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** Gives back the weather, the war score and the login message this service set, by the deadline (gm.giveBackAtStop). */
  giveBack?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** Closes the countdown bars the service opened, by the deadline (gm.closeBars); undefined when the service has no game. */
  bars?: (signal: AbortSignal, deadline: number) => Promise<string[]>;
  /** Stops the HTTP server taking requests; it is not waited for. */
  close: () => void;
  log: (line: string) => void;
  exit: (code: number) => void;
}

export async function gracefulStop(o: StopDeps): Promise<void> {
  // before anything else: no renewal of the lease starts from now on
  try {
    o.latch?.();
  } catch {
    // the latch is in memory: it does not fail
  }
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
    if (!o.clear && !o.leaseOff && !o.bars) {
      o.log("news: this service has no game: nothing to clear");
      return;
    }
    const news = o.clear
      ? Promise.race([o.clear(ac.signal, deadline).catch((e: unknown) => [`the editions could not be cleared: ${e instanceof Error ? e.message : String(e)}`]), backstop]).then((lines) => {
          if (lines === "late") o.log("news: the clear did not return by the deadline; each planet's edition ends by itself within its ttl");
          else for (const line of lines) o.log(`news: ${line}`);
        })
      : Promise.resolve();
    const lease = o.leaseOff
      ? Promise.race([o.leaseOff(ac.signal, deadline).catch((e: unknown) => [`the lease could not be given up: ${e instanceof Error ? e.message : String(e)}`]), backstop]).then((lines) => {
          if (lines === "late") o.log("lease: the off did not return by the deadline; each game server's lease ends at its ttl");
          else for (const line of lines) o.log(`lease: ${line}`);
        })
      : Promise.resolve();
    const back = o.giveBack
      ? Promise.race([o.giveBack(ac.signal, deadline).catch((e: unknown) => [`nothing could be given back: ${e instanceof Error ? e.message : String(e)}`]), backstop]).then((lines) => {
          if (lines === "late") o.log("give back: not done by the deadline; the weather and the war score this service set stay, and are listed on the Setup page");
          else for (const line of lines) o.log(`give back: ${line}`);
        })
      : Promise.resolve();
    // the countdown bars beside the news, by the same deadline: neither waits for the other
    const bars = o.bars
      ? Promise.race([o.bars(ac.signal, deadline).catch((e: unknown) => [`the bars could not be closed: ${e instanceof Error ? e.message : String(e)}`]), backstop]).then((lines) => {
          if (lines === "late") o.log("countdown bar: the close did not return by the deadline; each bar closes at zero or at logout");
          else for (const line of lines) o.log(`countdown bar: ${line}`);
        })
      : Promise.resolve();
    await Promise.all([news, lease, back, bars]);
  } finally {
    clearTimeout(timer);
    o.exit(0);
  }
}
