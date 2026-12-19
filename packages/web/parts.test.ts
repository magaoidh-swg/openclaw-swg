// The parts of a story or an arc as a list that folds (apps/web/src/lib/parts.ts, #590): what a list opens with,
// how a change of the list keeps what is open, which parts a refusal or a change of the Writer's names (held to the
// service's own words), the one line of each part, the marks of what is wrong inside a folded part, and the story's
// outline cut into quests and steps (held to the service's own outline).
import { describe, expect, it } from "vitest";
import { checkPlan, planOutline, PlanProblem } from "../core/plan.ts";
import { storyFormFields } from "../../drivers/swg-source/tools.ts";
import { arcProblems } from "../../apps/web/src/lib/arc-form.ts";
import { allOpen, changedParts, firstOpen, firstWords, inside, MANY_PARTS, marksOf, marksOfWords, movedOpen, named, names, opened, outlineParts, partLine, partWhere, phaseLine, removedOpen, toggled, told } from "../../apps/web/src/lib/parts.ts";
import type { FieldSpec } from "../../apps/web/src/lib/schema.ts";
import { shapeProblems } from "../../apps/web/src/lib/story-tools.ts";

const step = (n: number, more: Record<string, unknown> = {}) => ({ kind: "go", title: `Walk ${n}`, text: `Go to place ${n}.`, planet: "tatooine", x: 10 * n, z: 20, place: `Place ${n}`, ...more });

/** A made-up story of five steps in one quest and a second quest with a scene and a choice. */
const STORY = {
  level: 12,
  quests: [
    { title: "The courier", text: "Carry the parcel.", steps: [1, 2, 3, 4, 5].map((n) => step(n)), rewards: [{ kind: "credits", count: 500 }] },
    {
      title: "The ambush",
      text: "Someone waits on the road.",
      steps: [
        { kind: "hunt", title: "Clear the road", text: "Defeat the raiders.", planet: "tatooine", x: 100, z: -40, place: "The road", creature: "tusken_raider", count: 3, spawn: true },
        {
          kind: "scene",
          title: "The meeting",
          text: "Meet Vel.",
          planet: "tatooine",
          x: 120,
          z: -60,
          place: "The well",
          cast: [
            { id: "vel", creature: "commoner", name: "Vel Danor", count: 1, fights: false, enters: "start" },
            { id: "thugs", creature: "thug", count: 2, fights: true, enters: "ambush" },
          ],
          beats: [{ actor: "vel", say: "You came. Good." }, { narrate: "Dust rises on the road." }, { ambush: "thugs" }],
        },
        {
          kind: "choice",
          title: "The offer",
          text: "Vel makes an offer.",
          question: "Take the job?",
          options: [
            { label: "Take it", steps: [step(9)] },
            { label: "Walk away", ends: true },
          ],
        },
      ],
      choose: [
        { label: "A stimpack", kind: "static_item", name: "item_stimpack", count: 2 },
        { label: "Credits", kind: "credits", count: 300 },
      ],
    },
  ],
};

describe("what a list opens with", () => {
  it("opens a short list whole, and a long one with only its first or its running part", () => {
    expect([...firstOpen(MANY_PARTS - 1)]).toEqual([0, 1, 2]);
    expect([...firstOpen(MANY_PARTS)]).toEqual([0]);
    expect([...firstOpen(6, 3)]).toEqual([3]);
    // a running part the list does not have is no reason to open nothing
    expect([...firstOpen(6, 9)]).toEqual([0]);
    expect([...firstOpen(0)]).toEqual([]);
  });

  it("opens and folds one part, all of them, and adds without folding", () => {
    expect([...toggled(new Set([0]), 2)].sort()).toEqual([0, 2]);
    expect([...toggled(new Set([0, 2]), 2)]).toEqual([0]);
    expect([...allOpen(3)]).toEqual([0, 1, 2]);
    expect([...opened(new Set([1]), [3, 1])].sort()).toEqual([1, 3]);
  });

  it("keeps a part open where it moved to, and moves the parts after one taken out up", () => {
    // parts 0 and 2 open; part 2 moves up to 1: the open ones are now 0 and 1
    expect([...movedOpen(new Set([0, 2]), 2, 1)].sort()).toEqual([0, 1]);
    // part 0 (open) moves down to 3
    expect([...movedOpen(new Set([0]), 0, 3)]).toEqual([3]);
    // part 1 taken out: the open 3 is now 2, and the open 1 is gone
    expect([...removedOpen(new Set([0, 1, 3]), 1)].sort()).toEqual([0, 2]);
  });
});

describe("which parts a text names", () => {
  it("names a part as the service does, and not a part whose number only starts the same", () => {
    expect(partWhere("", "quest", 1)).toBe("quest 2");
    expect(partWhere("quest 2", "step", 0)).toBe("quest 2 step 1");
    expect(names("quest 2 step 3 title: up to 60 characters", "quest 2")).toBe(true);
    expect(names("quest 2 step 3 title: up to 60 characters", "quest 2 step 3")).toBe(true);
    expect(names("quest 2 step 3 title: up to 60 characters", "quest 2 step 1")).toBe(false);
    expect(names("quest 12 title", "quest 1")).toBe(false);
    // the Writer's problems put a comma between them, the arc form's list starts with a capital
    expect(names("quest 1, step 2: kind is needed.", "quest 1 step 2")).toBe(true);
    expect(names("Phase 2, reward 1: credits need an amount", "phase 2")).toBe(true);
    expect(named(["nothing here", "phase 3 text"], "phase 3")).toBe(true);
    expect(names("anything", "")).toBe(false);
  });

  it("opens the part the service's own refusal of a story names", () => {
    const broken = structuredClone(STORY);
    (broken.quests[1]!.steps[1] as { beats: unknown[] }).beats[0] = { actor: "nobody", say: "Hello." };
    (broken.quests[0]!.steps[3] as Record<string, unknown>).title = "";
    let refusal = "";
    try {
      checkPlan(broken);
    } catch (e) {
      if (!(e instanceof PlanProblem)) throw e;
      refusal = e.message;
    }
    expect(refusal).not.toBe("");
    const wheres = ["quest 1", "quest 1 step 4", "quest 2", "quest 2 step 2", "quest 2 step 2 beat 1"];
    for (const where of wheres) expect(names(refusal, where), where).toBe(true);
    for (const where of ["quest 1 step 1", "quest 1 step 5", "quest 2 step 1", "quest 2 step 3"]) expect(names(refusal, where), where).toBe(false);
  });

  it("opens the part the arc form's own list of what is still needed names", () => {
    const data = JSON.stringify({ phases: [{ title: "One", text: "First.", days: 2 }, { title: "", text: "Second.", days: 2, rewards: [{ kind: "credits" }] }] });
    const problems = arcProblems({ title: "t", summary: "s", text: "x", data });
    const second = inside(problems, "data.phases.1");
    expect(second.length).toBeGreaterThan(0);
    expect(inside(problems, "data.phases.0")).toEqual([]);
    for (const p of second) expect(names(p.where, "phase 2"), p.where).toBe(true);
    // the count on a folded phase's line: its title is still empty, its reward is wrong
    expect(marksOf(second)).toEqual({ wrong: second.filter((p) => !p.missing).length, empty: second.filter((p) => p.missing).length });
    expect(marksOf(second).empty + marksOf(second).wrong).toBe(second.length);
  });

  it("tells the parts a change of the Writer's touched, the outer before the inner", () => {
    const after = structuredClone(STORY);
    after.quests[0]!.steps[2] = step(3, { title: "Run 3" });
    (after.quests[1]!.steps[2] as { options: Array<{ label: string }> }).options[1]!.label = "Leave";
    expect(changedParts(STORY, after)).toEqual(["quest 1", "quest 1 step 3", "quest 2", "quest 2 step 3", "quest 2 step 3 option 2"]);
    // a quest added, and one taken out
    expect(changedParts({ quests: [] }, { quests: [{ title: "New", steps: [step(1)] }] })).toEqual(["quest 1", "quest 1 step 1"]);
    expect(changedParts(STORY, { ...STORY, quests: STORY.quests.slice(0, 1) })).toEqual(["quest 2"]);
    // an arc's phases, and nothing for what did not change or a list of plain values
    expect(changedParts({ phases: [{ title: "a" }, { title: "b" }] }, { phases: [{ title: "a" }, { title: "c" }] })).toEqual(["phase 2"]);
    expect(changedParts(STORY, structuredClone(STORY))).toEqual([]);
    expect(changedParts({ stories: ["a"] }, { stories: ["b"] })).toEqual([]);
  });

  it("counts each telling, so the same words told again open again", () => {
    const first = told({ texts: [], seq: 0 }, ["quest 1"]);
    expect(told(first, ["quest 1"])).toEqual({ texts: ["quest 1"], seq: 2 });
  });
});

describe("the one line of a part", () => {
  it("says what a step asks of the player, who is in it and where", () => {
    const [hunt, scene, choice] = STORY.quests[1]!.steps;
    expect(partLine("step", hunt)).toEqual({ title: "Clear the road", kind: "hunt", facts: ["defeat 3 x tusken_raider", "at The road (Tatooine)"] });
    expect(partLine("step", scene)).toEqual({ title: "The meeting", kind: "scene", facts: ["with Vel Danor, 2 x thug", "at The well (Tatooine)", "3 beats", "ends in a fight"] });
    expect(partLine("step", choice)).toEqual({ title: "The offer", kind: "choice", facts: ['a choice of 2: "Take it" / "Walk away"'] });
    expect(partLine("step", { kind: "message", title: "A call", text: "x", message: "Meet me at the well before the suns set over the dunes, and come alone.", speaker: "relic_comm_x" })).toEqual({
      title: "A call",
      kind: "message",
      facts: ["a message from relic_comm_x", '"Meet me at the well before the suns set over the…"'],
    });
    expect(partLine("step", { kind: "find", title: "The datapad", thing: { name: "Old datapad" }, place: "The ruins" }).facts).toEqual(['find "Old datapad"', "at The ruins"]);
  });

  it("says a quest's steps in order, its places and what it pays", () => {
    expect(partLine("quest", STORY.quests[0])).toEqual({ title: "The courier", facts: ["5 steps: go → go → go → go → go", "at Place 1, Place 2, Place 3, Place 4, Place 5", "pays 500 credits"] });
    expect(partLine("quest", STORY.quests[1]).facts).toEqual(["3 steps: hunt → scene → choice", "at The road, The well", "one to choose of 2"]);
  });

  it("says an answer, one of a cast, a beat and a reward in a line", () => {
    const [take, away] = (STORY.quests[1]!.steps[2] as { options: unknown[] }).options;
    expect(partLine("option", take)).toEqual({ title: "Take it", facts: ["1 step: go", "then the story goes on"] });
    expect(partLine("option", away)).toEqual({ title: "Walk away", facts: ["no steps", "then the story ends"] });
    expect(partLine("cast", { id: "thugs", creature: "thug", count: 2, fights: true, enters: "ambush", level: 9 })).toEqual({ title: "2 x thug", kind: "thugs", facts: ["level 9", "ambush", "fights"] });
    expect(partLine("beat", { actor: "vel", say: "You came." }).title).toBe('vel: "You came."');
    expect(partLine("beat", { wait: 3 }).title).toBe("waits 3 s");
    expect(partLine("reward", { kind: "credits", count: 500 }).title).toBe("500 credits");
    expect(partLine("reward to choose", { label: "A stimpack", kind: "static_item", name: "item_stimpack", count: 2 }).title).toBe("A stimpack: 2 x item_stimpack");
  });

  it("leaves out what is empty and makes nothing up", () => {
    expect(partLine("step", {})).toEqual({ title: "", facts: [] });
    expect(partLine("step", { kind: "go" })).toEqual({ title: "", kind: "go", facts: ["travel somewhere"] });
    expect(partLine("quest", { text: "Only a text here." })).toEqual({ title: "Only a text here.", facts: ["0 steps"] });
  });

  it("cuts first words at a word", () => {
    expect(firstWords("short")).toBe("short");
    expect(firstWords("one two three four five six seven", 15)).toBe("one two three…");
  });

  it("says how a phase ends, its stories, what it pays and what it places", () => {
    expect(phaseLine({ title: "The raids", text: "x", days: 5, count: 30, counts: "raiders defeated", rewards: [{ kind: "credits", count: 200 }], world: [{ kind: "npc" }, { kind: "lair" }], stories: ["s1"] })).toEqual({
      title: "The raids",
      facts: ["ends after 5 days, or at 30 raiders defeated", "1 story", "pays 200 credits", "2 world changes"],
    });
    expect(phaseLine({ title: "", text: "Nothing yet but its words." }).facts).toEqual(["ends when it is advanced"]);
    expect(phaseLine({ title: "", text: "Nothing yet but its words." }).title).toBe("Nothing yet but its words.");
  });
});

describe("what is wrong inside a folded part", () => {
  const spec = storyFormFields().quests as unknown as FieldSpec;
  const stepSpec = spec.items?.properties?.steps?.items as FieldSpec;

  it("counts a step's empty fields and its wrong values apart, from the form's own description", () => {
    expect(marksOfWords(shapeProblems(stepSpec, step(1)))).toEqual({ wrong: 0, empty: 0 });
    // a step just added: its kind, title and text are still to fill in
    expect(marksOfWords(shapeProblems(stepSpec, {}))).toEqual({ wrong: 0, empty: 3 });
    // a field of another kind of step is wrong
    expect(marksOfWords(shapeProblems(stepSpec, step(1, { creature: "tusken_raider" })))).toEqual({ wrong: 1, empty: 0 });
  });

  it("counts what is wrong inside a quest's steps on the quest's line too", () => {
    const quest = { ...STORY.quests[0], steps: [step(1), {}, step(3, { count: 2 })] };
    expect(marksOfWords(shapeProblems(spec.items as FieldSpec, quest))).toEqual({ wrong: 1, empty: 3 });
  });
});

describe("a story's outline, by quest and step", () => {
  it("cuts the service's own outline into its quests and their steps, and keeps every line", () => {
    const outline = planOutline(checkPlan(STORY));
    const cut = outlineParts(outline);
    expect(cut).toBeDefined();
    expect(cut?.head).toEqual(["For level 12: its rewards are inside the reward table there."]);
    expect(cut?.quests.map((q) => q.title)).toEqual(["The courier", "The ambush"]);
    expect(cut?.quests[0]?.text).toEqual(["Carry the parcel."]);
    expect(cut?.quests[0]?.steps.map((s) => [s.n, s.kind])).toEqual([1, 2, 3, 4, 5].map((n) => [n, "go"]));
    expect(cut?.quests[0]?.steps[0]?.line).toBe("Walk 1: Travel at Place 1 (tatooine 10, 20).");
    expect(cut?.quests[0]?.pays).toEqual(["Pays: 500 credits"]);
    expect(cut?.quests[1]?.steps.map((s) => s.kind)).toEqual(["hunt", "scene", "choice"]);
    // a scene's cast and beats, and a choice's branch with its own step, stay with their step
    expect(cut?.quests[1]?.steps[1]?.more.join("\n")).toContain('"You came. Good."');
    expect(cut?.quests[1]?.steps[2]?.more.join("\n")).toContain("Walk 9");
    // no line is lost
    const lines = outline.split("\n").filter((l) => l.trim()).length;
    const kept = (cut?.head.length ?? 0) + (cut?.quests ?? []).reduce((n, q) => n + 1 + q.text.length + q.pays.length + q.steps.reduce((m, s) => m + 1 + s.more.filter((l) => l.trim()).length, 0), 0);
    expect(kept).toBe(lines);
  });

  it("gives nothing for a text that is not an outline, so the page shows it whole", () => {
    expect(outlineParts("Just words.")).toBeUndefined();
  });
});
