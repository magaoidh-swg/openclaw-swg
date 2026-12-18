// The form tool of a playable story (#433): set_story, with which the Writer writes a story's quests and their
// steps, the level it is written for, who it is for and whose name its quests carry. It runs in the page, on the
// form's own state, and saves nothing; lib/form-tools.ts says what every form tool does and `applied` there does it.
//
// A story's quests are described once, by the tool `draft` of the driver (its steps are its tools'), and the page
// reads that description from /api/tools: the story's form is drawn from it (components/schema-form.tsx) and this
// tool's arguments are cut from it. No limit and no list of choices is written in this file. What the form holds a
// typed value to is that description (a select for a fixed set of choices, a number's range, a list's most, and
// only the fields of the kind of step chosen): a value the Writer sets is held to the same, in words it can act on.
// The game's names, the places and the reward table are the service's check, as for every form tool.
// Tested in packages/web/story-tools.test.ts.
import { dataOf, detailSet, detailsOf } from "./form-changes";
import type { LoreDraft } from "./form-state";
import { listWords, type Built, type FormLists, type FormTool } from "./form-tools";
import { belongsTo, isRecord, oneOf, tidy, type FieldSpec } from "./schema";

/** What set_story sets, in the order the Writer reads it: each is a field of a story's `data`. */
export const STORY_FIELDS = ["level", "for", "by", "quests"] as const;
type StoryField = (typeof STORY_FIELDS)[number];

const WORDS: Record<StoryField, string> = { level: "the level it is written for", for: "who it is for", by: "whose name its quests carry", quests: "its quests" };

/** A description with this server's planets as the choices of every field named planet, where the game listed them. */
function withPlanets(spec: FieldSpec, planets: readonly string[]): FieldSpec {
  const out: FieldSpec = { ...spec };
  if (spec.items) out.items = withPlanets(spec.items, planets);
  if (spec.properties) {
    out.properties = Object.fromEntries(Object.entries(spec.properties).map(([name, held]) => [name, name === "planet" && held.type === "string" ? { ...held, enum: [...planets] } : withPlanets(held, planets)]));
  }
  return out;
}

/** The fields of a story in the description of `draft`'s data, with this server's planets: undefined where the driver describes no quests. */
export function storyFields(data: Record<string, FieldSpec> | undefined, lists: FormLists = {}): Record<StoryField, FieldSpec> | undefined {
  if (!data?.quests) return undefined;
  const picked = Object.fromEntries(STORY_FIELDS.flatMap((name) => (data[name] ? [[name, lists.planets?.length ? withPlanets(data[name], lists.planets) : data[name]]] : [])));
  return picked as Record<StoryField, FieldSpec>;
}

/** set_story as a story's form offers it, from the description of `draft`'s data; undefined where there is none to offer. */
export function setStoryTool(data: Record<string, FieldSpec> | undefined, lists: FormLists = {}): FormTool | undefined {
  const fields = storyFields(data, lists);
  if (!fields) return undefined;
  return {
    name: "set_story",
    description:
      "Writes a playable story into the form the person has open: quests (the whole list, with every step of each: what was there is replaced), level (the level it is written for: its rewards are held to the reward table for it), for (the first name of the character it is written for, when it is for one) and by (whose name its quests carry in the journal). Give only what is to change; what is not given is left as it is, and an empty text takes for or by out. A step holds the fields of its kind only. Look every name and every place up first: a creature, an item, a point a player can stand on. Saves nothing: the person reads the form, edits it and saves it. Answers with the form read back, or with what was refused and why; when anything is refused, nothing is set.",
    parameters: { type: "object", additionalProperties: false, minProperties: 1, properties: fields },
  };
}

const range = (spec: FieldSpec): string => (spec.minimum !== undefined && spec.maximum !== undefined ? ` from ${spec.minimum} to ${spec.maximum}` : spec.minimum !== undefined ? `, ${spec.minimum} or more` : spec.maximum !== undefined ? `, ${spec.maximum} or less` : "");
const least = (spec: FieldSpec): number | undefined => (spec as { minItems?: number }).minItems;

/** "quest 1, step 2: kind": where in the story a value is, as a person counts it. */
const at = (path: readonly string[], name?: string): string => [path.join(", "), name].filter(Boolean).join(path.length && name ? ": " : "");

/**
 * What is wrong with a value by its description, in words: its type, its choices, its range, how many a list may
 * hold, the fields a group must and may have, and that a field of another kind of step is not given. Empty when
 * the form's own fields could hold the value.
 */
export function shapeProblems(spec: FieldSpec, value: unknown, path: readonly string[] = [], name?: string): string[] {
  const here = at(path, name);
  if (spec.type === "array") {
    if (!Array.isArray(value)) return [`${here}: give it as a list.`];
    const min = least(spec);
    const out: string[] = [];
    if ((min !== undefined && value.length < min) || (spec.maxItems !== undefined && value.length > spec.maxItems)) {
      out.push(`${here}: ${min !== undefined && spec.maxItems !== undefined ? `${min} to ${spec.maxItems}` : spec.maxItems !== undefined ? `up to ${spec.maxItems}` : `at least ${min}`} of them, not ${value.length}.`);
    }
    const one = oneOf(name ?? "row");
    value.forEach((row, i) => out.push(...shapeProblems(spec.items ?? {}, row, [...path, `${one} ${i + 1}`])));
    return out;
  }
  if (spec.type === "object") {
    if (!isRecord(value)) return [`${here}: give it as a group with its fields.`];
    const properties = spec.properties ?? {};
    const out: string[] = [];
    const inside = name ? [...path, name] : path;
    for (const need of spec.required ?? []) if (value[need] === undefined) out.push(`${at(inside)}: ${need} is needed.`);
    const rules = belongsTo(properties);
    for (const [key, held] of Object.entries(value)) {
      const field = properties[key];
      if (!field) {
        if (spec.additionalProperties === false) out.push(`${at(inside)}: it has no field ${key}. It has: ${Object.keys(properties).join(", ")}.`);
        continue;
      }
      const rule = rules[key];
      const chosen = rule ? value[rule.by] : undefined;
      // only for a choice that is one: a kind that is none is told once, as that
      if (rule && typeof chosen === "string" && properties[rule.by]?.enum?.includes(chosen) && !rule.values.includes(chosen)) out.push(`${at(inside)}: ${key} is for ${rule.by} ${rule.values.join(", ")}, not for ${chosen}. Leave it out.`);
      else out.push(...shapeProblems(field, held, inside, key));
    }
    return out;
  }
  if (spec.type === "boolean") return typeof value === "boolean" ? [] : [`${here}: true or false.`];
  if (spec.type === "integer" || spec.type === "number") {
    const whole = spec.type === "integer";
    const fits = typeof value === "number" && (whole ? Number.isInteger(value) : Number.isFinite(value)) && (spec.minimum === undefined || value >= spec.minimum) && (spec.maximum === undefined || value <= spec.maximum);
    return fits ? [] : [`${here}: a ${whole ? "whole " : ""}number${range(spec)}.`];
  }
  if (typeof value !== "string") return [`${here}: give it as text.`];
  return spec.enum && !spec.enum.includes(value) ? [`${here}: one of ${spec.enum.join(", ")}.`] : [];
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Wrote the story: 2 quests with 5 steps. Set the level it is written for." */
function storyLine(set: readonly StoryField[], quests: unknown): string {
  const others = set.filter((name) => name !== "quests").map((name) => WORDS[name]);
  const rest = others.length ? `Set ${listWords(others)}.` : "";
  if (!set.includes("quests")) return rest;
  const rows = Array.isArray(quests) ? quests : [];
  const steps = rows.reduce((sum: number, quest) => sum + (isRecord(quest) && Array.isArray(quest.steps) ? quest.steps.length : 0), 0);
  return [`Wrote the story: ${count(rows.length, "quest")} with ${count(steps, "step")}.`, rest].filter(Boolean).join(" ");
}

/**
 * The story's form with what the Writer wrote, or why nothing of it was set. The form given is not changed.
 * `data`: the description of `draft`'s data, as /api/tools gives it; `lists`: this server's planets, when listed.
 */
export function setStory(draft: LoreDraft, args: unknown, data: Record<string, FieldSpec> | undefined, lists: FormLists = {}): Built<LoreDraft> {
  const fields = storyFields(data, lists);
  if (draft.kind !== "story" || !fields) return { ok: false, problems: ["set_story is for the form of a playable story, and this form is not one."] };
  const names = STORY_FIELDS.filter((name) => fields[name]);
  if (!isRecord(args) || !Object.keys(args).length) return { ok: false, problems: [`Give what to set: ${names.join(", ")}.`] };
  const problems: string[] = [];
  let details = detailsOf(draft.data);
  const set: StoryField[] = [];
  for (const [name, given] of Object.entries(args)) {
    const spec = names.includes(name as StoryField) ? fields[name as StoryField] : undefined;
    if (!spec) {
      problems.push(`${name}: not a field of a story. It has: ${names.join(", ")}.`);
      continue;
    }
    // as the form sends it: no empty text, no empty row
    const value = name === "quests" ? (tidy(given) ?? []) : typeof given === "string" ? given.trim() : given;
    set.push(name as StoryField);
    if ((name === "for" || name === "by") && value === "") details = detailSet(details, name, undefined);
    else {
      problems.push(...shapeProblems(spec, value, [], name));
      details = detailSet(details, name, value);
    }
  }
  if (problems.length) return { ok: false, problems };
  const ordered = names.filter((name) => set.includes(name));
  return { ok: true, draft: { ...draft, data: Object.keys(details).length ? dataOf(details) : "" }, set: ordered, line: storyLine(ordered, details.quests) };
}
