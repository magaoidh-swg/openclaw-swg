// What is wrong with a lore entry's form as it stands, field by field, so that the page can say it while the
// person types (#430). The service decides when it is saved (`checkContent` in packages/core/content.ts): this
// says the same things earlier, for the fields that are not an arc's own. No React; tested in
// packages/web/lore-form.test.ts. Every limit and shape is read from the one description of an entry's fields
// (packages/core/content-form.ts, written for the pages as content-form.generated.ts): none is written here.
import { warRuleProblems } from "./arc-form";
import { CONTENT_FORM } from "./content-form.generated";
import type { ContentKind } from "./kinds";

/** The longest a title, a summary and a text may be: the service's CONTENT_TITLE_MAX, CONTENT_SUMMARY_MAX, CONTENT_TEXT_MAX. */
export const LIMITS = { title: CONTENT_FORM.limits.title, summary: CONTENT_FORM.limits.summary, text: CONTENT_FORM.limits.text } as const;
const MAP = CONTENT_FORM.limits.coordinate;
const MINUTES = CONTENT_FORM.more.attendanceMinutes;
/** How long a theme's headline may be: the news' own limit. */
const HEADLINE: number = CONTENT_FORM.schema.theme.headlines.properties.begins.maxLength;
/** What a character of the lore knows: how many facts the form takes, and how long one may be. The form's own limit. */
export const CAST_KNOWS = { rows: 20, length: 300 } as const;

export interface FormDraft {
  kind: ContentKind;
  title: string;
  summary: string;
  text: string;
  /** The entry's details as the form keeps them: JSON text, empty for none. */
  data: string;
  /** Local date and time as a datetime-local input holds it; empty for none. */
  starts: string;
  ends: string;
}

export interface FieldProblem {
  /** The field's id on the form. */
  field: string;
  /** The field's label, for the list beside the save button. */
  label: string;
  /** The reason, as the field shows it. */
  problem: string;
  /** Nothing is written in it yet: shown on the field only once the person has been in it. */
  empty: boolean;
}

const details = (data: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(data || "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const record = (value: unknown): Record<string, unknown> | undefined => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);
const onMap = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= -MAP && value <= MAP;
/** A name the game's tables use: lower-case letters, digits and _. */
const GAME_NAME = new RegExp(CONTENT_FORM.shapes.creature);
const WORD = new RegExp(CONTENT_FORM.shapes.attendanceWord);

/** Whether a server event's or a theme's details say it comes back every year (`data.schedule.repeat`, packages/core/when.ts). */
export const repeatsYearly = (data: string): boolean => record(details(data).schedule)?.repeat === "yearly";

/** The same day and minute a year on, as the service counts it (packages/core/yearly.ts): 29 February falls on the 28th. */
function yearOn(local: string): number {
  const d = new Date(local);
  const month = d.getMonth();
  d.setFullYear(d.getFullYear() + 1);
  // 29 February in a year without one rolls into March: back to the last day of February
  if (d.getMonth() !== month) d.setDate(0);
  return d.getTime();
}

const dayMonth = (local: string): string => new Date(local).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

/**
 * What a server event's dates will do, in a sentence under them: once and then ended by the clock, each year by
 * itself, or with no end. Undefined while there is no start to say it of.
 */
export function whenLine(draft: Pick<FormDraft, "kind" | "data" | "starts" | "ends">): string | undefined {
  if (draft.kind !== "event" || !draft.starts) return undefined;
  if (repeatsYearly(draft.data)) return draft.ends ? `In force each year from ${dayMonth(draft.starts)} to ${dayMonth(draft.ends)}, first in ${new Date(draft.starts).getFullYear()}. It starts and stops by itself each year and is never ended.` : undefined;
  if (draft.ends) return "In force once, from its start to its end. After its end this application sets it to ended by itself.";
  return "No end: it stays in force until a person ends it.";
}

function line(field: "title" | "summary", label: string, value: string, out: FieldProblem[]): void {
  const length = value.trim().length;
  if (!length) out.push({ field, label, problem: `${label} is required.`, empty: true });
  else if (length > LIMITS[field]) out.push({ field, label, problem: `${length - LIMITS[field]} over the ${LIMITS[field]} characters a ${field} may have.`, empty: false });
  // a typed value cannot hold a line break; one set by the Writer or pasted by a script can, and the service refuses it
  else if (/[\r\n]/.test(value)) out.push({ field, label, problem: `A ${field} is one line: take the line break out.`, empty: false });
}

/** The fields each kind's details hold, as the service lists them (KIND_DATA_FIELDS): what it writes itself is taken too. */
const KIND_FIELDS: Readonly<Record<string, { readonly fields: readonly string[]; readonly service?: Readonly<Record<string, string>> }>> = CONTENT_FORM.kindFields;

/**
 * The details an entry holds that its kind does not have (#494), in the order they were written. The service refuses
 * a save with one. An entry saved before it did may hold some: the form lists them, so that a person can take them
 * out. A playable story has none here: the service's check of its plan names its own.
 */
export function strayDetails(kind: ContentKind, data: string): string[] {
  const mine = Object.hasOwn(KIND_FIELDS, kind) ? KIND_FIELDS[kind] : undefined;
  if (!mine) return [];
  return Object.keys(details(data)).filter((key) => !mine.fields.includes(key) && !(mine.service && Object.hasOwn(mine.service, key)));
}

/** "owes and debt" */
const listed = (names: readonly string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""));

/** What a stray detail holds, as a person reads it before taking it out: its words, or how much is in it. */
export function strayWords(value: unknown): string {
  if (typeof value === "string") return value.trim() ? value : "(empty)";
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (value === null || value === undefined) return "(empty)";
  if (Array.isArray(value)) return value.length && value.every((one) => typeof one === "string" || typeof one === "number") ? value.join("; ") : `a list of ${value.length}`;
  return `a group of ${Object.keys(value).length} fields`;
}

/** A coordinate pair's problems: `prefix` names the fields (`detail-` for a place, `herald-` for a herald). */
function spot(prefix: string, who: string, at: Record<string, unknown>, out: FieldProblem[]): void {
  if (typeof at.planet !== "string" || !at.planet) out.push({ field: `${prefix}planet`, label: `${who} planet`, problem: "Choose a planet.", empty: true });
  for (const k of ["x", "z"] as const) {
    if (at[k] === undefined || at[k] === null || at[k] === "") out.push({ field: `${prefix}${k}`, label: `${who} ${k}`, problem: `A number from -${MAP} to ${MAP}.`, empty: true });
    else if (!onMap(at[k])) out.push({ field: `${prefix}${k}`, label: `${who} ${k}`, problem: `Off the map: from -${MAP} to ${MAP}.`, empty: false });
  }
}

/**
 * Every problem of the form, in the order of its fields. An arc's own fields (phases, schedule, pattern) are not
 * looked at; a field no kind has there is (`details-stray`), for every kind but a playable story.
 */
/** What the form may choose from on this server, when the game listed it: the war score table's regions (#499). */
export interface FormChoices {
  regions?: readonly string[];
}

/** The sentence of a war rule's problem as this form says it: "Choose the war region." */
const said = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

export function formProblems(draft: FormDraft, lists: FormChoices = {}): FieldProblem[] {
  const out: FieldProblem[] = [];
  line("title", "Title", draft.title, out);
  line("summary", "Summary", draft.summary, out);
  const length = draft.text.trim().length;
  if (!length) out.push({ field: "text", label: "Text", problem: "Text is required.", empty: true });
  else if (length > LIMITS.text) out.push({ field: "text", label: "Text", problem: `${length - LIMITS.text} over the ${LIMITS.text} characters a text may have.`, empty: false });
  const held = details(draft.data);
  if (draft.kind === "event") {
    const attendance = record(held.attendance);
    if (!draft.starts) out.push({ field: "starts", label: "Starts", problem: "A server event needs a start.", empty: true });
    if (!draft.ends && typeof held.holiday === "string" && held.holiday) out.push({ field: "ends", label: "Ends", problem: "Needed: the holiday is stopped then.", empty: true });
    else if (!draft.ends && attendance) out.push({ field: "ends", label: "Ends", problem: "Needed: attendance closes and pays then.", empty: true });
    if (attendance) {
      const herald = record(attendance.herald) ?? {};
      spot("herald-", "The herald's", herald, out);
      // a herald kept from an agent's draft may be a character of the lore (cast): the form leaves it as it is
      if (typeof herald.cast === "string" && herald.cast) {
        // nothing to ask for
      } else if (typeof herald.mobile !== "string" || !herald.mobile) out.push({ field: "herald-mobile", label: "The herald's creature", problem: "Name a creature of the game.", empty: true });
      else if (!GAME_NAME.test(herald.mobile)) out.push({ field: "herald-mobile", label: "The herald's creature", problem: "The game's name for it: lower-case letters, digits and _.", empty: false });
      const minutes = attendance.minutes;
      if (minutes !== undefined && (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > MINUTES)) out.push({ field: "attendance-minutes", label: "Minutes within reach", problem: `A whole number from 1 to ${MINUTES}.`, empty: false });
      if (typeof attendance.word === "string" && attendance.word && !WORD.test(attendance.word)) out.push({ field: "attendance-word", label: "The herald's word", problem: "One word of 2 to 30 letters.", empty: false });
    }
  }
  if (draft.starts && draft.ends && draft.ends < draft.starts) out.push({ field: "ends", label: "Ends", problem: "Ends is before starts.", empty: false });
  // what comes back every year is the time from starts to ends: it needs both, and less than a year between them
  if ((draft.kind === "event" || draft.kind === "theme") && repeatsYearly(draft.data)) {
    if (draft.kind === "theme" && !draft.starts) out.push({ field: "repeat", label: "Every year", problem: "Needs a start and an end: the time from starts to ends is what comes back each year.", empty: false });
    else if (!draft.ends) out.push({ field: "repeat", label: "Every year", problem: "Needs an end: the time from starts to ends is what comes back each year.", empty: false });
    else if (draft.starts && new Date(draft.ends).getTime() >= yearOn(draft.starts)) out.push({ field: "repeat", label: "Every year", problem: "From starts to ends must be less than a year: next year's would begin before this one ended.", empty: false });
  }
  if (draft.kind === "theme") {
    // the days after an arc are counted from its end: without an arc it follows there is nothing to count from
    const schedule = record(held.schedule) ?? {};
    if (schedule.maxDays !== undefined && !(Array.isArray(schedule.follows) && schedule.follows.length)) out.push({ field: "theme-maxdays", label: "Days after the arc", problem: "Choose the arc it follows first: the days are counted from its end.", empty: false });
    // a war rule (#499): the same sentences as an arc's phase, on its field, and Save is held until it is whole
    const until = record(schedule.until);
    if (until?.kind === "war") {
      const labels = { region: "Until the war: region", side: "Until the war: side", share: "Until the war: least share" } as const;
      for (const p of warRuleProblems(until, lists.regions)) out.push({ field: `theme-until-${p.what}`, label: labels[p.what], problem: said(p.problem), empty: false });
    }
    const headlines = record(held.headlines) ?? {};
    for (const [key, label] of [["begins", "Headline when it begins"], ["ends", "Headline when it ends"]] as const) {
      // as the news prints it (checkHeadline, packages/core/news.ts): a line break and a run of spaces are one space
      const text = typeof headlines[key] === "string" ? (headlines[key] as string).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
      if (text.length > HEADLINE) out.push({ field: `headline-${key}`, label, problem: `${text.length - HEADLINE} over the ${HEADLINE} characters a headline may have.`, empty: false });
    }
  }
  if (draft.kind === "place") spot("detail-", "The place's", held, out);
  if (draft.kind === "cast") {
    for (const [key, label] of [["mobile", "Appears as"], ["mood", "Bearing"]] as const) {
      const value = held[key];
      if (typeof value === "string" && value && !GAME_NAME.test(value)) out.push({ field: `detail-${key}`, label, problem: "The game's name for it: lower-case letters, digits and _.", empty: false });
    }
    // a typed fact cannot run over (the row stops taking letters); one set by the Writer can
    const knows = Array.isArray(held.knows) ? held.knows : [];
    if (knows.length > CAST_KNOWS.rows) out.push({ field: "detail-knows", label: "What it knows", problem: `Up to ${CAST_KNOWS.rows} facts.`, empty: false });
    else if (knows.some((fact) => typeof fact !== "string" || fact.length > CAST_KNOWS.length)) out.push({ field: "detail-knows", label: "What it knows", problem: `A fact is a short text of up to ${CAST_KNOWS.length} characters.`, empty: false });
  }
  if (draft.kind === "story" && !(Array.isArray(held.quests) && held.quests.length)) out.push({ field: "story", label: "Steps", problem: "A playable story needs at least one quest with a step.", empty: true });
  // a field its kind does not have (#494): kept from before the service refused one, and in the way of every save now
  const stray = strayDetails(draft.kind, draft.data);
  if (stray.length) {
    const one = stray.length === 1;
    out.push({
      field: "details-stray",
      label: `Take out ${listed(stray)}`,
      problem: `${listed(stray)} ${one ? "is not a field" : "are not fields"} of this kind of entry, and the entry cannot be saved while ${one ? "it is" : "they are"} here. Take ${one ? "it" : "them"} out; if what ${one ? "it says" : "they say"} matters, write it into the text or a field above first.`,
      empty: false,
    });
  }
  return out;
}

/** The problem of one field, if it has one. */
export const problemOf = (problems: readonly FieldProblem[], field: string): FieldProblem | undefined => problems.find((p) => p.field === field);

/** What stands between the form and its save button, as a short list of the fields' labels. Empty: it can be saved. */
export const stillNeeded = (problems: readonly FieldProblem[]): string[] => [...new Set(problems.map((p) => p.label))];

/** "37 / 80": how much of a field's length is used. */
export const used = (value: string, field: keyof typeof LIMITS): string => `${value.trim().length} / ${LIMITS[field]}`;
