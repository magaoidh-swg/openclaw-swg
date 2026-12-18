// The lore form's state as it is held outside React (apps/web/src/lib/form-state.ts, #433): a person's change,
// the Writer's change with what it replaced, taking one back, and the form read back.
import { describe, expect, it } from "vitest";
import { dataOf, detailsOf } from "../../apps/web/src/lib/form-changes.ts";
import { asked, canUndo, canUndoTurn, EMPTY_DRAFT, entryOf, fromLocal, partsOf, readBack, readBackLines, refusedStep, restored, saved, started, toLocal, typed, undone, undoneTurn, written, type FormState, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { checkContent } from "../core/content.ts";

const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, ...more });
const arc = (details: Record<string, unknown>, more: Partial<LoreDraft> = {}): LoreDraft => draft({ kind: "arc", title: "The raids", summary: "Raiders press on Anchorhead.", text: "Tusken raiders come down.", data: dataOf(details), ...more });
const raids = { title: "The raids", text: "Raiders gather." };
const siege = { title: "The siege", text: "Anchorhead is cut off." };

/** The Writer sets some fields of the form as it is. */
const sets = (state: FormState, patch: Partial<LoreDraft>, line = "Set something"): FormState => written(state, { ...state.draft, ...patch }, line);
const lines = (state: FormState) => state.steps.map((step) => `${step.undone ? "undone: " : step.refused ? "refused: " : ""}${step.line}`);

describe("the parts of an entry", () => {
  it("are its fields, and each of its details by name", () => {
    const parts = partsOf(arc({ phases: [raids], audience: "all" }, { where: { on: true, planets: ["tatooine"] } }));
    expect(Object.keys(parts)).toEqual(["title", "summary", "text", "starts", "ends", "where", "data.phases", "data.audience"]);
    expect(parts.title).toBe('"The raids"');
    expect(parts.where).toBe('{"on":true,"planets":["tatooine"]}');
    // how the details are written out does not matter: the same details are the same parts
    const pretty = arc({}, { data: JSON.stringify({ phases: [raids], audience: "all" }, null, 2), where: { on: true, planets: ["tatooine"] } });
    expect(partsOf(pretty)).toEqual(parts);
  });

  it("the parts two entries differ in, as the first holds them", () => {
    const before = arc({ phases: [raids], audience: "all" });
    const after = arc({ phases: [raids, siege], outcomes: [] }, { title: "The long raids" });
    const step = written(started(before), after, "x").steps[0];
    expect(step?.kept).toEqual({ title: '"The raids"', "data.phases": JSON.stringify([raids]), "data.audience": '"all"', "data.outcomes": null });
    // and as the second holds them: what the form marks as the Writer's
    expect(step?.set).toEqual({ title: '"The long raids"', "data.phases": JSON.stringify([raids, siege]), "data.audience": null, "data.outcomes": "[]" });
    expect(written(started(before), before, "x").steps[0]?.kept).toEqual({});
  });

  it("are put back, and every other part stays", () => {
    const after = arc({ phases: [raids, siege], outcomes: [] }, { title: "The long raids", summary: "Typed by hand." });
    const kept = { title: '"The raids"', "data.phases": JSON.stringify([raids]), "data.outcomes": null };
    const back = restored(after, kept);
    expect(back.title).toBe("The raids");
    expect(back.summary).toBe("Typed by hand.");
    expect(detailsOf(back.data)).toEqual({ phases: [raids] });
    // the last detail that goes leaves the form with no details at all, as a new form has
    expect(restored(arc({ audience: "all" }), { "data.audience": null }).data).toBe("");
    expect(after.title).toBe("The long raids");
  });
});

describe("the form's state", () => {
  it("a person's change is not remembered: there is nothing of the Writer's to take back", () => {
    const state = typed(typed(started(draft()), { title: "Mine" }), { kind: "cast", where: { on: true, planets: ["naboo"] } });
    expect(state.draft).toEqual(draft({ title: "Mine", kind: "cast", where: { on: true, planets: ["naboo"] } }));
    expect(state.steps).toEqual([]);
    expect(canUndoTurn(state)).toBe(false);
  });

  it("the Writer's change keeps what it replaced, by the request it came in", () => {
    let state = asked(started(draft({ title: "Mine" })));
    state = sets(state, { title: "The Writer's", text: "Its text." }, "Set the title and the text");
    expect(state.draft.title).toBe("The Writer's");
    expect(state.steps).toEqual([{ id: 1, turn: 1, line: "Set the title and the text", kept: { title: '"Mine"', text: '""' }, set: { title: '"The Writer\'s"', text: '"Its text."' }, refused: false, undone: false }]);
    state = sets(asked(state), { summary: "A summary." }, "Set the summary");
    expect(state.steps.map((step) => [step.id, step.turn])).toEqual([[1, 1], [2, 2]]);
    expect(state.turn).toBe(2);
  });

  it("taking a step back puts back what it set and keeps what the person typed elsewhere", () => {
    let state = asked(started(draft({ title: "Mine" })));
    state = sets(state, { title: "The Writer's", text: "Its text." }, "Set the title and the text");
    state = typed(state, { summary: "Typed meanwhile." });
    state = undone(state, 1);
    expect(state.draft).toEqual(draft({ title: "Mine", summary: "Typed meanwhile." }));
    expect(lines(state)).toEqual(["undone: Set the title and the text"]);
    // once is enough: a step taken back is not taken back again
    expect(undone(state, 1)).toBe(state);
    expect(undone(state, 99)).toBe(state);
  });

  it("a later step that set the same part goes with it; one that set another part stays", () => {
    let state = asked(started(arc({ phases: [raids] })));
    state = sets(state, { title: "First title" }, "Set the title");
    state = sets(state, { summary: "The Writer's summary." }, "Set the summary");
    state = sets(state, { title: "Second title" }, "Set the title again");
    state = sets(state, { data: dataOf({ phases: [raids, siege] }) }, "Added phase 2: The siege");
    state = undone(state, 1);
    expect(state.draft.title).toBe("The raids");
    expect(state.draft.summary).toBe("The Writer's summary.");
    expect(detailsOf(state.draft.data)).toEqual({ phases: [raids, siege] });
    expect(lines(state)).toEqual(["undone: Set the title", "Set the summary", "undone: Set the title again", "Added phase 2: The siege"]);
    // the newest step alone
    state = undone(state, 4);
    expect(detailsOf(state.draft.data)).toEqual({ phases: [raids] });
    expect(state.draft.summary).toBe("The Writer's summary.");
  });

  it("the chain goes on: a step taken back because of one part takes back the later steps of its other parts", () => {
    let state = asked(started(draft()));
    state = sets(state, { title: "A" }, "one");
    state = sets(state, { title: "B", summary: "B's summary" }, "two");
    state = sets(state, { summary: "C's summary" }, "three");
    state = sets(state, { text: "D" }, "four");
    state = undone(state, 1);
    expect(state.draft).toEqual(draft({ text: "D" }));
    expect(lines(state)).toEqual(["undone: one", "undone: two", "undone: three", "four"]);
  });

  it("a detail the Writer added is gone again, and one it removed is back", () => {
    let state = asked(started(arc({ phases: [raids], audience: "all" })));
    state = sets(state, { data: dataOf({ phases: [raids], outcomes: [{ id: "held", label: "Held" }, { id: "fell", label: "Fell" }] }) }, "Set how it can end");
    expect(state.steps[0]?.kept).toEqual({ "data.audience": '"all"', "data.outcomes": null });
    state = undone(state, 1);
    expect(detailsOf(state.draft.data)).toEqual({ phases: [raids], audience: "all" });
  });

  it("everything of one request is taken back at once, and an earlier request is left", () => {
    let state = asked(started(draft({ title: "Mine" })));
    state = sets(state, { summary: "From the first request." }, "Set the summary");
    state = asked(state);
    state = sets(state, { title: "A" }, "Set the title");
    state = refusedStep(state, "Refused: the title is too long");
    state = sets(state, { title: "B", text: "Text." }, "Set the title and the text");
    expect(canUndoTurn(state)).toBe(true);
    const back = undoneTurn(state);
    expect(back.draft).toEqual(draft({ title: "Mine", summary: "From the first request." }));
    expect(lines(back)).toEqual(["Set the summary", "undone: Set the title", "refused: Refused: the title is too long", "undone: Set the title and the text"]);
    expect(canUndoTurn(back)).toBe(false);
    expect(canUndoTurn(back, 1)).toBe(true);
    expect(undoneTurn(back, 1).draft).toEqual(draft({ title: "Mine" }));
  });

  it("a refusal changes nothing and cannot be taken back", () => {
    const state = refusedStep(asked(started(draft({ title: "Mine" }))), "Refused: the game has no creature tusken_raidr");
    expect(state.draft).toEqual(draft({ title: "Mine" }));
    const step = state.steps[0];
    expect(step).toMatchObject({ refused: true, kept: {} });
    expect(step && canUndo(step)).toBe(false);
    expect(undone(state, 1)).toBe(state);
  });

  it("a save forgets the steps, and the next one is numbered from the start", () => {
    let state = sets(asked(started(draft())), { title: "A" }, "Set the title");
    state = saved(state);
    expect(state.steps).toEqual([]);
    expect(state.draft.title).toBe("A");
    expect(sets(state, { title: "B" }).steps[0]?.id).toBe(1);
  });

  it("marks a part the Writer set until a person changes it, the step is taken back, or the entry is saved", () => {
    let state = asked(started(arc({ phases: [raids] })));
    expect(state.marks).toEqual({});
    state = sets(state, { title: "The Writer's", summary: "Its summary.", data: dataOf({ phases: [raids], audience: "all" }) }, "one");
    expect(Object.keys(state.marks).sort()).toEqual(["data.audience", "summary", "title"]);
    // a person changes one of them: only that mark goes
    state = typed(state, { summary: "Typed by hand." });
    expect(Object.keys(state.marks).sort()).toEqual(["data.audience", "title"]);
    // typing in a part the Writer did not set changes no mark
    const same = typed(state, { text: "Typed too." });
    expect(same.marks).toBe(state.marks);
    // a detail a person changes inside the same JSON text: only that detail's mark goes
    state = typed(same, { data: dataOf({ phases: [raids, siege], audience: "all" }) });
    expect(Object.keys(state.marks).sort()).toEqual(["data.audience", "title"]);
    state = typed(state, { data: dataOf({ phases: [raids, siege], audience: "rebels" }) });
    expect(Object.keys(state.marks)).toEqual(["title"]);
    expect(saved(state).marks).toEqual({});
  });

  it("a part goes back to what an earlier step set: it is still marked; back to what a person had: it is not", () => {
    let state = asked(started(draft({ title: "Mine" })));
    state = sets(state, { title: "A" }, "one");
    state = sets(state, { title: "B" }, "two");
    expect(state.marks).toEqual({ title: '"B"' });
    state = undone(state, 2);
    expect(state.draft.title).toBe("A");
    expect(state.marks).toEqual({ title: '"A"' });
    state = undone(state, 1);
    expect(state.draft.title).toBe("Mine");
    expect(state.marks).toEqual({});
    // a part the Writer took out is not marked: there is no field to mark
    const out = sets(asked(started(arc({ phases: [raids], audience: "all" }))), { data: dataOf({ phases: [raids] }) }, "took the audience out");
    expect(out.marks).toEqual({});
  });
});

describe("the form as a save is sent it", () => {
  it("an arc's details as they are, another kind's without what is empty, and where it applies", () => {
    expect(entryOf(arc({ phases: [raids] }, { where: { on: true, planets: ["tatooine", "naboo", "naboo"] } }), "the-raids-1")).toEqual({ id: "the-raids-1", kind: "arc", title: "The raids", summary: "Raiders press on Anchorhead.", text: "Tusken raiders come down.", data: { phases: [raids] }, starts: undefined, ends: undefined, scope: { planets: ["naboo", "tatooine"] } });
    expect(entryOf(arc({})).data).toEqual({});
    expect(entryOf(draft({ kind: "arc" })).data).toBeUndefined();
    expect(entryOf(draft({ kind: "cast", data: dataOf({ mobile: "noble", mood: "", knows: ["", "A fact."] }) })).data).toEqual({ mobile: "noble", knows: ["A fact."] });
    // planets ticked and then "everywhere" chosen, a place and a story: no scope of their own
    expect(entryOf(draft({ where: { on: false, planets: ["naboo"] } })).scope).toBeNull();
    expect(entryOf(draft({ kind: "place", where: { on: true, planets: ["naboo"] } })).scope).toBeNull();
    expect(entryOf(draft({ where: { on: true, planets: [] } })).scope).toBeNull();
    expect(() => entryOf(draft({ kind: "arc", data: "{not json" }))).toThrow();
  });

  it("is what the service's check of an entry takes", () => {
    const entry = entryOf(arc({ phases: [raids] }, { where: { on: true, planets: ["tatooine"] }, starts: "2027-03-01T18:00" }));
    const taken = checkContent({ ...entry }, "the-raids-0001", ["tatooine"]);
    expect(taken.title).toBe("The raids");
    expect(JSON.parse(taken.data)).toEqual({ phases: [raids] });
    expect(taken.scope).toEqual({ planets: ["tatooine"] });
  });

  it("a date goes out as the service's time and comes back as the field's", () => {
    expect(fromLocal("")).toBeUndefined();
    expect(toLocal(undefined)).toBe("");
    const iso = fromLocal("2027-03-01T18:00");
    expect(iso).toMatch(/^2027-03-0[12]T\d\d:\d\d:00\.000Z$/);
    expect(toLocal(iso)).toBe("2027-03-01T18:00");
  });
});

describe("the form read back for the Writer", () => {
  it("names each field with what it holds, and says which are empty", () => {
    expect(readBack(draft({ title: "The Spice Shortage", summary: " " }))).toEqual({ title: "The Spice Shortage", summary: "(empty)", text: "(empty)", planets: "(everywhere)" });
    expect(readBack(draft({ where: { on: true, planets: ["tatooine", "rori"] } })).planets).toBe("tatooine, rori");
    // ticked and then set to everywhere: everywhere
    expect(readBack(draft({ where: { on: false, planets: ["tatooine"] } })).planets).toBe("(everywhere)");
    expect(readBackLines(draft({ title: "T" }))).toEqual(["- title: T", "- summary: (empty)", "- text: (empty)", "- planets: (everywhere)"]);
  });

  it("gives a kind's own details by their names: a place, a cast member, an event", () => {
    const place = readBack(draft({ kind: "place", data: dataOf({ planet: "tatooine", x: 60, z: -5100 }) }));
    expect(place).toEqual({ title: "(empty)", summary: "(empty)", text: "(empty)", planet: "tatooine", x: "60", z: "-5100" });
    const cast = readBack(draft({ kind: "cast", data: dataOf({ mobile: "noble", knows: ["The well went dry."] }) }));
    expect(cast).toMatchObject({ planets: "(everywhere)", mobile: "noble", knows: '["The well went dry."]' });
    const event = readBack(draft({ kind: "event", starts: "2027-03-01T18:00", data: dataOf({ holiday: "lifeday" }) }));
    expect(event.starts).toMatch(/^2027-03-0[12]T/);
    expect(event.ends).toBe("(none)");
    expect(event.holiday).toBe("lifeday");
    expect(readBack(draft()).starts).toBeUndefined();
  });

  it("numbers an arc's phases and their world changes from 1, as the form tools name them", () => {
    const back = readBack(arc({ audience: "Rebels", outcomes: [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }], phases: [{ ...raids, days: 5, rewards: [{ kind: "credits", count: 500 }], world: [{ kind: "npc", mobile: "tusken_raider", planet: "tatooine", x: 60, z: -5100, count: 6 }] }, { ...siege, count: 30, counts: "raiders", onCount: "held" }] }));
    expect(back.phases?.split("\n")).toEqual([
      "phase 1: The raids",
      "  text: Raiders gather.",
      '  ends and gives: {"days":5}',
      '  rewards: [{"kind":"credits","count":500}]',
      '  world change 1: {"kind":"npc","mobile":"tusken_raider","planet":"tatooine","x":60,"z":-5100,"count":6}',
      "phase 2: The siege",
      "  text: Anchorhead is cut off.",
      '  ends and gives: {"count":30,"counts":"raiders","onCount":"held"}',
      "  rewards: (none)",
      "  world changes: (none)",
    ]);
    expect(back.outcomes).toBe("held: Anchorhead held; fell: Anchorhead fell");
    expect(back.audience).toBe("Rebels");
    expect(back.starts).toBe("(none)");
    expect(readBack(draft({ kind: "arc" }))).toMatchObject({ phases: "(none yet)", outcomes: "(none)" });
    // an arc started from the resource market has no dates of its own
    expect(readBack(arc({ phases: [raids], pattern: { classes: ["iron_kammris"] } }))).not.toHaveProperty("starts");
    expect(readBack(arc({ phases: [raids], pattern: { classes: ["iron_kammris"] } })).pattern).toBe('{"classes":["iron_kammris"]}');
  });

  it("gives a story's quests, and cuts what is long: the Writer is shown the form, not sent it", () => {
    const story = readBack(draft({ kind: "story", data: dataOf({ level: 20, quests: [{ title: "The well", text: "x".repeat(900), steps: [] }] }) }));
    expect(story.level).toBe("20");
    expect(story.quests).toContain('"title":"The well"');
    expect(story.quests).toContain("… (900 characters)");
    expect(story.quests?.length).toBeLessThan(400);
    expect(story).not.toHaveProperty("planets");
    expect(readBack(draft({ kind: "story" })).quests).toBe("(none yet)");
    expect(readBack(draft({ text: "z".repeat(5000) })).text?.length).toBeLessThan(700);
    expect(readBack(arc({ phases: [{ title: "T", text: "y".repeat(2000) }] })).phases?.length).toBeLessThan(400);
  });

  it("a detail that carries the name of a field of the form is read back under a name of its own", () => {
    expect(readBack(draft({ data: dataOf({ title: "a detail", faction: "hutt" }) }))).toMatchObject({ title: "(empty)", "details.title": "a detail", faction: "hutt" });
  });
});
