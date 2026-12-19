// "Where it applies" on the pages (apps/web/src/lib/scope.ts): the kinds the page offers it for are the
// service's, the planets come from the zones with a word on each, and the card's badge.
import { describe, expect, it } from "vitest";
import { forEveryone, LEVEL_MAX, LEVEL_MIN, levelsProblem, levelsWords, namesHoliday, outsidePlanets, planetChoices, planetName, planetsBadge, SCOPED_KINDS, scopeOf, SIDES, takesScope, takesWho, whereOptions, whoBadge, WHO_KINDS, whoOptions } from "../../apps/web/src/lib/scope.ts";
import type { ZoneLine } from "../../apps/web/src/lib/zones.ts";
import { checkContent } from "../core/content.ts";
import { arcOutside, checkScope, levelsWords as serviceLevelsWords, SCOPE_LEVEL_MAX, SCOPE_LEVEL_MIN, SCOPED_KINDS as SERVICE_KINDS, SIDES as SERVICE_SIDES, WHO_KINDS as SERVICE_WHO_KINDS } from "../core/scope.ts";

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
    expect(scopeOf("cast", { on: true, planets: [] })).toBeNull();
    expect(scopeOf("cast", { on: true, planets: ["tatooine", "rori", "rori"] })).toEqual({ planets: ["rori", "tatooine"] });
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

describe("an arc outside the planets ticked, before it is saved", () => {
  it("says what the service would refuse, in the same cases", () => {
    const data = JSON.stringify({
      pattern: { classes: ["iron"], planet: "lok" },
      phases: [{ title: "A", text: "x", until: { kind: "resource", type: "S", planet: "rori" }, world: [{ kind: "weather", planet: "naboo", weather: "heavy" }, { kind: "npc", mobile: "m", planet: "tatooine", x: 1, z: 2 }, { kind: "gcw", side: "rebel", points: 1, region: "gcw_region_yavin4_2" }] }],
    });
    expect(outsidePlanets(data, ["tatooine"])).toEqual(["phase 1, world change 1 is on Naboo", "phase 1, world change 3 is on Yavin 4", "phase 1 ends on a resource on Rori", "the pattern is for Lok"]);
    expect(outsidePlanets(data, ["tatooine"]).length).toBe(arcOutside(data, { planets: ["tatooine"] }).length);
    expect(outsidePlanets(data, [])).toEqual([]);
    expect(outsidePlanets(data, ["lok", "naboo", "rori", "tatooine", "yavin4"])).toEqual([]);
  });
});

describe("who it is for, on the pages (#496)", () => {
  it("offers sides and levels for the kinds the service takes them for, with the service's sides and levels", () => {
    expect([...WHO_KINDS]).toEqual([...SERVICE_WHO_KINDS]);
    expect([...SIDES]).toEqual([...SERVICE_SIDES]);
    expect([LEVEL_MIN, LEVEL_MAX]).toEqual([SCOPE_LEVEL_MIN, SCOPE_LEVEL_MAX]);
    expect(takesWho("arc")).toBe(true);
    expect(takesWho("cast")).toBe(false);
  });

  it("sends the scope the service keeps, and none for everyone, everywhere", () => {
    const where = { on: true, planets: ["tatooine", "rori", "rori"], sides: ["rebel"], levels: { min: 20, max: 40 } };
    expect(scopeOf("arc", where)).toEqual({ planets: ["rori", "tatooine"], sides: ["rebel"], levels: { min: 20, max: 40 } });
    // a kind that takes no sides or levels sends its planets only
    expect(scopeOf("cast", where)).toEqual({ planets: ["rori", "tatooine"] });
    expect(scopeOf("place", where)).toBeNull();
    // every side is none; nothing at all is none
    expect(scopeOf("theme", { on: false, planets: ["naboo"], sides: ["neutral", "rebel", "imperial"] })).toBeNull();
    expect(scopeOf("theme", { on: false, planets: [], sides: [], levels: {} })).toBeNull();
    expect(scopeOf("theme", { on: false, planets: [], sides: ["imperial", "rebel"], levels: { min: 30 } })).toEqual({ planets: [], sides: ["rebel", "imperial"], levels: { min: 30 } });
    // what the form sends is what the service takes
    for (const kind of ["theme", "event", "arc"] as const) {
      const sent = scopeOf(kind, { on: false, planets: [], sides: ["imperial"], levels: { max: 25 } });
      expect(checkScope(kind, sent, ["tatooine"])).toEqual({ planets: [], sides: ["imperial"], levels: { min: 1, max: 25 } });
    }
  });

  it("says who in the service's words, and the card's badge", () => {
    for (const levels of [{ min: 20, max: 40 }, { min: 20, max: 90 }, { min: 1, max: 40 }, { min: 30, max: 30 }]) expect(levelsWords(levels)).toBe(serviceLevelsWords(levels));
    expect(levelsWords({ min: 20 })).toBe("level 20 and above");
    expect(whoBadge(undefined)).toBe("");
    expect(whoBadge({ sides: ["rebel", "neutral"], levels: { min: 20, max: 40 } })).toBe("Rebel, Neutral · levels 20 to 40");
    expect(whoBadge({ levels: { min: 1, max: 15 } })).toBe("up to level 15");
  });

  it("says what is wrong before the service is asked: levels that cross, and an event that is for everyone", () => {
    expect(levelsProblem({ min: 40, max: 20 })).toBe("The lowest level (40) is above the highest (20).");
    expect(levelsProblem({ min: 20, max: 20 })).toBeUndefined();
    expect(levelsProblem({ max: 20 })).toBeUndefined();
    expect(forEveryone("event", JSON.stringify({ holiday: "lifeday" }))).toMatch(/holidays run for every character/);
    expect(forEveryone("event", JSON.stringify({ attendance: { minutes: 10 } }))).toMatch(/counts every character who comes/);
    expect(forEveryone("event", "")).toBeUndefined();
    expect(forEveryone("arc", JSON.stringify({ holiday: "lifeday" }))).toBeUndefined();
    // the service refuses the same
    expect(() => checkContent({ kind: "event", title: "Life Day", summary: "s", text: "t", starts: "2026-12-20T00:00:00Z", ends: "2026-12-27T00:00:00Z", data: { holiday: "lifeday" }, scope: { planets: [], sides: ["rebel"] } }, "life-day", ["tatooine"])).toThrow(/for everyone/);
  });

  it("filters the Server lore list by side as the data API takes it", () => {
    expect(whoOptions().map((o) => o.value)).toEqual(["all", "everyone", "rebel", "imperial", "neutral"]);
  });
});
