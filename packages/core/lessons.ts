/**
 * Lessons, the server's memory (issue #144): how this server wants its agents to work, each in one
 * line, given to the next run of its scope after the prompt. A lesson is advice, as a prompt is: it
 * changes nothing the service allows. A fact about the world belongs to the canon, where it is
 * checked; a lesson that names a character the server knows is refused, because who a name serves is
 * decided by the Names page and the protected list, not by a line given to a model.
 *
 * Scopes now: every job of the Studio (`all`) or one of them (`job:chat`, `job:story`, `job:arc`).
 * The in-game names' scopes come with their turns (a later slice).
 *
 * No I/O here, but for `lessonsFor`, which reads through the store it is handed.
 */
import type { Store } from "./store.js";

export const LESSON_TEXT_MAX = 200;
/** Most active lessons for one scope, and for every job. */
export const LESSONS_MAX_SCOPE = 20;
export const LESSONS_MAX_ALL = 10;
export const LESSON_SCOPES = ["all", "job:chat", "job:story", "job:arc"] as const;
export type LessonScope = (typeof LESSON_SCOPES)[number];
export const LESSON_STATES = ["active", "retired"] as const;
export type LessonState = (typeof LESSON_STATES)[number];

/** One lesson (migration 26). */
export interface Lesson {
  n: number;
  text: string;
  scope: string;
  state: LessonState;
  /** person: written by a person on the Memory page; proposal: approved from a review's proposal (a later slice). */
  source: string;
  proposal?: number;
  /** The feedback it rests on, by number. */
  feedback: number[];
  by: string;
  created: string;
  updated: string;
  retiredBy?: string;
  /** How many runs it was given to. */
  given: number;
}

export class LessonProblem extends Error {}

export const isScope = (v: unknown): v is LessonScope => typeof v === "string" && (LESSON_SCOPES as readonly string[]).includes(v);

/** A scope in words: "every job of the Studio", "the story job". */
export function scopeWords(scope: string): string {
  if (scope === "all") return "every job of the Studio";
  const job = /^job:([a-z]+)$/.exec(scope)?.[1];
  return job ? `the ${job} job` : scope;
}

/** The characters a text names, of those given: whole words, any case. Names shorter than three letters are not looked for. */
export function namesIn(text: string, names: Iterable<string>): string[] {
  const words = new Set(text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? []);
  return [...new Set([...names].map((n) => n.toLowerCase()).filter((n) => n.length >= 3 && words.has(n)))];
}

/** A lesson's text, checked: one line, not empty, not too long, naming no character this server knows. Throws LessonProblem. */
export function checkLesson(text: unknown, scope: unknown, characters: Iterable<string>): { text: string; scope: LessonScope } {
  if (!isScope(scope)) throw new LessonProblem(`scope: who it is for, one of ${LESSON_SCOPES.join(", ")}`);
  if (typeof text !== "string" || !text.trim()) throw new LessonProblem("text: the lesson, in one line");
  const t = text.replace(/\s+/g, " ").trim();
  if (/\n/.test(text.trim())) throw new LessonProblem("text: one line: a lesson is one behaviour");
  if (t.length > LESSON_TEXT_MAX) throw new LessonProblem(`text: at most ${LESSON_TEXT_MAX} characters (this one has ${t.length}): a lesson is one behaviour, said short`);
  const named = namesIn(t, characters);
  if (named.length)
    throw new LessonProblem(
      `it names ${named.join(", ")}, a character this server knows. A lesson is about how to work, never about a character: who a name serves is set on the Names page and in the protected list. Say it of "a player", or write a fact about the world in the canon`,
    );
  return { text: t, scope };
}

/** Whether one more active lesson fits its scope; a sentence when it does not. */
export function roomFor(scope: string, active: readonly Pick<Lesson, "scope">[]): string | undefined {
  const max = scope === "all" ? LESSONS_MAX_ALL : LESSONS_MAX_SCOPE;
  const used = active.filter((l) => l.scope === scope).length;
  return used >= max ? `${scopeWords(scope)} has ${used} active lessons, the most it may have: retire one to make room` : undefined;
}

/** The active lessons a run of a slot is given: those for every job, then its own, oldest first. */
export async function lessonsFor(store: Pick<Store, "listLessons">, slot: string): Promise<Lesson[]> {
  return (await store.listLessons({ states: ["active"], scopes: ["all", slot] })).sort((a, b) => a.n - b.n);
}
