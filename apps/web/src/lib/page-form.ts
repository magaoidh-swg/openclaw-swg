// A plain form the Writer can fill (#481, step 5): a ticket's answer, a name's form, an arc's dates on the roadmap,
// the arc schedule on Settings, the Rules. The page says what its fields are; the one tool `fill_form` sets them in
// the page, with the checks a typed value goes through, and saves nothing: the person presses the page's own button,
// which goes to the service with their session and its checks, and asks for the password where the page asks today.
//
// A value that loosens the server (a Rules switch, a tool switched back on), and every value of a form whose every
// change is saved at once (`proposeOnly`, the Rules page), is not set: it is shown beside the field as a proposal,
// and nothing happens until the person presses Use, which is the page's own change as if they had chosen it.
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
  /** The value loosens the server: it is never set, it is proposed. */
  loosens?: (value: string) => boolean;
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

/** The JSON Schema of one field's argument. */
function schemaOf(field: PlainField): Record<string, unknown> {
  const about = { description: field.label };
  switch (field.type) {
    case "choice":
      return { type: "string", enum: (field.choices ?? []).map((c) => c.value), ...about, description: `${field.label}: ${(field.choices ?? []).map((c) => `${c.value} (${c.label})`).join(", ")}` };
    case "switch":
      return { type: "string", enum: SWITCH, ...about };
    case "number":
      return { type: "string", pattern: "^-?\\d+$|^$", ...about, description: `${field.label}: a whole number${field.min !== undefined ? ` from ${field.min}` : ""}${field.max !== undefined ? ` to ${field.max}` : ""}; empty for the default` };
    case "date":
      return { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$|^$", ...about, description: `${field.label}: a date as YYYY-MM-DD, or empty` };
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
      : "Sets fields of the form the person has open, with the checks a typed value goes through. It saves nothing: the person reads the form and saves it. A value that loosens the server is not set but shown to them as a proposal. Give only the fields to change.",
    parameters: { type: "object", properties: Object.fromEntries(form.fields.map((f) => [f.name, schemaOf(f)])), additionalProperties: false },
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
 * One call of `fill_form` on the form as it is: the values it would hold, or every problem and nothing set. A value
 * that loosens the server, or any value of a form that proposes only, goes to `proposed` and not into the form.
 */
export function fill(form: PlainForm, now: Readonly<Record<string, string>>, args: unknown): Filled {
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
    if (form.proposeOnly || field.loosens?.(value)) proposed[name] = value;
    else {
      next[name] = value;
      set.push(name);
    }
  }
  for (const name of set) {
    const field = byName.get(name);
    const wrong = field?.problem?.(next[name] ?? "", next);
    if (wrong) problems.push(wrong);
  }
  if (!Object.keys(given).length) problems.push("Nothing was given: name the fields to change");
  return problems.length ? { ok: false, problems } : { ok: true, values: next, set, proposed };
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
    proposed.length ? `Shown to the person as a proposal, not set: ${proposed.join(", ")}. Nothing changes until they press Use.` : "",
    "The form now:",
    ...readBack(form, filled.values),
  ];
  return parts.filter(Boolean).join("\n");
}

/** The fields of the form as the Studio is told them (`form.fields`): each value as text. */
export const shownFields = (form: PlainForm, values: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(form.fields.map((f) => [f.name, values[f.name] ?? ""]));
