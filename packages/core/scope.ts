/**
 * Where a canon entry applies (issue #197): everywhere, or a list of the game's ground planets.
 * Pure: no store and no game. The list of ground planets is the driver's, passed in.
 *
 * Seven kinds take a scope of their own. A place has its one planet in its data, and a story the
 * planets of its steps: they take none, and are shown and filtered by the planets they have.
 */
import { planRefs, type Plan } from "./plan.js";
import type { ContentKind } from "./store.js";

/** Where an entry applies. No scope (undefined) is everywhere. */
export interface Scope {
  /** One to twelve of the game's ground planets, sorted, lower case. */
  planets: string[];
}

/** The kinds that take a "where it applies" of their own. */
export const SCOPED_KINDS: readonly ContentKind[] = ["setting", "theme", "event", "cast", "story_template", "scene_template", "chronicle_template", "arc"];
/** The kinds whose planets are their own fields: a place's planet, a story's steps. */
export const OWN_PLANET_KINDS: readonly ContentKind[] = ["place", "story"];
export const SCOPE_PLANETS_MAX = 12;

export class ScopeProblem extends Error {}

export const takesScope = (kind: ContentKind): boolean => SCOPED_KINDS.includes(kind);

/**
 * Check a scope as it was sent (`{ planets: [...] }`, a list of names, or nothing) for an entry of
 * `kind`, against this game's ground planets. Undefined is everywhere: nothing, an empty list.
 * `ground` undefined: this server has no list of planets, and only "everywhere" can be saved.
 */
export function checkScope(kind: ContentKind, raw: unknown, ground: readonly string[] | undefined): Scope | undefined {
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
  if (typeof value === "object" && !Array.isArray(value) && Object.keys(value).some((k) => k !== "planets")) {
    throw new ScopeProblem(`where it applies takes planets only (it was sent ${Object.keys(value).filter((k) => k !== "planets").join(", ")})`);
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

/** The scope as the store keeps it: JSON, or null for everywhere. */
export const scopeText = (scope: Scope | undefined): string | null => (scope?.planets.length ? JSON.stringify({ planets: scope.planets }) : null);

/** The scope from the store's column; a value that cannot be read is everywhere. */
export function parseScope(text: string | null | undefined): Scope | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as { planets?: unknown };
    const planets = Array.isArray(v.planets) ? v.planets.filter((p): p is string => typeof p === "string") : [];
    return planets.length ? { planets } : undefined;
  } catch {
    return undefined;
  }
}

/** Where an entry applies, in words: "everywhere", or "rori, tatooine". */
export const scopeWords = (scope: Scope | undefined): string => (scope?.planets.length ? scope.planets.join(", ") : "everywhere");

/** Whether two scopes say the same. */
export const sameScope = (a: Scope | undefined, b: Scope | undefined): boolean => scopeWords(a) === scopeWords(b);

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

/** A filter of the Canon page and the data API: every entry, those for everywhere only, or those that apply on a planet. */
export type ScopeFilter = "all" | "everywhere" | string;

export function matchesScope(c: Placed, filter: ScopeFilter | undefined): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "everywhere") return entryPlanets(c).length === 0;
  return inScope(c, filter);
}

/** Where an entry applies as a label after its line: " [rori, tatooine]"; nothing for everywhere. */
export const whereLabel = (c: Placed): string => {
  const planets = entryPlanets(c);
  return planets.length ? ` [${planets.join(", ")}]` : "";
};

/** A line with a label put before its trailing "  (<id>)", or at its end when it has none. */
export function labelled(line: string, label: string): string {
  if (!label) return line;
  const m = /^([\s\S]*?)(  \([a-z0-9-]{3,60}\))$/.exec(line);
  return m ? `${m[1]}${label}${m[2]}` : `${line}${label}`;
}
