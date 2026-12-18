// The News page's "Write a headline" form (#433): what it holds, what is wrong with it as it stands, and the form
// tool the Writer fills it in with. The Writer sets the fields; the person reads them and presses Publish. Every
// limit is the service's (packages/core/news.ts, through content-form.generated.ts); the service's check that
// saves nothing is POST /api/news/check. No React; tested in packages/web/news-form.test.ts.
import { CONTENT_FORM } from "./content-form.generated";
import { flatShape, formOf } from "./form-state";
import { listWords, refusedLine, type Built, type FormTool } from "./form-tools";

/** A headline as the form holds it: the days as the number field holds them, the planet empty for everywhere. */
export interface NewsDraft {
  text: string;
  planet: string;
  days: string;
}

export const NEWS_LIMITS = { text: CONTENT_FORM.more.newsText, days: CONTENT_FORM.more.newsDays, daysDefault: CONTENT_FORM.more.newsDaysDefault } as const;

export const EMPTY_NEWS: NewsDraft = { text: "", planet: "", days: String(NEWS_LIMITS.daysDefault) };

/** The headline form's moves: each field is a part. */
export const newsForm = formOf<NewsDraft>(flatShape());

export interface NewsFieldProblem {
  field: keyof NewsDraft;
  problem: string;
  /** Nothing is written in it yet. */
  empty: boolean;
}

/** A headline as the service keeps one: on one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** What is wrong with the form as it stands. `planets`: the planets a headline can be news on. */
export function newsProblems(draft: NewsDraft, planets: readonly string[] = []): NewsFieldProblem[] {
  const out: NewsFieldProblem[] = [];
  const length = oneLine(draft.text).length;
  if (!length) out.push({ field: "text", problem: "A headline is needed.", empty: true });
  else if (length > NEWS_LIMITS.text) out.push({ field: "text", problem: `${length - NEWS_LIMITS.text} over the ${NEWS_LIMITS.text} characters a headline may have.`, empty: false });
  if (draft.planet && planets.length && !planets.includes(draft.planet)) out.push({ field: "planet", problem: `Not a planet a headline can be news on. They are: ${planets.join(", ")}.`, empty: false });
  const days = Number(draft.days);
  if (draft.days.trim() && (!Number.isFinite(days) || days < 1 || days > NEWS_LIMITS.days)) out.push({ field: "days", problem: `From 1 to ${NEWS_LIMITS.days} days.`, empty: false });
  return out;
}

/** The form as the save, or the check that saves nothing, is sent it. */
export const newsEntry = (draft: NewsDraft): { text: string; planet: string; days: number } => ({ text: draft.text, planet: draft.planet, days: Number(draft.days) || NEWS_LIMITS.daysDefault });

const S = CONTENT_FORM.schema.news;
const NAMES = ["text", "planet", "days"] as const;
const WORDS: Record<string, string> = { text: "the headline", planet: "where it is news", days: "how many days it is news" };
const LABELS: Record<string, string> = { text: "Headline", planet: "Where it is news", days: "News for how many days" };

/** set_fields as the headline form offers it. `planets`: the planets the form's own list offers. */
export function newsTool(planets: readonly string[]): FormTool {
  return {
    name: "set_fields",
    description:
      "Sets fields of the headline form the person has open on the News page: text, planet, days. Give only the fields to change; a field not given is left as it is. Publishes nothing: the person reads the headline and publishes it. Answers with the form read back, or with what was refused and why; when a value is refused, none of the call's values is set.",
    parameters: {
      type: "object",
      additionalProperties: false,
      minProperties: 1,
      properties: { text: S.text, planet: { type: "string", enum: ["", ...planets], description: S.planet.description }, days: S.days },
    },
  };
}

/** The headline form with the values the Writer asked for, or why none of them was set. */
export function setNewsFields(draft: NewsDraft, args: unknown, planets: readonly string[] = []): Built<NewsDraft> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return { ok: false, problems: [`Give the fields to set: ${NAMES.join(", ")}.`] };
  const asked = Object.entries(args as Record<string, unknown>);
  const problems: string[] = [];
  const next: NewsDraft = { ...draft };
  const set: string[] = [];
  for (const [name, value] of asked) {
    if (name === "text" && typeof value === "string") next.text = oneLine(value);
    else if (name === "planet" && typeof value === "string") next.planet = ["everywhere", "all"].includes(value.trim().toLowerCase()) ? "" : value.trim().toLowerCase();
    else if (name === "days" && typeof value === "number") next.days = String(value);
    else if ((NAMES as readonly string[]).includes(name)) problems.push(`${name}: ${name === "days" ? "give it as a number" : "give it as text"}.`);
    else problems.push(`${name}: not a field of this form. It has: ${NAMES.join(", ")}.`);
    if ((NAMES as readonly string[]).includes(name) && !set.includes(name)) set.push(name);
  }
  if (!asked.length) problems.push(`Nothing to set: give at least one of ${NAMES.join(", ")}.`);
  if (problems.length) return { ok: false, problems };
  for (const problem of newsProblems(next, planets)) if (set.includes(problem.field)) problems.push(`${problem.field}: ${problem.problem}`);
  return problems.length ? { ok: false, problems } : { ok: true, draft: next, set: NAMES.filter((name) => set.includes(name)) };
}

/** The headline form as the Writer reads it. */
export const newsReadBack = (draft: NewsDraft): Record<string, string> => ({ text: draft.text.trim() ? draft.text : "(empty)", planet: draft.planet || "(everywhere)", days: draft.days.trim() || `(${NEWS_LIMITS.daysDefault})` });

/** "Set the headline and where it is news." */
export const newsSetLine = (set: readonly string[]): string => `Set ${listWords(set.map((name) => WORDS[name] ?? name))}.`;

/** "Refused: Headline: 12 over the 200 characters a headline may have." */
export const newsRefusedLine = (problems: readonly string[]): string => refusedLine(problems, LABELS);
