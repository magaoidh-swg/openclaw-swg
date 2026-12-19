import { describe, expect, it } from "vitest";
import { checkContent, ContentProblem } from "./content.js";
import { appliesWords, arcOutside, inForceHead, castOutside, castsPlaced, checkScope, entryPlanets, fitsWho, groundOf, inScope, labelled, levelsWords, matchesScope, matchesSide, namesWho, notFor, parseScope, sameScope, scopeChange, SCOPED_KINDS, scopeText, scopeWords, ScopeProblem, whereLabel, WHO_KINDS, whoWords } from "./scope.js";
import { CONTENT_KINDS } from "./store.js";

const GROUND = ["tatooine", "naboo", "corellia", "rori", "yavin4", "kashyyyk_main"];

describe("where a lore entry applies", () => {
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
    expect(() => checkScope("theme", { planets: ["rori"], factions: ["rebel"] }, GROUND)).toThrow(/who and where takes planets, sides and levels only \(it was sent factions\)/);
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
    // the Server lore page's filter: all, everywhere only, or a planet (its own and everywhere)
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

describe("who a lore entry is for (#496)", () => {
  it("takes sides and levels beside the planets, each alone or together", () => {
    expect(checkScope("arc", { sides: ["Rebel"] }, GROUND)).toEqual({ planets: [], sides: ["rebel"] });
    expect(checkScope("theme", { levels: { min: 20, max: 40 } }, GROUND)).toEqual({ planets: [], levels: { min: 20, max: 40 } });
    expect(checkScope("event", { planets: ["tatooine"], sides: ["neutral", "imperial"], levels: { min: 10 } }, GROUND)).toEqual({ planets: ["tatooine"], sides: ["imperial", "neutral"], levels: { min: 10, max: 90 } });
    expect(checkScope("arc", '{"sides":["rebel"],"levels":{"max":30}}', GROUND)).toEqual({ planets: [], sides: ["rebel"], levels: { min: 1, max: 30 } });
    // sides and levels need no list of planets
    expect(checkScope("arc", { sides: ["rebel"] }, undefined)).toEqual({ planets: [], sides: ["rebel"] });
  });

  it("reads every side and every level as nobody left out", () => {
    for (const none of [{ sides: [] }, { sides: ["rebel", "imperial", "neutral"] }, { levels: {} }, { levels: { min: 1, max: 90 } }, { levels: null, sides: null }]) expect(checkScope("arc", none, GROUND)).toBeUndefined();
    expect(checkScope("arc", { planets: ["rori"], sides: ["neutral", "rebel", "imperial"] }, GROUND)).toEqual({ planets: ["rori"] });
  });

  it("refuses a side the game does not have, a level outside 1 to 90, a lowest above the highest and a wrong shape", () => {
    expect(() => checkScope("arc", { sides: ["hutt"] }, GROUND)).toThrow(/sides: hutt is not a side\. The sides: rebel, imperial, neutral \(a character on leave counts as neutral\)/);
    expect(() => checkScope("arc", { sides: ["rebel", "Rebel"] }, GROUND)).toThrow(/sides names rebel twice/);
    expect(() => checkScope("arc", { sides: "rebel" }, GROUND)).toThrow(ScopeProblem);
    for (const bad of [{ min: 0 }, { max: 91 }, { min: 2.5 }, { min: "20" }, { lowest: 3 }, [20, 40], 20]) expect(() => checkScope("arc", { levels: bad }, GROUND)).toThrow(/levels: \{"min": 20, "max": 40\}, each a whole number from 1 to 90/);
    expect(() => checkScope("arc", { levels: { min: 40, max: 20 } }, GROUND)).toThrow(/the lowest \(40\) is above the highest \(20\)/);
  });

  it("is taken by a theme, a server event and an arc, and refused on every other kind", () => {
    expect([...WHO_KINDS]).toEqual(["theme", "event", "arc"]);
    for (const kind of CONTENT_KINDS) {
      if (WHO_KINDS.includes(kind)) {
        expect(checkScope(kind, { sides: ["rebel"], levels: { min: 5, max: 9 } }, GROUND)).toEqual({ planets: [], sides: ["rebel"], levels: { min: 5, max: 9 } });
        continue;
      }
      expect(() => checkScope(kind, { sides: ["rebel"] }, GROUND)).toThrow(new RegExp(`a ${kind} takes no sides: only a theme, a server event and an arc are for some characters`));
      expect(() => checkScope(kind, { levels: { min: 5 } }, GROUND)).toThrow(new RegExp(`a ${kind} takes no levels: only a theme`));
      // nothing named is nothing refused
      expect(checkScope(kind, { sides: [], levels: {} }, GROUND)).toBeUndefined();
    }
  });

  it("is kept as JSON with the words it has; a scope of planets is written as it always was", () => {
    expect(scopeText({ planets: ["rori"] })).toBe('{"planets":["rori"]}');
    expect(scopeText({ planets: [], sides: ["rebel"] })).toBe('{"sides":["rebel"]}');
    expect(scopeText({ planets: ["rori"], sides: ["rebel"], levels: { min: 20, max: 40 } })).toBe('{"planets":["rori"],"sides":["rebel"],"levels":{"min":20,"max":40}}');
    expect(scopeText({ planets: [] })).toBeNull();
    expect(parseScope('{"sides":["rebel"]}')).toEqual({ planets: [], sides: ["rebel"] });
    expect(parseScope('{"planets":["rori"],"sides":["neutral","rebel"],"levels":{"min":20,"max":40}}')).toEqual({ planets: ["rori"], sides: ["rebel", "neutral"], levels: { min: 20, max: 40 } });
    // what was kept before sides and levels reads exactly as it did
    expect(parseScope('{"planets":["rori","tatooine"]}')).toStrictEqual({ planets: ["rori", "tatooine"] });
    // a word that cannot be read is nobody left out
    expect(parseScope('{"sides":["hutt"],"levels":{"min":"a"}}')).toBeUndefined();
    expect(parseScope('{"planets":["rori"],"levels":{"min":40,"max":2}}')).toStrictEqual({ planets: ["rori"] });
  });

  it("says who in words, on a line and in an entry's history", () => {
    expect(whoWords(undefined)).toBe("everyone");
    expect(whoWords({ planets: ["rori"] })).toBe("everyone");
    expect(whoWords({ planets: [], sides: ["rebel"] })).toBe("side rebel");
    expect(whoWords({ planets: [], sides: ["rebel", "neutral"], levels: { min: 20, max: 40 } })).toBe("sides rebel, neutral; levels 20 to 40");
    expect([levelsWords({ min: 20, max: 90 }), levelsWords({ min: 1, max: 40 }), levelsWords({ min: 30, max: 30 })]).toEqual(["level 20 and above", "up to level 40", "level 30"]);
    const arc = (scope?: Parameters<typeof whoWords>[0]) => ({ kind: "arc" as const, data: "{}", ...(scope ? { scope } : {}) });
    // an entry that names no side and no level has the label it had
    expect(whereLabel(arc())).toBe("");
    expect(whereLabel(arc({ planets: ["rori", "tatooine"] }))).toBe(" [rori, tatooine]");
    expect(whereLabel(arc({ planets: [], sides: ["rebel"] }))).toBe(" [side rebel]");
    expect(whereLabel(arc({ planets: ["tatooine"], sides: ["rebel"], levels: { min: 20, max: 40 } }))).toBe(" [tatooine; side rebel; levels 20 to 40]");
    expect(appliesWords(arc())).toBe("applies everywhere");
    expect(appliesWords(arc({ planets: ["rori"] }))).toBe("applies on rori");
    expect(appliesWords(arc({ planets: [], sides: ["imperial"], levels: { min: 60, max: 90 } }))).toBe("applies everywhere, to side imperial; level 60 and above");
    expect(namesWho({ planets: ["rori"] })).toBe(false);
    expect(namesWho({ planets: [], levels: { min: 2, max: 3 } })).toBe(true);
    expect(sameScope({ planets: ["rori"] }, { planets: ["rori"], sides: ["rebel"] })).toBe(false);
    expect(scopeChange({ planets: ["rori"] }, { planets: ["rori"] })).toBe("");
    expect(scopeChange(undefined, { planets: ["rori"] })).toBe("where: everywhere to rori");
    expect(scopeChange({ planets: ["rori"] }, { planets: ["rori"], sides: ["rebel"] })).toBe("who: everyone to side rebel");
    expect(scopeChange(undefined, { planets: ["rori"], levels: { min: 1, max: 10 } })).toBe("where: everywhere to rori; who: everyone to up to level 10");
  });

  it("leaves an entry out only for what is known of the character; what is not known hides nothing", () => {
    const rebels = { kind: "arc" as const, data: "{}", scope: { planets: ["tatooine"], sides: ["rebel" as const], levels: { min: 20, max: 40 } } };
    const everyone = { kind: "arc" as const, data: "{}" };
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel", level: 34 })).toBe(true);
    expect(fitsWho(rebels, { planet: "tatooine", side: "imperial", level: 34 })).toBe(false);
    expect(fitsWho(rebels, { planet: "tatooine", side: "neutral", level: 34 })).toBe(false);
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel", level: 19 })).toBe(false);
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel", level: 41 })).toBe(false);
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel", level: 20 })).toBe(true);
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel", level: 40 })).toBe(true);
    expect(fitsWho(rebels, { planet: "naboo", side: "rebel", level: 34 })).toBe(false);
    // unknown: neither a match nor a miss
    expect(fitsWho(rebels, {})).toBe(true);
    expect(fitsWho(rebels, { planet: "tatooine", level: 34 })).toBe(true);
    expect(fitsWho(rebels, { planet: "tatooine", side: "rebel" })).toBe(true);
    expect(fitsWho(rebels, { side: "imperial" })).toBe(false);
    // an entry that names nobody is for everyone, known or not
    for (const who of [{}, { planet: "naboo", side: "imperial" as const, level: 1 }]) expect(fitsWho(everyone, who)).toBe(true);
  });

  it("says why a character is outside an entry's sides or levels, or what could not be read", () => {
    const scope = { planets: ["tatooine"], sides: ["rebel" as const], levels: { min: 20, max: 40 } };
    expect(notFor(scope, { side: "rebel", level: 34 })).toEqual({ is: "in" });
    expect(notFor(scope, { side: "imperial", level: 34 })).toEqual({ is: "out", why: "is imperial, not side rebel" });
    expect(notFor(scope, { side: "rebel", level: 12 })).toEqual({ is: "out", why: "is level 12, outside levels 20 to 40" });
    expect(notFor(scope, { side: "neutral", level: 80 })).toEqual({ is: "out", why: "is neutral, not side rebel, and is level 80, outside levels 20 to 40" });
    expect(notFor(scope, {})).toEqual({ is: "unknown", missing: "side and level" });
    expect(notFor(scope, { level: 34 })).toEqual({ is: "unknown", missing: "side" });
    // known to be outside by one word is outside, whatever the other
    expect(notFor(scope, { level: 5 })).toEqual({ is: "out", why: "is level 5, outside levels 20 to 40" });
    // the planets are not asked: where a character stands now says nothing of what they did
    expect(notFor({ planets: ["tatooine"] }, { planet: "naboo" })).toEqual({ is: "in" });
    expect(notFor(undefined, {})).toEqual({ is: "in" });
  });

  it("heads what is in force with who it was made for, what was left out and what could not be read", () => {
    expect(inForceHead({ planet: "tatooine", side: "rebel", level: 34 })).toBe("IN FORCE on tatooine for a rebel character of level 34 (lore has the rest; what applies only elsewhere, to another side or to other levels is left out)");
    expect(inForceHead({ planet: "tatooine" })).toBe("IN FORCE on tatooine (lore has the rest; what applies only elsewhere is left out; the character's side and level are not known, so nothing is left out by them and each line says who and where it is for)");
    expect(inForceHead({ planet: "tatooine", level: 34 })).toBe("IN FORCE on tatooine for a character of level 34 (lore has the rest; what applies only elsewhere or to other levels is left out; the character's side is not known, so nothing is left out by it and each line says who and where it is for)");
    expect(inForceHead({})).toBe("IN FORCE (lore has the rest; the character's planet, side and level are not known, so nothing is left out by them and each line says who and where it is for)");
  });

  it("filters the Server lore list by side: every entry, those for every side, or what a side is told", () => {
    const rebels = { kind: "arc" as const, data: "{}", scope: { planets: [], sides: ["rebel" as const] } };
    const everyone = { kind: "theme" as const, data: "{}", scope: { planets: ["rori"] } };
    expect([rebels, everyone].map((c) => matchesSide(c, "all"))).toEqual([true, true]);
    expect([rebels, everyone].map((c) => matchesSide(c, undefined))).toEqual([true, true]);
    expect([rebels, everyone].map((c) => matchesSide(c, "everyone"))).toEqual([false, true]);
    expect([rebels, everyone].map((c) => matchesSide(c, "rebel"))).toEqual([true, true]);
    expect([rebels, everyone].map((c) => matchesSide(c, "imperial"))).toEqual([false, true]);
  });
});
