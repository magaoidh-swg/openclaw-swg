// The form tools of an arc (apps/web/src/lib/arc-tools.ts, #433): what each builds from the form as it is, that
// what it set is held to the arc form's own rules, and that a refused call leaves the form as it was.
import { describe, expect, it } from "vitest";
import { arcProblems } from "../../apps/web/src/lib/arc-form.ts";
import { ARC_TOOLS, arcTool, arcTools, isArcTool, type ArcLists } from "../../apps/web/src/lib/arc-tools.ts";
import { dataOf, detailsOf } from "../../apps/web/src/lib/form-changes.ts";
import { asked, EMPTY_DRAFT, entryOf, readBack, started, undone, undoneTurn, written, type FormState, type LoreDraft } from "../../apps/web/src/lib/form-state.ts";
import { applied, didAnswer, refusedLine, type Built, type FormCheck } from "../../apps/web/src/lib/form-tools.ts";
import { arcFields, CONTENT_FORM, phaseSchema, rewardSchema, worldChangeSchema } from "../core/content-form.ts";
import { checkContent } from "../core/content.ts";

type Json = Record<string, unknown>;

const arc = (details?: Json, more: Partial<LoreDraft> = {}): LoreDraft => ({ ...EMPTY_DRAFT, kind: "arc", title: "The raids", summary: "Raiders press on Anchorhead.", text: "Tusken raiders come down from the Jundland Wastes.", data: details ? dataOf(details) : "", ...more });
const raids = { title: "The raids", text: "Raiders gather north of Anchorhead." };
const siege = { title: "The siege", text: "Anchorhead is cut off." };
const guards = { kind: "npc", planet: "tatooine", x: 10, z: 20, mobile: "tusken_raider", count: 4 };
const LISTS: ArcLists = { planets: ["naboo", "tatooine"], regions: ["gcw_region_tatooine_9"], classes: ["iron_kammris"] };

/** One call on a form, taken: the form that results. */
function taken(draft: LoreDraft, name: string, args: unknown, lists: ArcLists = {}): LoreDraft & { line: string } {
  const built = arcTool(name, draft, args, lists);
  if (!built.ok) throw new Error(`refused: ${built.problems.join(" ")}`);
  return { ...built.draft, line: built.line ?? "" };
}
/** One call on a form, refused: why. */
function why(draft: LoreDraft, name: string, args: unknown, lists: ArcLists = {}): string[] {
  const before = JSON.stringify(draft);
  const built = arcTool(name, draft, args, lists);
  // a tool never changes the form it is given
  expect(JSON.stringify(draft)).toBe(before);
  if (built.ok) throw new Error(`taken: ${built.line}`);
  return built.problems;
}
const phases = (draft: LoreDraft) => detailsOf(draft.data).phases as Json[];
const props = (name: string, lists: ArcLists = {}): Record<string, Json> => (arcTools(lists).find((tool) => tool.name === name)?.parameters.properties ?? {}) as Record<string, Json>;

describe("an arc's form tools", () => {
  it("are the eight the Studio takes from a page, each described from the service's own description of an arc", () => {
    const tools = arcTools();
    expect(tools.map((tool) => tool.name)).toEqual([...ARC_TOOLS]);
    expect(ARC_TOOLS).toEqual(["add_phase", "change_phase", "remove_phase", "add_world_change", "change_world_change", "remove_world_change", "set_rewards", "set_arc_plan"]);
    expect(isArcTool("set_rewards")).toBe(true);
    expect(isArcTool("set_fields")).toBe(false);
    const phase = (phaseSchema() as { properties: Record<string, Json>; required: string[] }).properties;
    const world = (worldChangeSchema() as { properties: Record<string, Json> }).properties;
    const { onMap: _onMap, ...shown } = world;
    for (const tool of tools) {
      expect(tool.parameters.additionalProperties).toBe(false);
      expect(tool.description).toContain("Saves nothing");
      expect(tool.description.length).toBeLessThan(4000);
    }
    // a phase's own fields, and with add_phase what it pays and puts into the world: never a limit of this file's own
    const own = ["title", "text", "days", "count", "counts", "atLeastDays", "until", "stories", "countBy"];
    const add = props("add_phase");
    expect(Object.keys(add)).toEqual([...own, "rewards", "world", "at"]);
    for (const name of [...own, "rewards"]) expect(add[name]).toEqual(phase[name]);
    expect(add.world).toEqual({ ...phase.world, items: { ...(phase.world?.items as Json), properties: shown } });
    expect(add.at?.maximum).toBe(CONTENT_FORM.limits.phases);
    expect(arcTools().find((tool) => tool.name === "add_phase")?.parameters.required).toEqual(["title", "text"]);
    const change = props("change_phase");
    expect(Object.keys(change)).toEqual(["phase", ...own, "remove"]);
    expect(change.phase).toMatchObject({ type: "integer", minimum: 1, maximum: CONTENT_FORM.limits.phases });
    expect((change.remove?.items as Json).enum).toEqual(["days", "count", "atLeastDays", "until", "stories", "countBy"]);
    // a world change: every field the form has a control for
    expect(props("add_world_change")).toEqual({ phase: change.phase, ...shown });
    expect(props("change_world_change").change).toMatchObject({ type: "integer", minimum: 1, maximum: CONTENT_FORM.limits.worldChanges });
    expect((props("change_world_change").remove?.items as Json).enum).toEqual(Object.keys(shown).filter((name) => name !== "kind"));
    expect(props("set_rewards").rewards).toEqual(phase.rewards);
    expect((props("set_rewards").rewards?.items as Json).properties).toEqual((rewardSchema() as Json).properties);
    // how it can end, when it runs, the resource market: the arc's own fields
    const fields = arcFields() as Record<string, Json>;
    const plan = props("set_arc_plan");
    expect(Object.keys(plan)).toEqual(["outcomes", "onTime", "onCount", "onFact", "schedule", "pattern", "clear"]);
    expect(plan.outcomes).toEqual(fields.outcomes);
    expect(plan.schedule).toEqual(fields.schedule);
    expect(plan.pattern).toEqual(fields.pattern);
    expect(plan.onTime).toEqual(phase.onTime);
    expect((plan.clear?.items as Json).enum).toEqual(["outcomes", "onTime", "onCount", "onFact", "schedule", "pattern"]);
  });

  it("give the Writer this server's planets and war regions to choose from, when the game listed them", () => {
    const world = props("add_world_change", LISTS);
    expect(world.planet?.enum).toEqual(["naboo", "tatooine"]);
    expect(world.region?.enum).toEqual(["gcw_region_tatooine_9"]);
    // a region's name says little: the game's own words go with it
    expect(props("add_world_change", { ...LISTS, regionLabels: { gcw_region_tatooine_9: "Tatooine Bestine" } }).region?.description).toMatch(/On this server: gcw_region_tatooine_9 is Tatooine Bestine\.$/);
    expect(((props("add_phase", LISTS).world?.items as Json).properties as Record<string, Json>).planet?.enum).toEqual(["naboo", "tatooine"]);
    expect(((props("change_phase", LISTS).until?.properties as Record<string, Json>).planet ?? {}).enum).toEqual(["naboo", "tatooine"]);
    expect(((props("set_arc_plan", LISTS).pattern?.properties as Record<string, Json>).planet ?? {}).enum).toEqual(["naboo", "tatooine"]);
    expect(props("add_world_change").planet?.enum).toBeUndefined();
    // a value outside a list is refused before the service is asked
    expect(why(arc({ phases: [raids] }), "add_world_change", { phase: 1, ...guards, planet: "hoth" }, LISTS)).toEqual(["Phase 1, world change 1: this game has no planet hoth. It has: naboo, tatooine."]);
    expect(why(arc({ phases: [raids] }), "add_world_change", { phase: 1, kind: "gcw", side: "rebel", points: 500, region: "gcw_region_hoth_1" }, LISTS)).toEqual(["Phase 1, world change 1: gcw_region_hoth_1 is not a war region of this game: choose one."]);
    expect(why(arc({ phases: [raids] }), "set_arc_plan", { pattern: { classes: ["iron_made_up"] } }, LISTS)).toEqual(["Resource market: iron_made_up is not a class this game makes resource types of: remove it."]);
  });

  it("are an arc's: another kind of entry has no phases, and another name is no tool of the form", () => {
    expect(why({ ...arc(), kind: "theme" }, "add_phase", raids)).toEqual(["add_phase is for an arc: this form holds an entry of kind theme."]);
    expect(why(arc(), "approve", {})).toEqual(["approve: not a tool of this form."]);
    expect(why(arc(), "add_phase", "The raids")).toEqual(["Give add_phase its arguments as an object."]);
    expect(why(arc(), "add_phase", { ...raids, id: "the-raids" })[0]).toMatch(/^id: not something add_phase takes\. It takes: title, text, /);
  });
});

describe("add_phase, change_phase, remove_phase", () => {
  it("the first phase takes the place of the empty one a new arc is shown with", () => {
    const first = taken(arc(), "add_phase", raids);
    expect(phases(first)).toEqual([raids]);
    expect(first.line).toBe("Added phase 1: The raids.");
    // the same when the person had clicked into the empty phase and left it empty
    expect(phases(taken(arc({ phases: [{ title: "", text: "" }] }), "add_phase", raids))).toEqual([raids]);
    // a phase somebody wrote in stays
    expect(phases(taken(arc({ phases: [{ title: "Mine", text: "" }] }), "add_phase", raids))).toEqual([{ title: "Mine", text: "" }, raids]);
  });

  it("a phase is added after the last, or before the one at a number", () => {
    const two = taken(arc({ phases: [raids] }), "add_phase", { ...siege, days: 5 });
    expect(phases(two)).toEqual([raids, { ...siege, days: 5 }]);
    expect(two.line).toBe("Added phase 2: The siege.");
    const before = taken(two, "add_phase", { title: "The warning", text: "Scouts report movement.", at: 1 });
    expect(phases(before).map((phase) => phase.title)).toEqual(["The warning", "The raids", "The siege"]);
    expect(before.line).toBe("Added phase 1: The warning.");
    expect(why(two, "add_phase", { ...raids, at: 4 })).toEqual(["at: a number from 1 to 3, or left out for the last phase."]);
  });

  it("comes whole when the Writer has it whole: what it pays and what it puts into the world", () => {
    const whole = taken(arc(), "add_phase", { ...raids, count: 30, counts: "raiders defeated", rewards: [{ kind: "credits", count: 500, name: "credits" }], world: [{ ...guards, attackable: true, wander: false }] }, LISTS);
    // as the form keeps them: credits have no name, a switch that is off is not written
    expect(phases(whole)).toEqual([{ ...raids, count: 30, counts: "raiders defeated", rewards: [{ kind: "credits", count: 500 }], world: [{ ...guards, attackable: true }] }]);
    expect(arcProblems({ ...whole, data: whole.data })).toEqual([]);
  });

  it("is held to the form's rules, and a refused phase is not in the form", () => {
    expect(why(arc(), "add_phase", { title: "x".repeat(81), text: "" })).toEqual([`Phase 1: the title: one line of up to ${CONTENT_FORM.limits.phaseTitle} characters.`, "Phase 1: say what is true while it runs."]);
    expect(why(arc({ phases: [raids] }), "add_phase", { ...siege, count: 30 })).toEqual(["Phase 2: say what is counted."]);
    expect(why(arc({ phases: [raids] }), "add_phase", { ...siege, world: [{ kind: "npc", planet: "tatooine", x: 1, z: 2 }] })).toEqual(["Phase 2, world change 1: name the creature, or choose a cast member."]);
    expect(why(arc({ phases: [raids] }), "add_phase", { ...siege, rewards: [{ kind: "xp", name: "combat_general" }] })).toEqual(["Phase 2, reward 1: experience needs an amount."]);
    expect(why(arc({ phases: [raids] }), "add_phase", { ...siege, rewards: "credits" })).toEqual(["rewards: a list of rewards, each with its kind."]);
    const full = arc({ phases: Array.from({ length: CONTENT_FORM.limits.phases }, () => raids) });
    expect(why(full, "add_phase", siege)).toEqual([`An arc has up to ${CONTENT_FORM.limits.phases} phases, and this one has them.`]);
  });

  it("is not refused for what another phase lacked before the call", () => {
    const lacking = arc({ phases: [{ title: "The raids", text: "" }] });
    expect(phases(taken(lacking, "add_phase", siege))).toHaveLength(2);
    expect(phases(taken(lacking, "change_phase", { phase: 1, title: "The first raids" }))).toEqual([{ title: "The first raids", text: "" }]);
    // what the call itself made wrong is refused
    expect(why(lacking, "change_phase", { phase: 1, days: -1 })).toEqual([`Phase 1: days: a number above 0, up to ${CONTENT_FORM.limits.phaseDays}.`]);
  });

  it("a phase's own fields change, and only they", () => {
    const start = arc({ phases: [{ ...raids, days: 3, count: 30, counts: "raiders defeated", atLeastDays: 1, rewards: [{ kind: "credits", count: 500 }], world: [guards] }, siege] });
    const changed = taken(start, "change_phase", { phase: 1, title: "The first raids", days: 4 });
    expect(phases(changed)[0]).toEqual({ ...raids, title: "The first raids", days: 4, count: 30, counts: "raiders defeated", atLeastDays: 1, rewards: [{ kind: "credits", count: 500 }], world: [guards] });
    expect(phases(changed)[1]).toEqual(siege);
    expect(changed.line).toBe("Changed phase 1: its title and when it ends.");
    expect(taken(start, "change_phase", { phase: 2, text: "The road is closed." }).line).toBe("Changed phase 2: its text.");
    // a rule taken out: the count takes what is counted and "not before" with it
    const out = taken(start, "change_phase", { phase: 1, remove: ["count"] });
    expect(phases(out)[0]).toEqual({ ...raids, days: 3, rewards: [{ kind: "credits", count: 500 }], world: [guards] });
    expect(out.line).toBe("Changed phase 1: when it ends.");
  });

  it("names a phase by its number, and says when there is none", () => {
    const two = arc({ phases: [raids, siege] });
    expect(why(two, "change_phase", { phase: 3, title: "The relief" })).toEqual(["There is no phase 3: there are 2."]);
    expect(why(two, "change_phase", { phase: 0, title: "The relief" })).toEqual(["Give the phase by its number in the form read back: 1 is the first."]);
    expect(why(two, "change_phase", { phase: "1", title: "The relief" })).toEqual(["Give the phase by its number in the form read back: 1 is the first."]);
    expect(why(arc(), "change_phase", { phase: 1, title: "The relief" })).toEqual(["The arc has no phase yet: add one with add_phase."]);
    expect(why(two, "change_phase", { phase: 1 })).toEqual(["Nothing to change: give at least one of title, text, days, count, counts, atLeastDays, until, stories, countBy, or name a rule in remove."]);
    expect(why(two, "change_phase", { phase: 1, days: 2, remove: ["days"] })).toEqual(["days: given and named in remove. Do one of the two."]);
    expect(why(two, "change_phase", { phase: 1, remove: ["title"] })).toEqual(["remove: a list of days, count, atLeastDays, until, stories, countBy."]);
    expect(why(two, "change_phase", { phase: 1, rewards: [] })[0]).toMatch(/^rewards: not something change_phase takes/);
  });

  it("a phase is removed with its rows, and an arc keeps one", () => {
    const start = arc({ phases: [{ ...raids, world: [guards] }, siege] });
    const one = taken(start, "remove_phase", { phase: 1 });
    expect(phases(one)).toEqual([siege]);
    expect(one.line).toBe("Removed phase 1: The raids.");
    expect(why(one, "remove_phase", { phase: 1 })).toEqual(["An arc keeps at least one phase, and this is its only one: change it with change_phase."]);
    expect(why(start, "remove_phase", { phase: 5 })).toEqual(["There is no phase 5: there are 2."]);
  });

  it("only the last phase gives an outcome, and only on a rule it has: what no longer fits goes with the change", () => {
    const outcomes = [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }];
    const start = arc({ phases: [raids, { ...siege, days: 5, count: 30, counts: "raiders defeated", onTime: "fell", onCount: "held" }], outcomes });
    // a phase after it: it is no longer the last
    const more = taken(start, "add_phase", { title: "The relief", text: "Help comes." });
    expect(phases(more)[1]).toEqual({ ...siege, days: 5, count: 30, counts: "raiders defeated" });
    // its days go: so does the outcome on its days
    expect(phases(taken(start, "change_phase", { phase: 2, remove: ["days"] }))[1]).toEqual({ ...siege, count: 30, counts: "raiders defeated", onCount: "held" });
    // the last phase goes: the one before it gives nothing yet
    expect(phases(taken(start, "remove_phase", { phase: 2 }))).toEqual([raids]);
    expect(arcProblems({ ...more, data: more.data })).toEqual([]);
  });
});

describe("add_world_change, change_world_change, remove_world_change", () => {
  const start = arc({ phases: [raids, { ...siege, world: [guards] }] });

  it("a world change is added to the phase named, after the ones it has", () => {
    const added = taken(start, "add_world_change", { phase: 2, kind: "weather", planet: "tatooine", weather: "severe" });
    expect(phases(added)[1]?.world).toEqual([guards, { kind: "weather", planet: "tatooine", weather: "severe" }]);
    expect(added.line).toBe("Added a world change to phase 2: the weather.");
    expect(taken(start, "add_world_change", { phase: 1, ...guards }).line).toBe("Added a world change to phase 1: characters.");
    expect(taken(start, "add_world_change", { phase: 1, kind: "gcw", side: "rebel", points: 500, region: "gcw_region_tatooine_9" }).line).toBe("Added a world change to phase 1: a push on the war score.");
  });

  it("is held to the form's rules for its kind", () => {
    expect(why(start, "add_world_change", { phase: 1, kind: "npc", planet: "tatooine", x: 1, z: 2, mobile: "Tusken Raider" })).toEqual(["Phase 1, world change 1: the creature: lower-case letters, digits and _, such as tusken_raider."]);
    expect(why(start, "add_world_change", { phase: 2, kind: "weather", planet: "tatooine", weather: "severe", x: 5 })).toEqual(["Phase 2, world change 2: x is not for the weather: it is the whole planet's."]);
    expect(why(start, "add_world_change", { phase: 1, kind: "volcano", planet: "tatooine" })).toEqual(["Phase 1, world change 1: choose what is put into the world."]);
    expect(why(start, "add_world_change", { phase: 1, kind: "lair", planet: "tatooine", x: 1, z: 2, lair: "bantha_herd" })).toEqual([`Phase 1, world change 1: give the level, from 1 to ${CONTENT_FORM.limits.level}.`]);
    expect(why(start, "add_world_change", { phase: 3, ...guards })).toEqual(["There is no phase 3: there are 2."]);
    expect(why(start, "add_world_change", { phase: 1, ...guards, onMap: { name: "Raiders", category: "camp" } })[0]).toMatch(/^onMap: not something add_world_change takes/);
    const full = arc({ phases: [{ ...raids, world: Array.from({ length: CONTENT_FORM.limits.worldChanges }, () => guards) }] });
    expect(why(full, "add_world_change", { phase: 1, ...guards })).toEqual([`A phase has up to ${CONTENT_FORM.limits.worldChanges} world changes, and phase 1 has them.`]);
  });

  it("one world change changes: what is given, and what is named to go", () => {
    const moved = taken(start, "change_world_change", { phase: 2, change: 1, planet: "naboo", x: -100, remove: ["count"] }, LISTS);
    expect(phases(moved)[1]?.world).toEqual([{ kind: "npc", planet: "naboo", x: -100, z: 20, mobile: "tusken_raider" }]);
    expect(moved.line).toBe("Changed world change 1 of phase 2.");
    expect(why(start, "change_world_change", { phase: 2, change: 1, count: 99 })).toEqual([`Phase 2, world change 1: how many: a whole number from 1 to ${CONTENT_FORM.limits.worldCount}.`]);
    expect(why(start, "change_world_change", { phase: 2, change: 1, planet: "hoth" }, LISTS)).toEqual(["Phase 2, world change 1: this game has no planet hoth. It has: naboo, tatooine."]);
    expect(why(start, "change_world_change", { phase: 2, change: 2, count: 2 })).toEqual(["There is no world change 2 in phase 2: there is 1."]);
    expect(why(start, "change_world_change", { phase: 1, change: 1, count: 2 })).toEqual(["Phase 1 has no world change yet: add one with add_world_change."]);
    expect(why(start, "change_world_change", { phase: 2, change: 1 })[0]).toMatch(/^Nothing to change: give at least one of kind, planet, /);
    expect(why(start, "change_world_change", { phase: 2, change: 1, remove: ["kind"] })[0]).toMatch(/^remove: a list of planet, x, z, /);
  });

  it("another kind starts the world change again with its place, and chooses nothing for the Writer", () => {
    // the form's own select starts a push on the war score with a side: the Writer has to name it
    expect(why(start, "change_world_change", { phase: 2, change: 1, kind: "gcw", points: 500, region: "gcw_region_tatooine_9" })).toEqual(["Phase 2, world change 1: choose the side that gains."]);
    const lair = taken(start, "change_world_change", { phase: 2, change: 1, kind: "lair", lair: "bantha_herd", level: 20 });
    expect(phases(lair)[1]?.world).toEqual([{ kind: "lair", planet: "tatooine", x: 10, z: 20, lair: "bantha_herd", level: 20 }]);
    expect(why(start, "change_world_change", { phase: 2, change: 1, kind: "weather" })).toEqual(["Phase 2, world change 1: choose the weather."]);
  });

  it("a world change is removed, and the phase is left with no empty list", () => {
    const none = taken(start, "remove_world_change", { phase: 2, change: 1 });
    expect(phases(none)[1]).toEqual(siege);
    expect(none.line).toBe("Removed world change 1 of phase 2.");
    expect(why(none, "remove_world_change", { phase: 2, change: 1 })).toEqual(["Phase 2 has no world change yet: add one with add_world_change."]);
  });
});

describe("set_rewards", () => {
  const start = arc({ phases: [{ ...raids, rewards: [{ kind: "credits", count: 100 }] }, siege] });

  it("sets what a phase pays, the whole list, and [] takes it out", () => {
    const paid = taken(start, "set_rewards", { phase: 1, rewards: [{ kind: "credits", count: 500 }, { kind: "static_item", name: "item_tusken_trophy", count: 1 }] });
    expect(phases(paid)[0]?.rewards).toEqual([{ kind: "credits", count: 500 }, { kind: "static_item", name: "item_tusken_trophy", count: 1 }]);
    expect(paid.line).toBe("Set what phase 1 pays: 2 rewards.");
    expect(taken(start, "set_rewards", { phase: 2, rewards: [{ kind: "buff", name: "banner_buff", count: 3 }] }).line).toBe("Set what phase 2 pays: 1 reward.");
    const nothing = taken(start, "set_rewards", { phase: 1, rewards: [] });
    expect(phases(nothing)[0]).toEqual(raids);
    expect(nothing.line).toBe("Phase 1 pays nothing now.");
  });

  it("is held to the form's rules", () => {
    expect(why(start, "set_rewards", { phase: 1, rewards: [{ kind: "credits" }] })).toEqual(["Phase 1, reward 1: credits need an amount."]);
    expect(why(start, "set_rewards", { phase: 1, rewards: [{ kind: "static_item", name: "Tusken Trophy" }] })).toEqual(["Phase 1, reward 1: the item is a name of the game's, with no spaces."]);
    expect(why(start, "set_rewards", { phase: 1, rewards: Array.from({ length: CONTENT_FORM.limits.rewards + 1 }, () => ({ kind: "credits", count: 1 })) })).toEqual([`Phase 1: at most ${CONTENT_FORM.limits.rewards} rewards.`]);
    expect(why(start, "set_rewards", { phase: 1 })).toEqual(["rewards: the whole list of what the phase pays, each with its kind; [] for nothing."]);
    expect(why(start, "set_rewards", { phase: 4, rewards: [] })).toEqual(["There is no phase 4: there are 2."]);
  });
});

describe("set_arc_plan", () => {
  const outcomes = [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }];
  const start = arc({ phases: [raids, { ...siege, days: 5, count: 30, counts: "raiders defeated" }] });

  it("sets how the arc can end, and what its last phase gives", () => {
    const planned = taken(start, "set_arc_plan", { outcomes, onTime: "fell", onCount: "held" });
    expect(detailsOf(planned.data).outcomes).toEqual(outcomes);
    expect(phases(planned)[1]).toMatchObject({ onTime: "fell", onCount: "held" });
    expect(planned.line).toBe("Set how it can end.");
    expect(arcProblems({ ...planned, data: planned.data })).toEqual([]);
    // an outcome that goes is no longer what the last phase gives
    const fewer = taken(planned, "set_arc_plan", { outcomes: [outcomes[0], { id: "burned", label: "Anchorhead burned" }] });
    expect(phases(fewer)[1]).toMatchObject({ onCount: "held" });
    expect(phases(fewer)[1]).not.toHaveProperty("onTime");
    // what the last phase gives, alone
    expect(phases(taken(planned, "set_arc_plan", { onTime: "held" }))[1]).toMatchObject({ onTime: "held", onCount: "held" });
    expect(phases(taken(planned, "set_arc_plan", { clear: ["onCount"] }))[1]).not.toHaveProperty("onCount");
    const cleared = taken(planned, "set_arc_plan", { clear: ["outcomes"] });
    expect(detailsOf(cleared.data)).toEqual({ phases: phases(start) });
    expect(cleared.line).toBe("Took out how it can end.");
  });

  it("refuses an outcome the arc does not have, and one on a rule the last phase does not have", () => {
    expect(why(start, "set_arc_plan", { outcomes, onTime: "lost" })).toEqual(["onTime: lost is not one of the arc's outcomes (held, fell)."]);
    expect(why(start, "set_arc_plan", { onTime: "held" })).toEqual(["onTime: held is not one of the arc's outcomes: it names none yet. Give outcomes in the same call."]);
    expect(why(start, "set_arc_plan", { outcomes, onFact: "held" })).toEqual(["Phase 2: it cannot end on its fact of the game: it has none."]);
    expect(why(arc(), "set_arc_plan", { outcomes, onTime: "held" })).toEqual(["The arc has no phase yet: what its last phase gives is set once it has one."]);
    expect(why(start, "set_arc_plan", { outcomes: [outcomes[0]] })).toEqual([`How it can end: ${CONTENT_FORM.limits.outcomesMin} to ${CONTENT_FORM.limits.outcomesMax} outcomes, or none.`]);
    expect(why(start, "set_arc_plan", { outcomes: [outcomes[0], { id: "held", label: "Held again" }] })).toEqual(["Outcome 2: the same as another outcome."]);
  });

  it("sets when it runs, with nothing empty kept, and takes it out again", () => {
    const run = taken(start, "set_arc_plan", { schedule: { maxDays: 30, players: { min: 5, minutes: 10 }, notWith: [], endsWithEvent: false } });
    expect(detailsOf(run.data).schedule).toEqual({ maxDays: 30, players: { min: 5, minutes: 10 } });
    expect(run.line).toBe("Set when it runs.");
    expect(why(start, "set_arc_plan", { schedule: { maxDays: 0 } })).toEqual([`When it runs: at most days: a whole number from 1 to ${CONTENT_FORM.limits.scheduleMaxDays}.`]);
    expect(why(start, "set_arc_plan", { schedule: "weekends" })).toEqual(["schedule: an object with its fields."]);
    const out = taken(run, "set_arc_plan", { clear: ["schedule"] });
    expect(detailsOf(out.data)).toEqual({ phases: phases(start) });
    expect(out.line).toBe("Took out when it runs.");
    expect(taken(start, "set_arc_plan", { outcomes, schedule: { maxDays: 30 } }).line).toBe("Set how it can end and when it runs.");
  });

  it("sets the resource market an arc starts from: such an arc has no schedule and no dates", () => {
    const market = taken(start, "set_arc_plan", { pattern: { classes: ["iron_kammris"], planet: "tatooine", rare: false } }, LISTS);
    expect(detailsOf(market.data).pattern).toEqual({ classes: ["iron_kammris"], planet: "tatooine" });
    expect(market.line).toBe("Set the resource market it starts from.");
    const dated = { ...start, starts: "2027-03-01T18:00" };
    expect(why(dated, "set_arc_plan", { pattern: { classes: ["iron_kammris"] } })).toEqual(["Resource market: an arc started from the resource market has no schedule and no dates: each draft gets its own."]);
    expect(why(start, "set_arc_plan", { pattern: { classes: [] } })).toEqual(["Resource market: choose at least one resource class."]);
    expect(why(start, "set_arc_plan", { pattern: { classes: ["iron_kammris"], planet: "hoth" } }, LISTS)).toEqual(["Resource market: this game has no planet hoth. It has: naboo, tatooine."]);
    expect(taken(market, "set_arc_plan", { clear: ["pattern"] }).line).toBe("Took out the resource market it starts from.");
  });

  it("says when a call sets nothing, or sets and clears the same", () => {
    expect(why(start, "set_arc_plan", {})).toEqual(["Nothing to set: give at least one of outcomes, onTime, onCount, onFact, schedule, pattern, or name one in clear."]);
    expect(why(start, "set_arc_plan", { outcomes, clear: ["outcomes"] })).toEqual(["outcomes: given and named in clear. Do one of the two."]);
    expect(why(start, "set_arc_plan", { clear: ["phases"] })).toEqual(["clear: a list of outcomes, onTime, onCount, onFact, schedule, pattern."]);
    expect(why(start, "set_arc_plan", { audience: "everyone" })[0]).toMatch(/^audience: not something set_arc_plan takes/);
  });
});

describe("an arc built call by call", () => {
  const outcomes = [{ id: "held", label: "Anchorhead held" }, { id: "fell", label: "Anchorhead fell" }];
  const CALLS: Array<[string, Json]> = [
    ["add_phase", { ...raids, days: 3 }],
    ["add_phase", { ...siege, days: 5, count: 30, counts: "raiders defeated by anyone" }],
    ["add_world_change", { phase: 1, ...guards }],
    ["add_world_change", { phase: 2, kind: "weather", planet: "tatooine", weather: "severe" }],
    ["set_rewards", { phase: 2, rewards: [{ kind: "credits", count: 500 }] }],
    ["set_arc_plan", { outcomes, onTime: "fell", onCount: "held", schedule: { maxDays: 30 } }],
  ];
  const ok: FormCheck = { ok: true, problems: [] };

  /** The calls run as the page runs them: through `applied`, and into the form's state with the tool's own line. */
  async function run(check: (draft: LoreDraft) => Promise<FormCheck>, calls = CALLS): Promise<FormState> {
    let state = asked(started(arc()));
    for (const [name, args] of calls) {
      const done = await applied({ now: () => state.draft, build: (draft): Built<LoreDraft> => arcTool(name, draft, args, LISTS), check });
      if (done.ok) state = written(state, done.draft, done.line ?? "");
    }
    return state;
  }

  it("is an arc the form's rules and the service's check of its shape take, with a line for each call", async () => {
    const state = await run(async () => ok);
    expect(state.steps.map((step) => step.line)).toEqual([
      "Added phase 1: The raids.",
      "Added phase 2: The siege.",
      "Added a world change to phase 1: characters.",
      "Added a world change to phase 2: the weather.",
      "Set what phase 2 pays: 1 reward.",
      "Set how it can end and when it runs.",
    ]);
    expect(arcProblems({ ...state.draft, data: state.draft.data })).toEqual([]);
    const entry = entryOf(state.draft);
    expect(() => checkContent({ ...entry, data: entry.data }, "the-raids-0001")).not.toThrow();
    expect(entry.data).toEqual({
      phases: [
        { ...raids, days: 3, world: [guards] },
        { ...siege, days: 5, count: 30, counts: "raiders defeated by anyone", world: [{ kind: "weather", planet: "tatooine", weather: "severe" }], rewards: [{ kind: "credits", count: 500 }], onTime: "fell", onCount: "held" },
      ],
      outcomes,
      schedule: { maxDays: 30 },
    });
    // each row the Writer set is marked, by itself
    expect(Object.keys(state.marks).sort()).toEqual(["data.outcomes", "data.phases.0", "data.phases.0.world.0", "data.phases.1", "data.phases.1.rewards", "data.phases.1.world.0", "data.schedule"]);
    // and the Writer reads the rows back by the numbers it names them with
    expect(readBack(state.draft).phases).toContain("phase 2: The siege");
    expect(didAnswer(state.draft, "Set what phase 2 pays: 1 reward.", ok).split("\n")[0]).toBe("Set what phase 2 pays: 1 reward. Nothing was saved: the person saves.");
  });

  it("one call is taken back and the others stay; the whole request is taken back to the empty form", async () => {
    const state = await run(async () => ok);
    const noPay = undone(state, 5);
    expect((detailsOf(noPay.draft.data).phases as Json[])[1]).not.toHaveProperty("rewards");
    expect((detailsOf(noPay.draft.data).phases as Json[])[1]).toMatchObject({ onTime: "fell", world: [{ kind: "weather" }] });
    expect(undoneTurn(state).draft).toEqual(arc());
  });

  it("a call the service's check refuses is not in the form, and the next call goes on from the form as it is", async () => {
    // the game has no such creature: only the service can say so
    const check = async (draft: LoreDraft): Promise<FormCheck> => (draft.data.includes("tusken_raidr") ? { ok: false, problems: ['data.phases[0].world[0].mobile: the game has no creature "tusken_raidr" (close: tusken_raider)'] } : ok);
    const calls: Array<[string, Json]> = [CALLS[0] as [string, Json], ["add_world_change", { phase: 1, ...guards, mobile: "tusken_raidr" }], ["add_world_change", { phase: 1, ...guards }]];
    const refusedCall = await applied({ now: () => taken(arc(), "add_phase", raids), build: (draft): Built<LoreDraft> => arcTool("add_world_change", draft, { phase: 1, ...guards, mobile: "tusken_raidr" }, LISTS), check });
    expect(refusedCall).toEqual({ ok: false, problems: ['data.phases[0].world[0].mobile: the game has no creature "tusken_raidr" (close: tusken_raider)'] });
    expect(refusedLine(refusedCall.ok ? [] : refusedCall.problems)).toBe('Refused: data.phases[0].world[0].mobile: the game has no creature "tusken_raidr" (close: tusken_raider).');
    const state = await run(check, calls);
    expect(state.steps.map((step) => step.line)).toEqual(["Added phase 1: The raids.", "Added a world change to phase 1: characters."]);
    expect((detailsOf(state.draft.data).phases as Json[])[0]?.world).toEqual([guards]);
  });
});
