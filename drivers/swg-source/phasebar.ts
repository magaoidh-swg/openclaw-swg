/**
 * The countdown bar of a phase's last hour (issue #396; the domain model's decision D6): the service shows the game's
 * countdown bar (`narrate how=timer`, bridge 9) to the characters of a running phase's ledger who are online, in the
 * last hour of a phase that ends by `days`. One server setting switches it on (`arcPhaseBar`, off by default). No
 * story step has a time of its own (D6), so a phase's end is the one time the bar shows.
 *
 *   the clock (every minute)  tick()   → 1. a bar whose phase is no longer in its last hour (it ended early by its count,
 *                                           its fact, an advance, a cancel or a pause, or the setting went off) is
 *                                           closed by its page; a close the game did not confirm is tried again each
 *                                           minute until the bar's own end has passed (the game closes it at zero)
 *                                        2. a character who is not on the online list any more is forgotten (the game
 *                                           drops a player's windows at logout: a logout event that was missed must
 *                                           not hide the bar for the rest of the hour)
 *                                        3. each ledger character online who has no bar gets one (seconds 3600, elapsed
 *                                           = the part of the hour already gone), BAR_SHOWS_PER_TICK at most a minute;
 *                                           the rest get theirs at the next minute
 *   a login (the game's event) login()  → the bar went with the logout: shown again with the time already gone
 *   a logout                   logout() → forgotten
 *   a handback clean           cleaned() → forgotten (the clean closed it, bridge 10)
 *
 * Bridge 10: the game also closes a bar at the end of the lease it was opened under (and a handback clean closes it).
 * Each bar keeps the lease token and the process it was opened under (`mark`): one whose lease is not the live one any
 * more is forgotten at the next minute, and shown again under the live lease while its phase is in its last hour.
 *   a graceful stop            stop()   → every bar this service opened is closed
 *
 * The bar ends by itself: the game's script closes it at zero. Who has a bar of this service (player, page, phase, end)
 * is kept in memory and written to the store's key-value table (`phasebar:shown`) whenever it changes, so a service
 * that stopped without its graceful stop reads it back at its first minute: a bar whose phase ended while the service
 * was down is closed by its page then (only this service's page: a bar someone else opened is never closed), and a bar
 * still in its hour is not shown twice. The ledger is read whole, one row per character (`ledgerPlayers`): a character
 * whose only line is old is in it.
 *
 * Who it is shown to is the phase's ledger and nobody else; each show goes through the roles' decision as a call of a
 * turn the clock started about that character (`decide`): it acts on them alone and is not a player's request. When a
 * person switched `narrate` off for the Game master (`off`), no bar is shown, and the log says so once. A show the
 * roles refused, or the game refused for good (a bridge without the timer, a refused argument), is not asked again in
 * that phase's window; one that failed for a passing reason is tried again at the next minutes, BAR_TRIES in all.
 * Cost: per tick, a read of the running arcs and of each window's ledger players from the store, and one read of who
 * is online while a window or a bar is open, however many players there are. No per-player polling. One tick at a time.
 */
import { phaseEnds, phasesOf, type ArcPhase } from "../../packages/core/arc.js";
import { scheduleSettings } from "../../packages/core/arc-clock.js";
import type { ArcRun, Content, Store } from "../../packages/core/store.js";
import type { CloseAnswer, TimerAnswer } from "./countdown.js";

/** The bar's whole time: the last hour of a phase (the bridge's longest, TIMER_SECONDS_MAX). */
export const BAR_SECONDS = 3600;
/** The most bars one minute shows; the rest wait for the next minute (500 online is the scale this is built for). */
export const BAR_SHOWS_PER_TICK = 40;
/** How many times a show that failed for a passing reason is tried in one phase's window, for one character. */
export const BAR_TRIES = 3;
/** Where the bars this service opened are kept, so a restart knows them. */
export const BAR_KEY = "phasebar:shown";
/** The longest prompt the bar takes (NARRATE_MAX.timer). */
const PROMPT_MAX = 200;

export interface PhaseBarDeps {
  store: () => Promise<Pick<Store, "listArcRuns" | "getContent" | "ledgerPlayers" | "settings" | "kvGet" | "kvSet">>;
  now: () => number;
  /** Who is online now, lower case; undefined when it cannot be said (then nothing new is shown, and nobody is forgotten). */
  online: (signal?: AbortSignal) => Promise<string[] | undefined>;
  /** Why the service may show no bar to anyone now (the Game master's narrate is switched off); undefined when it may. */
  off?: (signal?: AbortSignal) => Promise<string | undefined>;
  /** Why the service may not show this bar to this character, by the roles' per-call decision; undefined when it may. */
  decide: (player: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<string | undefined>;
  /**
   * narrate how=timer, as the service: what the game answered (`refused` for a refusal that will not change), with the
   * lease token and the process it was opened under (`mark`, bridge 10). Throws when it could not be sent.
   */
  show: (player: string, text: string, seconds: number, elapsed: number, signal?: AbortSignal) => Promise<TimerAnswer & { mark?: BarMark }>;
  /** Whether the game has closed a bar opened under this lease mark (its lease is not the live one any more). Unset: never. */
  gone?: (mark: BarMark) => boolean;
  /** narrate how=timer_close page=<page>, as the service: what the game answered. Throws when it could not be sent. */
  close: (player: string, page: string, signal?: AbortSignal) => Promise<CloseAnswer>;
  log?: (line: string) => void;
}

/** A phase in its last hour: the window its bar is shown in. */
interface Window {
  arc: string;
  phase: number;
  /** When the phase ends, in ms. */
  ends: number;
  prompt: string;
}

/** The lease token and the game server process a bar was opened under (bridge 10). */
export interface BarMark {
  lease: string;
  pid?: string;
}

/** A bar this service opened, by player. `ends`: when the bar reaches zero (the phase's end when it was shown); `at`: when it was shown. */
interface Shown {
  arc: string;
  phase: number;
  ends: number;
  page: string;
  at?: number;
  mark?: BarMark;
}

const key = (w: Pick<Window, "arc" | "phase" | "ends">) => `${w.arc}|${w.phase}|${w.ends}`;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the bar says the seconds count: "The Raids: Hold the pass ends in" (one line, the bridge's 200 at most). */
export function barPrompt(arc: Pick<Content, "title">, phase: Pick<ArcPhase, "title">): string {
  const text = `${arc.title}: ${phase.title} ends in`.replace(/\s+/g, " ").trim();
  return text.length <= PROMPT_MAX ? text : `${text.slice(0, PROMPT_MAX - 9).trimEnd()}… ends in`;
}

/** The part of the bar's hour already gone when the phase ends at `ends`: 0 to BAR_SECONDS - 1; undefined outside the hour. */
export function barElapsed(ends: number, now: number): number | undefined {
  const left = Math.ceil((ends - now) / 1000);
  if (left < 1 || left > BAR_SECONDS) return undefined;
  return BAR_SECONDS - left;
}

/** The bars kept in the store, as written by `save`; nothing that does not read as one. */
function readShown(text: string | undefined): Map<string, Shown> {
  const out = new Map<string, Shown>();
  if (!text) return out;
  try {
    const rows = JSON.parse(text) as unknown;
    if (!Array.isArray(rows)) return out;
    for (const row of rows) {
      if (!Array.isArray(row) || typeof row[0] !== "string") continue;
      const b = row[1] as Partial<Shown> | undefined;
      if (b && typeof b.arc === "string" && typeof b.phase === "number" && typeof b.ends === "number" && typeof b.page === "string")
        out.set(row[0], { arc: b.arc, phase: b.phase, ends: b.ends, page: b.page, ...(typeof b.at === "number" ? { at: b.at } : {}), ...(b.mark && typeof b.mark.lease === "string" ? { mark: { lease: b.mark.lease, ...(typeof b.mark.pid === "string" ? { pid: b.mark.pid } : {}) } } : {}) });
    }
  } catch {
    // a value this service did not write is nothing
  }
  return out;
}

export interface PhaseBar {
  /** The clock's part, every minute. Answers a line for each bar shown or closed. Never throws; a second call while one runs answers []. */
  tick(signal?: AbortSignal): Promise<string[]>;
  /** A character logged in: their bar, if a phase of theirs is in its last hour. Never throws. */
  login(player: string, signal?: AbortSignal): Promise<string[]>;
  /** A character logged out: the game took their bar. */
  logout(player: string): void;
  /** A handback clean of the character ended (bridge 10): it closed a bar shown before `atMs`. */
  cleaned(player: string, atMs: number): void;
  /** The graceful stop: every bar this service opened is closed, by the deadline. Never throws. */
  stop(signal?: AbortSignal, deadline?: number): Promise<string[]>;
  /** Who has a bar of this service now, and its page (for tests and the situation). */
  open(): ReadonlyMap<string, Readonly<Shown>>;
}

export function createPhaseBar(d: PhaseBarDeps): PhaseBar {
  const shown = new Map<string, Shown>();
  /** A show refused for good (the roles, the game), by window and player: not asked again in that window. */
  const refused = new Set<string>();
  /** Shows that failed for a passing reason, by window and player: tried BAR_TRIES times in all. */
  const tries = new Map<string, number>();
  /** What was last written to the store, so an unchanged map is not written again. */
  let saved: string | undefined;
  let restored = false;
  /** Why no bar is shown to anyone now, as last logged: said once, and again when it changes. */
  let offSaid: string | undefined;
  let ticking: Promise<string[]> | undefined;
  const log = (line: string) => d.log?.(line);

  async function save(): Promise<void> {
    const text = JSON.stringify([...shown]);
    if (text === saved) return;
    try {
      await (await d.store()).kvSet(BAR_KEY, text);
      saved = text;
    } catch (e) {
      log(`the open bars could not be written to the store (a restart now would not know them): ${said(e)}`);
    }
  }

  /** The first minute after a start: the bars the service had open before it, from the store. */
  async function restore(): Promise<void> {
    if (restored) return;
    const store = await d.store();
    const text = await store.kvGet(BAR_KEY);
    restored = true;
    saved = text;
    for (const [player, bar] of readShown(text)) if (!shown.has(player)) shown.set(player, bar);
  }

  /** The phases in their last hour now, with whether the setting is on. */
  async function windows(): Promise<{ on: boolean; open: Window[] }> {
    const store = await d.store();
    if (!scheduleSettings(await store.settings()).bar) return { on: false, open: [] };
    const now = d.now();
    const open: Window[] = [];
    for (const run of await store.listArcRuns(["running"])) {
      const w = await windowOf(store, run, now);
      if (w) open.push(w);
    }
    return { on: true, open };
  }

  async function windowOf(store: Pick<Store, "getContent">, run: ArcRun, now: number): Promise<Window | undefined> {
    const arc = await store.getContent(run.arc);
    if (!arc || arc.kind !== "arc") return undefined;
    const phases = phasesOf(arc);
    const ends = phaseEnds(run, phases);
    const phase = phases[run.phase];
    if (ends === undefined || !phase || barElapsed(ends, now) === undefined) return undefined;
    return { arc: run.arc, phase: run.phase, ends, prompt: barPrompt(arc, phase) };
  }

  /** The ledger of each window's phase, lower case: every character in it, however old their line. */
  async function ledgers(open: readonly Window[]): Promise<Map<string, Set<string>>> {
    const store = await d.store();
    const out = new Map<string, Set<string>>();
    for (const w of open) out.set(key(w), new Set((await store.ledgerPlayers(w.arc, w.phase)).map((p) => p.trim().toLowerCase())));
    return out;
  }

  /** Close one bar of this service's by its page. It is forgotten only when the game said it is not open any more. */
  async function closeOne(player: string, bar: Shown, why: string, signal?: AbortSignal): Promise<string> {
    const what = `${player}: the bar of ${bar.arc} phase ${bar.phase + 1}`;
    try {
      const a = await d.close(player, bar.page, signal);
      if (a.kind === "closed" || a.kind === "gone" || a.kind === "none") {
        shown.delete(player);
        return `${what} is closed (${why})`;
      }
      // the open bar is another page: this service's is not open any more, and the other one is not this service's to close
      if (a.kind === "other_open") {
        shown.delete(player);
        return `${what} is not open any more (${why}); page ${a.open} is their open bar and is not this service's: left open`;
      }
      return `${what} was not closed (${why}): ${a.kind === "no_client" ? "their client is not connected" : a.text}; tried again at the next minute, until it reaches zero`;
    } catch (e) {
      return `${what} could not be closed (${why}): ${said(e)}; tried again at the next minute, until it reaches zero`;
    }
  }

  async function showOne(player: string, w: Window, signal?: AbortSignal): Promise<string | undefined> {
    const elapsed = barElapsed(w.ends, d.now());
    if (elapsed === undefined) return undefined;
    const marker = `${key(w)}|${player}`;
    if (refused.has(marker)) return undefined;
    const what = `${player}: no bar for ${w.arc} phase ${w.phase + 1}`;
    const args = { player, how: "timer", text: w.prompt, seconds: BAR_SECONDS, elapsed };
    let no: string | undefined;
    try {
      no = await d.decide(player, args, signal);
    } catch (e) {
      return passing(marker, `${what}: the decision could not be made: ${said(e)}`);
    }
    if (no !== undefined) {
      refused.add(marker);
      return `${what}: ${no}`;
    }
    try {
      const a = await d.show(player, w.prompt, BAR_SECONDS, elapsed, signal);
      if (a.kind === "shown") {
        tries.delete(marker);
        shown.set(player, { arc: w.arc, phase: w.phase, ends: w.ends, page: a.page, at: d.now(), ...(a.mark ? { mark: a.mark } : {}) });
        return `${player}: the bar of ${w.arc} phase ${w.phase + 1} is up (page ${a.page}, ${a.left} s left)`;
      }
      if (a.kind === "refused") {
        refused.add(marker);
        return `${what}: the game refused it: ${a.text}; not asked again in this phase's last hour`;
      }
      return passing(marker, `${what}: ${a.kind === "stuck" ? `the open bar (page ${a.page}) could not be closed` : a.kind === "not_opened" ? "the game could not open it" : a.text}`);
    } catch (e) {
      return passing(marker, `${what}: ${said(e)}`);
    }
  }

  /** A show that failed for a reason that may pass: tried again at the next minutes, BAR_TRIES in all. */
  function passing(marker: string, line: string): string {
    const n = (tries.get(marker) ?? 0) + 1;
    tries.set(marker, n);
    if (n < BAR_TRIES) return `${line}; tried again at the next minute (${n} of ${BAR_TRIES})`;
    refused.add(marker);
    tries.delete(marker);
    return `${line}; ${BAR_TRIES} tries failed: not tried again in this phase's last hour`;
  }

  /** Why no bar is shown to anyone now; said in the log once, and again when it changes. */
  async function offNow(signal?: AbortSignal): Promise<string | undefined> {
    let why: string | undefined;
    try {
      why = d.off ? await d.off(signal) : undefined;
    } catch (e) {
      why = `whether narrate is switched off for the Game master cannot be read now: ${said(e)}`;
    }
    if (why !== offSaid) {
      if (why !== undefined) log(`no countdown bar is shown: ${why}`);
      else if (offSaid !== undefined) log("countdown bars are shown again");
      offSaid = why;
    }
    return why;
  }

  /** The window a player's bar belongs in: the one that ends first, of those whose ledger holds them. */
  function firstFor(player: string, open: readonly Window[], ledgerOf: ReadonlyMap<string, Set<string>>): Window | undefined {
    return open.filter((w) => ledgerOf.get(key(w))?.has(player)).sort((a, b) => a.ends - b.ends)[0];
  }

  async function tickOnce(signal?: AbortSignal): Promise<string[]> {
    const lines: string[] = [];
    try {
      await restore();
      const { on, open } = await windows();
      const live = new Set(open.map(key));
      const online = open.length || shown.size ? await d.online(signal).catch(() => undefined) : undefined;
      const here = online ? new Set(online.map((n) => n.trim().toLowerCase())) : undefined;
      const now = d.now();
      for (const [player, bar] of [...shown]) {
        // its time ran out: the game closed it at zero
        if (now >= bar.ends) shown.delete(player);
        // not online any more: the game dropped it with the logout, whether or not the logout event came
        else if (here && !here.has(player)) shown.delete(player);
        // the lease it was opened under ended: the game closed it (bridge 10); shown again below under the live lease
        else if (bar.mark && d.gone?.(bar.mark)) {
          shown.delete(player);
          lines.push(`${player}: the bar of ${bar.arc} phase ${bar.phase + 1} was closed by the game at the end of the lease it was opened under`);
        }
        // its phase is no longer in its last hour: closed by its page, and tried again until the game says it is not open
        else if (!live.has(key(bar))) lines.push(await closeOne(player, bar, on ? "the phase ended early" : "the setting is off", signal));
      }
      for (const r of [...refused]) if (!open.some((w) => r.startsWith(`${key(w)}|`))) refused.delete(r);
      for (const r of [...tries.keys()]) if (!open.some((w) => r.startsWith(`${key(w)}|`))) tries.delete(r);
      if (open.length && here && (await offNow(signal)) === undefined) {
        const ledgerOf = await ledgers(open);
        let sent = 0;
        for (const player of here) {
          if (shown.has(player)) continue;
          const w = firstFor(player, open, ledgerOf);
          if (!w || refused.has(`${key(w)}|${player}`)) continue;
          if (sent >= BAR_SHOWS_PER_TICK) {
            lines.push(`${BAR_SHOWS_PER_TICK} bars were sent this minute: the others get theirs at the next minute`);
            break;
          }
          sent += 1;
          const line = await showOne(player, w, signal);
          if (line) lines.push(line);
        }
      }
    } catch (e) {
      lines.push(`the countdown bars could not be looked at: ${said(e)}`);
    }
    await save();
    for (const line of lines) log(line);
    return lines;
  }

  return {
    open: () => shown,

    tick(signal) {
      // one tick at a time: a minute that comes while the last one still runs does nothing
      if (ticking) return Promise.resolve([]);
      ticking = tickOnce(signal).finally(() => {
        ticking = undefined;
      });
      return ticking;
    },

    async login(name, signal) {
      const player = name.trim().toLowerCase();
      // the game dropped the bar with the logout (and a planet change reports a login too: showing it again replaces it)
      shown.delete(player);
      try {
        const { open } = await windows();
        const w = open.length && (await offNow(signal)) === undefined ? firstFor(player, open, await ledgers(open)) : undefined;
        const line = w ? await showOne(player, w, signal) : undefined;
        await save();
        if (line) log(line);
        return line ? [line] : [];
      } catch (e) {
        return [`the countdown bar for ${player} could not be looked at: ${said(e)}`];
      }
    },

    logout(name) {
      shown.delete(name.trim().toLowerCase());
      void save();
    },

    cleaned(name, atMs) {
      const player = name.trim().toLowerCase();
      const bar = shown.get(player);
      // a bar shown after the clean ended is not the one it closed
      if (!bar || (bar.at !== undefined && bar.at >= atMs)) return;
      shown.delete(player);
      void save();
    },

    async stop(signal, deadline = Number.POSITIVE_INFINITY) {
      const lines: string[] = [];
      for (const [player, bar] of [...shown]) {
        if (signal?.aborted || Date.now() >= deadline) {
          lines.push(`${shown.size} bar(s) left open: the next start closes those whose phase ended, and the game closes each at zero or at logout`);
          break;
        }
        lines.push(await closeOne(player, bar, "the service stops", signal));
      }
      if (!lines.length) lines.push("no countdown bar is open");
      await save();
      return lines;
    },
  };
}
