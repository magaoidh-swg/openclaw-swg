/**
 * Which fields each kind of lore entry holds in `data`, and nothing else (#494).
 *
 *   KIND_DATA_FIELDS
 *     → checkContent (content.ts): a save, a check and the tool `draft` refuse a key of `data` the kind does not have
 *     → the field tables of docs/design/domain.md (`bun run gen`)
 *     → the pages (content-form.generated.ts): the Server lore page lists what an entry holds and its kind does not
 *
 * It stands in a file of its own because content.ts reads it and content-form.ts reads content.ts; content-form.ts
 * hands it on, so whoever describes an entry's fields finds it there. Pure: no I/O.
 */
import { isRetired, type ContentKind, type LiveKind } from "./store.js";
import { wordsOf } from "./when.js";

export interface KindFields {
  /** The fields a person or an agent writes, in the order of the form. Each is described by `dataFields()` (content-form.ts). */
  fields: readonly string[];
  /** Those of them a save refuses to go without. */
  required?: readonly string[];
  /**
   * The fields the service writes itself, with what each is. They are taken as they stand, so that an entry the
   * service made can be edited and saved again; no form offers them and no tool describes them.
   */
  service?: Readonly<Record<string, string>>;
  /**
   * A field several kinds share, of which this kind takes some of its own fields and is refused the rest. The
   * `schedule` of a theme, a server event and an arc holds the words of when that kind takes (`WHEN_WORDS`, when.ts):
   * an event `repeat` alone. The check of the words is `checkWhen`; this is what the field tables and the pages say
   * of it.
   */
  only?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Which of `dataFields()` each kind's `data` holds, which of them a save refuses to go without, and which fields
 * the service writes itself. A key that is in neither list is refused (`strayFields`). A story is not here: its
 * fields are PLAN_FIELDS (plan.ts), and checkPlan refuses what is not one of them. Nor are the three retired
 * template kinds (#482): nothing new is saved with them.
 */
export const KIND_DATA_FIELDS: Readonly<Record<Exclude<LiveKind, "story">, KindFields>> = {
  setting: { fields: [] },
  // a theme's time (#486): the words of when a theme takes, and the two lines the news prints when it turns
  theme: { fields: ["schedule", "headlines"], only: { schedule: wordsOf("theme") } },
  event: { fields: ["holiday", "attendance", "schedule"], only: { schedule: wordsOf("event") } },
  cast: { fields: ["mobile", "mood", "knows"] },
  place: {
    fields: ["planet", "x", "z"],
    required: ["planet", "x", "z"],
    service: { seen: "When and from which world change a person kept the point as a good spot, and what stood there: {at, from, what} (spots.ts)." },
  },
  arc: {
    fields: ["phases", "outcomes", "audience", "schedule", "pattern"],
    required: ["phases"],
    only: { schedule: wordsOf("arc") },
    service: { from: "The pattern a drafted arc was filled from, with the resource type and its planet: {pattern, type, planet} (pattern.ts)." },
  },
};

/** A kind as a sentence names it. */
export const KIND_WORDS: Readonly<Record<ContentKind, string>> = {
  setting: "a setting",
  theme: "a theme",
  event: "a server event",
  cast: "a cast entry",
  place: "a place",
  story: "a playable story",
  story_template: "a story template",
  scene_template: "a scene template",
  chronicle_template: "a chronicle template",
  arc: "an arc",
};

const listed = (names: readonly string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""));

/**
 * The keys of an entry's `data` that its kind does not have, in the order they were written. A story has none
 * here: checkPlan names its own; nor has a retired kind, which is never saved again. `data` is the object itself.
 */
export function strayFields(kind: ContentKind, data: unknown): string[] {
  if (kind === "story" || isRetired(kind) || typeof data !== "object" || data === null || Array.isArray(data)) return [];
  const mine = KIND_DATA_FIELDS[kind];
  // by its own name only: `constructor` is on every object, and is no field of any kind
  return Object.keys(data).filter((key) => !mine.fields.includes(key) && !(mine.service && Object.hasOwn(mine.service, key)));
}

/**
 * Why an entry with those keys is not saved: the keys, the fields the kind does have, and what to do. One sentence
 * for a save, a check and the tool `draft`.
 */
export function strayRefusal(kind: Exclude<LiveKind, "story">, keys: readonly string[]): string {
  const { fields } = KIND_DATA_FIELDS[kind];
  const named = keys.slice(0, 8).map((key) => `data.${key.slice(0, 40)}`);
  const more = keys.length > named.length ? ` and ${keys.length - named.length} more` : "";
  const one = keys.length === 1;
  const what = `${listed(named)}${more} ${one ? "is not a field" : "are not fields"} of ${KIND_WORDS[kind]}`;
  const says = one ? "what it says" : "what they say";
  const out = one ? "take it out" : "take them out";
  return fields.length
    ? `${what}. The data of ${KIND_WORDS[kind]} has ${listed(fields)}: ${out}, and put ${says} in one of those or in the entry's text`
    : `${what}. ${KIND_WORDS[kind][0]?.toUpperCase()}${KIND_WORDS[kind].slice(1)} has no fields in data: ${out}, and put ${says} in the entry's text`;
}
