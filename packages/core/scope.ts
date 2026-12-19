/**
 * Who and where a lore entry is for (issues #197, #496): one object, the entry's `scope`, with three words, each a
 * list the game can answer for a character.
 *
 *   scope.planets   where: the game's ground planets            the kinds of SCOPED_KINDS
 *   scope.sides     which side: rebel, imperial, neutral        a theme, a server event, an arc (WHO_KINDS)
 *   scope.levels    which levels: {min, max}, 1 to 90           a theme, a server event, an arc
 *
 *   an entry + what the game says of a character (Who: planet, side, level; each may be unknown)
 *     → fitsWho: told, or left out. A word of the character that is not known hides nothing:
 *       the line then says who and where it is for (whereLabel).
 *     → notFor: why a character is outside an entry's sides or levels, or that it cannot be said.
 *
 * A word left out means everyone, everywhere. Pure: no store and no game. The list of ground planets is the
 * driver's, passed in.
 *
 * A place has its one planet in its data, and a story the planets of its steps: they take no scope, and are
 * shown and filtered by the planets they have.
 */
import { planRefs, type Plan } from "./plan.js";
import type { ContentKind } from "./store.js";

/** The sides of the war a character can be on. A character on leave counts as neutral. */
export const SIDES = ["rebel", "imperial", "neutral"] as const;
export type Side = (typeof SIDES)[number];
/** The levels a character can have. */
export const SCOPE_LEVEL_MIN = 1;
export const SCOPE_LEVEL_MAX = 90;

/** The levels an entry is for, both ends counted. */
export interface Levels {
  min: number;
  max: number;
}

/** Who and where an entry is for. No scope (undefined) is everyone, everywhere. */
export interface Scope {
  /** None, or one to twelve of the game's ground planets, sorted, lower case. None is everywhere. */
  planets: string[];
  /** One or two of SIDES, in their order. Left out: every side. */
  sides?: Side[];
  /** Left out: every level. */
  levels?: Levels;
}

/** The kinds that take a "where it applies" of their own. */
export const SCOPED_KINDS: readonly ContentKind[] = ["setting", "theme", "event", "cast", "story_template", "scene_template", "chronicle_template", "arc"];
/** The kinds whose planets are their own fields: a place's planet, a story's steps. */
export const OWN_PLANET_KINDS: readonly ContentKind[] = ["place", "story"];
export const SCOPE_PLANETS_MAX = 12;

export class ScopeProblem extends Error {}

/** The kinds that are for players at a time, and so take sides and levels. */
export const WHO_KINDS: readonly ContentKind[] = ["theme", "event", "arc"];

export const takesScope = (kind: ContentKind): boolean => SCOPED_KINDS.includes(kind);
export const takesWho = (kind: ContentKind): boolean => WHO_KINDS.includes(kind);

const SCOPE_WORDS = ["planets", "sides", "levels"];
const WHO_TAKEN = "only a theme, a server event and an arc are for some characters";

/** The sides as sent: none, or one or two of SIDES, in their order. All three is every side: none. */
function checkSides(kind: ContentKind, raw: unknown): Side[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.some((s) => typeof s !== "string")) throw new ScopeProblem(`sides: a list of ${SIDES.join(", ")}, such as ["rebel"], or none for every side`);
  if (!raw.length) return undefined;
  if (!takesWho(kind)) throw new ScopeProblem(`a ${kind} takes no sides: ${WHO_TAKEN}`);
  const sides = (raw as string[]).map((s) => s.trim().toLowerCase());
  const unknown = sides.filter((s) => !(SIDES as readonly string[]).includes(s));
  if (unknown.length) throw new ScopeProblem(`sides: ${unknown.join(", ")} ${unknown.length === 1 ? "is not a side" : "are not sides"}. The sides: ${SIDES.join(", ")} (a character on leave counts as neutral)`);
  const twice = sides.find((s, i) => sides.indexOf(s) !== i);
  if (twice) throw new ScopeProblem(`sides names ${twice} twice`);
  const kept = SIDES.filter((s) => sides.includes(s));
  return kept.length === SIDES.length ? undefined : kept;
}

/** The levels as sent: none, or {min, max} with either left out for the lowest and the highest. 1 to 90 is every level: none. */
function checkLevels(kind: ContentKind, raw: unknown): Levels | undefined {
  if (raw === undefined || raw === null) return undefined;
  const shape = `levels: {"min": 20, "max": 40}, each a whole number from ${SCOPE_LEVEL_MIN} to ${SCOPE_LEVEL_MAX} (one may be left out), or none for every level`;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new ScopeProblem(shape);
  const v = raw as { min?: unknown; max?: unknown };
  if (Object.keys(v).some((k) => k !== "min" && k !== "max")) throw new ScopeProblem(shape);
  const none = (n: unknown) => n === undefined || n === null || n === "";
  if (none(v.min) && none(v.max)) return undefined;
  if (!takesWho(kind)) throw new ScopeProblem(`a ${kind} takes no levels: ${WHO_TAKEN}`);
  const level = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= SCOPE_LEVEL_MIN && n <= SCOPE_LEVEL_MAX;
  if ((!none(v.min) && !level(v.min)) || (!none(v.max) && !level(v.max))) throw new ScopeProblem(shape);
  const min = none(v.min) ? SCOPE_LEVEL_MIN : (v.min as number);
  const max = none(v.max) ? SCOPE_LEVEL_MAX : (v.max as number);
  if (min > max) throw new ScopeProblem(`levels: the lowest (${min}) is above the highest (${max})`);
  return min === SCOPE_LEVEL_MIN && max === SCOPE_LEVEL_MAX ? undefined : { min, max };
}

/**
 * Check a scope as it was sent (`{ planets: [...], sides: [...], levels: {min, max} }`, a list of planets, or
 * nothing) for an entry of `kind`, against this game's ground planets. Undefined is everyone, everywhere: nothing,
 * an empty list, no word. `ground` undefined: this server has no list of planets, and no planet can be named.
 */
export function checkScope(kind: ContentKind, raw: unknown, ground: readonly string[] | undefined): Scope | undefined {
  const where = checkPlanets(kind, raw, ground);
  let value = raw;
  if (typeof value === "string") value = value.trim() ? (JSON.parse(value) as unknown) : undefined; // checkPlanets has read it once
  const sent = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { sides?: unknown; levels?: unknown }) : {};
  const sides = checkSides(kind, sent.sides);
  const levels = checkLevels(kind, sent.levels);
  if (!where && !sides && !levels) return undefined;
  return { planets: where?.planets ?? [], ...(sides ? { sides } : {}), ...(levels ? { levels } : {}) };
}

/** The planets of a scope as it was sent. */
function checkPlanets(kind: ContentKind, raw: unknown, ground: readonly string[] | undefined): { planets: string[] } | undefined {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = value.trim() ? JSON.parse(value) : undefined;
    } catch {
      throw new ScopeProblem('where it applies: { "planets": ["tatooine", "rori"] }, or nothing for everywhere');
    }
  }
  if (value === undefined || value === null) return undefined;
  const list = Array.isArray(value) ? value : typeof value === "object" ? (value as { planets?: unknown }).planets : value;
  if (typeof value === "object" && !Array.isArray(value) && Object.keys(value).some((k) => !SCOPE_WORDS.includes(k))) {
    throw new ScopeProblem(`who and where takes planets, sides and levels only (it was sent ${Object.keys(value).filter((k) => !SCOPE_WORDS.includes(k)).join(", ")})`);
  }
  if (list === undefined || list === null) return undefined;
  if (!Array.isArray(list) || list.some((p) => typeof p !== "string")) throw new ScopeProblem('where it applies: a list of planets, such as ["tatooine", "rori"], or none for everywhere');
  if (!list.length) return undefined;
  if (OWN_PLANET_KINDS.includes(kind)) {
    throw new ScopeProblem(kind === "place" ? "a place takes no \"where it applies\": its planet is its own (data.planet)" : "a story takes no \"where it applies\": its planets are those of its steps");
  }
  if (!takesScope(kind)) throw new ScopeProblem(`a ${kind} takes no "where it applies"`);
  const planets = (list as string[]).map((p) => p.trim().toLowerCase());
  if (planets.length > SCOPE_PLANETS_MAX) throw new ScopeProblem(`where it applies: at most ${SCOPE_PLANETS_MAX} planets; leave it empty for everywhere`);
  const twice = planets.find((p, i) => planets.indexOf(p) !== i);
  if (twice) throw new ScopeProblem(`where it applies names ${twice} twice`);
  if (!ground?.length) throw new ScopeProblem("this server has no list of planets, so an entry here can only apply everywhere");
  const unknown = planets.filter((p) => !ground.includes(p));
  if (unknown.length) throw new ScopeProblem(`where it applies: ${unknown.join(", ")} ${unknown.length === 1 ? "is not a planet" : "are not planets"} of this game. Its planets: ${ground.join(", ")}`);
  return { planets: [...planets].sort() };
}

/** Whether a scope names a side or levels: whether the entry is for some characters only. */
export const namesWho = (scope: Scope | undefined): boolean => Boolean(scope?.sides?.length || scope?.levels);

/**
 * The scope as the store keeps it: JSON with the words it has, or null for everyone, everywhere. One that names
 * planets only is written as it always was: {"planets":[...]}.
 */
export function scopeText(scope: Scope | undefined): string | null {
  if (!scope || (!scope.planets.length && !namesWho(scope))) return null;
  return JSON.stringify({ ...(scope.planets.length ? { planets: scope.planets } : {}), ...(scope.sides?.length ? { sides: scope.sides } : {}), ...(scope.levels ? { levels: scope.levels } : {}) });
}

/** The scope from the store's column; a value, or a word of it, that cannot be read is everyone, everywhere. */
export function parseScope(text: string | null | undefined): Scope | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as { planets?: unknown; sides?: unknown; levels?: unknown };
    const planets = Array.isArray(v.planets) ? v.planets.filter((p): p is string => typeof p === "string") : [];
    const sides = Array.isArray(v.sides) ? SIDES.filter((s) => (v.sides as unknown[]).includes(s)) : [];
    const l = typeof v.levels === "object" && v.levels !== null ? (v.levels as { min?: unknown; max?: unknown }) : undefined;
    const levels = l && Number.isInteger(l.min) && Number.isInteger(l.max) && (l.min as number) <= (l.max as number) ? { min: l.min as number, max: l.max as number } : undefined;
    if (!planets.length && !sides.length && !levels) return undefined;
    return { planets, ...(sides.length ? { sides } : {}), ...(levels ? { levels } : {}) };
  } catch {
    return undefined;
  }
}

/** Where an entry applies, in words: "everywhere", or "rori, tatooine". */
export const scopeWords = (scope: Scope | undefined): string => (scope?.planets.length ? scope.planets.join(", ") : "everywhere");

/** Levels in words: "levels 20 to 40", "level 20 and above", "up to level 40", "level 30". */
export function levelsWords(levels: Levels): string {
  if (levels.min === levels.max) return `level ${levels.min}`;
  if (levels.max >= SCOPE_LEVEL_MAX) return `level ${levels.min} and above`;
  if (levels.min <= SCOPE_LEVEL_MIN) return `up to level ${levels.max}`;
  return `levels ${levels.min} to ${levels.max}`;
}

/** The parts of who an entry is for: "side rebel", "sides rebel, neutral", "levels 20 to 40". None for everyone. */
export function whoParts(scope: Scope | undefined): string[] {
  return [...(scope?.sides?.length ? [`${scope.sides.length === 1 ? "side" : "sides"} ${scope.sides.join(", ")}`] : []), ...(scope?.levels ? [levelsWords(scope.levels)] : [])];
}

/** Who an entry is for, in words: "everyone", or "side rebel; levels 20 to 40". */
export const whoWords = (scope: Scope | undefined): string => whoParts(scope).join("; ") || "everyone";

/** Whether two scopes say the same. */
export const sameScope = (a: Scope | undefined, b: Scope | undefined): boolean => scopeWords(a) === scopeWords(b) && whoWords(a) === whoWords(b);

/** What changed between two scopes, for an entry's history: "where: everywhere to rori", "who: everyone to side rebel". Empty when nothing did. */
export function scopeChange(was: Scope | undefined, now: Scope | undefined): string {
  return [...(scopeWords(was) === scopeWords(now) ? [] : [`where: ${scopeWords(was)} to ${scopeWords(now)}`]), ...(whoWords(was) === whoWords(now) ? [] : [`who: ${whoWords(was)} to ${whoWords(now)}`])].join("; ");
}

/** What an entry needs for its planets to be read. */
export interface Placed {
  kind: ContentKind;
  data: string;
  scope?: Scope;
}

/**
 * The planets an entry applies on: its scope; a place's own planet; the planets of a story's steps.
 * Empty is everywhere.
 */
export function entryPlanets(c: Placed): string[] {
  if (c.kind === "place") {
    try {
      const planet = (JSON.parse(c.data) as { planet?: unknown }).planet;
      return typeof planet === "string" && planet ? [planet] : [];
    } catch {
      return [];
    }
  }
  if (c.kind === "story") {
    try {
      const plan = JSON.parse(c.data) as Plan;
      return Array.isArray(plan.quests) ? [...new Set(planRefs(plan).planets)].sort() : [];
    } catch {
      return [];
    }
  }
  return c.scope?.planets ?? [];
}

/** Whether an entry applies on a planet: it applies everywhere, or the planet is one of its own. */
export const inScope = (c: Placed, planet: string): boolean => {
  const planets = entryPlanets(c);
  return !planets.length || planets.includes(planet);
};

/**
 * The ground planet a zone counts as: itself, or `<planet>` for its space zone `space_<planet>`
 * (decision 4 of #197). Undefined for any other zone: what is told there is what is for everywhere.
 */
export function groundOf(zone: string | undefined, ground: readonly string[]): string | undefined {
  if (!zone) return undefined;
  const z = zone.trim().toLowerCase();
  if (ground.includes(z)) return z;
  const space = /^space_(.+)$/.exec(z)?.[1];
  return space && ground.includes(space) ? space : undefined;
}

/** A filter of the Server lore page and the data API: every entry, those for everywhere only, or those that apply on a planet. */
export type ScopeFilter = "all" | "everywhere" | string;

export function matchesScope(c: Placed, filter: ScopeFilter | undefined): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "everywhere") return entryPlanets(c).length === 0;
  return inScope(c, filter);
}

/** The Server lore page's and the data API's filter by side: every entry, those for every side only, or those a side is told (its own and every side's). */
export type SideFilter = "all" | "everyone" | Side;

export function matchesSide(c: Placed, filter: SideFilter | undefined): boolean {
  if (!filter || filter === "all") return true;
  const sides = c.scope?.sides ?? [];
  if (filter === "everyone") return sides.length === 0;
  return !sides.length || sides.includes(filter);
}

/**
 * Who and where an entry is for as a label after its line: " [rori, tatooine]", " [side rebel; levels 20 to 40]",
 * " [tatooine; side rebel]"; nothing for everyone, everywhere.
 */
export const whereLabel = (c: Placed): string => {
  const planets = entryPlanets(c);
  const parts = [...(planets.length ? [planets.join(", ")] : []), ...whoParts(c.scope)];
  return parts.length ? ` [${parts.join("; ")}]` : "";
};

/** "applies everywhere", "applies on rori, tatooine", "applies everywhere, to side rebel; levels 20 to 40". */
export const appliesWords = (c: Placed): string => {
  const planets = entryPlanets(c);
  const who = whoParts(c.scope);
  return `applies ${planets.length ? `on ${planets.join(", ")}` : "everywhere"}${who.length ? `, to ${who.join("; ")}` : ""}`;
};

/**
 * What the game says of a character, as far as it could be read. A word left out is not known: it is never taken
 * for a match and never for a miss.
 */
export interface Who {
  /** The ground planet the character is on (groundOf). */
  planet?: string;
  side?: Side;
  level?: number;
}

/**
 * Whether an entry is told for a character: it is left out only when a word of the character that is known says
 * the entry is for another planet, another side or other levels. What is not known hides nothing.
 */
export function fitsWho(c: Placed, who: Who): boolean {
  if (who.planet !== undefined && !inScope(c, who.planet)) return false;
  const sides = c.scope?.sides;
  if (sides?.length && who.side !== undefined && !sides.includes(who.side)) return false;
  const levels = c.scope?.levels;
  if (levels && who.level !== undefined && (who.level < levels.min || who.level > levels.max)) return false;
  return true;
}

/** Whether a character is outside an entry's sides or levels, inside them, or it cannot be said. */
export type WhoVerdict = { is: "in" } | { is: "out"; why: string } | { is: "unknown"; missing: string };

/**
 * A character against the sides and levels a scope names (not its planets: where a character stands now says
 * nothing of what they did). `out` says why in the scope's own words; `unknown` names what could not be read.
 */
export function notFor(scope: Scope | undefined, who: Who): WhoVerdict {
  const out: string[] = [];
  const missing: string[] = [];
  if (scope?.sides?.length) {
    if (who.side === undefined) missing.push("side");
    else if (!scope.sides.includes(who.side)) out.push(`is ${who.side}, not ${scope.sides.length === 1 ? "side" : "one of the sides"} ${scope.sides.join(", ")}`);
  }
  if (scope?.levels) {
    if (who.level === undefined) missing.push("level");
    else if (who.level < scope.levels.min || who.level > scope.levels.max) out.push(`is level ${who.level}, outside ${levelsWords(scope.levels)}`);
  }
  if (out.length) return { is: "out", why: out.join(", and ") };
  if (missing.length) return { is: "unknown", missing: missing.join(" and ") };
  return { is: "in" };
}

/** A line with a label put before its trailing "  (<id>)", or at its end when it has none. */
export function labelled(line: string, label: string): string {
  if (!label) return line;
  const m = /^([\s\S]*?)(  \([a-z0-9-]{3,60}\))$/.exec(line);
  return m ? `${m[1]}${label}${m[2]}` : `${line}${label}`;
}

// ---------------------------------------------------------------- arcs and the cast (#197, slice 3)

const REGION_PLANET = /^gcw_region_([a-z0-9]+?)_\d+$/;

interface PhaseLike {
  title?: unknown;
  world?: unknown;
  until?: unknown;
}
interface SpecLike {
  kind?: unknown;
  planet?: unknown;
  region?: unknown;
  cast?: unknown;
}

function readData(data: string): { phases: PhaseLike[]; pattern?: { planet?: unknown } } {
  try {
    const v = JSON.parse(data || "{}") as { phases?: unknown; pattern?: unknown };
    return {
      phases: Array.isArray(v.phases) ? (v.phases.filter((p) => typeof p === "object" && p !== null) as PhaseLike[]) : [],
      ...(typeof v.pattern === "object" && v.pattern !== null ? { pattern: v.pattern as { planet?: unknown } } : {}),
    };
  } catch {
    return { phases: [] };
  }
}

/** The planet a world change is on: its planet, or its war region's. Undefined for a slot of a pattern ("{planet}"). */
function specPlanet(spec: SpecLike): string | undefined {
  const planet = typeof spec.planet === "string" && spec.planet ? spec.planet : typeof spec.region === "string" ? REGION_PLANET.exec(spec.region)?.[1] : undefined;
  return planet && !planet.startsWith("{") ? planet.toLowerCase() : undefined;
}

const specsOf = (phase: PhaseLike): SpecLike[] => (Array.isArray(phase.world) ? (phase.world.filter((w) => typeof w === "object" && w !== null) as SpecLike[]) : []);
const phaseName = (phase: PhaseLike, i: number): string => `phase ${i + 1}${typeof phase.title === "string" && phase.title ? ` "${phase.title}"` : ""}`;

/**
 * What of an arc lies outside the planets it applies on: a world change on another planet (a war push by its region's
 * planet), a phase's `until` on another planet, a pattern's planet. None for an arc that applies everywhere. A phase's
 * `until` with no planet reads a fact of every planet and places nothing: it is allowed.
 */
export function arcOutside(data: string, scope: Scope | undefined): string[] {
  if (!scope?.planets.length) return [];
  const inside = (p: string) => scope.planets.includes(p);
  const where = scopeWords(scope);
  const out: string[] = [];
  const { phases, pattern } = readData(data);
  phases.forEach((phase, i) => {
    specsOf(phase).forEach((spec, w) => {
      const planet = specPlanet(spec);
      if (planet && !inside(planet)) out.push(`${phaseName(phase, i)}, world change ${w + 1} (${typeof spec.kind === "string" ? spec.kind : "?"}) is on ${planet}, outside where the arc applies (${where})`);
    });
    const until = typeof phase.until === "object" && phase.until !== null ? (phase.until as { planet?: unknown }) : undefined;
    if (until && typeof until.planet === "string" && until.planet && !until.planet.startsWith("{") && !inside(until.planet.toLowerCase())) {
      out.push(`${phaseName(phase, i)} ends on a resource on ${until.planet}, outside where the arc applies (${where})`);
    }
  });
  if (pattern && typeof pattern.planet === "string" && pattern.planet && !inside(pattern.planet.toLowerCase())) out.push(`the pattern is for ${pattern.planet}, outside where the arc applies (${where})`);
  return out;
}

/** The cast entries an arc's world changes place, by id. */
export function castsPlaced(data: string): string[] {
  return [...new Set(readData(data).phases.flatMap((phase) => specsOf(phase).map((spec) => (typeof spec.cast === "string" ? spec.cast : "")).filter(Boolean)))];
}

/**
 * The world changes of an arc that place a cast entry on a planet the entry is not for (decision 6 of #197). `castScope`
 * gives an entry's planets; an entry for everywhere, or one that is not known, is placed anywhere.
 */
export function castOutside(data: string, castScope: (id: string) => Scope | undefined): string[] {
  const out: string[] = [];
  readData(data).phases.forEach((phase, i) => {
    specsOf(phase).forEach((spec, w) => {
      if (typeof spec.cast !== "string" || !spec.cast) return;
      const planet = specPlanet(spec);
      const scope = castScope(spec.cast);
      if (planet && scope?.planets.length && !scope.planets.includes(planet)) out.push(`${phaseName(phase, i)}, world change ${w + 1} places the character ${spec.cast} on ${planet}; that character is for ${scopeWords(scope)}`);
    });
  });
  return out;
}

const listed = (words: readonly string[], last: string): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}` : (words[0] ?? ""));

/**
 * The heading over what is in force for a character, on a server whose lore names a side or levels somewhere: who
 * the list was made for, what was left out, and which words of the character could not be read (nothing is left out
 * by those, and each line says who and where it is for).
 */
export function inForceHead(who: Who): string {
  const as = who.side !== undefined || who.level !== undefined ? ` for ${who.side !== undefined ? `${who.side === "imperial" ? "an" : "a"} ${who.side} character` : "a character"}${who.level !== undefined ? ` of level ${who.level}` : ""}` : "";
  const known = [...(who.planet !== undefined ? ["elsewhere"] : []), ...(who.side !== undefined ? ["to another side"] : []), ...(who.level !== undefined ? ["to other levels"] : [])];
  const unknown = [...(who.planet === undefined ? ["planet"] : []), ...(who.side === undefined ? ["side"] : []), ...(who.level === undefined ? ["level"] : [])];
  const left = known.length ? `what applies only ${listed(known, "or")} is left out` : "";
  const open = unknown.length ? `the character's ${listed(unknown, "and")} ${unknown.length === 1 ? "is" : "are"} not known, so nothing is left out by ${unknown.length === 1 ? "it" : "them"} and each line says who and where it is for` : "";
  return `IN FORCE${who.planet !== undefined ? ` on ${who.planet}` : ""}${as} (lore has the rest; ${[left, open].filter(Boolean).join("; ")})`;
}
