// The game's holidays on the Settings page and in the event editor (apps/web/src/lib/holidays.ts).
import { describe, expect, it } from "vitest";
import { HOLIDAY_OPTIONS, holidayRows } from "../../apps/web/src/lib/holidays.ts";
import { HOLIDAYS } from "../core/holidays.ts";

describe("the holidays on the Settings page", () => {
  it("names the same holidays as the service", () => {
    expect(HOLIDAY_OPTIONS).toEqual(Object.entries(HOLIDAYS));
  });

  it("says for each which key the game was started with, whether it runs, and what this server does", () => {
    const rows = holidayRows({
      has: true,
      keys: { halloween: false, lifeday: true, loveday: true, empireday_ceremony: false },
      running: ["lifeday", "loveday"],
      holidays: [],
      events: [
        { id: "life-day", title: "Life Day", holiday: "lifeday", inForce: true },
        { id: "moon", title: "Moon", holiday: "halloween", inForce: true },
        { id: "love", title: "Love Day next year", holiday: "loveday", inForce: false },
      ],
    });
    expect(rows.map((r) => [r.key, r.started, r.running, r.rule])).toEqual([
      ["halloween", "off", false, "An event names it, and this game was not started with its key: it cannot run here."],
      ["lifeday", "on", true, "An event that names it is in force: this server keeps it running."],
      ["loveday", "on", true, "No event that names it is in force: this server keeps it stopped."],
      ["empireday_ceremony", "off", false, "No event names it: this server leaves it to the game."],
    ]);
    const unknown = holidayRows({ missing: "the game is not up", holidays: [], events: [] })[0];
    expect(unknown?.started).toBe("not known");
    expect(unknown?.running).toBeUndefined();
  });
});
