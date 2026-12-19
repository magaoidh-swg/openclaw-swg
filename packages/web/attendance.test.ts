// An event's attendance on the Server lore page (apps/web/src/lib/attendance.ts).
import { describe, expect, it } from "vitest";
import { attendanceState, attendeeWords, EVENT_TOKEN_OPTIONS, newAttendance, resultWords, tokensFor } from "../../apps/web/src/lib/attendance.ts";
import { ATTENDANCE_MINUTES_DEFAULT, checkAttendance } from "../core/attendance.ts";
import { EVENT_TOKENS } from "../core/tokens.ts";

describe("an event's attendance on the Server lore page", () => {
  it("offers the same tokens as the service, with the same worth", () => {
    expect(EVENT_TOKEN_OPTIONS).toEqual(EVENT_TOKENS.map((t) => ({ ...t })));
    expect(newAttendance().minutes).toBe(ATTENDANCE_MINUTES_DEFAULT);
  });

  it("offers a holiday's currency only on an event of that holiday, and a new event's fields pass once its herald is placed", () => {
    expect(tokensFor(undefined).map((t) => t.kind)).toEqual(["badge", "badge", "badge"]);
    expect(tokensFor("lifeday").map((t) => t.name)).toContain("item_event_lifeday_rebel_token");
    expect(tokensFor("lifeday").map((t) => t.name)).not.toContain("item_event_halloween_coin");
    const fields = newAttendance();
    expect(checkAttendance({ attendance: { ...fields, herald: { ...fields.herald, planet: "tatooine", x: 1, z: 2 } } }, undefined, "2026-12-17T12:00:00Z")).toMatchObject({ minutes: 10 });
  });

  it("says of each character what came of it, never their account", () => {
    const a = { character: "kira", minutes: 11, said: false, attended: true, here: false, paid: false, sameAccount: false };
    expect(attendeeWords({ ...a, paid: true })).toBe("its account is paid through this character");
    expect(attendeeWords({ ...a, sameAccount: true })).toBe("counted once, through another character of the same account");
    expect(attendeeWords(a)).toBe("attended");
    expect(attendeeWords({ ...a, attended: false, here: true })).toBe("here now");
    expect(attendeeWords({ ...a, attended: false })).toBe("not long enough");
    expect(attendanceState({ state: "closing" })).toMatch(/still being read/);
    expect(resultWords("closed: 2 character(s) attended")).toBe("2 character(s) attended");
    expect(resultWords("closed and NOT paid: the ruleset refuses it")).toBe("NOT paid: the ruleset refuses it");
  });
});
