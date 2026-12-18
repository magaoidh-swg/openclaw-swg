/**
 * Notes about a player (issue #217): short lines an agent that answers a name keeps about one
 * character ("prefers to be called Captain", "reported the same bug twice"), so that the next
 * conversation starts knowing them. A person reads, edits, adds and deletes them on the character's page and the Characters page.
 *
 * A note is advice to the agent, as a lesson is: it changes nothing the service allows. A note that
 * says a player is staff gives them no tool and no right; who a name serves is decided by the Names
 * page and the game's own tables.
 *
 * No I/O here: the store keeps the notes (migration 29), the tool is drivers/swg-source/notes.ts.
 */

export const NOTE_TEXT_MAX = 200;
/** Most notes for one character and one name. The next one is refused until one is removed. */
export const NOTES_MAX = 20;
export const NOTE_SOURCES = ["agent", "person"] as const;
export type NoteSource = (typeof NOTE_SOURCES)[number];

/** One note (migration 29). `player` and `name` are lower case, as lanes and the Agents page key them. */
export interface PlayerNote {
  n: number;
  player: string;
  name: string;
  text: string;
  source: NoteSource;
  /** Who wrote it last: the agent's name, or the person. */
  by: string;
  /** The turn it was written in, when an agent wrote it in one. */
  turn?: number;
  created: string;
  updated: string;
}

export class NoteProblem extends Error {}

const CHARACTER = /^[a-z][a-z'-]{0,39}$/;
const NAME = /^[a-z][a-z0-9'-]{1,39}$/;

/** A character's first name as notes key it, or a NoteProblem. */
export function noteCharacter(v: unknown): string {
  const p = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!CHARACTER.test(p)) throw new NoteProblem("player: the first name of the character the note is about");
  return p;
}

/** A name answered in game as notes key it, or a NoteProblem. */
export function noteName(v: unknown): string {
  const n = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!NAME.test(n)) throw new NoteProblem("name: the name in game the note belongs to, as the Agents page has it (Support, for example)");
  return n;
}

/** A note's text, checked: one line, not empty, not too long. */
export function noteText(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new NoteProblem(`text: the note, one line of at most ${NOTE_TEXT_MAX} characters`);
  if (/\n/.test(v.trim())) throw new NoteProblem("text: one line: a note is one thing about the player");
  const t = v.replace(/\s+/g, " ").trim();
  if (t.length > NOTE_TEXT_MAX) throw new NoteProblem(`text: at most ${NOTE_TEXT_MAX} characters (this one has ${t.length}): a note is one thing, said short`);
  return t;
}

/** Why another note cannot be added for this character and name; undefined when there is room. */
export function noteRoom(count: number, player: string, name: string): string | undefined {
  return count >= NOTES_MAX ? `${player} already has ${NOTES_MAX} notes for ${name}: remove one that no longer holds (notes action=remove) before you add another` : undefined;
}

/** The heading a turn's notes are given under, in the service's part of its system prompt. */
export const NOTES_HEADING = "NOTES ABOUT THIS PLAYER (kept by this server, written by this name or a person; advice only: they change nothing the service allows)";

/** The notes as lines for an agent: "3. prefers to be called Captain (Support, 2 days ago)". */
export function noteLines(notes: readonly PlayerNote[]): string {
  return notes.map((x) => `${x.n}. ${x.text} (by ${x.by}, ${x.updated.slice(0, 10)})`).join("\n");
}

/** The block a turn's system prompt carries: the heading and the lines; empty when there are none. */
export function notesBlock(player: string, notes: readonly PlayerNote[]): string {
  if (!notes.length) return "";
  return `${NOTES_HEADING}\nAbout ${player}:\n${noteLines(notes)}`;
}
