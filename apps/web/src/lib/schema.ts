// What a form drawn from a JSON schema needs to know. No React here, so that it can be tested by itself.

/** The part of JSON Schema that the tools use. */
export interface FieldSpec {
  type?: string;
  description?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  properties?: Record<string, FieldSpec>;
  required?: string[];
  items?: FieldSpec;
  additionalProperties?: boolean | FieldSpec;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** What is sent from a form: no empty text, no empty list, no empty group, no field without a name. */
export function tidy(value: unknown): unknown {
  if (value === "" || value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    const items = value.map(tidy).filter((v) => v !== undefined);
    return items.length ? items : undefined;
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, held] of Object.entries(value)) {
      const kept = tidy(held);
      if (key.trim() && kept !== undefined) out[key.trim()] = kept;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value;
}

/** The fields of a group that choose which of the others apply. */
const CHOOSERS = ["action", "kind"];

/**
 * Which fields of a group belong to some values of its `action` or `kind` only. The descriptions say so:
 * "create, update: the title." belongs to create and update, "note: what happened. close: the outcome." to note
 * and close. A description that opens any other way belongs to every value.
 */
export function belongsTo(properties: Record<string, FieldSpec>): Record<string, { by: string; values: string[] }> {
  const out: Record<string, { by: string; values: string[] }> = {};
  const choosers = CHOOSERS.filter((name) => properties[name]?.enum?.length);
  for (const [name, spec] of Object.entries(properties)) {
    if (choosers.includes(name) || !spec.description) continue;
    for (const by of choosers) {
      const allowed = properties[by]?.enum ?? [];
      const named = (words: string) => {
        const list = words.split(/,\s*|\s+and\s+|\s+or\s+|\//).map((w) => w.trim()).filter(Boolean);
        return list.length && list.every((w) => allowed.includes(w)) ? list : [];
      };
      const opening = /^([a-z0-9_ ,/]+?):\s/.exec(spec.description);
      if (!opening || !named(opening[1] ?? "").length) continue;
      const values = new Set<string>();
      for (const match of spec.description.matchAll(/(?:^|[.;]\s+)([a-z0-9_ ,/]+?):\s/g)) {
        for (const word of named(match[1] ?? "")) values.add(word);
      }
      // a field that names every value ("status: the collection. slot, add: the slot.") belongs to all of them
      if (values.size < allowed.length) out[name] = { by, values: [...values] };
      break;
    }
  }
  return out;
}

/** The fields to show for what the group holds now: those of the chosen action or kind, and those of every one. */
export function fieldsShown(properties: Record<string, FieldSpec>, required: readonly string[], held: Record<string, unknown>): string[] {
  const rules = belongsTo(properties);
  return Object.keys(properties).filter((name) => {
    const rule = rules[name];
    if (!rule || required.includes(name)) return true;
    const chosen = held[rule.by];
    // nothing chosen yet: a chooser that must be set hides what depends on it, one with a default hides nothing
    if (typeof chosen !== "string" || !chosen) return !required.includes(rule.by);
    return rule.values.includes(chosen);
  });
}

/** The group without the values of fields that are not shown: nothing is sent that the person cannot see. */
export function keepShown(properties: Record<string, FieldSpec>, required: readonly string[], held: Record<string, unknown>): Record<string, unknown> {
  const shown = new Set(fieldsShown(properties, required, held));
  return Object.fromEntries(Object.entries(held).filter(([name]) => !(name in properties) || shown.has(name)));
}

/** "tasks" is a list of things each called a "task". */
export function oneOf(listName: string): string {
  // a quest's rewards the player picks one of (#402): "choose" is a verb, not a plural
  if (listName === "choose") return "reward to choose";
  const name = listName.replaceAll("_", " ");
  if (name.endsWith("ies")) return `${name.slice(0, -3)}y`;
  return name.endsWith("s") && !name.endsWith("ss") ? name.slice(0, -1) : name;
}
