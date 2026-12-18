// A scene's cast group is a creature of the game or a cast entry of the lore, never both (#498).
// The form's choice lives here, with no React, so the rule can be tested on its own.

export type CastSide = "creature" | "cast";

/** Which of the two the group holds. A cast id, even an empty one while it is being chosen, is the cast side. */
export function castSide(held: Record<string, unknown>): CastSide {
  return "cast" in held ? "cast" : "creature";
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
