/**
 * The game's shipped holidays, as events of the lore (issue #154).
 *
 * A holiday has two switches in the game (docs/knowledge/holidays-two-switches.md): the key
 * `[GameServer] <name>` that the game was started with, which gates its quests, gifts and guards,
 * and the universe-wide event that brings its decorations and vendors, which a script starts and
 * stops at run time. The service starts and stops the second, and only for a holiday whose key is
 * on: an event of the lore names the holiday (`data.holiday`), and while an approved event that
 * names it is in force the holiday runs; when none is, it is stopped. An event that comes back every
 * year (`data.schedule.repeat`, when.ts) starts and stops it each year. A holiday no event names is
 * left to the game.
 *
 * Pure: no I/O. The bridge verb `holiday` (bridge 4, specified on issue #154) answers the facts.
 */
import type { Content } from "./store.js";

/** The holidays the game's own controller knows (script/event/holiday_controller.java), by their keys, with their names in game. */
export const HOLIDAYS = {
  halloween: "Galactic Moon Festival",
  lifeday: "Life Day",
  loveday: "Love Day",
  empireday_ceremony: "Empire Day and Remembrance Day",
} as const;
export type Holiday = keyof typeof HOLIDAYS;
export const HOLIDAY_NAMES = Object.keys(HOLIDAYS) as Holiday[];

export const isHoliday = (v: unknown): v is Holiday => typeof v === "string" && (HOLIDAY_NAMES as string[]).includes(v);

export class HolidayProblem extends Error {}

/** The holiday an event's fields name, checked; undefined when it names none. Throws HolidayProblem for a name the game does not have. */
export function checkHoliday(data: unknown): Holiday | undefined {
  const raw = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { holiday?: unknown }).holiday : undefined;
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (!isHoliday(raw)) throw new HolidayProblem(`data.holiday: one of the game's holidays, ${HOLIDAY_NAMES.map((h) => `${h} (${HOLIDAYS[h]})`).join(", ")}; leave it out for an event that is words only`);
  return raw;
}

/** The holiday a stored event names; undefined when none, or not an event. */
export function holidayOf(c: Pick<Content, "kind" | "data">): Holiday | undefined {
  if (c.kind !== "event") return undefined;
  try {
    return checkHoliday(JSON.parse(c.data));
  } catch {
    return undefined;
  }
}

/** What the game says of its holidays: which run now, and which keys it was started with. */
export interface HolidayFacts {
  /** The four holidays among the universe-wide events that run. */
  running: Holiday[];
  keys: Record<Holiday, boolean>;
}

/**
 * `running=<list> keys=halloween:1,lifeday:0,…` with `started=` or `stopped=` in front; undefined when it is not one.
 * The game's list can hold an empty name (removing the first of several events leaves its comma:
 * `PlanetObject::removeUniverseEvent`) and events other than the four holidays: only the holidays are kept.
 */
export function parseHolidayReply(text: string): HolidayFacts | undefined {
  const field = (name: string) => new RegExp(`(?:^| )${name}=(\\S*)`).exec(text)?.[1];
  const keysText = field("keys");
  const running = field("running");
  if (keysText === undefined || running === undefined) return undefined;
  const keys = Object.fromEntries(HOLIDAY_NAMES.map((h) => [h, false])) as Record<Holiday, boolean>;
  for (const part of keysText.split(",")) {
    const [name, on] = part.split(":");
    if (isHoliday(name)) keys[name] = on === "1";
  }
  return { running: [...new Set(running.split(",").map((e) => e.trim()).filter(isHoliday))], keys };
}

/** Why this game cannot start a holiday; undefined when it can. */
export function cannotStart(h: Holiday, facts: HolidayFacts): string | undefined {
  return facts.keys[h] ? undefined : `this game was not started with [GameServer] ${h}=true, so ${HOLIDAYS[h]} cannot run here: its quests and gifts need the key, and the game's own controller stops the holiday at its next start. Set the key in the game's configuration and restart the game, or name no holiday`;
}

/**
 * The events of the lore that name a holiday, and whether each is in force now (`inForce` of when.ts says so).
 * Approved and active events count, and so does one the clock has ended: it is over and never in force, and it
 * still names its holiday, so that the holiday is stopped when its event ends and when it is found running
 * after. A draft or an archived event names nothing: to leave a holiday to the game again, archive its event.
 */
export function holidayEvents(contents: readonly Content[], inForce: (c: Content) => boolean): Array<{ id: string; title: string; holiday: Holiday; inForce: boolean; starts?: string; ends?: string }> {
  return contents
    .filter((c) => c.kind === "event" && (c.state === "approved" || c.state === "active" || c.state === "ended"))
    .flatMap((c) => {
      const h = holidayOf(c);
      return h ? [{ id: c.id, title: c.title, holiday: h, inForce: inForce(c), ...(c.starts ? { starts: c.starts } : {}), ...(c.ends ? { ends: c.ends } : {}) }] : [];
    });
}

/**
 * What to do now: start each holiday an event in force names that does not run and whose key is on,
 * and stop each named holiday that runs with no event in force. A holiday no approved event names is
 * not touched.
 */
export function holidayMoves(events: ReturnType<typeof holidayEvents>, facts: HolidayFacts): { start: Holiday[]; stop: Holiday[]; blocked: Array<{ holiday: Holiday; why: string }> } {
  const named = [...new Set(events.map((e) => e.holiday))];
  const wanted = new Set(events.filter((e) => e.inForce).map((e) => e.holiday));
  const start: Holiday[] = [];
  const stop: Holiday[] = [];
  const blocked: Array<{ holiday: Holiday; why: string }> = [];
  for (const h of named) {
    const runs = facts.running.includes(h);
    if (wanted.has(h) && !runs) {
      const why = cannotStart(h, facts);
      if (why) blocked.push({ holiday: h, why });
      else start.push(h);
    } else if (!wanted.has(h) && runs) stop.push(h);
  }
  return { start, stop, blocked };
}
