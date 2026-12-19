// The lore form's state as it is held outside React (apps/web/src/lib/form-state.ts, #433): a person's change,
// the Writer's change with what it replaced, taking one back, and the form read back.
import { describe, expect, it } from "vitest";
import { dataOf, detailsOf } from "../../apps/web/src/lib/form-changes.ts";
import { asked, canUndo, canUndoTurn, EMPTY_DRAFT, entryOf, fromLocal, partsOf, readBack, readBackLines, refusedStep, restored, saved, started, toLocal, typed, undone, undoneTurn, written, type FormState, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { checkContent } from "../core/content.ts";

// a setting: the kind with no dates and no details of its own (a theme has its time since #486)
const draft = (more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, kind: "setting", ...more });
const arc = (details: Record<string, unknown>, more: Partial<LoreDraft> = {}): LoreDraft => draft({ kind: "arc", title: "The raids", summary: "Raiders press on Anchorhead.", text: "Tusken raiders come down.", data: dataOf(details), ...more });
const raids = { title: "The raids", text: "Raiders gather." };
const siege = { title: "The siege", text: "Anchorhead is cut off." };

/** The Writer sets some fields of the form as it is. */
const sets = (state: FormState, patch: Partial<LoreDraft>, line = "Set something"): FormState => written(state, { ...state.draft, ...patch }, line);
const lines = (state: FormState) => state.steps.map((step) => `${step.undone ? "undone: " : step.refused ? "refused: " : ""}${step.line}`);

describe("the parts of an entry", () => {
  it("are its fields, each of its details by name, and each row of an arc's phases", () => {
    const parts = partsOf(arc({ phases: [raids], audience: "all" }, { where: { on: true, planets: ["tatooine"] } }));
    expect(Object.keys(parts)).toEqual(["title", "summary", "text", "starts", "ends", "where", "data.phases.0", "data.audience"]);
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
    expect(step?.kept).toEqual({ title: '"The raids"', "data.phases.1": null, "data.audience": '"all"', "data.outcomes": null });
    // and as the second holds them: what the form marks as the Writer's
    expect(step?.set).toEqual({ title: '"The long raids"', "data.phases.1": JSON.stringify(siege), "data.audience": null, "data.outcomes": "[]" });
    expect(written(started(before), before, "x").steps[0]?.kept).toEqual({});
  });

  it("are put back, and every other part stays", () => {
    const after = arc({ phases: [raids, siege], outcomes: [] }, { title: "The long raids", summary: "Typed by hand." });
    const kept = { title: '"The raids"', "data.phases.1": null, "data.outcomes": null };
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

describe("an arc's rows", () => {
  const guards = { kind: "npc", planet: "tatooine", x: 10, z: 20, mobile: "tusken_raider", count: 4 };
  const storm = { kind: "weather", planet: "tatooine", weather: "severe" };
  const pay = [{ kind: "credits", count: 500 }];
  /** The Writer sets the arc's details. */
  const details = (state: FormState, next: Record<string, unknown>, line: string): FormState => sets(state, { data: dataOf(next) }, line);
  const phasesOf = (state: FormState) => detailsOf(state.draft.data).phases;

  it("a phase's own fields, its rewards and each of its world changes are a part each", () => {
    const parts = partsOf(arc({ phases: [{ ...raids, days: 2, rewards: pay, world: [guards, storm] }, siege] }));
    expect(Object.keys(parts).filter((part) => part.startsWith("data."))).toEqual(["data.phases.0", "data.phases.0.rewards", "data.phases.0.world.0", "data.phases.0.world.1", "data.phases.1"]);
    expect(parts["data.phases.0"]).toBe(JSON.stringify({ ...raids, days: 2 }));
    expect(parts["data.phases.0.world.1"]).toBe(JSON.stringify(storm));
    // phases that are not rows (a text somebody pasted) are one part, as any other detail
    expect(Object.keys(partsOf(arc({ phases: "none" })))).toContain("data.phases");
  });

  it("one row is put back: a world change, the rewards, a phase", () => {
    const now = arc({ phases: [{ ...raids, rewards: pay, world: [guards, storm] }, siege] });
    // the second world change goes, the first is as it was, the rewards go
    expect(detailsOf(restored(now, { "data.phases.0.world.1": null, "data.phases.0.rewards": null }).data)).toEqual({ phases: [{ ...raids, world: [guards] }, siege] });
    // a phase's own fields are put back and its rows stay
    expect(detailsOf(restored(now, { "data.phases.0": JSON.stringify({ title: "Before", text: "As it was." }) }).data)).toEqual({ phases: [{ title: "Before", text: "As it was.", rewards: pay, world: [guards, storm] }, siege] });
    // a phase that goes takes its rows with it; one that comes back has them again
    expect(detailsOf(restored(now, { "data.phases.1": null }).data)).toEqual({ phases: [{ ...raids, rewards: pay, world: [guards, storm] }] });
    expect(detailsOf(restored(arc({ phases: [siege] }), { "data.phases.0": JSON.stringify(raids), "data.phases.0.world.0": JSON.stringify(guards), "data.phases.1": JSON.stringify(siege) }).data)).toEqual({ phases: [{ ...raids, world: [guards] }, siege] });
    // the last phase that goes leaves no phases at all
    expect(restored(arc({ phases: [raids] }), { "data.phases.0": null }).data).toBe("");
  });

  it("a row the Writer added is marked, and only that row", () => {
    let state = asked(started(arc({ phases: [raids] })));
    state = details(state, { phases: [raids, siege] }, "Added phase 2, The siege.");
    expect(state.marks).toEqual({ "data.phases.1": JSON.stringify(siege) });
    state = details(state, { phases: [{ ...raids, world: [guards] }, siege] }, "Added a world change to phase 1: characters.");
    state = details(state, { phases: [{ ...raids, world: [guards] }, { ...siege, rewards: pay }] }, "Set the rewards of phase 2.");
    expect(Object.keys(state.marks).sort()).toEqual(["data.phases.0.world.0", "data.phases.1", "data.phases.1.rewards"]);
    // a person changes the world change: its mark goes, the others stay
    state = typed(state, { data: dataOf({ phases: [{ ...raids, world: [{ ...guards, count: 6 }] }, { ...siege, rewards: pay }] }) });
    expect(Object.keys(state.marks).sort()).toEqual(["data.phases.1", "data.phases.1.rewards"]);
  });

  it("one row is taken back and the others stay as they are", () => {
    let state = asked(started(arc({ phases: [raids] })));
    state = details(state, { phases: [{ ...raids, world: [guards] }] }, "Added a world change to phase 1: characters.");
    state = details(state, { phases: [{ ...raids, world: [guards], rewards: pay }] }, "Set the rewards of phase 1.");
    state = typed(state, { data: dataOf({ phases: [{ ...raids, title: "Typed by hand", world: [guards], rewards: pay }] }) });
    state = undone(state, 2);
    expect(phasesOf(state)).toEqual([{ ...raids, title: "Typed by hand", world: [guards] }]);
    expect(lines(state)).toEqual(["Added a world change to phase 1: characters.", "undone: Set the rewards of phase 1."]);
    expect(Object.keys(state.marks)).toEqual(["data.phases.0.world.0"]);
  });

  it("taking back a row the Writer added takes back what it did afterwards to that row and the ones after it", () => {
    let state = asked(started(arc({ phases: [raids] })));
    state = sets(state, { title: "A title" }, "Set the title.");
    state = details(state, { phases: [raids, siege] }, "Added phase 2, The siege.");
    state = details(state, { phases: [raids, siege, { title: "The relief", text: "Help comes." }] }, "Added phase 3, The relief.");
    state = details(state, { phases: [{ ...raids, rewards: pay }, siege, { title: "The relief", text: "Help comes." }] }, "Set the rewards of phase 1.");
    state = undone(state, 2);
    // phase 1 stood before the row that goes: what the Writer set in it stays
    expect(phasesOf(state)).toEqual([{ ...raids, rewards: pay }]);
    expect(state.draft.title).toBe("A title");
    expect(lines(state)).toEqual(["Set the title.", "undone: Added phase 2, The siege.", "undone: Added phase 3, The relief.", "Set the rewards of phase 1."]);
    expect(state.marks).toEqual({ title: '"A title"', "data.phases.0.rewards": JSON.stringify(pay) });
    // a world change that goes takes with it only what was done to its phase's later world changes
    let world = asked(started(arc({ phases: [raids, siege] })));
    world = details(world, { phases: [{ ...raids, world: [guards] }, siege] }, "Added a world change to phase 1: characters.");
    world = details(world, { phases: [{ ...raids, world: [guards, storm] }, siege] }, "Added a world change to phase 1: the weather.");
    world = details(world, { phases: [{ ...raids, world: [guards, storm] }, { ...siege, rewards: pay, world: [storm] }] }, "Phase 2: what it pays and the weather.");
    world = undone(world, 1);
    expect(phasesOf(world)).toEqual([raids, { ...siege, rewards: pay, world: [storm] }]);
    expect(lines(world)).toEqual(["undone: Added a world change to phase 1: characters.", "undone: Added a world change to phase 1: the weather.", "Phase 2: what it pays and the weather."]);
  });

  it("a change to a row is taken back alone when no row was added or removed with it", () => {
    let state = asked(started(arc({ phases: [raids, siege] })));
    state = details(state, { phases: [{ ...raids, days: 3 }, siege] }, "Changed phase 1: its days.");
    state = details(state, { phases: [{ ...raids, days: 3 }, { ...siege, days: 5 }] }, "Changed phase 2: its days.");
    state = undone(state, 1);
    expect(phasesOf(state)).toEqual([raids, { ...siege, days: 5 }]);
    expect(lines(state)).toEqual(["undone: Changed phase 1: its days.", "Changed phase 2: its days."]);
  });

  it("a phase the Writer removed is back where it was, with its rows", () => {
    const first = { ...raids, world: [guards] };
    let state = asked(started(arc({ phases: [first, siege] })));
    state = details(state, { phases: [siege] }, "Removed phase 1, The raids.");
    // the phase that moved up is not one the Writer set
    expect(state.marks).toEqual({});
    state = undone(state, 1);
    expect(phasesOf(state)).toEqual([first, siege]);
  });

  it("a row that only moved keeps its mark: the phase before it went", () => {
    let state = asked(started(arc({ phases: [raids] })));
    state = details(state, { phases: [raids, siege] }, "Added phase 2, The siege.");
    state = details(state, { phases: [siege] }, "Removed phase 1, The raids.");
    expect(state.marks).toEqual({ "data.phases.0": JSON.stringify(siege) });
    state = undone(state, 2);
    expect(state.marks).toEqual({ "data.phases.1": JSON.stringify(siege) });
  });

  it("once a person removed a row, the Writer's steps on the rows after it are no longer taken back: they name other rows now", () => {
    let state = asked(started(arc({ phases: [raids, siege] })));
    state = sets(state, { title: "A title" }, "Set the title.");
    state = details(state, { phases: [raids, { ...siege, days: 5 }] }, "Changed phase 2: its days.");
    // the person removes phase 1: the Writer's phase 2 is phase 1 now
    state = typed(state, { data: dataOf({ phases: [{ ...siege, days: 5 }] }) });
    const [title, days] = state.steps;
    expect(title && canUndo(title)).toBe(true);
    expect(days && canUndo(days)).toBe(false);
    expect(undone(state, 2)).toBe(state);
    expect(undoneTurn(state).draft.title).toBe("The raids");
    expect(phasesOf(undoneTurn(state))).toEqual([{ ...siege, days: 5 }]);
    // a person who adds a phase at the end moves nothing that stood before it
    let added = details(asked(started(arc({ phases: [raids] }))), { phases: [{ ...raids, days: 3 }] }, "Changed phase 1: its days.");
    added = typed(added, { data: dataOf({ phases: [{ ...raids, days: 3 }, siege] }) });
    expect(phasesOf(undone(added, 1))).toEqual([raids, siege]);
    // and a person who removes the last phase leaves the Writer's step on the first as it was
    let last = details(asked(started(arc({ phases: [raids, siege] }))), { phases: [{ ...raids, days: 3 }, siege] }, "Changed phase 1: its days.");
    last = details(last, { phases: [{ ...raids, days: 3 }, { ...siege, days: 5 }] }, "Changed phase 2: its days.");
    last = typed(last, { data: dataOf({ phases: [{ ...raids, days: 3 }] }) });
    expect(last.steps.map(canUndo)).toEqual([true, false]);
    expect(phasesOf(undone(last, 1))).toEqual([raids]);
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
    // who it is for (#496): sides and levels go with a theme, an event and an arc, beside the planets or alone
    expect(entryOf(draft({ kind: "theme", where: { on: false, planets: ["naboo"], sides: ["rebel"], levels: { min: 10, max: 20 } } })).scope).toEqual({ planets: [], sides: ["rebel"], levels: { min: 10, max: 20 } });
    expect(entryOf(draft({ kind: "cast", where: { on: false, planets: [], sides: ["rebel"] } })).scope).toBeNull();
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
    // a theme: who it is for (#496) and its dates (#486)
    expect(readBack(draft({ kind: "theme", title: "The Spice Shortage", summary: " " }))).toEqual({ title: "The Spice Shortage", summary: "(empty)", text: "(empty)", planets: "(everywhere)", sides: "(every side)", levels: "(every level)", starts: "(none)", ends: "(none)" });
    expect(readBack(draft({ where: { on: true, planets: ["tatooine", "rori"] } })).planets).toBe("tatooine, rori");
    // ticked and then set to everywhere: everywhere
    expect(readBack(draft({ where: { on: false, planets: ["tatooine"] } })).planets).toBe("(everywhere)");
    expect(readBackLines(draft({ kind: "theme", title: "T" }))).toEqual(["- title: T", "- summary: (empty)", "- text: (empty)", "- planets: (everywhere)", "- sides: (every side)", "- levels: (every level)", "- starts: (none)", "- ends: (none)"]);
  });

  it("gives a kind's own details by their names: a place, a cast member, an event", () => {
    const place = readBack(draft({ kind: "place", data: dataOf({ planet: "tatooine", x: 60, z: -5100 }) }));
    expect(place).toEqual({ title: "(empty)", summary: "(empty)", text: "(empty)", planet: "tatooine", x: "60", z: "-5100" });
    const cast = readBack(draft({ kind: "cast", data: dataOf({ mobile: "noble", knows: ["The well went dry."] }) }));
    expect(cast).toMatchObject({ planets: "(everywhere)", mobile: "noble", knows: '["The well went dry."]' });
    // a cast entry is for every side and level; a theme says its sides and levels (#496)
    expect(cast.sides).toBeUndefined();
    expect(readBack(draft({ kind: "theme" }))).toMatchObject({ sides: "(every side)", levels: "(every level)" });
    expect(readBack(draft({ kind: "theme", where: { on: false, planets: [], sides: ["rebel", "neutral"], levels: { min: 20, max: 40 } } }))).toMatchObject({ sides: "rebel, neutral", levels: "levels 20 to 40" });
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
    const step = { kind: "message", title: "A voice", text: "Listen.", message: "m".repeat(900) };
    const story = readBack(draft({ kind: "story", data: dataOf({ level: 20, quests: [{ title: "The well", text: "x".repeat(900), steps: [step] }, { title: "The debt", text: "It comes due.", steps: [], rewards: [{ kind: "credits", count: 300 }] }] }) }));
    expect(story.level).toBe("20");
    // by quest and by step, numbered from 1 as a person counts them
    const lines = story.quests?.split("\n") ?? [];
    expect(lines[0]).toBe("quest 1: The well");
    expect(lines[1]).toBe(`  text: ${"x".repeat(240)}… (900 characters)`);
    expect(lines[2]).toBe("  rewards: (none)");
    expect(lines[3]).toBe(`  step 1: {"kind":"message","title":"A voice","text":"Listen.","message":"${"m".repeat(240)}… (900 characters)"}`);
    expect(lines.slice(4)).toEqual(["quest 2: The debt", "  text: It comes due.", '  rewards: [{"kind":"credits","count":300}]', "  steps: (none)"]);
    expect(story).not.toHaveProperty("planets");
    expect(readBack(draft({ kind: "story" })).quests).toBe("(none yet)");
    expect(readBack(draft({ text: "z".repeat(5000) })).text?.length).toBeLessThan(700);
    expect(readBack(arc({ phases: [{ title: "T", text: "y".repeat(2000) }] })).phases?.length).toBeLessThan(400);
  });

  it("a detail that carries the name of a field of the form is read back under a name of its own", () => {
    expect(readBack(draft({ data: dataOf({ title: "a detail", faction: "hutt" }) }))).toMatchObject({ title: "(empty)", "details.title": "a detail", faction: "hutt" });
  });
});
