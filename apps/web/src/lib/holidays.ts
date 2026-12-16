// The game's shipped holidays on the Settings page and in the canon's event editor (issue #154):
// which this game was started with the keys for, which run, and which events name them. No imports,
// so it is tested as it is (packages/web/holidays.test.ts).

/** The holidays the game's own controller knows, by their keys, with their names in game (packages/core/holidays.ts). */
export const HOLIDAY_OPTIONS: ReadonlyArray<[key: string, name: string]> = [
  ["halloween", "Galactic Moon Festival"],
  ["lifeday", "Life Day"],
  ["loveday", "Love Day"],
  ["empireday_ceremony", "Empire Day and Remembrance Day"],
];

/** What GET /api/holidays answers. */
export interface HolidaysView {
  has?: boolean;
  missing?: string;
  keys?: Record<string, boolean>;
  running?: string[];
  holidays: Array<{ holiday: string; name: string }>;
  events: Array<{ id: string; title: string; holiday: string; inForce: boolean; starts?: string; ends?: string }>;
}

export interface HolidayRow {
  key: string;
  name: string;
  /** Whether the game was started with its key: "on", "off", or "not known" while the game cannot be asked. */
  started: "on" | "off" | "not known";
  /** Whether it runs in the game now; undefined when not known. */
  running?: boolean;
  /** The approved events that name it, with whether each is in force. */
  events: Array<{ id: string; title: string; inForce: boolean }>;
  /** What this server does about it, in a sentence. */
  rule: string;
}

/** One row for each holiday, in the order the game lists them. */
export function holidayRows(view: HolidaysView): HolidayRow[] {
  return HOLIDAY_OPTIONS.map(([key, name]) => {
    const started = view.keys ? (view.keys[key] ? "on" : "off") : "not known";
    const events = view.events.filter((e) => e.holiday === key).map((e) => ({ id: e.id, title: e.title, inForce: e.inForce }));
    const rule = !events.length
      ? "No event names it: this server leaves it to the game."
      : started === "off"
        ? "An event names it, and this game was not started with its key: it cannot run here."
        : events.some((e) => e.inForce)
          ? "An event that names it is in force: this server keeps it running."
          : "No event that names it is in force: this server keeps it stopped.";
    return { key, name, started, ...(view.running ? { running: view.running.includes(key) } : {}), events, rule };
  });
}
