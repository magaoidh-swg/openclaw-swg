// The story form's choice for a scene's cast group (#498): a creature or a cast entry, never both.
import { describe, expect, it } from "vitest";
import { castSide, chooseCast } from "../../apps/web/src/lib/cast-pick.ts";

describe("a scene's cast group chooses a creature or a cast entry", () => {
  it("keeps one and clears the other", () => {
    expect(castSide({ id: "vess", creature: "noble" })).toBe("creature");
    expect(castSide({ id: "vess", cast: "" })).toBe("cast");
    expect(chooseCast({ id: "vess", creature: "noble" }, "cast", "vess-tarkin-k3f9")).toEqual({ id: "vess", cast: "vess-tarkin-k3f9" });
    expect(chooseCast({ id: "vess", cast: "vess-tarkin-k3f9" }, "creature", "noble")).toEqual({ id: "vess", creature: "noble" });
    expect(chooseCast({ id: "vess", creature: "noble" }, "cast", undefined)).toEqual({ id: "vess", cast: "" });
    expect(chooseCast({ id: "vess", cast: "vess-tarkin-k3f9" }, "creature", undefined)).toEqual({ id: "vess" });
  });
});
