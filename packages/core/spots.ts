/**
 * Good spots (issue #138): a place a person saw working in game, kept in the canon so that agents
 * use it instead of a new coordinate. A world change that was placed and seen where it should be
 * (a tent on the plaza, a character players spoke with) is kept as a canon place with its point
 * and where it came from. The game's checks say only that nothing they can see is wrong; a good
 * spot is one a person looked at.
 */
import { checkWorldSpec, worldText } from "./world.js";
import type { Content, WorldChange } from "./store.js";

export class SpotProblem extends Error {}

/** What a good spot keeps beside its point: when, from which world change, and what stood there. */
export interface SpotSeen {
  at: string;
  from: string;
  what: string;
}

/** A canon place for a world change that is in the game now; throws SpotProblem for one that is not, or has no point. */
export function spotFrom(change: WorldChange, now: string, title?: string): { kind: "place"; title: string; summary: string; text: string; data: string } {
  if (change.state !== "applied") throw new SpotProblem("only something that is in the game now can be kept as a good spot: look at it there first");
  let spec;
  try {
    spec = checkWorldSpec(JSON.parse(change.spec));
  } catch {
    throw new SpotProblem("this world change cannot be read");
  }
  const { planet, x, z } = spec as { planet?: string; x?: number; z?: number };
  if (spec.kind === "gcw" || spec.kind === "weather" || !planet || typeof x !== "number" || typeof z !== "number") throw new SpotProblem("this world change has no point on a planet (a push on a war score is not a place, nor is a planet's weather)");
  const what = worldText(spec);
  const name = (title ?? "").trim().replace(/\s+/g, " ").slice(0, 80) || `Where ${spec.name ?? spec.kind} stood`;
  const seen: SpotSeen = { at: now, from: change.id, what };
  return {
    kind: "place",
    title: name,
    summary: `A good spot on ${planet}: ${what}, placed here and seen in game.`,
    text: `Kept as a good spot on ${now.slice(0, 10)} from world change ${change.id}. A person saw it where it should be.`,
    data: JSON.stringify({ planet, x: Math.round(x), z: Math.round(z), seen }),
  };
}

/** The point of a canon place, and whether it is a good spot; undefined for one without a point. */
export function placeOf(c: Pick<Content, "data">): { planet: string; x: number; z: number; seen?: SpotSeen } | undefined {
  try {
    const d = JSON.parse(c.data) as { planet?: unknown; x?: unknown; z?: unknown; seen?: SpotSeen };
    if (typeof d.planet !== "string" || typeof d.x !== "number" || typeof d.z !== "number") return undefined;
    return { planet: d.planet, x: d.x, z: d.z, ...(d.seen && typeof d.seen.at === "string" ? { seen: d.seen } : {}) };
  } catch {
    return undefined;
  }
}

/** The canon's approved places that match a query, good spots first, as lines for an agent. */
export function canonPlaceLines(places: readonly Content[], query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const rows = places
    .filter((c) => c.kind === "place" && c.state === "approved")
    .map((c) => ({ c, at: placeOf(c) }))
    .filter((r): r is { c: Content; at: NonNullable<ReturnType<typeof placeOf>> } => r.at !== undefined)
    .filter((r) => !words.length || words.every((w) => `${r.c.title} ${r.c.summary} ${r.at.planet}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(!!b.at.seen) - Number(!!a.at.seen) || a.c.title.localeCompare(b.c.title));
  return rows.map(({ c, at }) => `[canon place] ${c.title}: ${at.planet} ${at.x} ${at.z}${at.seen ? ` (a good spot: seen in game, kept ${at.seen.at.slice(0, 10)})` : ""}  (${c.id})`);
}
