import { describe, expect, it } from "vitest";
import { bridgeWords, loginKept, loginNow } from "../../apps/web/src/lib/login.ts";

describe("the login message card of the News page", () => {
  it("says what players read at login, or why that cannot be said", () => {
    expect(loginNow({ has: true, arc: false, game: { set: true, text: "Restart at 20:00 UTC." } })).toBe('Players read at login: "Restart at 20:00 UTC."');
    expect(loginNow({ has: true, arc: false, game: { set: false } })).toBe("No login message is set: players read the game's own welcome line.");
    const missing = "The login message cannot be set on this game: this needs bridge 1; the game runs bridge 0 (no hello): update the game's scripts.";
    expect(loginNow({ has: false, arc: false, missing })).toBe(missing);
    expect(loginNow({ has: false, arc: true })).toBe("The login message cannot be read now.");
  });

  it("says who set the message the service remembers", () => {
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "operator", source: "hand" })).toBe("Set by a person on this page,");
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "Holocron", source: "hand" })).toBe("Set by Holocron,");
    expect(loginKept({ text: "x", at: "2026-12-16T12:00:00Z", by: "service", source: "arc:the-war-ab12:0" })).toBe("Set by the switch below for a running arc's phase,");
  });
});

describe("the bridge line of the Now page", () => {
  it("says what the bridge is, and lists what the game lacks with the version that has it", () => {
    expect(bridgeWords(undefined)).toBeUndefined();
    expect(bridgeWords({ text: "bridge 1, protocol 2, 32 verbs, eval on", lacks: [] })).toEqual({ text: "bridge 1, protocol 2, 32 verbs, eval on", lacks: [] });
    expect(bridgeWords({ text: "bridge 0 (the game does not answer hello); not in this game: the login message (bridge 1 has it: update the game's scripts)", lacks: [{ use: "the login message", since: 1 }] })).toEqual({
      text: "bridge 0 (the game does not answer hello)",
      lacks: ["the login message"],
      needs: 1,
    });
  });
});
