// A cast entry read as the character it is (#498): the same reading a world change and a story's scene use.
import { describe, expect, it } from "vitest";
import { castAppearance, castEntryProblem, castListName, castTitles, storyCastProblems, type CastEntry } from "./cast.ts";
import { checkPlan, planOutline } from "./plan.ts";

const entry = (patch: Partial<CastEntry> = {}): CastEntry => ({
  kind: "cast",
  state: "approved",
  title: "Vess Tarkin",
  summary: "A moisture farmer who owes Dravis money.",
  text: "Nervous, proud.",
  data: JSON.stringify({ mobile: "noble", mood: "npc_sitting_chair", knows: ["The well went dry."], owes: "a smuggler" }),
  scope: { planets: ["tatooine"] },
  ...patch,
});

const scene = (planet: string) =>
  checkPlan({
    quests: [
      {
        title: "Hear her",
        text: "She waits at the well.",
        steps: [{ kind: "scene", title: "At the well", text: "Hear her out.", planet, x: 1, z: 2, place: "The well", cast: [{ id: "vess", cast: "vess-tarkin-k3f9" }], beats: [] }],
      },
    ],
  });

describe("a cast entry as a character (#498)", () => {
  it("is the creature, the title, the bearing, and who it is", () => {
    expect(castAppearance(entry())).toEqual({
      mobile: "noble",
      title: "Vess Tarkin",
      mood: "npc_sitting_chair",
      about: "A moisture farmer who owes Dravis money.\nNervous, proud.\nowes: a smuggler",
      knows: ["The well went dry."],
    });
    expect(castAppearance(entry({ title: "x".repeat(50) })).title).toHaveLength(40);
    expect(castAppearance(entry({ data: JSON.stringify({ mobile: "noble", mood: "Not a mood" }) })).mood).toBeUndefined();
  });

  it("refuses what is not an approved cast entry, what names no creature, and another planet with both planets named", () => {
    expect(castEntryProblem(undefined, "vess-tarkin-k3f9")).toBe("vess-tarkin-k3f9 is not an approved cast entry of the lore");
    expect(castEntryProblem(entry({ kind: "place" }), "vess-tarkin-k3f9")).toBe("vess-tarkin-k3f9 is not an approved cast entry of the lore");
    expect(castEntryProblem(entry({ state: "draft" }), "vess-tarkin-k3f9")).toBe("vess-tarkin-k3f9 is not an approved cast entry of the lore");
    expect(castEntryProblem(entry({ data: "{}" }), "vess-tarkin-k3f9")).toMatch(/names no creature/);
    expect(castEntryProblem(entry(), "vess-tarkin-k3f9", "tatooine")).toBeUndefined();
    expect(castEntryProblem(entry({ scope: undefined }), "vess-tarkin-k3f9", "naboo")).toBeUndefined();
    const elsewhere = castEntryProblem(entry(), "vess-tarkin-k3f9", "naboo");
    expect(elsewhere).toBe("the character vess-tarkin-k3f9 is for tatooine, not naboo");
    expect(castEntryProblem(entry(), "vess-tarkin-k3f9", "naboo", true)).toContain("nothing was placed");
  });

  it("a story's scene names the step and both planets", async () => {
    const lore = new Map<string, CastEntry>([["vess-tarkin-k3f9", entry()]]);
    const get = async (id: string) => lore.get(id);
    expect(await storyCastProblems(scene("tatooine"), get)).toMatchObject({ problems: [], located: [], mobiles: ["noble"] });
    const problems = (await storyCastProblems(scene("naboo"), get)).problems;
    expect(problems).toEqual(['quest 1 step 1 ("At the well"), cast 1: the character vess-tarkin-k3f9 is for tatooine, not naboo']);
    expect(problems[0]).toContain("tatooine");
    expect(problems[0]).toContain("naboo");
  });

  it("a step list's titles are the entries that are still stored (#524)", async () => {
    const lore = new Map<string, CastEntry>([["vess-tarkin-k3f9", entry({ title: "Mara Venn" })]]);
    const get = async (id: string) => lore.get(id);
    expect([...(await castTitles(scene("tatooine"), get))]).toEqual([["vess-tarkin-k3f9", "Mara Venn"]]);
    lore.delete("vess-tarkin-k3f9");
    expect(await castTitles(scene("tatooine"), get)).toEqual(new Map());
    lore.set("vess-tarkin-k3f9", entry({ kind: "place", title: "Mara Venn" }));
    expect(await castTitles(scene("tatooine"), get)).toEqual(new Map());
  });

  it("a step list shows a short note beside an archived cast entry's name (#529)", async () => {
    expect(castListName({ title: "Mara Venn", state: "archived" })).toBe("Mara Venn (archived)");
    for (const state of ["draft", "approved", "active", "ended"]) expect(castListName({ title: "Mara Venn", state })).toBe("Mara Venn");
    const lore = new Map<string, CastEntry>([["vess-tarkin-k3f9", entry({ title: "Mara Venn", state: "archived" })]]);
    const get = async (id: string) => lore.get(id);
    const outline = planOutline(scene("tatooine"), await castTitles(scene("tatooine"), get));
    expect(outline).toContain("Cast: Mara Venn (archived) [cast vess-tarkin-k3f9]");
    lore.set("vess-tarkin-k3f9", entry({ title: "Mara Venn", state: "approved" }));
    const live = planOutline(scene("tatooine"), await castTitles(scene("tatooine"), get));
    expect(live).toContain("Cast: Mara Venn [cast vess-tarkin-k3f9]");
    expect(live).not.toContain("(archived)");
  });
});
