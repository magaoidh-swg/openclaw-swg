/**
 * The game's shipped holidays, run from the lore (issue #154; packages/core/holidays.ts has the rules):
 *
 *   every minute (main.ts) → sync: the approved events that name a holiday, which are in force (`inForce`,
 *     packages/core/when.ts: one that comes back every year is in force in each year's window) →
 *     the bridge verb holiday (bridge 4): list, then start or stop → journaled, and in the service's log
 *   saving or approving an event that names a holiday → check: the game's keys (a key that is off, or a
 *     bridge without the verb, refuses it; a game that cannot be asked lets it be saved, and says so)
 *   the Settings page → view: the keys this game was started with, what runs, and the events
 *
 * Nothing here runs without an approved event that names a holiday: a holiday no event names is left
 * to the game. Everything the game is asked goes through the functions this is given, so the made-up
 * game of the tests plays the game's part.
 */
import { inForce } from "../../packages/core/when.js";
import { cannotStart, HOLIDAYS, holidayEvents, holidayMoves, parseHolidayReply, type Holiday, type HolidayFacts } from "../../packages/core/holidays.js";
import type { Store } from "../../packages/core/store.js";
import type { BridgeMethod, BridgeReply, JournalEntry } from "./bridge.js";
import { Refusal } from "./parse.js";

export interface HolidayDeps {
  bridge: (method: BridgeMethod, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<BridgeReply>;
  /** Whether the game has the verb; undefined when the game cannot be asked now (verbs.ts). */
  has: (verb: BridgeMethod, signal?: AbortSignal) => Promise<boolean | undefined>;
  /** Refuse with both bridge versions named when the game lacks the verb (verbs.ts). */
  need: (verb: BridgeMethod, signal?: AbortSignal) => Promise<void>;
  store: () => Promise<Store>;
  now: () => number;
  iso: () => string;
  record: (entry: JournalEntry) => JournalEntry;
}

/** What the Settings page shows. */
export interface HolidaysView {
  /** Whether the game's bridge has the verb; undefined while the game cannot be asked. */
  has?: boolean;
  /** Why the game could not be asked, or what it lacks. */
  missing?: string;
  /** The keys this game was started with, by holiday; left out when the game was not asked. */
  keys?: Record<Holiday, boolean>;
  running?: string[];
  holidays: Array<{ holiday: Holiday; name: string }>;
  events: ReturnType<typeof holidayEvents>;
}

export type Holidays = ReturnType<typeof createHolidays>;

export function createHolidays(d: HolidayDeps) {
  async function ask(params: Record<string, string>, signal?: AbortSignal): Promise<HolidayFacts> {
    const reply = await d.bridge("holiday", params, signal);
    if (!reply.ok) throw new Refusal(reply.text);
    const facts = parseHolidayReply(reply.text);
    if (!facts) throw new Refusal(`the game's answer about its holidays could not be read: ${reply.text.slice(0, 200)}`, 5);
    return facts;
  }

  async function events() {
    const now = d.now();
    return holidayEvents(await (await d.store()).listContent({ kind: "event" }), (c) => inForce(c, now).state === "in_force");
  }

  let syncing: Promise<string[]> | undefined;

  return {
    /** The keys and what runs, from the game. Throws when the game lacks the verb or cannot be asked. */
    async list(signal?: AbortSignal): Promise<HolidayFacts> {
      await d.need("holiday", signal);
      return ask({ action: "list" }, signal);
    },

    /**
     * Can this game start the holiday an event names? `problem`: it cannot, and why (the save is
     * refused). `unknown`: the game could not be asked now (the save goes on, and says so).
     */
    async check(h: Holiday, signal?: AbortSignal): Promise<{ problem?: string; unknown?: string }> {
      const has = await d.has("holiday", signal).catch(() => undefined);
      if (has === undefined) return { unknown: `the game could not be asked whether it can start ${HOLIDAYS[h]} (it is not up): that is checked when the event begins` };
      try {
        await d.need("holiday", signal);
        const problem = cannotStart(h, await ask({ action: "list" }, signal));
        return problem ? { problem } : {};
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        // a game without the verb cannot start any holiday: that is a refusal, not a guess
        return has === false ? { problem: `${HOLIDAYS[h]} cannot be started by this server: ${why}` } : { unknown: `the game's holidays could not be read: ${why}` };
      }
    },

    /**
     * The clock's part, every minute: each holiday an approved event names is running while one of
     * those events is in force, and stopped otherwise. Nothing is asked of the game when no event
     * names a holiday. Never throws; returns what it did.
     */
    sync(signal?: AbortSignal): Promise<string[]> {
      syncing ??= (async () => {
        const did: string[] = [];
        try {
          const named = await events();
          if (!named.length) return did;
          if ((await d.has("holiday", signal).catch(() => undefined)) !== true) return did;
          const facts = await ask({ action: "list" }, signal);
          const moves = holidayMoves(named, facts);
          for (const [action, list] of [["start", moves.start], ["stop", moves.stop]] as const) {
            for (const h of list) {
              const reply = await d.bridge("holiday", { action, name: h }, signal);
              const which = named.filter((e) => e.holiday === h && (action === "start" ? e.inForce : true)).map((e) => `"${e.title}" (${e.id})`);
              const detail = `${HOLIDAYS[h]} (${h}) ${action === "start" ? "started" : "stopped"}${action === "start" ? ` for ${which.join(", ")}` : ": no event that names it is in force"}`;
              d.record({ t: d.iso(), id: reply.id, tool: "holiday", detail: reply.ok ? detail : `${HOLIDAYS[h]} (${h}) was not ${action === "start" ? "started" : "stopped"}: ${reply.text}`, ok: reply.ok, undoable: false });
              did.push(reply.ok ? detail : `${h}: ${reply.text}`);
            }
          }
          for (const b of moves.blocked) did.push(`${b.holiday} not started: ${b.why}`);
        } catch (e) {
          did.push(`holidays could not be looked at: ${e instanceof Error ? e.message : String(e)}`);
        }
        return did;
      })().finally(() => (syncing = undefined));
      return syncing;
    },

    /** What the Settings page shows. Never throws. */
    async view(signal?: AbortSignal): Promise<HolidaysView> {
      const base = { holidays: (Object.keys(HOLIDAYS) as Holiday[]).map((holiday) => ({ holiday, name: HOLIDAYS[holiday] })), events: await events().catch(() => []) };
      const has = await d.has("holiday", signal).catch(() => undefined);
      if (has === undefined) return { ...base, missing: "the game is not up: its holidays cannot be read now" };
      try {
        const facts = await this.list(signal);
        return { ...base, has: true, keys: facts.keys, running: facts.running };
      } catch (e) {
        return { ...base, has, missing: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}
