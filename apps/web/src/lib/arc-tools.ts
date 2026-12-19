// The form tools of an arc (#433): what the Writer may do to an arc's phases, what a phase pays and puts into the
// world, how the arc can end, when it runs and the resource market it starts from. They run in the page, on the
// form's own state, and save nothing; lib/form-tools.ts says what every form tool does and `applied` there does it.
//
//   add_phase, change_phase, remove_phase                          a phase's own fields: its words and when it ends
//   add_world_change, change_world_change, remove_world_change     one row of what a phase puts into the world
//   set_rewards                                                    what a phase pays, the whole list
//   set_arc_plan                                                   how it can end and what the last phase gives, when it runs, the resource market
//
// A phase and a world change are named by their number in the form read back: 1 is the first. Each function here
// builds the arc that would result with the change functions a person's click goes through (lib/form-changes.ts,
// lib/schedule.ts) and holds what the call set to the arc form's own rules (lib/arc-form.ts): the form given is
// not changed. A call is refused for what it made wrong, not for what the arc lacked before it.
//
// The arguments are cut from the service's own description of an arc (packages/core/content-form.ts, written here
// as content-form.generated.ts): no limit and no list of choices is written in this file.
// Tested in packages/web/arc-tools.test.ts.
import type { ArcOutcome, ArcPhase, ArcReward, WorldSpec } from "./arc-fields";
import { arcProblems, type ArcProblem } from "./arc-form";
import { CONTENT_FORM } from "./content-form.generated";
import { dataOf, detailsOf, freshWorld, outcomesChanged, outcomesOf, patternChanged, patternSet, phaseAdded, phaseChanged, phaseRemoved, phaseTidied, rewardChanged, withPhases, worldChanged, worldTidied, type Details } from "./form-changes";
import type { LoreDraft } from "./form-state";
import type { Built, FormLists, FormTool } from "./form-tools";
import type { Pattern } from "./arcs";
import { writeSchedule, type ScheduleForm } from "./schedule";

/** What this server can list for an arc, when it could: a value outside a list is refused, and the Writer is given the list. */
export interface ArcLists extends FormLists {
  /** The war score's regions, as the game names them. */
  regions?: readonly string[];
  /** The game's own words for a region, where the server could read them: "Tatooine Bestine" for gcw_region_tatooine_9. */
  regionLabels?: Readonly<Record<string, string | undefined>>;
  /** The classes this game makes resource types of. */
  classes?: readonly string[];
}

type Json = Record<string, unknown>;
type Args = Record<string, unknown>;

const L = CONTENT_FORM.limits;
const ARC: Json = CONTENT_FORM.schema.arc;
const PHASE_ITEM: Json = CONTENT_FORM.schema.arc.phases.items;
const PHASE: Json = CONTENT_FORM.schema.arc.phases.items.properties;
const WORLD_ITEM: Json = CONTENT_FORM.schema.arc.phases.items.properties.world.items;
const WORLD: Json = CONTENT_FORM.schema.arc.phases.items.properties.world.items.properties;

/** What the last phase gives: set with how the arc can end (set_arc_plan), as the form has it in one section. */
const GIVES = ["onTime", "onCount", "onFact"] as const;
/** The rule each of them answers: an outcome on its days needs days. */
const GIVEN_ON = { onTime: "days", onCount: "count", onFact: "until" } as const;

/** A phase's own fields: its words and when it ends. What it pays and puts into the world have tools of their own. */
const PHASE_OWN = Object.keys(PHASE).filter((name) => name !== "rewards" && name !== "world" && !(GIVES as readonly string[]).includes(name));
/** The ones a phase can be without. What is counted goes with the count. */
const PHASE_OPTIONAL = PHASE_OWN.filter((name) => !(PHASE_ITEM.required as readonly string[]).includes(name) && name !== "counts");
/** A world change's fields the form has a control for: the place on the planetary map has none. */
const WORLD_FIELDS = Object.keys(WORLD).filter((name) => name !== "onMap");
const WORLD_OPTIONAL = WORLD_FIELDS.filter((name) => !(WORLD_ITEM.required as readonly string[]).includes(name));
/** What set_arc_plan can take out again. */
const PLAN_PARTS = ["outcomes", ...GIVES, "schedule", "pattern"] as const;

export const ARC_TOOLS = ["add_phase", "change_phase", "remove_phase", "add_world_change", "change_world_change", "remove_world_change", "set_rewards", "set_arc_plan"] as const;
export type ArcTool = (typeof ARC_TOOLS)[number];

export const isArcTool = (name: string): name is ArcTool => (ARC_TOOLS as readonly string[]).includes(name);

// ---------------------------------------------------------------- the tools as the Writer is offered them

const SAVES = "Saves nothing: the person reads the form, edits it and saves it. Answers with the form read back, or with what was refused and why; a refused call changes nothing.";

const pick = (from: Json, names: readonly string[]): Json => Object.fromEntries(names.map((name) => [name, from[name]]));
/** A name's schema with this server's list as its choices, when the game gave one. */
const chosen = (schema: unknown, choices: readonly string[] | undefined): unknown => (choices?.length ? { ...(schema as Json), enum: [...choices] } : schema);
const numbered = (most: number, description: string): Json => ({ type: "integer", minimum: 1, maximum: most, description });
const names = (choices: readonly string[], description: string): Json => ({ type: "array", minItems: 1, items: { type: "string", enum: [...choices] }, description });
const tool = (name: ArcTool, description: string, required: readonly string[], properties: Json, more: Json = {}): FormTool => ({ name, description: `${description} ${SAVES}`, parameters: { type: "object", additionalProperties: false, required: [...required], ...more, properties } });

function worldFields(lists: ArcLists): Json {
  // a region's name says little: the game's own words for each go with the choices
  const labelled = (lists.regions ?? []).flatMap((name) => (lists.regionLabels?.[name] ? [`${name} is ${lists.regionLabels[name]}`] : []));
  const region = chosen(WORLD.region, lists.regions) as Json;
  return { ...pick(WORLD, WORLD_FIELDS), planet: chosen(WORLD.planet, lists.planets), region: labelled.length ? { ...region, description: `${String(region.description)} On this server: ${labelled.join("; ")}.` } : region };
}

function phaseFields(lists: ArcLists): Json {
  const until = PHASE.until as Json;
  const untilFields = until.properties as Json;
  return { ...pick(PHASE, PHASE_OWN), until: { ...until, properties: { ...untilFields, planet: chosen(untilFields.planet, lists.planets) } } };
}

/** The arc's form tools, with this server's planets and war regions as the choices where a field names one. */
export function arcTools(lists: ArcLists = {}): FormTool[] {
  const phase = numbered(L.phases, "The phase's number in the form read back: 1 is the first.");
  const change = numbered(L.worldChanges, "The world change's number within its phase, in the form read back: 1 is the first.");
  const own = phaseFields(lists);
  const world = worldFields(lists);
  const pattern = ARC.pattern as Json;
  const patternFields = pattern.properties as Json;
  return [
    tool(
      "add_phase",
      "Adds a phase to the arc in the form: its title, its text and when it ends, and, when you have them, what it pays (rewards) and puts into the world (world). Give `at` to put it before the phase now at that number; left out, it is the last phase. What the last phase gives is set with set_arc_plan.",
      PHASE_ITEM.required as readonly string[],
      { ...own, rewards: PHASE.rewards, world: { ...(PHASE.world as Json), items: { ...WORLD_ITEM, properties: world } }, at: numbered(L.phases, "Its number: the phase now at that number and the ones after it move down. Left out: after the last.") },
    ),
    tool("change_phase", "Changes a phase's own fields: its title, its text and when it ends. Give only what changes; name in `remove` a rule it should no longer have. Its rewards and world changes have their own tools.", ["phase"], { phase, ...own, remove: names(PHASE_OPTIONAL, "Rules of the phase to take out. The count takes what is counted with it.") }, { minProperties: 2 }),
    tool("remove_phase", "Removes a phase with what it pays and puts into the world. The phases after it move up. An arc keeps at least one phase.", ["phase"], { phase }),
    tool("add_world_change", "Adds one thing a phase puts into the world while it runs: characters, an object, a lair, a planet's weather or a push on the war score. Look a creature, an item and a place up in the game first.", ["phase", ...(WORLD_ITEM.required as readonly string[])], { phase, ...world }),
    tool("change_world_change", "Changes one world change of a phase. Give only what changes; name in `remove` a field it should no longer have. Another kind starts it again with its place.", ["phase", "change"], { phase, change, ...world, remove: names(WORLD_OPTIONAL, "Fields of the world change to take out.") }, { minProperties: 3 }),
    tool("remove_world_change", "Removes one world change of a phase. The ones after it move up.", ["phase", "change"], { phase, change }),
    tool("set_rewards", "Sets what a phase pays everyone who took part in it: the whole list, replacing what it paid. [] for nothing.", ["phase", "rewards"], { phase, rewards: PHASE.rewards }),
    tool(
      "set_arc_plan",
      "Sets how the arc can end (outcomes, and which of them its last phase gives when it ends on its days, its count or its fact of the game), when it runs (schedule) and the resource market it starts from (pattern). Each one given replaces the whole of what the form held for it; one not given is left as it is; name in `clear` what the arc should no longer have.",
      [],
      {
        outcomes: ARC.outcomes,
        ...pick(PHASE, GIVES),
        schedule: ARC.schedule,
        pattern: { ...pattern, properties: { ...patternFields, planet: chosen(patternFields.planet, lists.planets) } },
        clear: names(PLAN_PARTS, "What to take out of the arc."),
      },
      { minProperties: 1 },
    ),
  ];
}

// ---------------------------------------------------------------- the arc in the form, and the form's own rules

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isRecords = (value: unknown): value is Json[] => Array.isArray(value) && value.every(isRecord);

const refused = (...problems: string[]): Built<LoreDraft> => ({ ok: false, problems });

/** A phase nobody has written anything in: the one the form shows for an arc that has none. */
function blank(phase: ArcPhase): boolean {
  const { title, text, ...more } = phaseTidied(phase);
  return !String(title ?? "").trim() && !String(text ?? "").trim() && !Object.keys(more).length;
}

/** The arc's phases as they are written, and its other details. An arc whose one phase is blank has none yet. */
function arcOf(draft: LoreDraft): { rest: Details; phases: ArcPhase[] } {
  const { phases, ...rest } = detailsOf(draft.data);
  const rows = Array.isArray(phases) ? (phases.filter(isRecord) as unknown as ArcPhase[]) : [];
  const only = rows.length === 1 ? rows[0] : undefined;
  return { rest, phases: only && blank(only) ? [] : rows };
}

function withArc(draft: LoreDraft, rest: Details, phases: readonly ArcPhase[]): LoreDraft {
  const details = phases.length ? withPhases(rest, phases) : rest;
  return { ...draft, data: Object.keys(details).length ? dataOf(details) : "" };
}

/** Only the last phase gives an outcome, and only on a rule it has: what no longer fits goes, as a removed outcome's does. */
function gives(phases: readonly ArcPhase[]): ArcPhase[] {
  return phases.map((phase, i) => {
    const next = { ...phase };
    for (const key of GIVES) if (i !== phases.length - 1 || next[GIVEN_ON[key]] === undefined) delete next[key];
    return next;
  });
}

/** The arguments that are no argument of the tool. */
function strangers(name: ArcTool, args: Args, allowed: readonly string[]): string[] {
  return Object.keys(args)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${key}: not something ${name} takes. It takes: ${allowed.join(", ")}.`);
}

/** A row's place in its list from the number the Writer gave, or why there is no such row. */
function rowAt(value: unknown, rows: number, what: string, none: string, where = ""): number | string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return `Give the ${what} by its number in the form read back: 1 is the first.`;
  if (!rows) return none;
  return value > rows ? `There is no ${what} ${value}${where}: there ${rows === 1 ? "is" : "are"} ${rows}.` : value - 1;
}

/** A planet this server does not have, where the game listed its planets: the form's own select offers no other. */
function strangePlanets(lists: ArcLists, ...named: Array<[where: string, planet: unknown]>): string[] {
  const has = lists.planets;
  if (!has?.length) return [];
  return named.filter(([, planet]) => typeof planet === "string" && planet !== "" && !has.includes(planet.trim().toLowerCase())).map(([where, planet]) => `${where}: this game has no planet ${String(planet)}. It has: ${has.join(", ")}.`);
}

const NO_PHASE = "The arc has no phase yet: add one with add_phase.";

/** The names a `remove` or `clear` list holds, or why it cannot be read. */
function listed(value: unknown, of: readonly string[], arg: string): string[] | string {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string" || !of.includes(one))) return `${arg}: a list of ${of.join(", ")}.`;
  return value as string[];
}

const problemKey = (problem: ArcProblem): string => `${problem.path}\n${problem.why}`;

/**
 * The arc form's own rules on what a call set: every problem of the rows that are the call's whole (`whole`), and
 * the problems the call made in the rows it changed (`changed`: there before the call, it is not the call's).
 * The entry's own three fields are set_fields' and not looked at.
 */
function rules(before: LoreDraft, next: LoreDraft, lists: ArcLists, o: { whole?: (path: string) => boolean; changed?: (path: string) => boolean }): string[] {
  const of = (draft: LoreDraft) => arcProblems({ title: "-", summary: "-", text: "-", data: draft.data || "{}", starts: draft.starts, ends: draft.ends, lists: { classes: lists.classes, regions: lists.regions } });
  const had = new Set(of(before).map(problemKey));
  return of(next)
    .filter((problem) => o.whole?.(problem.path) || ((problem.path === "data" || o.changed?.(problem.path)) && !had.has(problemKey(problem))))
    .map((problem) => `${problem.where}: ${problem.why}.`);
}

const under =
  (...prefixes: string[]) =>
  (path: string): boolean =>
    prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}.`));

const done = (draft: LoreDraft, problems: readonly string[], set: string, line: string): Built<LoreDraft> => (problems.length ? { ok: false, problems: [...problems] } : { ok: true, draft, set: [set], line });

const brief = (value: unknown): string => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > 60 ? `${text.slice(0, 60)}…` : text || "(no title)";
};

// ---------------------------------------------------------------- phases

function addPhase(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const { rest, phases } = arcOf(draft);
  const problems = strangers("add_phase", args, [...PHASE_OWN, "rewards", "world", "at"]);
  if (phases.length >= L.phases) problems.push(`An arc has up to ${L.phases} phases, and this one has them.`);
  const at = args.at === undefined ? phases.length : typeof args.at === "number" && Number.isInteger(args.at) && args.at >= 1 && args.at <= phases.length + 1 ? args.at - 1 : undefined;
  if (at === undefined) problems.push(`at: a number from 1 to ${phases.length + 1}, or left out for the last phase.`);
  if (args.world !== undefined && !isRecords(args.world)) problems.push("world: a list of world changes, each with its kind.");
  if (args.rewards !== undefined && !isRecords(args.rewards)) problems.push("rewards: a list of rewards, each with its kind.");
  if (problems.length || at === undefined) return refused(...problems);
  const phase = phaseTidied({
    ...(pick(args, PHASE_OWN.filter((name) => args[name] !== undefined)) as unknown as ArcPhase),
    ...(args.rewards ? { rewards: rewardsTidied(args.rewards as unknown as ArcReward[]) } : {}),
    ...(args.world ? { world: (args.world as unknown as WorldSpec[]).map(worldTidied) } : {}),
  });
  const next = withArc(draft, rest, gives(phaseAdded(phases, phase, at)));
  const where = `Phase ${at + 1}`;
  const planets = strangePlanets(lists, [where, phase.until?.kind === "resource" ? phase.until.planet : undefined], ...(phase.world ?? []).map((change, n): [string, unknown] => [`${where}, world change ${n + 1}`, change.planet]));
  return done(next, [...planets, ...rules(draft, next, lists, { whole: under(`data.phases.${at}`) })], "phase", `Added phase ${at + 1}: ${brief(phase.title)}.`);
}

/** How a person reads which of a phase's own fields a call changed. */
function phaseWords(changed: readonly string[]): string {
  const words = [...(changed.includes("title") ? ["its title"] : []), ...(changed.includes("text") ? ["its text"] : []), ...(changed.some((name) => name !== "title" && name !== "text") ? ["when it ends"] : [])];
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? "nothing");
}

function changePhase(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const { rest, phases } = arcOf(draft);
  const problems = strangers("change_phase", args, ["phase", ...PHASE_OWN, "remove"]);
  const i = rowAt(args.phase, phases.length, "phase", NO_PHASE);
  const out = listed(args.remove, PHASE_OPTIONAL, "remove");
  if (typeof i === "string") problems.push(i);
  if (typeof out === "string") problems.push(out);
  const given = PHASE_OWN.filter((name) => args[name] !== undefined);
  if (typeof out !== "string") {
    const both = out.filter((name) => given.includes(name));
    if (both.length) problems.push(`${both.join(", ")}: given and named in remove. Do one of the two.`);
    if (!given.length && !out.length) problems.push(`Nothing to change: give at least one of ${PHASE_OWN.join(", ")}, or name a rule in remove.`);
  }
  if (problems.length || typeof i === "string" || typeof out === "string") return refused(...problems);
  const patch = { ...pick(args, given), ...Object.fromEntries(out.map((name) => [name, undefined])) } as Partial<ArcPhase>;
  const next = withArc(draft, rest, gives(phaseChanged(phases, i, patch)));
  const planets = strangePlanets(lists, [`Phase ${i + 1}`, patch.until?.kind === "resource" ? patch.until.planet : undefined]);
  return done(next, [...planets, ...rules(draft, next, lists, { changed: under(`data.phases.${i}`) })], "phase", `Changed phase ${i + 1}: ${phaseWords([...given, ...out])}.`);
}

function removePhase(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const { rest, phases } = arcOf(draft);
  const problems = strangers("remove_phase", args, ["phase"]);
  const i = rowAt(args.phase, phases.length, "phase", NO_PHASE);
  if (typeof i === "string") problems.push(i);
  else if (phases.length < 2) problems.push("An arc keeps at least one phase, and this is its only one: change it with change_phase.");
  if (problems.length || typeof i === "string") return refused(...problems);
  const next = withArc(draft, rest, gives(phaseRemoved(phases, i)));
  return done(next, rules(draft, next, lists, {}), "phase", `Removed phase ${i + 1}: ${brief(phases[i]?.title)}.`);
}

// ---------------------------------------------------------------- what a phase puts into the world

/** A world change's kind, as a person reads it in a line. */
const WORLD_WORDS: Record<string, string> = { npc: "characters", object: "an object", lair: "a lair", weather: "the weather", gcw: "a push on the war score" };

function addWorldChange(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const { rest, phases } = arcOf(draft);
  const problems = strangers("add_world_change", args, ["phase", ...WORLD_FIELDS]);
  const i = rowAt(args.phase, phases.length, "phase", NO_PHASE);
  if (typeof i === "string") return refused(...problems, i);
  const world = phases[i]?.world ?? [];
  if (world.length >= L.worldChanges) problems.push(`A phase has up to ${L.worldChanges} world changes, and phase ${i + 1} has them.`);
  if (problems.length) return refused(...problems);
  const spec = worldTidied(pick(args, WORLD_FIELDS.filter((name) => args[name] !== undefined)) as unknown as WorldSpec);
  const next = withArc(draft, rest, phaseChanged(phases, i, { world: [...world, spec] }));
  const planets = strangePlanets(lists, [`Phase ${i + 1}, world change ${world.length + 1}`, spec.planet]);
  return done(next, [...planets, ...rules(draft, next, lists, { whole: under(`data.phases.${i}.world.${world.length}`) })], "world", `Added a world change to phase ${i + 1}: ${WORLD_WORDS[String(spec.kind)] ?? "of no kind"}.`);
}

/** The world change of a call that names one, or why there is none. */
function worldRow(name: ArcTool, draft: LoreDraft, args: Args, allowed: readonly string[]): { rest: Details; phases: ArcPhase[]; i: number; n: number; world: WorldSpec[] } | string[] {
  const { rest, phases } = arcOf(draft);
  const problems = strangers(name, args, allowed);
  const i = rowAt(args.phase, phases.length, "phase", NO_PHASE);
  if (typeof i === "string") return [...problems, i];
  const world = phases[i]?.world ?? [];
  const n = rowAt(args.change, world.length, "world change", `Phase ${i + 1} has no world change yet: add one with add_world_change.`, ` in phase ${i + 1}`);
  if (typeof n === "string") return [...problems, n];
  return problems.length ? problems : { rest, phases, i, n, world };
}

function changeWorldChange(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const row = worldRow("change_world_change", draft, args, ["phase", "change", ...WORLD_FIELDS, "remove"]);
  if (Array.isArray(row)) return refused(...row);
  const { rest, phases, i, n, world } = row;
  const out = listed(args.remove, WORLD_OPTIONAL, "remove");
  if (typeof out === "string") return refused(out);
  const given = WORLD_FIELDS.filter((name) => args[name] !== undefined);
  const both = out.filter((name) => given.includes(name));
  if (both.length) return refused(`${both.join(", ")}: given and named in remove. Do one of the two.`);
  if (!given.length && !out.length) return refused(`Nothing to change: give at least one of ${WORLD_FIELDS.join(", ")}, or name a field in remove.`);
  const old = world[n] as WorldSpec;
  let base = old;
  if (typeof args.kind === "string" && args.kind !== old.kind) {
    // another kind starts it again with its place, as the form's own select does; what that select picks first (a side, a weather) is not the Writer's choice
    const { side: _side, weather: _weather, ...fresh } = freshWorld(args.kind as WorldSpec["kind"], old);
    base = fresh;
  }
  const spec = { ...base, ...pick(args, given), ...Object.fromEntries(out.map((name) => [name, undefined])) } as WorldSpec;
  const next = withArc(draft, rest, phaseChanged(phases, i, { world: worldChanged(world, n, spec) }));
  const planets = strangePlanets(lists, [`Phase ${i + 1}, world change ${n + 1}`, args.planet]);
  return done(next, [...planets, ...rules(draft, next, lists, { changed: under(`data.phases.${i}.world.${n}`) })], "world", `Changed world change ${n + 1} of phase ${i + 1}.`);
}

function removeWorldChange(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const row = worldRow("remove_world_change", draft, args, ["phase", "change"]);
  if (Array.isArray(row)) return refused(...row);
  const { rest, phases, i, n, world } = row;
  const next = withArc(draft, rest, phaseChanged(phases, i, { world: world.filter((_, at) => at !== n) }));
  return done(next, rules(draft, next, lists, {}), "world", `Removed world change ${n + 1} of phase ${i + 1}.`);
}

// ---------------------------------------------------------------- what a phase pays

/** Rewards as the form keeps them: credits have no name, a buff has no amount. */
const rewardsTidied = (rewards: readonly ArcReward[]): ArcReward[] => rewards.map((_, n) => rewardChanged(rewards, n, {})[n] as ArcReward);

function setRewards(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const { rest, phases } = arcOf(draft);
  const problems = strangers("set_rewards", args, ["phase", "rewards"]);
  const i = rowAt(args.phase, phases.length, "phase", NO_PHASE);
  if (typeof i === "string") problems.push(i);
  if (!isRecords(args.rewards)) problems.push("rewards: the whole list of what the phase pays, each with its kind; [] for nothing.");
  if (problems.length || typeof i === "string") return refused(...problems);
  const rewards = rewardsTidied(args.rewards as unknown as ArcReward[]);
  const next = withArc(draft, rest, phaseChanged(phases, i, { rewards }));
  const line = rewards.length ? `Set what phase ${i + 1} pays: ${rewards.length} ${rewards.length === 1 ? "reward" : "rewards"}.` : `Phase ${i + 1} pays nothing now.`;
  return done(next, rules(draft, next, lists, { whole: under(`data.phases.${i}.rewards`) }), "rewards", line);
}

// ---------------------------------------------------------------- how it can end, when it runs, the resource market

const PLAN_WORDS = { outcomes: "how it can end", schedule: "when it runs", pattern: "the resource market it starts from" } as const;

function setArcPlan(draft: LoreDraft, args: Args, lists: ArcLists): Built<LoreDraft> {
  const arc = arcOf(draft);
  const problems = strangers("set_arc_plan", args, [...PLAN_PARTS, "clear"]);
  const clear = listed(args.clear, PLAN_PARTS, "clear");
  if (typeof clear === "string") return refused(...problems, clear);
  const given = PLAN_PARTS.filter((name) => args[name] !== undefined);
  const both = clear.filter((name) => (given as readonly string[]).includes(name));
  if (both.length) problems.push(`${both.join(", ")}: given and named in clear. Do one of the two.`);
  if (!given.length && !clear.length) problems.push(`Nothing to set: give at least one of ${PLAN_PARTS.join(", ")}, or name one in clear.`);
  if (args.outcomes !== undefined && !isRecords(args.outcomes)) problems.push("outcomes: the whole list of the ways the arc can end, each with its id and its label.");
  if (args.schedule !== undefined && !isRecord(args.schedule)) problems.push("schedule: an object with its fields.");
  if (args.pattern !== undefined && !isRecord(args.pattern)) problems.push("pattern: an object with its classes.");
  const gave = GIVES.filter((key) => args[key] !== undefined);
  const touches = (name: string) => (given as readonly string[]).includes(name) || clear.includes(name);
  const ends = touches("outcomes") || GIVES.some(touches);
  if (gave.length && !arc.phases.length) problems.push("The arc has no phase yet: what its last phase gives is set once it has one.");
  if (problems.length) return refused(...problems);

  let { rest, phases } = arc;
  if (ends) {
    const outcomes = clear.includes("outcomes") ? [] : args.outcomes !== undefined ? (args.outcomes as unknown as ArcOutcome[]) : outcomesOf(rest);
    const patch: Partial<ArcPhase> = Object.fromEntries(GIVES.filter(touches).map((key) => [key, clear.includes(key) ? undefined : args[key]]));
    ({ rest, phases } = outcomesChanged(rest, phases, outcomes, patch));
    // an outcome the arc does not have is not what its last phase gives: said, not dropped in silence
    const last = phases[phases.length - 1];
    for (const key of gave) {
      if (last?.[key] !== args[key]) problems.push(`${key}: ${String(args[key])} is not one of the arc's outcomes${outcomes.length ? ` (${outcomes.map((o) => o.id).join(", ")})` : ": it names none yet. Give outcomes in the same call"}.`);
    }
    if (problems.length) return refused(...problems);
  }
  let next = withArc(draft, rest, phases);
  if (touches("schedule")) next = { ...next, data: writeSchedule(next.data, clear.includes("schedule") ? {} : (args.schedule as ScheduleForm)) };
  if (touches("pattern")) next = { ...next, data: dataOf(patternSet(detailsOf(next.data), clear.includes("pattern") ? undefined : patternChanged(undefined, args.pattern as unknown as Pattern))) };
  if (next.data === "{}") next = { ...next, data: "" };
  problems.push(...strangePlanets(lists, ["Resource market", touches("pattern") && isRecord(args.pattern) ? args.pattern.planet : undefined]));

  const last = phases.length - 1;
  const mine = [...(ends ? ["data.outcomes", ...GIVES.map((key) => `data.phases.${last}.${key}`)] : []), ...(touches("schedule") ? ["data.schedule"] : []), ...(touches("pattern") ? ["data.pattern"] : [])];
  const parts = (of: (name: string) => boolean) => [...(of("outcomes") || GIVES.some(of) ? [PLAN_WORDS.outcomes] : []), ...(of("schedule") ? [PLAN_WORDS.schedule] : []), ...(of("pattern") ? [PLAN_WORDS.pattern] : [])];
  const and = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? ""));
  const set = parts((name) => (given as readonly string[]).includes(name));
  const out = parts((name) => clear.includes(name)).filter((words) => !set.includes(words));
  const line = [set.length ? `Set ${and(set)}.` : "", out.length ? `Took out ${and(out)}.` : ""].filter(Boolean).join(" ");
  // an arc that starts from the resource market has no schedule and no dates: said of the schedule when the call gave the pattern
  return done(next, [...problems, ...rules(draft, next, lists, { whole: under(...mine), changed: under("ends", ...(touches("pattern") ? ["data.schedule"] : [])) })], "plan", line);
}

// ---------------------------------------------------------------- one call

const RUN: Record<ArcTool, (draft: LoreDraft, args: Args, lists: ArcLists) => Built<LoreDraft>> = {
  add_phase: addPhase,
  change_phase: changePhase,
  remove_phase: removePhase,
  add_world_change: addWorldChange,
  change_world_change: changeWorldChange,
  remove_world_change: removeWorldChange,
  set_rewards: setRewards,
  set_arc_plan: setArcPlan,
};

/**
 * The form with what one call of an arc's tool asked for, and the line a person reads of it; or why nothing was set.
 * The form given is not changed.
 */
export function arcTool(name: string, draft: LoreDraft, args: unknown, lists: ArcLists = {}): Built<LoreDraft> {
  if (!isArcTool(name)) return refused(`${name}: not a tool of this form.`);
  if (draft.kind !== "arc") return refused(`${name} is for an arc: this form holds an entry of kind ${draft.kind}.`);
  if (!isRecord(args)) return refused(`Give ${name} its arguments as an object.`);
  return RUN[name](draft, args, lists);
}
