// The form tools: what the Writer may set in a form a person has open, and what happens to a value it sets
// (#433). A form tool runs here, in the page, on the form's own state: it saves nothing. A value the Writer sets
// goes through the rules a typed value goes through (lib/lore-form.ts), with one difference: a typed value that
// breaks a rule stays in the field with its reason beside it, a set value that breaks one is refused and the form
// is left as it was, because nobody typed it. No React; tested in packages/web/form-tools.test.ts.
//
// One tool so far: set_fields, for the fields every kind of entry has. Its arguments are the service's own
// description of those fields (packages/core/content-form.ts, written here as content-form.generated.ts).
import { CONTENT_FORM } from "./content-form.generated";
import { formProblems, type FormDraft } from "./lore-form";

/** The fields set_fields can set, in the order of the form. */
export const COMMON_FIELDS = ["title", "summary", "text"] as const;
export type CommonField = (typeof COMMON_FIELDS)[number];

const LABEL: Record<CommonField, string> = { title: "Title", summary: "Summary", text: "Text" };

/** The tool as the page offers it to the Writer: the Studio takes no other name from a page (studio/forms.py). */
export const SET_FIELDS = {
  name: "set_fields",
  description:
    "Sets the title, the summary and the text of the lore entry form the person has open. Give only the fields to change; a field not given is left as it is. Saves nothing: the person reads the form, edits it and saves it. Answers with the form read back, or with what was refused and why; when a value is refused, none of the call's values is set.",
  parameters: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: CONTENT_FORM.schema.common,
  },
} as const;

/** How many times the page posts a turn again after a form tool ran. assistant-ui stops at 2 unless told. */
export const FORM_STEPS = 12;

export type SetOutcome<T> = { ok: true; draft: T; set: CommonField[] } | { ok: false; problems: string[] };

const isField = (name: string): name is CommonField => (COMMON_FIELDS as readonly string[]).includes(name);

/** The form with the values the Writer asked for, or why none of them was set. The form given is not changed. */
export function setFields<T extends FormDraft>(draft: T, args: unknown): SetOutcome<T> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return { ok: false, problems: ["Give the fields to set: title, summary, text."] };
  const asked = Object.entries(args as Record<string, unknown>);
  const problems: string[] = [];
  const changes: Partial<Record<CommonField, string>> = {};
  for (const [name, value] of asked) {
    if (!isField(name)) problems.push(`${name}: not a field this tool sets. It sets: ${COMMON_FIELDS.join(", ")}.`);
    else if (typeof value !== "string") problems.push(`${name}: give it as text.`);
    else changes[name] = value;
  }
  if (!asked.length) problems.push("Nothing to set: give at least one of title, summary, text.");
  const set = COMMON_FIELDS.filter((field) => changes[field] !== undefined);
  const next: T = { ...draft, ...changes };
  // the form's own rules, for the fields set: what is wrong elsewhere in the form is the person's to finish
  for (const problem of formProblems(next)) if (isField(problem.field) && changes[problem.field] !== undefined) problems.push(`${problem.field}: ${problem.problem}`);
  return problems.length ? { ok: false, problems } : { ok: true, draft: next, set };
}

/** What the service's check that saves nothing said of the form (POST /api/content/check). */
export interface FormCheck {
  ok: boolean;
  problems: string[];
  unconfirmed: Array<{ kind: string; name: string; why: string }>;
}

const SHOWN = 600;
const shown = (value: string): string => (value.trim() ? (value.length > SHOWN ? `${value.slice(0, SHOWN)}… (${value.length} characters)` : value) : "(empty)");

/** "the title and the summary" */
export function fieldWords(fields: readonly CommonField[]): string {
  const names = fields.map((field) => `the ${field}`);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "nothing");
}

/** The tool's answer to the Writer when its values were set: the form read back, and what the service's check said. */
export function setAnswer(draft: FormDraft, set: readonly CommonField[], check: FormCheck | undefined): string {
  const lines = [`Set in the form: ${set.join(", ")}. Nothing was saved: the person saves.`, "THE FORM NOW", ...COMMON_FIELDS.map((field) => `- ${field}: ${shown(draft[field])}`)];
  if (!check) lines.push("The service's check of the whole form could not be asked. The save checks it.");
  else if (check.ok) lines.push("The service's check of the whole form: it would take this form as it is.");
  else lines.push("The service's check of the whole form: a save now would be refused. That may be a field the person still has to fill in.", ...check.problems.map((problem) => `- ${problem}`));
  if (check?.unconfirmed.length) lines.push("Names of the game the service could not confirm:", ...check.unconfirmed.map((u) => `- ${u.kind} ${u.name}: ${u.why}`));
  return lines.join("\n");
}

/** The tool's answer to the Writer when its values were refused. */
export const refusedAnswer = (problems: readonly string[]): string => `Refused, nothing was set in the form. ${problems.join(" ")} Fix it and set it again.`;

/** What the person reads under the box when the Writer's values were set. */
export const setLine = (set: readonly CommonField[]): string => `The Writer set ${fieldWords(set)}. Read it, change what you like, then save.`;

/** What the person reads under the box when the Writer's values were refused. */
export const refusedLine = (problems: readonly string[]): string => `A value the Writer wanted to set was refused, so the form was left as it was: ${problems.map(labelled).join(" ")}`;

/** "title: 3 over…" as a person reads it: "Title: 3 over…". */
function labelled(problem: string): string {
  const [name, ...rest] = problem.split(": ");
  return name !== undefined && isField(name) ? `${LABEL[name]}: ${rest.join(": ")}` : problem;
}

/** What the fields the Writer set held before, kept for one step back. Within one ask the earliest value is kept. */
export type Undo = Partial<Record<CommonField, string>>;

export function rememberFor(undo: Undo | undefined, before: FormDraft, set: readonly CommonField[]): Undo {
  const kept: Undo = { ...undo };
  for (const field of set) if (kept[field] === undefined) kept[field] = before[field];
  return kept;
}

/** The form one step back: the fields the Writer set as they were before; everything else as it is now. */
export const undone = <T extends FormDraft>(draft: T, undo: Undo): T => ({ ...draft, ...undo });

/** The fields the Writer is shown with a turn: the form as it is now. */
export const fieldsOf = (draft: FormDraft): Record<CommonField, string> => ({ title: draft.title, summary: draft.summary, text: draft.text });

/** What went wrong with a turn, as a sentence: the Studio's own words where it gave them, never its JSON. */
export function problemWords(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const answered = /^Status (\d+): (.*)$/s.exec(message);
  if (!answered) return message;
  try {
    const body: unknown = JSON.parse(answered[2] ?? "");
    const detail = typeof body === "object" && body !== null ? (body as { detail?: unknown }).detail : undefined;
    if (typeof detail === "string" && detail) return detail[0]?.toUpperCase() + detail.slice(1);
  } catch {
    // not JSON: said below
  }
  return `The Studio did not take the request (${answered[1]}). Try again; if it stays, look at the Studio page.`;
}
