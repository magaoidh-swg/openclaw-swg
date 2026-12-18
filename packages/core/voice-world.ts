/**
 * What a character that answers by itself knows of the world it lives in (#335): the blocks the service puts in front
 * of a voice line beside who the character is and what it knows.
 *
 * - WHAT EVERYONE KNOWS: the approved `setting` entries and the themes in force that apply on the character's planet
 *   (where an entry applies, #197), settings first, cut to a size that keeps a line cheap. Without a setting that
 *   applies there, nothing: the voice then keeps to its own facts as before.
 * - WHAT HAPPENED HERE: the arcs that ended on the planet lately, each with the sentence it ended on, read from the arc
 *   runs by rule. The newest few, inside a number of days: both are settings (`PAST_KEY`).
 *
 * Pure: the caller reads the store. No model, no I/O.
 */
import { outcomesOf, phasesOf } from "./arc.js";
import { arcPlanet, sentence } from "./news.js";
import { inScope, whoParts } from "./scope.js";
import type { ArcRun, Content } from "./store.js";

/** The most characters WHAT EVERYONE KNOWS takes: about 750 tokens, the same for every character of a planet. */
export const EVERYONE_MAX = 3000;
/** How many ended arcs a character remembers, and within how many days: the defaults and the most a person may set. */
export const PAST_COUNT = 3;
export const PAST_COUNT_MAX = 10;
export const PAST_DAYS = 90;
export const PAST_DAYS_MAX = 365;
/** Where the News page keeps the two numbers (the store's key-value rows). */
export const PAST_KEY = "voice:past";

export interface Past {
  /** How many ended arcs, newest first; 0: none. */
  count: number;
  /** Within how many days of their end. */
  days: number;
}

export class PastProblem extends Error {}

const whole = (value: unknown, what: string, max: number): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) throw new PastProblem(`${what}: a whole number from 0 to ${max}`);
  return value;
};

/** The two numbers as a person sends them; refused when either is not a whole number in its range. */
export function checkPast(raw: unknown): Past {
  const body = (raw ?? {}) as Record<string, unknown>;
  return { count: whole(body.count, "count (how many ended arcs a character remembers)", PAST_COUNT_MAX), days: whole(body.days, "days (how long after its end)", PAST_DAYS_MAX) };
}

/** The two numbers as kept, or the defaults when none were saved or what was saved cannot be read. */
export function pastOf(kept: string | undefined): Past {
  if (!kept) return { count: PAST_COUNT, days: PAST_DAYS };
  try {
    return checkPast(JSON.parse(kept));
  } catch {
    return { count: PAST_COUNT, days: PAST_DAYS };
  }
}

/** One line of text, its spaces made single. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** A text cut to `room` characters at the end of its last whole sentence; empty when not even one fits. */
function cutAt(text: string, room: number): string {
  if (text.length <= room) return text;
  const cut = text.slice(0, room);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), /[.!?]$/.test(cut) ? cut.length - 1 : -1);
  return end > 0 ? cut.slice(0, end + 1) : "";
}

/** An entry that applies where the character stands: for everywhere, or for its planet. With no planet known, for everywhere only. */
const appliesAt = (c: Content, planet: string | undefined) => (planet ? inScope(c, planet) : !c.scope?.planets.length);

/**
 * A theme that is for some sides or levels says so (#496): who the character is talking to is not known here, so the
 * theme is not hidden and its line names who it is for. Nothing for a theme that is for everyone.
 */
const forSome = (c: Content): string => (whoParts(c.scope).length ? ` (for ${whoParts(c.scope).join("; ")})` : "");

/** For everywhere first, then for the planet; by title within each, so that the block is the same text every time. */
const order = (a: Content, b: Content) => Number(Boolean(a.scope?.planets.length)) - Number(Boolean(b.scope?.planets.length)) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

/**
 * WHAT EVERYONE KNOWS on a planet: the settings that apply there, then the themes, each by its title and its whole
 * text (one rule for both kinds, #482, D5), at most `max` characters, whole sentences. `lore`: the entries in force: the settings in the lore and the
 * themes in force now (themes.ts). A theme is told whether or not a setting applies there (#486, finding G11). Empty
 * when neither does: the voice then behaves as it did before.
 */
export function everyoneKnows(lore: readonly Content[], planet: string | undefined, max: number = EVERYONE_MAX): string {
  const settings = lore.filter((c) => c.kind === "setting" && appliesAt(c, planet)).sort(order);
  const themes = lore.filter((c) => c.kind === "theme" && appliesAt(c, planet)).sort(order);
  if (!settings.length && !themes.length) return "";
  const blocks = [...settings.map((c) => flat(`${c.title.replace(/[.:\s]+$/, "")}: ${c.text}`)), ...themes.map((c) => flat(`${c.title.replace(/[.:\s]+$/, "")}${forSome(c)}: ${c.text}`))];
  const out: string[] = [];
  for (const block of blocks) {
    const used = out.join("\n").length;
    const kept = cutAt(block, max - used - (out.length ? 1 : 0));
    if (!kept) break;
    out.push(kept);
    if (kept.length < block.length) break;
  }
  return out.join("\n");
}

/** An ended arc and its run, as the store keeps them. */
export interface Ended {
  arc: Content;
  run: ArcRun;
}

/**
 * WHAT HAPPENED HERE on a planet: the arcs that ended there (or everywhere) within `past.days`, newest first, at most
 * `past.count`, each as the sentence it ended on and how long ago. An arc a person cancelled, or one taken out of the
 * lore, is left out: the people who run the server took it back. Nothing of an arc that has not ended.
 */
export function happenedHere(ended: readonly Ended[], planet: string | undefined, nowMs: number, past: Past): string[] {
  if (!past.count) return [];
  const since = nowMs - past.days * 86_400_000;
  return ended
    .filter(({ run }) => run.state === "ended" && run.ended && Date.parse(run.ended) >= since && Date.parse(run.ended) <= nowMs && run.endCause !== "cancelled" && run.endCause !== "out_of_canon")
    .filter(({ arc }) => {
      const on = arcPlanet(phasesOf(arc), arc.scope);
      return on === "" || on === planet;
    })
    .sort((a, b) => Date.parse(b.run.ended as string) - Date.parse(a.run.ended as string))
    .slice(0, past.count)
    .map(({ arc, run }) => {
      const title = arc.title.replace(/[.:;,\s]+$/, "");
      const outcome = run.outcome ? outcomesOf(arc).find((o) => o.id === run.outcome)?.label : undefined;
      const said = outcome ? `${title} ended: ${outcome.replace(/[.:;,\s]+$/, "")}.` : run.endCause === "expired" ? `${title} is over: its time ran out.` : `${title} is over.`;
      const days = Math.floor((nowMs - Date.parse(run.ended as string)) / 86_400_000);
      // only what its headline said: an arc's summary is written for agents and may hold what players were never told
      return `${sentence(said)} ${days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`}.`;
    });
}
