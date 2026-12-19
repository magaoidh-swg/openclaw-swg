// The parts of a story or an arc as a list that folds (apps/web/src/lib/parts.ts, #590): what a list opens with,
// how a change of the list keeps what is open, which parts a refusal or a change of the Writer's names (held to the
// service's own words), the one line of each part, the marks of what is wrong inside a folded part, and the story's
// outline cut into quests and steps (held to the service's own outline).
import { describe, expect, it } from "vitest";
import { checkPlan, planOutline, PlanProblem } from "../core/plan.ts";
import { storyFormFields } from "../../drivers/swg-source/tools.ts";
import { arcProblems } from "../../apps/web/src/lib/arc-form.ts";
import { allOpen, changedParts, firstOpen, firstWords, inside, MANY_PARTS, marksOf, marksOfWords, marksWords, movedOpen, named, names, NOTHING_TOLD, opened, outlineParts, partLine, partWhere, pathWhere, phaseLine, refusedIn, removedOpen, toggled, told, toldOpens, wordsWhere } from "../../apps/web/src/lib/parts.ts";
import { planRewardLocated, unlevelledRewardLocated } from "../core/plan.ts";
import { storyCastProblems } from "../core/cast.ts";
import { arcPhaseAt, planNameAt } from "../core/located.ts";
import { unknownSentence } from "../core/names.ts";
import { draftProblem } from "../core/placecheck.ts";
import { ArcProblem, checkOutcomes, checkPhases } from "../core/arc.ts";
import { storyProblemsAt } from "../core/arc-stories.ts";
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
    const first = told(NOTHING_TOLD, [["quest 1"]]);
    expect(told(first, [["quest 1"]])).toEqual({ wheres: [["quest 1"]], refused: false, seq: 2 });
    // a refusal's parts open every part around them and mark each line once for each problem inside it
    const refused = told(first, [["quest 2 step 3 option 1 step 2"], ["quest 2 reward to choose 2"], []], { refused: true });
    for (const where of ["quest 2", "quest 2 step 3", "quest 2 step 3 option 1", "quest 2 step 3 option 1 step 2", "quest 2 reward to choose 2"]) expect(toldOpens(refused, where), where).toBe(true);
    for (const where of ["quest 1", "quest 2 step 1", "quest 2 step 3 option 2", "quest 2 reward to choose 1"]) expect(toldOpens(refused, where), where).toBe(false);
    expect(refusedIn(refused, "quest 2")).toBe(2);
    expect(refusedIn(refused, "quest 2 step 3")).toBe(1);
    expect(refusedIn(first, "quest 1")).toBe(0);
    // what a screen reader hears beside the part's name: every mark
    expect(marksWords({ wrong: 1, empty: 2, refused: 1 })).toBe("1 refused, 1 to fix, 2 to fill in");
    expect(marksWords({ wrong: 0, empty: 0 })).toBe("");
    // a refusal that names no part opens every list
    expect(toldOpens(told(first, [], { all: true }), "phase 4")).toBe(true);
  });
});

/** A plan the service has checked: what the drivers and the save read. */
const PLAN = checkPlan(STORY);

/** The path of the first problem the service gave, as the form names its part. */
const firstWhere = (p: { at: ReadonlyArray<ReadonlyArray<string | number>> } | undefined): string[] => (p?.at ?? []).map(pathWhere);

describe("where a refusal's part is (#590): the service's own paths, read as the form names its parts", () => {
  /** What checkPlan refused a copy of the story for, changed by `change`. */
  const refusedFor = (change: (s: typeof STORY) => void): PlanProblem => {
    const broken = structuredClone(STORY);
    change(broken);
    try {
      checkPlan(broken);
    } catch (e) {
      if (e instanceof PlanProblem) return e;
      throw e;
    }
    throw new Error("checkPlan took it");
  };

  it("checkPlan: each problem with its innermost part, and a reward to choose as the form's list names it", () => {
    const e = refusedFor((s) => {
      ((s.quests[1]! as { choose: unknown[] }).choose[1] as Record<string, unknown>).kind = "gold";
      ((s.quests[1]!.steps[2] as { options: Array<{ steps: Array<Record<string, unknown>> }> }).options[0]!.steps[0]!).title = "";
      (s.quests[1]!.steps[1] as { beats: unknown[] }).beats[0] = { actor: "nobody", say: "Hello." };
      (s.quests[0]!.steps[0] as Record<string, unknown>).x = 99999;
    });
    expect(e.located.map((p) => p.text)).toEqual(e.problems);
    const where = (start: string) => firstWhere(e.located.find((p) => p.text.startsWith(start)));
    expect(where("quest 2 choose 2")).toEqual(["quest 2 reward to choose 2"]);
    expect(where("quest 2 step 3 option 1 step 1 title")).toEqual(["quest 2 step 3 option 1 step 1"]);
    expect(where("quest 2 step 2 beat 1")).toEqual(["quest 2 step 2 beat 1"]);
    expect(where("quest 1 step 1 x")).toEqual(["quest 1 step 1"]);
    // and the words of each say the same, read against the form's data
    for (const p of e.located) expect(wordsWhere(p.text, STORY), p.text).toEqual(firstWhere(p));
  });

  it("checkPlan: step 10 is not step 1, and a quest's own field is the quest", () => {
    const long = { quests: [{ title: "Q", text: "x", steps: Array.from({ length: 10 }, (_, i) => step(i + 1)) }] };
    long.quests[0]!.steps[9]!.title = "";
    (long.quests[0] as Record<string, unknown>).title = "";
    try {
      checkPlan(long);
      throw new Error("taken");
    } catch (e) {
      if (!(e instanceof PlanProblem)) throw e;
      expect(e.located.map((p) => [p.text.split(":")[0], firstWhere(p)])).toEqual([
        ["quest 1 title", ["quest 1"]],
        ["quest 1 step 10 title", ["quest 1 step 10"]],
      ]);
    }
  });

  it("a reward above the table, on an answer of a choice: the answer, under its choice step", () => {
    const rich = structuredClone(PLAN);
    rich.level = 1;
    const choice = rich.quests[1]!.steps[2] as Extract<(typeof rich.quests)[number]["steps"][number], { kind: "choice" }>;
    choice.options[0]!.rewards = [{ kind: "credits", count: 9_000_000 }];
    const said = planRewardLocated(rich);
    const answer = said.find((p) => p.text.startsWith("quest 2's answer 1"));
    expect(answer, said.map((p) => p.text).join("\n")).toBeDefined();
    expect(firstWhere(answer)).toEqual(["quest 2 step 3 option 1"]);
    expect(wordsWhere(answer?.text ?? "", rich)).toEqual(["quest 2 step 3 option 1"]);
    // with no level, held to level 1: the same part
    delete rich.level;
    const unlevelled = unlevelledRewardLocated(rich).find((p) => p.text.startsWith("quest 2's answer 1"));
    expect(firstWhere(unlevelled)).toEqual(["quest 2 step 3 option 1"]);
  });

  it("a cast entry of a scene inside an answer: the scene's cast group", async () => {
    const plan = structuredClone(PLAN);
    const choice = plan.quests[1]!.steps[2] as Extract<(typeof plan.quests)[number]["steps"][number], { kind: "choice" }>;
    choice.options[0]!.steps.push({ ...(plan.quests[1]!.steps[1] as Extract<(typeof plan.quests)[number]["steps"][number], { kind: "scene" }>), title: "Meet", cast: [{ id: "vess", cast: "vess-gone", count: 1, fights: false, enters: "start" }] });
    const { located: said } = await storyCastProblems(plan, async () => undefined);
    expect(said).toHaveLength(1);
    expect(said[0]?.text.startsWith('quest 2\'s answer 1 step 2 ("Meet"), cast 1:')).toBe(true);
    expect(firstWhere(said[0])).toEqual(["quest 2 step 3 option 1 step 2 cast 1"]);
    // its words open the step it names, the cast list being inside it
    expect(wordsWhere(said[0]?.text ?? "", plan)).toEqual(["quest 2 step 3 option 1 step 2"]);
  });

  it("a name the game does not have: every part that holds it", () => {
    const sentence = (kind: "creature" | "item", name: string) => unknownSentence({ kind, name }, { close: [] });
    expect(planNameAt(PLAN, "creature", "thug").map(pathWhere)).toEqual(["quest 2 step 2 cast 2"]);
    expect(planNameAt(PLAN, "creature", "tusken_raider").map(pathWhere)).toEqual(["quest 2 step 1"]);
    expect(planNameAt(PLAN, "item", "item_stimpack").map(pathWhere)).toEqual(["quest 2 reward to choose 1"]);
    // the five steps of quest 1, the hunt, the scene and the step of an answer: every step that has a planet
    expect(planNameAt(PLAN, "planet", "tatooine").length).toBe(8);
    // a name in quotes found in the form's data, read from the words
    expect(wordsWhere(sentence("creature", "thug"), STORY)).toEqual(["quest 2 step 2 cast 2"]);
    expect(wordsWhere(sentence("item", "item_stimpack"), STORY)).toEqual(["quest 2 reward to choose 1"]);
    expect(wordsWhere(sentence("creature", "nothing_like_it"), STORY)).toEqual([]);
  });

  it("a tool's own list on the Tools page: its rows by the words of the tool's refusal", () => {
    const args = { title: "Q", tasks: [{ text: "a" }, { text: "b", then: { steps: [{ x: 1 }] } }] };
    expect(wordsWhere("task 2 text: up to 60 characters", args)).toEqual(["task 2"]);
    expect(wordsWhere("task 2 step 1: no such place", args)).toEqual(["task 2 step 1"]);
    // a sentence that names no row names nothing: the page then opens every list
    expect(wordsWhere("the game is not answering", args)).toEqual([]);
  });

  it("a place where no player can stand, named by the scene's title", () => {
    const text = draftProblem('the place of the scene "The meeting" (The well)', "tatooine", { state: "bad", x: 120, z: -60, reasons: ["inside a building"], searched: true } as never);
    expect(text).toContain('"The meeting"');
    expect(wordsWhere(text ?? "", STORY)).toEqual(["quest 2 step 2"]);
  });

  it("an arc: the phase of what checkPhases and checkOutcomes refuse, and of the stories it names", async () => {
    const phases = [
      { title: "One", text: "First.", days: 2 },
      { title: "Two", text: "Second.", days: 2, rewards: [{ kind: "credits" }] },
    ];
    let problem: ArcProblem | undefined;
    try {
      checkPhases({ phases });
    } catch (e) {
      if (e instanceof ArcProblem) problem = e;
    }
    expect(problem?.message).toContain("phase 2 reward 1");
    expect((problem?.at ?? []).map(pathWhere)).toEqual(["phase 2"]);
    // its words name the reward inside the phase, which opens the phase
    expect(wordsWhere(problem?.message ?? "")).toEqual(["phase 2 reward 1"]);
    expect(toldOpens(told(NOTHING_TOLD, [wordsWhere(problem?.message ?? "")]), "phase 2")).toBe(true);
    try {
      checkOutcomes({}, [{ title: "a", text: "b" }, { title: "c", text: "d", onTime: "held" }]);
    } catch (e) {
      if (e instanceof ArcProblem) problem = e;
    }
    expect((problem?.at ?? []).map(pathWhere)).toEqual(["phase 2"]);
    const store = { getContent: async () => undefined } as never;
    const said = await storyProblemsAt(store, { id: "a", kind: "arc", data: JSON.stringify({ phases: [{ title: "One", text: "x" }, { title: "Two", text: "y", stories: ["gone-story-1"] }] }) });
    expect(said.map((p) => p.at.map(pathWhere))).toEqual([["phase 2"]]);
    expect(wordsWhere(said[0]?.text ?? "")).toEqual(["phase 2"]);
    // a world change of a phase, as the driver's check words it
    expect(wordsWhere('world change 1 of phase 3 "The fair" (a tent): inside a building')).toEqual(["phase 3"]);
    expect(arcPhaseAt("phase 1 \"A\", world change 2 places the character vess on naboo").map(pathWhere)).toEqual(["phase 1"]);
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
