// What a turn was given for itself, as the Turns page words it (apps/web/src/lib/given.ts, #436).
import { describe, expect, it } from "vitest";
import { givenAbout, givenShown, givenWasCut } from "../../apps/web/src/lib/given.ts";
import { givenCut, keptGiven, TURN_GIVEN_MAX } from "../core/turns.ts";

describe("what a turn was given", () => {
  it("is offered for a turn that was claimed, and not for one that still waits", () => {
    expect(givenShown({ state: "queued" })).toBe(false);
    expect(givenShown({ state: "running", started: "2026-12-18T10:00:00.000Z" })).toBe(true);
    expect(givenShown({ state: "done", started: "2026-12-18T10:00:00.000Z" })).toBe(true);
    // expired before anyone claimed it: it was given nothing
    expect(givenShown({ state: "expired" })).toBe(false);
  });

  it("names the shared part by its version, and says plainly when nothing was kept", () => {
    expect(givenAbout("THIS TURN …", "v2")).toContain("is prompt v2 with its lessons");
    expect(givenAbout("THIS TURN …", "built-in")).toContain("is the built-in prompt with its lessons");
    expect(givenAbout("THIS TURN …", "built-in (the live one could not be read: Error)")).toContain("is the name's prompt with its lessons");
    expect(givenAbout(undefined, "v2")).toMatch(/^Nothing of it was kept: this turn started before the update .* \(store migration 44\)/);
  });

  it("knows the service's cut line", () => {
    expect(givenWasCut("THIS TURN\nkira")).toBe(false);
    expect(givenWasCut(keptGiven("x".repeat(TURN_GIVEN_MAX + 1)))).toBe(true);
    expect(givenCut(1)).toBe("\n… (cut: 1 more characters were given to the model and not kept)");
  });
});
