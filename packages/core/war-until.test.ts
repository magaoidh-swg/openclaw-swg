// Who holds a war region, as a fact of the game a phase's and a theme's until names (#499): the condition (true, false,
// not known), its sentence, the checked field, and what the clock does with it.
import { describe, expect, it } from "vitest";
import { check, sentence, warNow, type Facts, type WarFact } from "./conditions.ts";
import { ArcProblem, checkUntil, phaseOver, standing, untilWhy, type ArcPhase } from "./arc.ts";
import { checkWhen, inForce } from "./when.ts";
import type { ArcRun, Content } from "./store.ts";

const NOW = Date.parse("2027-01-02T10:00:00Z");
const READ = "2027-01-02T09:58:00.000Z";
const facts = (by: Record<string, WarFact>): Facts => ({ now: NOW, runs: new Map(), eventsInForce: new Set(), war: (r) => by[r] });
const bestine = "gcw_region_tatooine_9";

describe("the war condition", () => {
  it("is true when the side holds the region by more than half, or by the least share it names", () => {
    const f = facts({ [bestine]: { imperial: 62, points: 1834, read: READ } });
    expect(check({ kind: "war", region: bestine, side: "imperial" }, f)).toEqual({ met: true });
    expect(check({ kind: "war", region: bestine, side: "imperial", share: 62 }, f)).toEqual({ met: true });
    expect(check({ kind: "war", region: bestine, side: "imperial", share: 63 }, f)).toEqual({ met: false, why: "the Empire has 62% of gcw_region_tatooine_9 (read 2027-01-02 09:58 UTC)" });
    expect(check({ kind: "war", region: bestine, side: "rebel" }, f)).toEqual({ met: false, why: "the Rebels have 38% of gcw_region_tatooine_9 (read 2027-01-02 09:58 UTC)" });
    // a tie is held by nobody
    expect(check({ kind: "war", region: bestine, side: "imperial" }, facts({ [bestine]: { imperial: 50, points: 12, read: READ } })).met).toBe(false);
    expect(check({ kind: "war", region: bestine, side: "rebel" }, facts({ [bestine]: { imperial: 49, points: 12, read: READ } })).met).toBe(true);
  });

  it("is not known when it was never read, or the game holds no score: never true", () => {
    expect(check({ kind: "war", region: bestine, side: "imperial" }, facts({}))).toEqual({ met: "unknown", why: "who holds gcw_region_tatooine_9 has not been read from the game" });
    expect(check({ kind: "war", region: bestine, side: "imperial" }, { now: NOW, runs: new Map(), eventsInForce: new Set() }).met).toBe("unknown");
    expect(check({ kind: "war", region: bestine, side: "rebel" }, facts({ [bestine]: { points: 0, read: READ } }))).toEqual({ met: "unknown", why: "the game holds no score for gcw_region_tatooine_9 (under one point in all, read 2027-01-02 09:58 UTC)" });
  });

  it("is said in a sentence, and what was read is said with it", () => {
    expect(sentence({ kind: "war", region: bestine, side: "imperial" })).toBe("the Empire holds gcw_region_tatooine_9");
    expect(sentence({ kind: "war", region: bestine, side: "rebel", share: 70 })).toBe("the Rebels hold at least 70% of gcw_region_tatooine_9");
    expect(warNow(bestine, facts({ [bestine]: { imperial: 62, points: 1834, read: READ } }))).toBe("Imperial 62%, Rebel 38% (read 2027-01-02 09:58 UTC)");
    expect(warNow(bestine, facts({}))).toBe("who holds gcw_region_tatooine_9 is not known yet: it has not been read from the game");
    // points a grant gave that the game has not counted yet are said beside the share, never added to it (bridge 10)
    expect(warNow(bestine, facts({ [bestine]: { imperial: 48, points: 900, read: READ, pending: { imperial: 200 } } }))).toBe("Imperial 48%, Rebel 52% (read 2027-01-02 09:58 UTC; 200 Imperial point(s) granted and not yet counted by the game)");
    expect(check({ kind: "war", region: bestine, side: "imperial" }, facts({ [bestine]: { imperial: 48, points: 900, read: READ, pending: { imperial: 200 } } }))).toMatchObject({ met: false, why: "the Empire has 48% of gcw_region_tatooine_9 (read 2027-01-02 09:58 UTC; 200 Imperial point(s) granted and not yet counted by the game)" });
    expect(untilWhy({ kind: "war", region: bestine, side: "imperial" }, facts({ [bestine]: { imperial: 62, points: 1834, read: READ } }))).toBe("the Empire holds gcw_region_tatooine_9 (the war score read 2027-01-02T09:58Z)");
  });
});

describe("a war until, checked", () => {
  it("takes a region, a side and a share from 51 to 100", () => {
    expect(checkUntil({ kind: "war", region: " GCW_region_tatooine_9 ", side: "Rebel", share: "70" }, "phase 1 until")).toEqual({ kind: "war", region: bestine, side: "rebel", share: 70 });
    expect(checkUntil({ kind: "war", region: bestine, side: "imperial" }, "u")).toEqual({ kind: "war", region: bestine, side: "imperial" });
    expect(() => checkUntil({ kind: "war", region: "Bestine!", side: "imperial" }, "u")).toThrow("u region: a war region as the game's score names it");
    expect(() => checkUntil({ kind: "war", region: bestine, side: "hutts" }, "u")).toThrow("u side: imperial or rebel");
    expect(() => checkUntil({ kind: "war", region: bestine, side: "imperial", share: 50 }, "u")).toThrow("a whole number from 51 to 100");
    expect(() => checkUntil({ kind: "war", region: bestine, side: "imperial", type: "Oxaxis" }, "u")).toThrow(ArcProblem);
    expect(() => checkUntil({ kind: "gcw", region: bestine }, "u")).toThrow("resource (a resource type is gone, or has a few days left) or war (a side holds a war region)");
  });

  it("is a theme's until too, and holds the theme out of force while it is not known", () => {
    const w = checkWhen("theme", { schedule: { until: { kind: "war", region: bestine, side: "imperial" } } }, undefined, undefined);
    expect(w.until).toEqual({ kind: "war", region: bestine, side: "imperial" });
    const theme = { id: "rebel-bestine", kind: "theme", state: "approved", starts: undefined, ends: undefined, data: JSON.stringify({ schedule: { until: { kind: "war", region: bestine, side: "imperial" } } }) } as unknown as Content;
    expect(inForce(theme, NOW, {}).state).toBe("unknown");
    expect(inForce(theme, NOW, { war: () => ({ imperial: 40, points: 900, read: READ }) }).state).toBe("in_force");
    expect(inForce(theme, NOW, { war: () => ({ imperial: 62, points: 900, read: READ }) })).toMatchObject({ state: "out", why: "the Empire holds gcw_region_tatooine_9" });
  });
});

describe("a phase that ends on who holds a war region", () => {
  const phases: ArcPhase[] = [{ title: "The push", text: "x", until: { kind: "war", region: bestine, side: "imperial" } }, { title: "After", text: "y" }];
  const run = { arc: "a", state: "running", phase: 0, phaseStarted: "2027-01-01T00:00:00.000Z", started: "2027-01-01T00:00:00.000Z", count: 0 } as ArcRun;

  it("ends when it is true, and waits when it is false or not known", () => {
    expect(phaseOver(run, phases, NOW, { war: () => ({ imperial: 62, points: 1, read: READ }) })).toBe("fact");
    expect(phaseOver(run, phases, NOW, { war: () => ({ imperial: 40, points: 1, read: READ }) })).toBeUndefined();
    expect(phaseOver(run, phases, NOW, { war: () => undefined })).toBeUndefined();
    expect(phaseOver(run, phases, NOW)).toBeUndefined();
  });

  it("says who holds it now where it stands", () => {
    expect(standing(run, phases, NOW, { war: () => ({ imperial: 40, points: 1, read: READ }) })).toBe('phase 1 of 2 "The push": until the Empire holds gcw_region_tatooine_9 (now: Imperial 40%, Rebel 60% (read 2027-01-02 09:58 UTC))');
    expect(standing(run, phases, NOW)).toBe('phase 1 of 2 "The push": until the Empire holds gcw_region_tatooine_9');
  });
});
