// What a character that answers by itself knows of its world (#335): the rules, with no store and no model.
import { describe, expect, it } from "vitest";
import type { ArcRun, Content } from "./store.ts";
import { checkPast, EVERYONE_MAX, everyoneKnows, happenedHere, PAST_COUNT, PAST_DAYS, pastOf, PastProblem } from "./voice-world.ts";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const DAY = 86_400_000;

function entry(id: string, kind: Content["kind"], title: string, text: string, planets?: string[], summary = `${title}, in short.`): Content {
  return { id, kind, title, summary, text, data: "{}", state: "approved", created: "", updated: "", version: 1, author: "person", ...(planets ? { scope: { planets } } : {}) } as Content;
}

function arc(id: string, title: string, opts: { planet?: string; outcomes?: Array<{ id: string; label: string }> } = {}): Content {
  const world = opts.planet ? [{ kind: "npc", planet: opts.planet, x: 0, z: 0, mobile: "commoner" }] : [];
  return {
    id,
    kind: "arc",
    title,
    summary: "The secret: the governor pays the raiders.",
    text: "",
    data: JSON.stringify({ phases: [{ title: "Raids", text: "Raids.", world }], ...(opts.outcomes ? { outcomes: opts.outcomes } : {}) }),
    state: "ended",
    created: "",
    updated: "",
    version: 1,
    author: "person",
  } as unknown as Content;
}

const run = (a: string, endedDaysAgo: number, more: Partial<ArcRun> = {}): ArcRun => ({ arc: a, state: "ended", phase: 0, phaseStarted: "", count: 0, started: "", updated: "", ended: new Date(NOW - endedDaysAgo * DAY).toISOString(), endCause: "last_phase", ...more });

describe("what everyone knows", () => {
  const era = entry("the-era-a1b2", "setting", "The year after Yavin", "The Empire rules the galaxy. Lord Vader is its enforcer.");
  const tatooine = entry("tatooine-life-c3d4", "setting", "Life on Tatooine", "Water is worth more than credits here.", ["tatooine"]);
  const naboo = entry("naboo-life-e5f6", "setting", "Life on Naboo", "The Gungans keep to the swamps.", ["naboo"]);
  const fear = entry("fear-g7h8", "theme", "Fear of the Empire", "Patrols double at night, and nobody speaks of the Rebellion aloud.", undefined, "People whisper about Imperial patrols.");

  it("is the settings that apply on the planet, then its themes, each by its whole text; a theme in force is known with no setting there (#486, G11; #482, D5)", () => {
    expect(everyoneKnows([fear, naboo, tatooine, era], "tatooine")).toBe(
      ["The year after Yavin: The Empire rules the galaxy. Lord Vader is its enforcer.", "Life on Tatooine: Water is worth more than credits here.", "Fear of the Empire: Patrols double at night, and nobody speaks of the Rebellion aloud."].join("\n"),
    );
    // a theme in force is known whether or not a setting applies there; with neither, the voice behaves as before
    expect(everyoneKnows([fear], "tatooine")).toBe("Fear of the Empire: Patrols double at night, and nobody speaks of the Rebellion aloud.");
    expect(everyoneKnows([naboo], "tatooine")).toBe("");
    // a planet not known: only what is for everywhere
    expect(everyoneKnows([era, tatooine], undefined)).toBe("The year after Yavin: The Empire rules the galaxy. Lord Vader is its enforcer.");
  });

  it("is the same text whatever order the store gives, and stops at whole sentences within its size", () => {
    expect(everyoneKnows([tatooine, era, fear], "tatooine")).toBe(everyoneKnows([fear, era, tatooine], "tatooine"));
    const long = entry("long-i9j0", "setting", "Long", Array.from({ length: 400 }, (_, i) => `Sentence ${i} is here.`).join(" "));
    const text = everyoneKnows([long, fear], "tatooine");
    expect(text.length).toBeLessThanOrEqual(EVERYONE_MAX);
    expect(text).toMatch(/is here\.$/);
    expect(text).not.toContain("Fear of the Empire");
  });
});

describe("what happened here", () => {
  const raids = arc("the-raids-k1l2", "The Raids", { planet: "tatooine", outcomes: [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }] });
  const fair = arc("the-fair-m3n4", "The Fair");
  const swamp = arc("the-swamp-o5p6", "The Swamp", { planet: "naboo" });
  const past = { count: PAST_COUNT, days: PAST_DAYS };

  it("is the arcs that ended on the planet or everywhere, newest first, with the sentence they ended on and nothing of their summary", () => {
    const lines = happenedHere([{ arc: fair, run: run(fair.id, 40, { endCause: "expired" }) }, { arc: raids, run: run(raids.id, 12, { outcome: "held" }) }, { arc: swamp, run: run(swamp.id, 3) }], "tatooine", NOW, past);
    expect(lines).toEqual(["The Raids ended: Anchorhead held. 12 days ago.", "The Fair is over: its time ran out. 40 days ago."]);
    expect(lines.join(" ")).not.toContain("governor");
  });

  it("keeps to how many and how long, and leaves out what a person took back and what has not ended", () => {
    const ended = [{ arc: raids, run: run(raids.id, 100) }, { arc: fair, run: run(fair.id, 1) }, { arc: swamp, run: run(swamp.id, 0) }];
    expect(happenedHere(ended, "tatooine", NOW, past)).toEqual(["The Fair is over. Yesterday."]);
    expect(happenedHere(ended, "naboo", NOW, { count: 1, days: 200 })).toEqual(["The Swamp is over. Today."]);
    expect(happenedHere(ended, "naboo", NOW, { count: 0, days: 200 })).toEqual([]);
    expect(happenedHere([{ arc: fair, run: run(fair.id, 1, { endCause: "cancelled" }) }, { arc: raids, run: run(raids.id, 1, { endCause: "out_of_canon" }) }], "tatooine", NOW, past)).toEqual([]);
    expect(happenedHere([{ arc: fair, run: { ...run(fair.id, 1), state: "running", ended: undefined } }], "tatooine", NOW, past)).toEqual([]);
  });

  it("takes its two numbers from what a person saved, else three in ninety days", () => {
    expect(pastOf(undefined)).toEqual({ count: 3, days: 90 });
    expect(pastOf("not json")).toEqual({ count: 3, days: 90 });
    expect(pastOf(JSON.stringify({ count: 1, days: 30 }))).toEqual({ count: 1, days: 30 });
    expect(checkPast({ count: 0, days: 0 })).toEqual({ count: 0, days: 0 });
    expect(() => checkPast({ count: 11, days: 30 })).toThrow(PastProblem);
    expect(() => checkPast({ count: 2, days: 1.5 })).toThrow(/days/);
    expect(() => checkPast({ count: "3", days: 30 })).toThrow(/count/);
  });
});
