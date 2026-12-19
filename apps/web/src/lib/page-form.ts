// A plain form the Writer can fill (#481, step 5): a ticket's answer, a name's form, an arc's dates on the roadmap,
// the arc schedule on Settings, the Rules. The page says what its fields are; the one tool `fill_form` fills them in
// the page, with the checks a typed value goes through, and saves nothing: the person presses the page's own button,
// which goes to the service with their session and its checks, and asks for the password where the page asks today.
//
// What the Writer may put straight into a form is opt-in, per field (#481 review): free text a person reads before
// saving (a title, a description, a note, a greeting) is `direct`, set and marked with Undo. Every other field (a
// number, a date, a list, a switch, a choice, an identifier), and every field a form does not declare `direct`, is a
// proposal: shown beside the field with the SAVED value, with Use and Dismiss, and the form keeps its value until the
// person presses Use. A form may declare one `safe` direction for a field, judged from the saved value (a narrower
// "who may use it", a name switched off): a value that goes that way is set, any other is proposed. A form whose every
// change is saved at once (`proposeOnly`, the Rules page) sets nothing.
//
// No React: components/page-form.tsx holds the state and attaches the form to the Writer. Tested in
// packages/web/page-form.test.ts.
import { FILL } from "./page-context";
import type { FormTool } from "./form-tools";

/** One field of a plain form. Every value is held as text, as the page's own inputs hold it. */
export interface PlainField {
  name: string;
  label: string;
  type: "text" | "number" | "choice" | "switch" | "date";
  /** A choice's values, and what each is called. */
  choices?: readonly { value: string; label: string }[];
  /** A text's most characters; a number's highest value. */
  max?: number;
  /** A number's lowest value. */
  min?: number;
  /**
   * Free text a person reads before saving (a title, a description, a note, a greeting): the Writer sets it in the
   * form, marked with Undo. Only a text field can be; every field that is not is proposed.
   */
  direct?: true;
  /** The one direction this form declares safe, from the saved value: a value that goes that way is set, any other is proposed. */
  safe?: (value: string, saved: string) => boolean;
  /** The page's own check of a value with the rest of the form: a problem refuses it. */
  problem?: (value: string, form: Readonly<Record<string, string>>) => string | undefined;
}

export interface PlainForm {
  /** The kind the page declares the form under (`forms` of lib/page-context.ts). */
  kind: string;
  /** The entry it changes, when it is one entry's: an arc's id, a ticket's number, a name. */
  entry?: string;
  fields: readonly PlainField[];
  /** Every change of this form is saved as it is made: nothing is set, everything is proposed. */
  proposeOnly?: boolean;
}

/** What one call did: the values the form holds now, what was set, what is proposed; or why nothing was. */
export type Filled = { ok: true; values: Record<string, string>; set: string[]; proposed: Record<string, string> } | { ok: false; problems: string[] };

const SWITCH = ["on", "off"] as const;

/** The day a YYYY-MM-DD names, written back: another text for a day that does not exist (the 30th of February). */
function dayOf(value: string): string | undefined {
  const at = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(at) ? undefined : new Date(at).toISOString().slice(0, 10);
}

/** Whether the Writer may put a value straight into this field: free text a form declares direct, or the safe way. */
export function setsDirectly(form: PlainForm, field: PlainField, value: string, saved: string): boolean {
  if (form.proposeOnly) return false;
  if (field.direct && field.type === "text") return true;
  return Boolean(field.safe?.(value, saved));
}

/** The JSON Schema of one field's argument. */
function schemaOf(form: PlainForm, field: PlainField): Record<string, unknown> {
  const how = form.proposeOnly || !(field.direct && field.type === "text") ? ` (${field.safe && !form.proposeOnly ? "proposed, unless it goes the safe way" : "proposed to the person, not set"})` : "";
  const about = { description: `${field.label}${how}` };
  switch (field.type) {
    case "choice":
      return { type: "string", enum: (field.choices ?? []).map((c) => c.value), description: `${about.description}: ${(field.choices ?? []).map((c) => `${c.value} (${c.label})`).join(", ")}` };
    case "switch":
      return { type: "string", enum: SWITCH, ...about };
    case "number":
      return { type: "string", pattern: "^-?\\d+$|^$", description: `${about.description}: a whole number${field.min !== undefined ? ` from ${field.min}` : ""}${field.max !== undefined ? ` to ${field.max}` : ""}; empty for the default` };
    case "date":
      return { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$|^$", description: `${about.description}: a date as YYYY-MM-DD, or empty` };
    default:
      return { type: "string", ...(field.max ? { maxLength: field.max } : {}), ...about };
  }
}

/** The tool of a plain form: its arguments are the form's fields, as the page says them. */
export function fillTool(form: PlainForm): FormTool {
  return {
    name: FILL,
    description: form.proposeOnly
      ? "Proposes values for the form the person has open: each is shown beside its field, and nothing changes until they press Use. Give only the fields to change."
      : "Fills the form the person has open, with the checks a typed value goes through. It saves nothing: the person reads the form and saves it. Only free text (a note, a greeting, a summary) is set in the form; every other value (a number, a date, a list, a switch, a choice) is shown to the person as a proposal beside the saved value, and the form keeps its value until they press Use. Give only the fields to change.",
    parameters: { type: "object", properties: Object.fromEntries(form.fields.map((f) => [f.name, schemaOf(form, f)])), additionalProperties: false },
  };
}

/** Why a value cannot go into a field, by the field's own shape; undefined when it can. */
function shapeProblem(field: PlainField, value: string): string | undefined {
  switch (field.type) {
    case "choice":
      return (field.choices ?? []).some((c) => c.value === value) ? undefined : `${field.label} is one of ${(field.choices ?? []).map((c) => c.value).join(", ")}`;
    case "switch":
      return (SWITCH as readonly string[]).includes(value) ? undefined : `${field.label} is on or off`;
    case "number": {
      if (value === "") return undefined;
      if (!/^-?\d+$/.test(value)) return `${field.label} is a whole number`;
      const n = Number(value);
      if (field.min !== undefined && n < field.min) return `${field.label} is at least ${field.min}`;
      if (field.max !== undefined && n > field.max) return `${field.label} is at most ${field.max}`;
      return undefined;
    }
    case "date":
      return value === "" || (/^\d{4}-\d{2}-\d{2}$/.test(value) && dayOf(value) === value) ? undefined : `${field.label} is a date as YYYY-MM-DD`;
    default:
      return field.max !== undefined && value.length > field.max ? `${field.label} is at most ${field.max} characters` : undefined;
  }
}

/**
 * One call of `fill_form` on the form as it is (`now`), judged against what is saved (`saved`): the values it would
 * hold, or every problem and nothing set. Only a value `setsDirectly` allows goes into the form; every other goes to
 * `proposed`, and the form keeps its value.
 */
export function fill(form: PlainForm, now: Readonly<Record<string, string>>, saved: Readonly<Record<string, string>>, args: unknown): Filled {
  const given = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const problems: string[] = [];
  const next: Record<string, string> = { ...now };
  const set: string[] = [];
  const proposed: Record<string, string> = {};
  const byName = new Map(form.fields.map((f) => [f.name, f]));
  for (const [name, raw] of Object.entries(given)) {
    const field = byName.get(name);
    if (!field) {
      problems.push(`${name} is not a field of this form: its fields are ${form.fields.map((f) => f.name).join(", ")}`);
      continue;
    }
    const value = typeof raw === "boolean" ? (raw ? "on" : "off") : typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw : undefined;
    if (value === undefined) {
      problems.push(`${field.label} is text`);
      continue;
    }
    const wrong = shapeProblem(field, value);
    if (wrong) {
      problems.push(wrong);
      continue;
    }
    if (setsDirectly(form, field, value, saved[name] ?? "")) {
      next[name] = value;
      set.push(name);
    } else proposed[name] = value;
  }
  // the page's own checks: of what is set, with the form as it would be; of the proposals, as if they were all used
  for (const name of set) {
    const wrong = byName.get(name)?.problem?.(next[name] ?? "", next);
    if (wrong) problems.push(wrong);
  }
  const used = { ...next, ...proposed };
  for (const [name, value] of Object.entries(proposed)) {
    const wrong = byName.get(name)?.problem?.(value, used);
    if (wrong) problems.push(wrong);
  }
  if (!Object.keys(given).length) problems.push("Nothing was given: name the fields to change");
  return problems.length ? { ok: false, problems: [...new Set(problems)] } : { ok: true, values: next, set, proposed };
}

/** A field's value as the Writer reads it. */
function valueWords(field: PlainField, value: string): string {
  if (!value) return "(empty)";
  const choice = field.choices?.find((c) => c.value === value);
  return choice ? `${value} (${choice.label})` : value;
}

/** The form read back: a line for each field. */
export function readBack(form: PlainForm, values: Readonly<Record<string, string>>): string[] {
  return form.fields.map((f) => `- ${f.name}: ${valueWords(f, values[f.name] ?? "")}`);
}

/** What the Writer reads of a call: what was set and proposed, and the form read back; or why nothing was set. */
export function fillAnswer(form: PlainForm, filled: Filled): string {
  if (!filled.ok) return `Refused, nothing was set in the form. ${filled.problems.map((p) => `${p}.`).join(" ")} Fix it and set it again.`;
  const proposed = Object.keys(filled.proposed);
  const parts = [
    filled.set.length ? `Set in the form: ${filled.set.join(", ")}.` : "",
    proposed.length ? `Shown to the person as a proposal beside the saved value, not set: ${proposed.join(", ")}. The form keeps its value until they press Use.` : "",
    "The form now:",
    ...readBack(form, filled.values),
  ];
  return parts.filter(Boolean).join("\n");
}

/** The fields of the form as the Studio is told them (`form.fields`): each value as text. */
export const shownFields = (form: PlainForm, values: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(form.fields.map((f) => [f.name, values[f.name] ?? ""]));
