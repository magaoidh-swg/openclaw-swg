// A phase that ends on a fact of the game, and an arc pattern filled from the resource report (#172).
// The kind `resource` of packages/core/conditions.ts, a phase's `until`, the clock that ends a phase
// on it, and the pattern's slots. The whole path, with the made-up game: drivers/swg-source/story.test.ts.
import { describe, expect, it } from "vitest";
import { checkOutcomes, checkPhases, outcomeByRule, phaseOver, standing, untilWhy, type GameFacts } from "./arc.ts";
import { check, sentence, type Facts } from "./conditions.ts";
import { checkContent, ContentProblem } from "./content.ts";
import { checkPattern, filledFrom, fillPattern, fits, patternOf, usesPlace } from "./pattern.ts";
import type { TypeView } from "./resources.ts";
import type { ArcRun } from "./store.ts";

const T0 = Date.parse("2026-12-16T12:00:00.000Z");
const facts = (types: Record<string, { planets: string[]; daysLeft: number } | null>): GameFacts => ({
  resourceRead: "2026-12-16T12:00:00.000Z",
  resource: (t) => {
    const key = Object.keys(types).find((k) => k.toLowerCase() === t.toLowerCase());
    if (key === undefined) return null;
    const v = types[key];
    return v === null || v === undefined ? null : { name: key, ...v };
  },
});
const base: Facts = { now: T0, runs: new Map(), eventsInForce: new Set() };

describe("the kind resource", () => {
  it("is met when the type is gone (from a planet, or from every one), or has its days left or fewer", () => {
    const live = facts({ Oxaxis: { planets: ["naboo", "tatooine"], daysLeft: 6.5 } });
    const gone = facts({});
    expect(check({ kind: "resource", type: "Oxaxis" }, { ...base, ...live })).toEqual({ met: false, why: "Oxaxis is live on naboo, tatooine, with about 6.5 days left" });
    expect(check({ kind: "resource", type: "Oxaxis" }, { ...base, ...gone })).toEqual({ met: true });
    expect(check({ kind: "resource", type: "Oxaxis", planet: "lok" }, { ...base, ...live })).toEqual({ met: true });
    expect(check({ kind: "resource", type: "oxaxis", planet: "naboo" }, { ...base, ...live }).met).toBe(false);
    expect(check({ kind: "resource", type: "Oxaxis", days: 7 }, { ...base, ...live })).toEqual({ met: true });
    expect(check({ kind: "resource", type: "Oxaxis", days: 2 }, { ...base, ...live }).met).toBe(false);
    expect(check({ kind: "resource", type: "Oxaxis", days: 2 }, { ...base, ...gone })).toEqual({ met: true });
  });

  it("is unknown, never true, without a reading", () => {
    expect(check({ kind: "resource", type: "Oxaxis" }, base)).toEqual({ met: "unknown", why: "the resource report has no reading" });
    expect(check({ kind: "resource", type: "Oxaxis" }, { ...base, resource: () => undefined }).met).toBe("unknown");
  });

  it("says itself", () => {
    expect(sentence({ kind: "resource", type: "Oxaxis" })).toBe("Oxaxis is gone");
    expect(sentence({ kind: "resource", type: "Oxaxis", planet: "tatooine" })).toBe("Oxaxis is gone from tatooine");
    expect(sentence({ kind: "resource", type: "Oxaxis", days: 2, planet: "tatooine" })).toBe("Oxaxis has 2 days left on tatooine or fewer");
  });
});

describe("a phase's until", () => {
  const phases = checkPhases({
    phases: [
      { title: "The rush", text: "A vein of Oxaxis on Tatooine.", days: 30, until: { kind: "resource", type: "Oxaxis", days: 2 } },
      { title: "Runs dry", text: "The last days.", until: { kind: "resource", type: "Oxaxis", planet: "Tatooine" }, onFact: "dry" },
    ],
    outcomes: [
      { id: "dry", label: "The vein ran dry" },
      { id: "held", label: "The claim held" },
    ],
  });
  const run = (phase: number): ArcRun => ({ arc: "a", state: "running", phase, phaseStarted: new Date(T0).toISOString(), started: new Date(T0).toISOString(), count: 0, updated: "" }) as ArcRun;

  it("is checked with the phase, and a bad one is refused", () => {
    expect(phases[1]?.until).toEqual({ kind: "resource", type: "Oxaxis", planet: "tatooine" });
    expect(() => checkPhases({ phases: [{ title: "A", text: "B", until: { kind: "flood" } }] })).toThrow(/phase 1 until kind: resource \(.*\) or war/);
    expect(() => checkPhases({ phases: [{ title: "A", text: "B", until: { kind: "war" } }] })).toThrow(/phase 1 until region/);
    expect(() => checkPhases({ phases: [{ title: "A", text: "B", until: { kind: "resource", type: "Ox axis" } }] })).toThrow(/phase 1 until type/);
    expect(() => checkPhases({ phases: [{ title: "A", text: "B", until: { kind: "resource", type: "Oxaxis", days: 40 } }] })).toThrow(/days: a whole number of days left, from 1 to 21/);
    expect(() => checkOutcomes({ outcomes: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }, checkPhases({ phases: [{ title: "A", text: "B", onFact: "a" }] }))).toThrow(/onFact: the phase has no until/);
    expect(() => checkContent({ kind: "arc", title: "T", summary: "S", text: "X", data: { phases: [{ title: "A", text: "B", until: "soon" }] } }, "a-arc-0000")).toThrow(ContentProblem);
  });

  it("ends the phase when the reading says so, and not on a reading that is not there", () => {
    expect(phaseOver(run(0), phases, T0 + 1000)).toBeUndefined();
    expect(phaseOver(run(0), phases, T0 + 1000, facts({ Oxaxis: { planets: ["tatooine"], daysLeft: 5 } }))).toBeUndefined();
    expect(phaseOver(run(0), phases, T0 + 1000, facts({ Oxaxis: { planets: ["tatooine"], daysLeft: 1.5 } }))).toBe("fact");
    expect(phaseOver(run(1), phases, T0 + 1000, facts({ Oxaxis: { planets: ["tatooine"], daysLeft: 1 } }))).toBeUndefined();
    expect(phaseOver(run(1), phases, T0 + 1000, facts({ Oxaxis: { planets: ["naboo"], daysLeft: 1 } }))).toBe("fact");
    // its days still end it first
    expect(phaseOver(run(0), phases, T0 + 31 * 86_400_000, facts({ Oxaxis: { planets: ["tatooine"], daysLeft: 9 } }))).toBe("time");
    expect(standing(run(1), phases, T0)).toBe('phase 2 of 2 "Runs dry": until Oxaxis is gone from tatooine');
    expect(outcomeByRule(phases, "fact")).toBe("dry");
    expect(untilWhy({ kind: "resource", type: "Oxaxis" }, facts({}))).toBe("Oxaxis is gone (the resource report read 2026-12-16T12:00Z)");
  });
});

describe("an arc pattern", () => {
  const data = {
    pattern: { classes: ["iron_kammris"], rare: true },
    phases: [
      { title: "The {type} rush", text: "A vein of {type}, a {class}, on {planet}: richest at {x}, {z} ({density}).", until: { kind: "resource", type: "{type}", days: 2 }, world: [{ kind: "npc", mobile: "thug", name: "Claim jumpers", planet: "{planet}", x: "{x}", z: "{z}", count: 3, attackable: true }] },
      { title: "Runs dry", text: "The {type} vein is spent.", until: { kind: "resource", type: "{type}", planet: "{planet}" } },
    ],
  };
  const arc = { id: "rush-pattern", kind: "arc" as const, title: "The {type} rush on {planet}", summary: "A rush for {type}.", text: "Surveyors speak of {type}.", data: JSON.stringify(data) };
  const view = (over: Partial<TypeView>): TypeView => ({ name: "Oxaxis", class: "iron_kammris", label: "Kammris Iron", planets: ["tatooine", "naboo"], daysLeft: 6.5, leaving: false, attributes: [], rare: { onePlanet: false, top: ["res_quality"], text: "" }, harvesters: {}, ...over });

  it("is checked filled with sample values, has no schedule, and a draft of it says where it came from", () => {
    expect(checkPattern(data)).toEqual({ classes: ["iron_kammris"], rare: true, minDays: 3 });
    expect(checkContent({ ...arc, kind: "arc" }, arc.id).data).toContain('"pattern"');
    expect(() => checkPattern({ ...data, pattern: { classes: [] } })).toThrow(/classes: 1 to 20/);
    expect(() => checkPattern({ ...data, phases: [{ title: "{type}", text: "x", world: [{ kind: "npc", mobile: "thug", planet: "{planet}", x: "{nowhere}", z: 0 }] }] })).toThrow(/with its slots filled, phase 1 world 1 x/);
    expect(() => checkContent({ ...arc, kind: "arc", starts: "2027-01-01T00:00:00Z" }, arc.id)).toThrow(/a pattern has no schedule and no dates/);
    expect(() => checkContent({ ...arc, kind: "arc", data: { ...data, schedule: { maxDays: 9 } } }, arc.id)).toThrow(/no schedule/);
    expect(usesPlace(arc)).toBe(true);
    expect(usesPlace({ ...arc, data: JSON.stringify({ ...data, phases: [{ title: "A", text: "{type}" }] }) })).toBe(false);
    expect(patternOf({ kind: "arc", data: arc.data })?.classes).toEqual(["iron_kammris"]);
  });

  it("fits a live type of its class with days enough, rare when it asks for rare, on its planet when it names one", () => {
    const p = checkPattern(data);
    expect(fits(p, view({}))).toBe("naboo");
    expect(fits(p, view({ class: "iron_polonium" }))).toBeUndefined();
    expect(fits(p, view({ rare: { onePlanet: false, top: [], text: "" } }))).toBeUndefined();
    expect(fits(p, view({ daysLeft: 2.5 }))).toBeUndefined();
    expect(fits({ ...p, planet: "tatooine" }, view({}))).toBe("tatooine");
    expect(fits({ ...p, planet: "lok" }, view({}))).toBeUndefined();
  });

  it("is filled: words and fields, a coordinate as a number, and the arc it makes passes the checks", () => {
    const filled = fillPattern(arc, { type: "Oxaxis", class: "Kammris Iron", planet: "tatooine", x: 1200.4, z: -800, density: 0.912 });
    expect(filled.title).toBe("The Oxaxis rush on tatooine");
    const d = JSON.parse(filled.data) as { phases: Array<{ text: string; until: unknown; world?: Array<Record<string, unknown>> }>; pattern?: unknown };
    expect(d.pattern).toBeUndefined();
    expect(d.phases[0]?.text).toBe("A vein of Oxaxis, a Kammris Iron, on tatooine: richest at 1200, -800 (91 %).");
    expect(d.phases[0]?.until).toEqual({ kind: "resource", type: "Oxaxis", days: 2 });
    expect(d.phases[0]?.world?.[0]).toMatchObject({ planet: "tatooine", x: 1200, z: -800 });
    expect(filledFrom({ data: filled.data })).toEqual({ pattern: "rush-pattern", type: "Oxaxis", planet: "tatooine" });
    const input = checkContent({ kind: "arc", ...filled }, "the-oxaxis-rush");
    expect(checkPhases(JSON.parse(input.data))[1]?.until).toEqual({ kind: "resource", type: "Oxaxis", planet: "tatooine" });
    expect(patternOf({ kind: "arc", data: input.data })).toBeUndefined();
  });
});
