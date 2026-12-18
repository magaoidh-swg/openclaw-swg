// A suggestion for one field (#433): the person presses Suggest beside a field, the Writer answers with the form
// tool suggest_field, and its value is shown beside the field with Use and Dismiss. It is not in the form until Use
// is pressed. The turn runs with the model job `suggest` (a fast model: the person waits for one value).
//
// suggest_field does what every form tool does (lib/form-tools.ts), with one difference at the end:
//
//   1. builds the form that would result if the value were used     (set_fields' own function, for that one field)
//   2. runs the form's own rules on it                              (the ones a typed value goes through)
//   3. asks the service's check that saves nothing                  (through `applied`, by the page)
//   4. refused: nothing is shown and the answer lists what is wrong
//      taken:   the value is shown beside the field; the form is as it was
//
// Use is the person's own act: the value goes into the form as a typed one does, with no mark of the Writer's.
// The tool's arguments are cut from set_fields' for the kind of entry (one description, content-form.ts): the
// field's name as the only choice, and that field's own schema for the value. No React here.
// Tested in packages/web/suggest.test.ts.
import type { LoreDraft } from "./form-state";
import { fieldLabel, fieldNames, setFields, setFieldsTool, type Built, type FormLists, type FormTool } from "./form-tools";
import type { ContentKind } from "./kinds";

/** The fields a form offers a suggestion for: the ones a person writes in words, or picks one name for. */
const SUGGESTED = ["title", "summary", "text", "mobile", "mood", "audience"] as const;

/** The fields of this kind of entry's form that have a Suggest button, in the order of the form. */
export const suggestedFields = (kind: ContentKind): string[] => fieldNames(kind).filter((name) => (SUGGESTED as readonly string[]).includes(name));

/** One value the Writer suggested for one field, as it is shown beside it. */
export interface Suggestion {
  /** The field, by the name set_fields takes for it. */
  field: string;
  /** The value as the Writer gave it: what Use sets. */
  value: unknown;
  /** The value as a person reads it. */
  shown: string;
}

/** The suggestions a form shows now, by field: at most one for each. */
export type Suggestions = Readonly<Record<string, Suggestion>>;

/** A suggestion is shown beside its field: it replaces an earlier one for the same field. */
export const suggestionShown = (all: Suggestions, suggestion: Suggestion): Suggestions => ({ ...all, [suggestion.field]: suggestion });

/** A suggestion is gone: it was used or dismissed. */
export const suggestionGone = (all: Suggestions, field: string): Suggestions => Object.fromEntries(Object.entries(all).filter(([name]) => name !== field));

/** suggest_field as a form offers it for one field of this kind of entry; undefined for a field the form has no suggestion for. */
export function suggestFieldTool(kind: ContentKind, field: string, lists: FormLists = {}): FormTool | undefined {
  if (!suggestedFields(kind).includes(field)) return undefined;
  const value = (setFieldsTool(kind, lists).parameters.properties as Record<string, unknown>)[field];
  return {
    name: "suggest_field",
    description: `Suggests one value for the field ${field} (${fieldLabel(field)}) of the form the person has open, for a lore entry of kind ${kind}. Sets nothing: the value is shown beside the field, and the person presses Use or Dismiss. Give the value as it would be set, not a sentence about it. Answers that it is shown, or with what was refused and why; a refused value is not shown.`,
    parameters: { type: "object", additionalProperties: false, required: ["field", "value"], properties: { field: { type: "string", enum: [field] }, value } },
  };
}

/** What the person asks the Writer when they press Suggest beside a field. */
export const suggestAsk = (field: string): string => `Suggest a value for the field ${field} (${fieldLabel(field)}) of this form.`;

/** How a suggested value reads beside its field. */
function shownAs(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((one) => typeof one === "string")) return value.join("\n");
  return typeof value === "number" ? String(value) : JSON.stringify(value);
}

/**
 * The form as it would be if the Writer's value were used, for the rules and the check, and the suggestion to show
 * when they take it; or why nothing is shown. `field`: the one the person asked a suggestion for. The form given is
 * not changed, and the page does not put the form that comes back into its state: the person does, with Use.
 */
export function suggestField(draft: LoreDraft, args: unknown, field: string, lists: FormLists = {}): (Built<LoreDraft> & { ok: true; suggestion: Suggestion }) | { ok: false; problems: string[] } {
  const given = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  if (given.field !== field) return { ok: false, problems: [`The person asked for a suggestion for the field ${field}: give field as ${field}, and its value.`] };
  const value = given.value;
  if (value === undefined || value === null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length)) return { ok: false, problems: [`value: give the value you suggest for ${field}.`] };
  const built = setFields(draft, { [field]: value }, lists);
  if (!built.ok) return built;
  return { ...built, line: `Suggested ${fieldLabel(field)}.`, suggestion: { field, value, shown: shownAs(value) } };
}

/** The tool's answer to the Writer when its value is shown. */
export const suggestedAnswer = (field: string): string => `Shown beside the field ${field} (${fieldLabel(field)}) for the person to use or dismiss. Nothing was set in the form.`;

/** The tool's answer to the Writer when its value was refused. */
export const notSuggestedAnswer = (problems: readonly string[]): string => `Refused, nothing is shown. ${problems.map((problem) => (/[.!?]$/.test(problem.trim()) ? problem.trim() : `${problem.trim()}.`)).join(" ")} Fix it and suggest again.`;

/** The person pressed Use: the form with the suggested value in it, held to the form's rules as when it was suggested. */
export const suggestionUsed = (draft: LoreDraft, suggestion: Suggestion, lists: FormLists = {}): Built<LoreDraft> => setFields(draft, { [suggestion.field]: suggestion.value }, lists);
