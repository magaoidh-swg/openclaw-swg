// Who and where a lore entry is for, for the pages: which kinds take a planet of their own and which take
// sides and levels, the planets this game offers with a word on each, and the badges a card shows. The service checks the same
// (packages/core/scope.ts); this is so the page shows it before the person presses Save. No React
// and no imports, so it is tested as it is (packages/web/scope.test.ts).

/** A kind of lore entry (ContentKind in api.ts). */
type Kind = string;

/** What this needs of a zone of GET /api/zones (ZoneLine in zones.ts). */
interface Zone {
  zone: string;
  state: string;
  ground: boolean;
}

/** The kinds that take a "where it applies" of their own. A place and a story have their planets in their own fields. */
export const SCOPED_KINDS: readonly Kind[] = ["setting", "theme", "event", "cast", "story_template", "scene_template", "chronicle_template", "arc"];

export const takesScope = (kind: Kind): boolean => SCOPED_KINDS.includes(kind);

/** A planet's name for people: "Yavin 4", "Kashyyyk". */
export function planetName(planet: string): string {
  const name = planet.replace(/_main$/, "").replace(/_/g, " ").replace(/([a-z])([0-9])/g, "$1 $2");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** One planet a scope can name, as the picker offers it. */
export interface PlanetChoice {
  planet: string;
  label: string;
  /** How it is now, in a few words: running, not running, switched off; empty when the game cannot be asked. */
  note: string;
  off: boolean;
}

/** The ground planets of this game, from the zones the data API lists, by name, each with how it is now. */
export function planetChoices(zones: readonly Zone[]): PlanetChoice[] {
  return zones
    .filter((z) => z.ground)
    .map((z) => ({
      planet: z.zone,
      label: planetName(z.zone),
      note: z.state === "up" ? "running" : z.state === "down" ? "not running now: it starts when a player first travels there" : z.state === "off" ? "switched off on the World page" : "",
      off: z.state === "off",
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}


/** A card's badge: "Rori, Tatooine"; empty for everywhere, which every card would otherwise carry. */
export const planetsBadge = (planets: readonly string[] | undefined): string => (planets ?? []).map(planetName).join(", ");

// ---------------------------------------------------------------- who an entry is for (#496)

/** The sides of the war, as the service keeps them (SIDES in packages/core/scope.ts). */
export const SIDES = ["rebel", "imperial", "neutral"] as const;
/** The levels a character can have (SCOPE_LEVEL_MIN and SCOPE_LEVEL_MAX). */
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 90;

/** The kinds that are for players at a time, and so take sides and levels (WHO_KINDS). */
export const WHO_KINDS: readonly Kind[] = ["theme", "event", "arc"];
export const takesWho = (kind: Kind): boolean => WHO_KINDS.includes(kind);

/** A side for people: "Rebel", "Imperial", "Neutral". */
export const sideName = (side: string): string => side.charAt(0).toUpperCase() + side.slice(1);

/** The levels as the form holds them: either end may be left out (the lowest, the highest). */
export interface FormLevels {
  min?: number;
  max?: number;
}

/** Who and where as the form sends it: the planets, and the sides and levels when the kind takes them. */
export interface SentScope {
  planets: string[];
  sides?: string[];
  levels?: FormLevels;
}

/**
 * The scope the form sends for an entry of this kind: none for everyone, everywhere. `on`: "on these planets" was
 * chosen. Sides and levels go only with a kind that takes them; every side, and every level, is none.
 */
export function scopeOf(kind: Kind, where: { on: boolean; planets: readonly string[]; sides?: readonly string[]; levels?: FormLevels }): SentScope | null {
  if (kind === "place" || kind === "story") return null;
  const planets = where.on ? [...new Set(where.planets)].sort() : [];
  const sides = takesWho(kind) ? SIDES.filter((s) => where.sides?.includes(s)) : [];
  const min = takesWho(kind) ? where.levels?.min : undefined;
  const max = takesWho(kind) ? where.levels?.max : undefined;
  const levels = min !== undefined || max !== undefined ? { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) } : undefined;
  const someSides = sides.length > 0 && sides.length < SIDES.length;
  if (!planets.length && !someSides && !levels) return null;
  return { planets, ...(someSides ? { sides: [...sides] } : {}), ...(levels ? { levels } : {}) };
}

/** Levels in words: "levels 20 to 40", "level 20 and above", "up to level 40", "level 30"; the service's levelsWords. */
export function levelsWords(levels: FormLevels): string {
  const min = levels.min ?? LEVEL_MIN;
  const max = levels.max ?? LEVEL_MAX;
  if (min === max) return `level ${min}`;
  if (max >= LEVEL_MAX) return `level ${min} and above`;
  if (min <= LEVEL_MIN) return `up to level ${max}`;
  return `levels ${min} to ${max}`;
}

/** A card's badge of who: "Rebel · levels 20 to 40"; empty for everyone, which every card would otherwise carry. */
export function whoBadge(scope: { sides?: readonly string[]; levels?: FormLevels } | undefined): string {
  const parts = [...(scope?.sides?.length ? [scope.sides.map(sideName).join(", ")] : []), ...(scope?.levels ? [levelsWords(scope.levels)] : [])];
  return parts.join(" · ");
}

/** What is wrong with the levels as the form holds them, before the service is asked: the lowest above the highest. */
export function levelsProblem(levels: FormLevels | undefined): string | undefined {
  if (levels?.min !== undefined && levels.max !== undefined && levels.min > levels.max) return `The lowest level (${levels.min}) is above the highest (${levels.max}).`;
  return undefined;
}

/**
 * Why an entry of this kind with these details is for every character and takes no sides or levels, or undefined
 * when it may name them: a server event that names a holiday (the game's holidays run for everyone) or counts
 * attendance (its herald counts and pays whoever comes). The service refuses the same on save (content.ts).
 */
export function forEveryone(kind: Kind, data: string): string | undefined {
  if (kind !== "event") return undefined;
  if (namesHoliday(data)) return "The game's holidays run for every character, so an event that names one is for everyone.";
  try {
    const v = JSON.parse(data || "{}") as { attendance?: unknown };
    if (typeof v.attendance === "object" && v.attendance !== null) return "Its herald counts every character who comes and pays each, so an event that counts attendance is for everyone.";
  } catch {
    // details that cannot be read say nothing of attendance
  }
  return undefined;
}

/** The Server lore page's choices of who: every entry, those for every side only, or what a side is told (its own and every side's). */
export function whoOptions(): Array<{ value: string; label: string }> {
  return [{ value: "all", label: "All sides" }, { value: "everyone", label: "Every side only" }, ...SIDES.map((s) => ({ value: s, label: `Told to ${sideName(s)}` }))];
}

/** Whether an event's details name one of the game's holidays: those run on every planet. */
export function namesHoliday(data: string): boolean {
  try {
    const v = JSON.parse(data || "{}") as { holiday?: unknown };
    return typeof v.holiday === "string" && v.holiday !== "";
  } catch {
    return false;
  }
}

/** The Server lore page's choices of where: every entry, those for everywhere only, or a planet's (its own and everywhere). */
export function whereOptions(planets: readonly PlanetChoice[]): Array<{ value: string; label: string }> {
  return [{ value: "all", label: "All planets" }, { value: "everywhere", label: "Everywhere only" }, ...planets.map((p) => ({ value: p.planet, label: p.label }))];
}

const REGION_PLANET = /^gcw_region_([a-z0-9]+?)_\d+$/;

/**
 * What of an arc lies outside the planets ticked, before it is saved: "phase 1, world change 2 on naboo". The service
 * refuses the same on save (arcOutside, packages/core/scope.ts). None when no planet is ticked (everywhere).
 */
export function outsidePlanets(data: string, planets: readonly string[]): string[] {
  if (!planets.length) return [];
  let v: { phases?: unknown; pattern?: { planet?: unknown } };
  try {
    v = JSON.parse(data || "{}") as typeof v;
  } catch {
    return [];
  }
  const out: string[] = [];
  const off = (p: unknown): p is string => typeof p === "string" && p !== "" && !p.startsWith("{") && !planets.includes(p.toLowerCase());
  (Array.isArray(v.phases) ? v.phases : []).forEach((phase: { world?: unknown; until?: { planet?: unknown } }, i: number) => {
    (Array.isArray(phase?.world) ? phase.world : []).forEach((w: { planet?: unknown; region?: unknown }, n: number) => {
      const planet = typeof w?.planet === "string" && w.planet ? w.planet : typeof w?.region === "string" ? REGION_PLANET.exec(w.region)?.[1] : undefined;
      if (off(planet)) out.push(`phase ${i + 1}, world change ${n + 1} is on ${planetName(planet)}`);
    });
    if (off(phase?.until?.planet)) out.push(`phase ${i + 1} ends on a resource on ${planetName(phase.until.planet as string)}`);
  });
  if (off(v.pattern?.planet)) out.push(`the pattern is for ${planetName(v.pattern.planet as string)}`);
  return out;
}
