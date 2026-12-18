// A scene's cast group is a creature of the game or a cast entry of the lore, never both (#498).
// The form's choice lives here, with no React, so the rule can be tested on its own.

export type CastSide = "creature" | "cast";

/** Which of the two the group holds. A cast id, even an empty one while it is being chosen, is the cast side. */
export function castSide(held: Record<string, unknown>): CastSide {
  return "cast" in held ? "cast" : "creature";
}

/** A cast entry the scene's picker can offer. No planets: it is for every planet. */
export interface CastOffer {
  id: string;
  title: string;
  planets?: readonly string[];
}

/**
 * Whether an entry may stand on a step's planet. The same rule as the save
 * (`castEntryProblem` in packages/core/cast.ts): no planet on the step, every entry fits;
 * no planets on the entry, it is for every planet.
 */
export function castFitsPlanet(planets: readonly string[] | undefined, planet: string | undefined): boolean {
  if (!planet) return true;
  return !planets?.length || planets.includes(planet);
}

/**
 * The entries a scene's cast picker lists (#525).
 * A step with a planet: entries for that planet, and entries for every planet.
 * A step with no planet yet: all of them.
 * An entry already chosen that does not fit stays, with `fits` false, so the form can say why the save refuses.
 */
export function castOffers<T extends CastOffer>(entries: readonly T[], planet: string | undefined, chosen?: string): Array<T & { fits: boolean }> {
  return entries.flatMap((entry) => {
    const fits = castFitsPlanet(entry.planets, planet);
    if (!fits && entry.id !== chosen) return [];
    return [{ ...entry, fits }];
  });
}

/**
 * The group with one side set and the other taken out. An empty value clears that side's field
 * and leaves the side chosen, so the person can still be picking.
 */
export function chooseCast(held: Record<string, unknown>, side: CastSide, value: string | undefined): Record<string, unknown> {
  const next: Record<string, unknown> = { ...held };
  if (side === "cast") {
    delete next.creature;
    if (value) next.cast = value;
    else next.cast = "";
  } else {
    delete next.cast;
    if (value) next.creature = value;
    else delete next.creature;
  }
  return next;
}
