/**
 * An arc pattern: an arc a person approved with slots instead of a resource type's name, its planet
 * and its richest place. A type's name is not known until the game rolls it, so what a person
 * approves is the pattern; each time the resource report shows a live type that fits, the service
 * fills the slots and writes the arc as a **draft**, which waits for a person like any other
 * (docs/proposals/resources.md, 8.1; docs/design/game-master.md, "An arc pattern").
 *
 *   data.pattern = { classes: ["iron_kammris"], planet?: "tatooine", rare?: true, minDays?: 5 }
 *   slots, anywhere in the title, the summary, the text and the phases:
 *     {type} {class} {planet} {x} {z} {density}
 *   a field that is the slot {x} or {z} alone becomes the number
 *
 * A pattern is never started itself. Pure: no I/O.
 */
import { ArcProblem, checkAudience, checkOutcomes, checkPhases, RESOURCE_PLANET, type ArcPhase } from "./arc.js";
import { RESOURCE_DAYS_MAX } from "./conditions.js";
import { strayFields } from "./kind-fields.js";
import { LEAVING_DAYS, type TypeView } from "./resources.js";
import type { Content } from "./store.js";

export const PATTERN_SLOTS = ["{type}", "{class}", "{planet}", "{x}", "{z}", "{density}"] as const;
/** Slots that need the richest point of the type, asked of the planet's game server. */
export const PLACE_SLOTS = ["{x}", "{z}", "{density}"] as const;
export const PATTERN_CLASSES_MAX = 20;
/** A resource class as the game's tables name it. */
export const PATTERN_CLASS = /^[a-z0-9_]{2,64}$/;
/** The fewest days left a type may have and still be drafted: one that is about to leave makes no story. */
export const PATTERN_MIN_DAYS_DEFAULT = LEAVING_DAYS + 1;

export interface ArcPattern {
  /** The resource classes (as the game's tables name them: iron_kammris) whose new types fit. */
  classes: string[];
  /** Only a type on this planet; unset: the first planet the type is on. */
  planet?: string;
  /** Only a type the report marks rare. */
  rare?: boolean;
  /** Only a type with at least this many days left. */
  minDays: number;
}

/** What fills the slots. */
export interface PatternSlots {
  type: string;
  /** The class as players call it: Kammris Iron. */
  class: string;
  planet: string;
  x?: number;
  z?: number;
  /** 0 to 1. */
  density?: number;
}

/** Values that pass every check, to see whether a pattern makes a valid arc once filled. */
const SAMPLE: PatternSlots = { type: "Sample", class: "Sample Class", planet: "tatooine", x: 0, z: 0, density: 0.5 };

/** Is there a pattern in these fields? */
export function hasPattern(data: unknown): boolean {
  return typeof data === "object" && data !== null && !Array.isArray(data) && (data as { pattern?: unknown }).pattern !== undefined && (data as { pattern?: unknown }).pattern !== null;
}

/**
 * The pattern in an arc's fields, checked, and checked again as the arc it makes: filled with sample
 * values, its phases, outcomes and audience must pass. Throws ArcProblem naming what is wrong.
 */
export function checkPattern(data: unknown): ArcPattern {
  const raw = (data as { pattern?: unknown }).pattern;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ArcProblem("data.pattern: {classes, planet?, rare?, minDays?}: which new resource types make a draft of this arc");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.classes) || r.classes.length < 1 || r.classes.length > PATTERN_CLASSES_MAX || r.classes.some((c) => typeof c !== "string" || !PATTERN_CLASS.test(c.trim()))) {
    throw new ArcProblem(`data.pattern classes: 1 to ${PATTERN_CLASSES_MAX} resource classes as the game's tables name them, such as iron_kammris`);
  }
  const out: ArcPattern = { classes: [...new Set((r.classes as string[]).map((c) => c.trim()))], minDays: PATTERN_MIN_DAYS_DEFAULT };
  if (r.planet !== undefined && r.planet !== null && r.planet !== "") {
    if (typeof r.planet !== "string" || !RESOURCE_PLANET.test(r.planet.trim().toLowerCase())) throw new ArcProblem("data.pattern planet: a planet as the game names it, such as tatooine; leave it out for any");
    out.planet = r.planet.trim().toLowerCase();
  }
  if (r.rare !== undefined && r.rare !== null) {
    if (typeof r.rare !== "boolean") throw new ArcProblem("data.pattern rare: true for rare types only");
    if (r.rare) out.rare = true;
  }
  if (r.minDays !== undefined && r.minDays !== null && r.minDays !== "") {
    if (typeof r.minDays !== "number" || !Number.isInteger(r.minDays) || r.minDays < 1 || r.minDays > RESOURCE_DAYS_MAX) throw new ArcProblem(`data.pattern minDays: the fewest days left a type may have, 1 to ${RESOURCE_DAYS_MAX}`);
    out.minDays = r.minDays;
  }
  const filled = fillData(data, { ...SAMPLE, planet: out.planet ?? SAMPLE.planet });
  try {
    checkOutcomes(filled, checkPhases(filled));
    checkAudience(filled);
  } catch (e) {
    if (e instanceof ArcProblem) throw new ArcProblem(`with its slots filled, ${e.message}`);
    throw e;
  }
  return out;
}

/** The pattern of a stored arc; undefined when it has none, or one that does not pass. */
export function patternOf(arc: Pick<Content, "data" | "kind">): ArcPattern | undefined {
  if (arc.kind !== "arc") return undefined;
  try {
    const data: unknown = JSON.parse(arc.data);
    return hasPattern(data) ? checkPattern(data) : undefined;
  } catch {
    return undefined;
  }
}

/** Does a pattern use the richest point of the type? Then the planet's game server is asked before it is filled. */
export function usesPlace(arc: Pick<Content, "title" | "summary" | "text" | "data">): boolean {
  const all = [arc.title, arc.summary, arc.text, arc.data].join("\n");
  return PLACE_SLOTS.some((slot) => all.includes(slot));
}

/** The planet a live type fits a pattern on; undefined when it does not fit. */
export function fits(p: ArcPattern, t: TypeView): string | undefined {
  if (!p.classes.includes(t.class)) return undefined;
  if (p.rare && !(t.rare && (t.rare.onePlanet || t.rare.top.length))) return undefined;
  if (t.daysLeft < p.minDays) return undefined;
  if (p.planet) return t.planets.includes(p.planet) ? p.planet : undefined;
  return [...t.planets].sort()[0];
}

function fillText(text: string, s: PatternSlots): string {
  return text
    .replaceAll("{type}", s.type)
    .replaceAll("{class}", s.class)
    .replaceAll("{planet}", s.planet)
    .replaceAll("{x}", s.x === undefined ? "{x}" : String(Math.round(s.x)))
    .replaceAll("{z}", s.z === undefined ? "{z}" : String(Math.round(s.z)))
    .replaceAll("{density}", s.density === undefined ? "{density}" : `${Math.round(s.density * 100)} %`);
}

function fillValue(v: unknown, s: PatternSlots): unknown {
  if (v === "{x}" && s.x !== undefined) return Math.round(s.x);
  if (v === "{z}" && s.z !== undefined) return Math.round(s.z);
  if (typeof v === "string") return fillText(v, s);
  if (Array.isArray(v)) return v.map((x) => fillValue(x, s));
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillValue(x, s)]));
  return v;
}

/**
 * The fields filled, without the pattern, and without a field an arc does not have (#494): a pattern saved before
 * such a field was refused still writes its drafts, and a draft is checked like any entry.
 */
function fillData(data: unknown, s: PatternSlots): Record<string, unknown> {
  const { pattern: _pattern, ...rest } = data as Record<string, unknown>;
  for (const key of strayFields("arc", rest)) delete rest[key];
  return fillValue(rest, s) as Record<string, unknown>;
}

/** The arc a pattern makes for one type: its words and fields filled, the pattern left out and where it came from kept. */
export function fillPattern(arc: Pick<Content, "id" | "title" | "summary" | "text" | "data">, s: PatternSlots): { title: string; summary: string; text: string; data: string } {
  const data = { ...fillData(JSON.parse(arc.data), s), from: { pattern: arc.id, type: s.type, planet: s.planet } };
  return { title: fillText(arc.title, s), summary: fillText(arc.summary, s), text: fillText(arc.text, s), data: JSON.stringify(data) };
}

/** The pattern a drafted arc was filled from, when it was. */
export function filledFrom(arc: Pick<Content, "data">): { pattern: string; type: string; planet: string } | undefined {
  try {
    const from = (JSON.parse(arc.data) as { from?: { pattern?: unknown; type?: unknown; planet?: unknown } }).from;
    return typeof from?.pattern === "string" && typeof from.type === "string" && typeof from.planet === "string" ? { pattern: from.pattern, type: from.type, planet: from.planet } : undefined;
  } catch {
    return undefined;
  }
}

/** One line about a pattern, for a person or an agent. */
export function patternText(p: ArcPattern): string {
  return `a draft is written for each new ${p.rare ? "rare " : ""}type of ${p.classes.join(", ")}${p.planet ? ` on ${p.planet}` : ""} with ${p.minDays} or more days left`;
}

/** A pattern's phases as written, slots and all, for a page to show; none when they cannot be read. Never run. */
export function patternPhases(arc: Pick<Content, "data">): ArcPhase[] {
  try {
    const phases = (JSON.parse(arc.data) as { phases?: unknown }).phases;
    return Array.isArray(phases) ? (phases.filter((p) => typeof p === "object" && p !== null && typeof (p as { title?: unknown }).title === "string") as ArcPhase[]) : [];
  } catch {
    return [];
  }
}
