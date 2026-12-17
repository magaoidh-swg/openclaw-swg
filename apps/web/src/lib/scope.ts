// Where a canon entry applies, for the pages: which kinds take a planet of their own, the planets
// this game offers with a word on each, and the badge a card shows. The service checks the same
// (packages/core/scope.ts); this is so the page shows it before the person presses Save. No React
// and no imports, so it is tested as it is (packages/web/scope.test.ts).

/** A kind of canon entry (ContentKind in api.ts). */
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

/** The planets in the order the service keeps them, or none for everywhere. */
export const scopeFor = (planets: readonly string[]): { planets: string[] } | null => (planets.length ? { planets: [...new Set(planets)].sort() } : null);

/** A card's badge: "Rori, Tatooine"; empty for everywhere, which every card would otherwise carry. */
export const planetsBadge = (planets: readonly string[] | undefined): string => (planets ?? []).map(planetName).join(", ");

/** Whether an event's details name one of the game's holidays: those run on every planet. */
export function namesHoliday(data: string): boolean {
  try {
    const v = JSON.parse(data || "{}") as { holiday?: unknown };
    return typeof v.holiday === "string" && v.holiday !== "";
  } catch {
    return false;
  }
}

/** The Canon page's choices of where: every entry, those for everywhere only, or a planet's (its own and everywhere). */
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
