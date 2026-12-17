// "Where it applies" on the pages (apps/web/src/lib/scope.ts): the kinds the page offers it for are the
// service's, the planets come from the zones with a word on each, and the card's badge.
import { describe, expect, it } from "vitest";
import { namesHoliday, planetChoices, planetName, planetsBadge, SCOPED_KINDS, scopeFor, takesScope, whereOptions } from "../../apps/web/src/lib/scope.ts";
import type { ZoneLine } from "../../apps/web/src/lib/zones.ts";
import { SCOPED_KINDS as SERVICE_KINDS } from "../core/scope.ts";

const zone = (z: Partial<ZoneLine> & { zone: string }): ZoneLine => ({ state: "up", up: true, use: true, ground: true, processes: 1, waiting: { changes: 0, arcs: [], stories: [] }, ...z });

describe("where it applies, on the pages", () => {
  it("is offered for the kinds the service takes it for", () => {
    expect([...SCOPED_KINDS]).toEqual([...SERVICE_KINDS]);
    expect(takesScope("place")).toBe(false);
    expect(takesScope("story")).toBe(false);
    expect(takesScope("theme")).toBe(true);
  });

  it("offers the ground planets only, by name, each with how it is now", () => {
    const choices = planetChoices([
      zone({ zone: "yavin4" }),
      zone({ zone: "kashyyyk_main", state: "down", up: false }),
      zone({ zone: "dathomir", state: "off", use: false }),
      zone({ zone: "space_naboo", ground: false }),
      zone({ zone: "rori", state: "unknown", up: undefined }),
    ]);
    expect(choices.map((c) => `${c.planet} ${c.label}: ${c.note}`)).toEqual([
      "dathomir Dathomir: switched off on the World page",
      "kashyyyk_main Kashyyyk: not running now: it starts when a player first travels there",
      "rori Rori: ",
      "yavin4 Yavin 4: running",
    ]);
    expect(choices.find((c) => c.planet === "dathomir")?.off).toBe(true);
    expect(whereOptions(choices).map((o) => o.value)).toEqual(["all", "everywhere", "dathomir", "kashyyyk_main", "rori", "yavin4"]);
  });

  it("sends the planets sorted, or none for everywhere, and shows a badge only for planets", () => {
    expect(scopeFor([])).toBeNull();
    expect(scopeFor(["tatooine", "rori", "rori"])).toEqual({ planets: ["rori", "tatooine"] });
    expect(planetsBadge(undefined)).toBe("");
    expect(planetsBadge([])).toBe("");
    expect(planetsBadge(["rori", "yavin4"])).toBe("Rori, Yavin 4");
    expect(planetName("kashyyyk_main")).toBe("Kashyyyk");
  });

  it("knows an event that names a holiday", () => {
    expect(namesHoliday(JSON.stringify({ holiday: "lifeday" }))).toBe(true);
    expect(namesHoliday("{}")).toBe(false);
    expect(namesHoliday("")).toBe(false);
    expect(namesHoliday("not json")).toBe(false);
  });
});
