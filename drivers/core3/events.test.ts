// The Core3 server's event lines, read (drivers/core3/events.ts), in the words the fork's gm_events screenplay and
// CreateTicketMessageCallback write them. Every name made up.
import { describe, expect, it } from "vitest";
import { eventWake, parseEvent } from "./events.ts";

describe("the Core3 server's events (issue #264)", () => {
  it("reads each line the game sends", () => {
    expect(parseEvent("event login: Ann logged in at Mos Eisley (tatooine). Online: Ann, Bob")).toEqual({ kind: "login", player: "Ann", rest: "Mos Eisley (tatooine). Online: Ann, Bob" });
    expect(parseEvent("event death: Ann was killed by a rancor at Mos Eisley (tatooine)")).toEqual({ kind: "death", player: "Ann", rest: "a rancor at Mos Eisley (tatooine)" });
    expect(parseEvent("event badge: Ann earned badge 12 at Theed (naboo)")).toEqual({ kind: "badge", player: "Ann", rest: "12 at Theed (naboo)" });
    expect(parseEvent("event ticket: Ann filed a help ticket: my speeder\nis gone")).toEqual({ kind: "ticket", player: "Ann", rest: "my speeder\nis gone" });
    expect(parseEvent("event logout: Ann logged out at Theed (naboo)")?.kind).toBe("logout");
    expect(parseEvent("event landing: a imperial city landing is starting at Bestine (tatooine)")).toEqual({ kind: "landing", rest: "a imperial city landing is starting at Bestine (tatooine)" });
    expect(parseEvent("hello there")).toBeUndefined();
    expect(parseEvent("event badge: something else")).toBeUndefined();
  });

  it("becomes one quiet turn about the character, keyed by the message, never for a login with nothing open", () => {
    const death = parseEvent("event death: Ann was killed by a rancor at Mos Eisley (tatooine)")!;
    expect(eventWake(death, { name: "Holo", mode: "staff", key: "1765454400-7" })).toMatchObject({ kind: "game", mode: "staff", to: "Holo", player: "ann", about: "event death", source: "core3:1765454400-7:death:holo" });
    const login = parseEvent("event login: Ann logged in at Mos Eisley (tatooine). Online: Ann")!;
    expect(eventWake(login, { name: "Holo", mode: "staff", key: "k" })).toBeUndefined();
    expect(eventWake(login, { name: "Holo", mode: "staff", key: "k", open: "approval 3 (grant)" })?.text).toContain("logged in at Mos Eisley (tatooine), and has something open with you: approval 3 (grant)");
    expect(eventWake(parseEvent("event logout: Ann logged out at Theed (naboo)")!, { name: "Holo", mode: "staff", key: "k" })).toBeUndefined();
  });
});
