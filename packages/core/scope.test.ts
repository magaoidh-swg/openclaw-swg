import { describe, expect, it } from "vitest";
import { checkContent, ContentProblem } from "./content.js";
import { arcOutside, castOutside, castsPlaced, checkScope, entryPlanets, groundOf, inScope, labelled, matchesScope, parseScope, sameScope, SCOPED_KINDS, scopeText, scopeWords, ScopeProblem, whereLabel } from "./scope.js";

const GROUND = ["tatooine", "naboo", "corellia", "rori", "yavin4", "kashyyyk_main"];

describe("where a canon entry applies", () => {
  it("is everywhere when nothing is given", () => {
    for (const none of [undefined, null, "", [], { planets: [] }, {}, "null"]) expect(checkScope("theme", none, GROUND)).toBeUndefined();
  });

  it("takes one to twelve of the game's ground planets, sorted, in lower case", () => {
    expect(checkScope("theme", { planets: ["Tatooine", "rori"] }, GROUND)).toEqual({ planets: ["rori", "tatooine"] });
    expect(checkScope("arc", ["naboo"], GROUND)).toEqual({ planets: ["naboo"] });
    expect(checkScope("cast", '{"planets":["yavin4"]}', GROUND)).toEqual({ planets: ["yavin4"] });
  });

  it("refuses a planet the game does not have, naming the ones it has", () => {
    expect(() => checkScope("theme", { planets: ["hoth"] }, GROUND)).toThrow(/hoth is not a planet of this game\. Its planets: tatooine, naboo/);
    expect(() => checkScope("theme", { planets: ["hoth", "kessel"] }, GROUND)).toThrow(/hoth, kessel are not planets/);
  });

  it("refuses repeats, too many, a wrong shape and other keys", () => {
    expect(() => checkScope("theme", ["rori", "Rori"], GROUND)).toThrow(/names rori twice/);
    expect(() => checkScope("theme", Array.from({ length: 13 }, (_, i) => `p${i}`), GROUND)).toThrow(/at most 12/);
    expect(() => checkScope("theme", { planets: "rori" }, GROUND)).toThrow(ScopeProblem);
    expect(() => checkScope("theme", [3], GROUND)).toThrow(ScopeProblem);
    expect(() => checkScope("theme", { planets: ["rori"], factions: ["rebel"] }, GROUND)).toThrow(/planets only/);
    expect(() => checkScope("theme", "{not json", GROUND)).toThrow(ScopeProblem);
  });

  it("is refused for a place and a story, which have planets of their own", () => {
    expect(() => checkScope("place", ["rori"], GROUND)).toThrow(/its planet is its own/);
    expect(() => checkScope("story", ["rori"], GROUND)).toThrow(/those of its steps/);
    expect(checkScope("place", undefined, GROUND)).toBeUndefined();
    expect(SCOPED_KINDS).not.toContain("place");
    expect(SCOPED_KINDS).not.toContain("story");
  });

  it("can only be everywhere on a server with no list of planets", () => {
    expect(checkScope("theme", undefined, undefined)).toBeUndefined();
    expect(() => checkScope("theme", ["rori"], undefined)).toThrow(/no list of planets/);
  });

  it("is kept as JSON, null for everywhere, and read back", () => {
    expect(scopeText(undefined)).toBeNull();
    expect(scopeText({ planets: [] })).toBeNull();
    expect(scopeText({ planets: ["rori", "tatooine"] })).toBe('{"planets":["rori","tatooine"]}');
    expect(parseScope('{"planets":["rori","tatooine"]}')).toEqual({ planets: ["rori", "tatooine"] });
    expect(parseScope(null)).toBeUndefined();
    expect(parseScope("garbage")).toBeUndefined();
    expect(scopeWords(undefined)).toBe("everywhere");
    expect(scopeWords({ planets: ["rori", "tatooine"] })).toBe("rori, tatooine");
    expect(sameScope(undefined, { planets: [] })).toBe(true);
    expect(sameScope(undefined, { planets: ["rori"] })).toBe(false);
  });

  it("applies on its planets and everywhere when it has none; a place and a story by their own planets", () => {
    const theme = { kind: "theme" as const, data: "{}", scope: { planets: ["rori", "tatooine"] } };
    const old = { kind: "theme" as const, data: "{}" };
    const place = { kind: "place" as const, data: JSON.stringify({ planet: "naboo", x: 1, z: 2 }) };
    const story = {
      kind: "story" as const,
      data: JSON.stringify({ quests: [{ title: "Q", text: "T", steps: [{ kind: "go", planet: "naboo", x: 1, z: 2, place: "Theed", text: "Go" }, { kind: "message", text: "Hi" }, { kind: "go", planet: "corellia", x: 1, z: 2, place: "Coronet", text: "Go" }], rewards: [] }] }),
    };
    expect(entryPlanets(theme)).toEqual(["rori", "tatooine"]);
    expect(entryPlanets(old)).toEqual([]);
    expect(entryPlanets(place)).toEqual(["naboo"]);
    expect(entryPlanets(story)).toEqual(["corellia", "naboo"]);
    expect(inScope(theme, "rori")).toBe(true);
    expect(inScope(theme, "naboo")).toBe(false);
    expect(inScope(old, "naboo")).toBe(true);
    expect(inScope(place, "rori")).toBe(false);
    // the Canon page's filter: all, everywhere only, or a planet (its own and everywhere)
    expect([theme, old, place, story].map((c) => matchesScope(c, "all"))).toEqual([true, true, true, true]);
    expect([theme, old, place, story].map((c) => matchesScope(c, "everywhere"))).toEqual([false, true, false, false]);
    expect([theme, old, place, story].map((c) => matchesScope(c, "rori"))).toEqual([true, true, false, false]);
    expect([theme, old, place, story].map((c) => matchesScope(c, "naboo"))).toEqual([false, true, true, true]);
  });

  it("counts a planet's space zone as the planet, and no other zone as one", () => {
    expect(groundOf("naboo", GROUND)).toBe("naboo");
    expect(groundOf("space_naboo", GROUND)).toBe("naboo");
    expect(groundOf("space_heavy1", GROUND)).toBeUndefined();
    expect(groundOf("tutorial", GROUND)).toBeUndefined();
    expect(groundOf(undefined, GROUND)).toBeUndefined();
  });
});

describe("checkContent with where it applies", () => {
  const theme = { kind: "theme", title: "Spice shortage", summary: "Spice is short in the Outer Rim.", text: "Prices are up." };

  it("stores it for a kind that takes one", () => {
    expect(checkContent({ ...theme, scope: { planets: ["tatooine", "rori"] } }, "spice-0001", GROUND).scope).toEqual({ planets: ["rori", "tatooine"] });
    expect(checkContent(theme, "spice-0001", GROUND).scope).toBeUndefined();
  });

  it("refuses a planet the game does not have, and a scope on a server with no planets", () => {
    expect(() => checkContent({ ...theme, scope: ["hoth"] }, "spice-0001", GROUND)).toThrow(ContentProblem);
    expect(() => checkContent({ ...theme, scope: ["rori"] }, "spice-0001")).toThrow(/no list of planets/);
  });

  it("refuses a planet on an event that names one of the game's holidays", () => {
    const event = { kind: "event", title: "Life Day", summary: "Life Day.", text: "It is Life Day.", starts: "2026-12-20T00:00:00Z", ends: "2026-12-31T00:00:00Z", data: { holiday: "lifeday" } };
    expect(() => checkContent({ ...event, scope: ["rori"] }, "life-day-0001", GROUND)).toThrow(/holidays run on every planet/);
    expect(checkContent(event, "life-day-0001", GROUND).scope).toBeUndefined();
    const fair = { ...event, data: {}, title: "Rori fair" };
    expect(checkContent({ ...fair, scope: ["rori"] }, "rori-fair-0001", GROUND).scope).toEqual({ planets: ["rori"] });
  });
});

describe("where it applies, as an agent reads it", () => {
  it("is a label after a line, before its id; nothing for everywhere", () => {
    const theme = { kind: "theme" as const, data: "{}", scope: { planets: ["naboo", "rori"] } };
    expect(whereLabel(theme)).toBe(" [naboo, rori]");
    expect(whereLabel({ kind: "theme", data: "{}" })).toBe("");
    expect(labelled("Spice: Prices up.  (spice-0001)", " [naboo, rori]")).toBe("Spice: Prices up. [naboo, rori]  (spice-0001)");
    expect(labelled("coming: Spice, from 2026-12-20: Soon.", " [rori]")).toBe("coming: Spice, from 2026-12-20: Soon. [rori]");
    expect(labelled("Spice  (spice-0001)", "")).toBe("Spice  (spice-0001)");
  });
});

describe("an arc and the cast inside their planets (#197, slice 3)", () => {
  const arc = JSON.stringify({
    phases: [
      { title: "Raids", text: "x", world: [{ kind: "npc", mobile: "tusken_raider", planet: "tatooine", x: 1, z: 2 }, { kind: "weather", planet: "naboo", weather: "heavy" }, { kind: "gcw", side: "rebel", points: 10, region: "gcw_region_corellia_3" }] },
      { title: "After", text: "y", until: { kind: "resource", type: "Sample", planet: "rori" }, world: [{ kind: "npc", cast: "vess-0001", planet: "tatooine", x: 1, z: 2 }] },
    ],
  });

  it("finds the world changes, until and pattern planet outside the arc's planets, naming each", () => {
    expect(arcOutside(arc, undefined)).toEqual([]);
    expect(arcOutside(arc, { planets: ["tatooine"] })).toEqual([
      'phase 1 "Raids", world change 2 (weather) is on naboo, outside where the arc applies (tatooine)',
      'phase 1 "Raids", world change 3 (gcw) is on corellia, outside where the arc applies (tatooine)',
      'phase 2 "After" ends on a resource on rori, outside where the arc applies (tatooine)',
    ]);
    expect(arcOutside(arc, { planets: ["corellia", "naboo", "rori", "tatooine"] })).toEqual([]);
    // an until with no planet reads every planet and places nothing; a pattern's slot is no planet yet
    expect(arcOutside(JSON.stringify({ phases: [{ title: "A", text: "x", until: { kind: "resource", type: "S" }, world: [{ kind: "npc", mobile: "m", planet: "{planet}", x: "{x}", z: "{z}" }] }] }), { planets: ["naboo"] })).toEqual([]);
    expect(arcOutside(JSON.stringify({ pattern: { classes: ["iron"], planet: "rori" }, phases: [] }), { planets: ["naboo"] })).toEqual(["the pattern is for rori, outside where the arc applies (naboo)"]);
    expect(arcOutside("not json", { planets: ["naboo"] })).toEqual([]);
  });

  it("finds a character of the cast placed off their planets; one for everywhere goes anywhere", () => {
    expect(castsPlaced(arc)).toEqual(["vess-0001"]);
    expect(castOutside(arc, () => undefined)).toEqual([]);
    expect(castOutside(arc, (id) => (id === "vess-0001" ? { planets: ["naboo"] } : undefined))).toEqual(['phase 2 "After", world change 1 places the character vess-0001 on tatooine; that character is for naboo']);
    expect(castOutside(arc, () => ({ planets: ["tatooine"] }))).toEqual([]);
  });
});
