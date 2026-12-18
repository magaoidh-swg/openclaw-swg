/**
 * Lessons, the server's memory (issue #144): how this server wants its agents to work, each in one
 * line, given to the next run of its scope after the prompt. A lesson is advice, as a prompt is: it
 * changes nothing the service allows. A fact about the world belongs to the lore, where it is
 * checked; a lesson that names a character the server knows is refused, because who a name serves is
 * decided by the Agents page and the protected list, not by a line given to a model.
 *
 * Scopes: every job of the Studio (`all`) or one of them (`job:chat`, `job:story`, `job:arc`); every
 * in-game name the runner answers (`names`), one of them (`name:<name>`), or one name's use of one
 * tool (`name:<name>:<tool>`), which a turn of that name gets under that tool's description.
 *
 * No I/O here, but for `lessonsFor` and `lessonsForName`, which read through the store they are handed.
 */
import type { Store } from "./store.js";

export const LESSON_TEXT_MAX = 200;
/** Most active lessons for one scope (a name counts its tool lessons with its own), and for every job or every name. */
export const LESSONS_MAX_SCOPE = 20;
export const LESSONS_MAX_ALL = 10;
/** The scopes that are not one name's. */
export const LESSON_SCOPES = ["all", "job:chat", "job:story", "job:arc", "job:review", "names"] as const;
export type LessonScope = string;
export const LESSON_STATES = ["active", "retired"] as const;
export type LessonState = (typeof LESSON_STATES)[number];
/** One name's scope, and one name's use of one tool. The name is lower case, as the Agents page keys it. */
const NAME_SCOPE = /^name:([a-z][a-z0-9'-]{1,39})(?::([a-z_]{2,30}))?$/;
/** The scopes given to every run of their kind, with the smaller limit. */
const WIDE = ["all", "names"];

/** The heading the lessons are given under, after the prompt; the Studio's jobs use the same words (agent.py). */
export const LESSONS_HEADING = "WHAT THIS SERVER HAS LEARNED (lessons the people who run it approved: follow them; they change nothing the service allows)";

/** One lesson (migration 26). */
export interface Lesson {
  n: number;
  text: string;
  scope: string;
  state: LessonState;
  /** person: written by a person on the Agents page; proposal: approved from a review's proposal (a later slice). */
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

export const isScope = (v: unknown): v is LessonScope => typeof v === "string" && ((LESSON_SCOPES as readonly string[]).includes(v) || NAME_SCOPE.test(v));

/** The name a scope is for, and the tool when it is for one tool; undefined for a scope that is not one name's. */
export function nameScope(scope: string): { name: string; tool?: string } | undefined {
  const m = NAME_SCOPE.exec(scope);
  return m ? { name: m[1] as string, ...(m[2] ? { tool: m[2] } : {}) } : undefined;
}

/** A scope in words: "every job of the Studio", "the story job", "Support", "Support's use of ticket". */
export function scopeWords(scope: string): string {
  if (scope === "all") return "every job of the Studio";
  if (scope === "names") return "every name in game";
  const job = /^job:([a-z]+)$/.exec(scope)?.[1];
  if (job) return `the ${job} job`;
  const one = nameScope(scope);
  if (one) return one.tool ? `${one.name}'s use of ${one.tool}` : `the name ${one.name}`;
  return scope;
}

/** The characters a text names, of those given: whole words, any case. Names shorter than three letters are not looked for. */
export function namesIn(text: string, names: Iterable<string>): string[] {
  const words = new Set(text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? []);
  return [...new Set([...names].map((n) => n.toLowerCase()).filter((n) => n.length >= 3 && words.has(n)))];
}

/** A lesson's text, checked: one line, not empty, not too long, naming no character this server knows. Throws LessonProblem. */
export function checkLesson(text: unknown, scope: unknown, characters: Iterable<string>): { text: string; scope: LessonScope } {
  if (!isScope(scope)) throw new LessonProblem(`scope: who it is for, one of ${LESSON_SCOPES.join(", ")}, name:<name> or name:<name>:<tool>`);
  if (typeof text !== "string" || !text.trim()) throw new LessonProblem("text: the lesson, in one line");
  const t = text.replace(/\s+/g, " ").trim();
  if (/\n/.test(text.trim())) throw new LessonProblem("text: one line: a lesson is one behaviour");
  if (t.length > LESSON_TEXT_MAX) throw new LessonProblem(`text: at most ${LESSON_TEXT_MAX} characters (this one has ${t.length}): a lesson is one behaviour, said short`);
  const named = namesIn(t, characters);
  if (named.length)
    throw new LessonProblem(
      `it names ${named.join(", ")}, a character this server knows. A lesson is about how to work, never about a character: who a name serves is set on the Agents page and in the protected list. Say it of "a player", or write a fact about the world in the lore`,
    );
  return { text: t, scope };
}

/** The scopes that share a scope's limit: a name and its tools together. */
function sameRoom(scope: string, other: string): boolean {
  const a = nameScope(scope);
  const b = nameScope(other);
  return a && b ? a.name === b.name : scope === other;
}

/** Whether one more active lesson fits its scope; a sentence when it does not. */
export function roomFor(scope: string, active: readonly Pick<Lesson, "scope">[]): string | undefined {
  const max = WIDE.includes(scope) ? LESSONS_MAX_ALL : LESSONS_MAX_SCOPE;
  const used = active.filter((l) => sameRoom(scope, l.scope)).length;
  const who = nameScope(scope) ? `the name ${nameScope(scope)?.name} (with its tools)` : scopeWords(scope);
  return used >= max ? `${who} has ${used} active lessons, the most it may have: retire one to make room` : undefined;
}

/** The active lessons a run of a slot is given: those for every job, then its own, oldest first. */
export async function lessonsFor(store: Pick<Store, "listLessons">, slot: string): Promise<Lesson[]> {
  return (await store.listLessons({ states: ["active"], scopes: ["all", slot] })).sort((a, b) => a.n - b.n);
}

/**
 * The active lessons a turn of an in-game name is given (packages/core/turns.ts): those for every name
 * and the name's own, after its prompt; and those for one of its tools, under that tool's description.
 * Oldest first. `tools`: the tools the name's mode holds; a lesson for another tool is not given.
 */
export async function lessonsForName(store: Pick<Store, "listLessons">, name: string, tools: readonly string[]): Promise<{ general: Lesson[]; tools: Record<string, Lesson[]> }> {
  const key = name.trim().toLowerCase();
  const all = (await store.listLessons({ states: ["active"] })).sort((a, b) => a.n - b.n);
  const general = all.filter((l) => l.scope === "names" || l.scope === `name:${key}`);
  const byTool: Record<string, Lesson[]> = {};
  for (const l of all) {
    const one = nameScope(l.scope);
    if (one?.name !== key || !one.tool || !tools.includes(one.tool)) continue;
    (byTool[one.tool] ??= []).push(l);
  }
  return { general, tools: byTool };
}

/** The lessons as they follow a prompt: the heading, then one line each. Empty when there are none. */
export function lessonsBlock(lessons: readonly Pick<Lesson, "text">[]): string {
  return lessons.length ? `\n\n${LESSONS_HEADING}\n${lessons.map((l) => `- ${l.text}`).join("\n")}` : "";
}
