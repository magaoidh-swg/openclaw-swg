/**
 * The countdown bar of a phase's last hour (issue #396; the domain model's decision D6): the service shows the game's
 * countdown bar (`narrate how=timer`, bridge 9) to the characters of a running phase's ledger who are online, in the
 * last hour of a phase that ends by `days`. One server setting switches it on (`arcPhaseBar`, off by default). No
 * story step has a time of its own (D6), so a phase's end is the one time the bar shows.
 *
 *   the clock (every minute)  tick()   → a phase in its last hour: each ledger character online who has no bar gets one
 *                                        (seconds 3600, elapsed = the part of the hour already gone); a bar whose phase
 *                                        is no longer in its last hour (it ended early by its count, its fact, an
 *                                        advance, a cancel or a pause, or the setting went off) is closed
 *   a login (the game's event) login()  → the bar went with the logout: shown again with the time already gone
 *   a logout                   logout() → forgotten: the game drops a player's windows at logout
 *   a graceful stop            stop()   → every bar this service opened is closed
 *
 * The bar ends by itself: the game's script closes it at zero. Nothing is stored: who has a bar is memory only (a page
 * id a player), the phase's end is the run's (packages/core/arc.ts, phaseEnds). After a restart that was not graceful
 * the first tick shows the bar again; the game closes the one still open before it opens a new one, so a player never
 * has two.
 *
 * Who it is shown to is the phase's ledger and nobody else; each show goes through the roles' decision as a call of a
 * turn the clock started about that character (`decide`): it acts on them alone and is not a player's request.
 * Cost: per tick, a read of the running arcs and of each window's ledger from the store, and one read of who is online
 * while a window is open, however many players there are. No per-player polling.
 */
import { phaseEnds, phasesOf, type ArcPhase } from "../../packages/core/arc.js";
import { scheduleSettings } from "../../packages/core/arc-clock.js";
import type { ArcRun, Content, Store } from "../../packages/core/store.js";
import type { CloseAnswer, TimerAnswer } from "./countdown.js";

/** The bar's whole time: the last hour of a phase (the bridge's longest, TIMER_SECONDS_MAX). */
export const BAR_SECONDS = 3600;
/** The longest prompt the bar takes (NARRATE_MAX.timer). */
const PROMPT_MAX = 200;

export interface PhaseBarDeps {
  store: () => Promise<Pick<Store, "listArcRuns" | "getContent" | "participation" | "settings">>;
  now: () => number;
  /** Who is online now, lower case; undefined when it cannot be said (then nothing new is shown). */
  online: (signal?: AbortSignal) => Promise<string[] | undefined>;
  /** Why the service may not show this bar to this character, by the roles' per-call decision; undefined when it may. */
  decide: (player: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<string | undefined>;
  /** narrate how=timer, as the service: what the game answered. Throws when it could not be sent. */
  show: (player: string, text: string, seconds: number, elapsed: number, signal?: AbortSignal) => Promise<TimerAnswer>;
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

/** A bar this service opened, by player. */
interface Shown {
  arc: string;
  phase: number;
  ends: number;
  page: string;
}

const key = (w: Pick<Window, "arc" | "phase" | "ends">) => `${w.arc}|${w.phase}|${w.ends}`;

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

export interface PhaseBar {
  /** The clock's part, every minute. Answers a line for each bar shown or closed. Never throws. */
  tick(signal?: AbortSignal): Promise<string[]>;
  /** A character logged in: their bar, if a phase of theirs is in its last hour. Never throws. */
  login(player: string, signal?: AbortSignal): Promise<string[]>;
  /** A character logged out: the game took their bar. */
  logout(player: string): void;
  /** The graceful stop: every bar this service opened is closed, by the deadline. Never throws. */
  stop(signal?: AbortSignal, deadline?: number): Promise<string[]>;
  /** Who has a bar of this service now, and its page (for tests and the situation). */
  open(): ReadonlyMap<string, Readonly<Shown>>;
}

export function createPhaseBar(d: PhaseBarDeps): PhaseBar {
  const shown = new Map<string, Shown>();
  /** A show the roles refused, by window and player: not asked again every minute. */
  const refused = new Set<string>();
  const log = (line: string) => d.log?.(line);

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

  /** The ledger of a window's phase, lower case. */
  async function ledger(w: Window): Promise<Set<string>> {
    const store = await d.store();
    return new Set((await store.participation({ arc: w.arc, phase: w.phase, limit: 5000 })).map((p) => p.player.trim().toLowerCase()));
  }

  async function closeOne(player: string, bar: Shown, why: string, signal?: AbortSignal): Promise<string> {
    shown.delete(player);
    try {
      const a = await d.close(player, bar.page, signal);
      if (a.kind === "closed" || a.kind === "gone" || a.kind === "none") return `${player}: the bar of ${bar.arc} phase ${bar.phase + 1} is closed (${why})`;
      return `${player}: the bar of ${bar.arc} phase ${bar.phase + 1} was not closed (${why}): ${a.kind === "other_open" ? `page ${a.open} is the open bar` : a.kind === "no_client" ? "their client is not connected; it closes at zero or at logout" : a.text}`;
    } catch (e) {
      return `${player}: the bar of ${bar.arc} phase ${bar.phase + 1} could not be closed (${why}): ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async function showOne(player: string, w: Window, signal?: AbortSignal): Promise<string | undefined> {
    const elapsed = barElapsed(w.ends, d.now());
    if (elapsed === undefined) return undefined;
    const marker = `${key(w)}|${player}`;
    if (refused.has(marker)) return undefined;
    const args = { player, how: "timer", text: w.prompt, seconds: BAR_SECONDS, elapsed };
    const no = await d.decide(player, args, signal).catch((e: unknown) => `the decision could not be made: ${e instanceof Error ? e.message : String(e)}`);
    if (no !== undefined) {
      refused.add(marker);
      return `${player}: no bar for ${w.arc} phase ${w.phase + 1}: ${no}`;
    }
    try {
      const a = await d.show(player, w.prompt, BAR_SECONDS, elapsed, signal);
      if (a.kind !== "shown") return `${player}: no bar for ${w.arc} phase ${w.phase + 1}: ${a.kind === "stuck" ? `the open bar (page ${a.page}) could not be closed` : a.kind === "not_opened" ? "the game could not open it" : a.text}`;
      shown.set(player, { arc: w.arc, phase: w.phase, ends: w.ends, page: a.page });
      return `${player}: the bar of ${w.arc} phase ${w.phase + 1} is up (page ${a.page}, ${a.left} s left)`;
    } catch (e) {
      return `${player}: no bar for ${w.arc} phase ${w.phase + 1}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  /** The window a player's bar belongs in: the one that ends first, of those whose ledger holds them. */
  function firstFor(player: string, open: readonly Window[], ledgers: ReadonlyMap<string, Set<string>>): Window | undefined {
    return open.filter((w) => ledgers.get(key(w))?.has(player)).sort((a, b) => a.ends - b.ends)[0];
  }

  return {
    open: () => shown,

    async tick(signal) {
      const lines: string[] = [];
      try {
        const { on, open } = await windows();
        const live = new Set(open.map(key));
        const now = d.now();
        // a bar whose phase is no longer in its last hour: closed, unless its time ran out (the game closed it at zero)
        for (const [player, bar] of [...shown]) {
          if (live.has(key(bar))) continue;
          if (now >= bar.ends) shown.delete(player);
          else lines.push(await closeOne(player, bar, on ? "the phase ended early" : "the setting is off"));
        }
        for (const r of [...refused]) if (!open.some((w) => r.startsWith(`${key(w)}|`))) refused.delete(r);
        if (!open.length) return lines;
        const online = await d.online(signal).catch(() => undefined);
        if (!online) return lines;
        const ledgers = new Map<string, Set<string>>();
        for (const w of open) ledgers.set(key(w), await ledger(w));
        for (const player of new Set(online.map((n) => n.trim().toLowerCase()))) {
          if (shown.has(player)) continue;
          const w = firstFor(player, open, ledgers);
          if (!w) continue;
          const line = await showOne(player, w, signal);
          if (line) lines.push(line);
        }
      } catch (e) {
        lines.push(`the countdown bars could not be looked at: ${e instanceof Error ? e.message : String(e)}`);
      }
      for (const line of lines) log(line);
      return lines;
    },

    async login(name, signal) {
      const player = name.trim().toLowerCase();
      // the game dropped the bar with the logout (and a planet change reports a login too: showing it again replaces it)
      shown.delete(player);
      try {
        const { open } = await windows();
        const ledgers = new Map<string, Set<string>>();
        for (const w of open) ledgers.set(key(w), await ledger(w));
        const w = firstFor(player, open, ledgers);
        const line = w ? await showOne(player, w, signal) : undefined;
        if (line) log(line);
        return line ? [line] : [];
      } catch (e) {
        return [`the countdown bar for ${player} could not be looked at: ${e instanceof Error ? e.message : String(e)}`];
      }
    },

    logout(name) {
      shown.delete(name.trim().toLowerCase());
    },

    async stop(signal, deadline = Number.POSITIVE_INFINITY) {
      const lines: string[] = [];
      for (const [player, bar] of [...shown]) {
        if (signal?.aborted || Date.now() >= deadline) {
          lines.push(`${shown.size} bar(s) left open: they close at zero or at logout`);
          break;
        }
        lines.push(await closeOne(player, bar, "the service stops"));
      }
      if (!lines.length) lines.push("no countdown bar is open");
      return lines;
    },
  };
}
