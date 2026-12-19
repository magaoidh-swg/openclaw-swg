// The "When it runs" fields of the Server lore page (apps/web/src/lib/schedule.ts): what is read, what is written back.
import { describe, expect, it } from "vitest";
import { followChoices, readSchedule, tidySchedule, writeSchedule } from "../../apps/web/src/lib/schedule.ts";
import { checkSchedule } from "../core/schedule.ts";

describe("the schedule on the Server lore page", () => {
  it("reads a schedule, with a follow of one arc read as a list", () => {
    const data = JSON.stringify({ phases: [], schedule: { follows: [{ arc: "smugglers-winter", outcomes: ["driven-out"] }], maxDays: 30 } });
    expect(readSchedule(data)).toEqual({ follows: [{ arc: ["smugglers-winter"], outcomes: ["driven-out"] }], maxDays: 30 });
    expect(readSchedule("")).toEqual({});
    expect(readSchedule("not json")).toEqual({});
  });

  it("writes back only what is filled in, and the service accepts it", () => {
    const written = writeSchedule(JSON.stringify({ phases: [{ title: "A", text: "x" }], audience: "Rebels" }), {
      startBy: "2027-03-10T00:00:00.000Z",
      maxDays: undefined,
      players: { min: 3, minutes: undefined },
      follows: [{ arc: ["smugglers-winter"], outcomes: [], afterDays: 0 }, { arc: [] }],
      notWith: [],
      during: "",
      endsWithEvent: true,
      hold: { minutes: 15 },
      repeat: undefined,
    });
    const value = JSON.parse(written);
    expect(value).toEqual({ phases: [{ title: "A", text: "x" }], audience: "Rebels", schedule: { startBy: "2027-03-10T00:00:00.000Z", players: { min: 3 }, follows: [{ arc: ["smugglers-winter"] }] } });
    expect(checkSchedule(value, undefined, undefined)).toMatchObject({ players: { min: 3, minutes: 10 }, follows: [{ arc: ["smugglers-winter"] }] });
    // nothing left: no schedule at all
    expect(JSON.parse(writeSchedule(written, {}))).toEqual({ phases: [{ title: "A", text: "x" }], audience: "Rebels" });
    expect(tidySchedule({ players: { minutes: 5 }, endsWithEvent: true })).toEqual({});
  });

  it("offers a follower an arc's outcomes, and the two ends that are not one", () => {
    expect(followChoices([{ id: "held", label: "Anchorhead held" }]).map((c) => c.id)).toEqual(["held", "expired", "cancelled"]);
  });
});
