/**
 * The ground of a planet: how rich it is in a resource type (the bridge verb `resource`), and where
 * players' structures stand, so that nothing the game master places lands beside one.
 *
 *   resource action=density|richest → one line from the planet's own game server → parseResourceReply
 *   structureScript(planet) → one sqlplus run, read only → parseStructures → clearOf(point, structures)
 *
 * The density is the game's own number (`getResourceEfficiency`, the multifractal the survey tool
 * reads): 0 to 1, and 0 for a type that has ended, a type with no pool on the planet, and a point in
 * a cell. The richest point is found by the game in a grid (docs/design/gm-bridge-protocol.md).
 *
 * Players' structures are read from the game's database and used here only: where a player's house
 * or harvester stands is never told to an agent, a page or a player (docs/proposals/resources.md,
 * section 9). Everything here is pure.
 */
import { direction } from "./placecheck.js";

/** A resource type's name as the game makes it and the bridge takes it. */
export const RESOURCE_TYPE_NAME = /^[A-Za-z0-9_]{1,60}$/;
/** The ground of a planet runs from -8000 to 8000 on x and z for the bridge. */
export const GROUND_EDGE = 8000;

export interface DensityReading {
  type: string;
  planet: string;
  x: number;
  z: number;
  /** 0 to 1: the share of the most a harvester can draw there. */
  density: number;
  /** richest: the spacing of the finer grid; the true best is within about one step. */
  step?: number;
}

/** `type=<name> scene=<planet> x=<int> z=<int> density=<0.000..1.000>[ step=<m>]`; undefined when it is not one. */
export function parseResourceReply(text: string): DensityReading | undefined {
  const field = (name: string) => new RegExp(`(?:^| )${name}=(\\S+)`).exec(text)?.[1];
  const type = field("type");
  const planet = field("scene");
  const x = Number(field("x"));
  const z = Number(field("z"));
  const density = Number(field("density"));
  const step = field("step");
  if (!type || !RESOURCE_TYPE_NAME.test(type) || !planet || !/^[a-z0-9_]{1,40}$/.test(planet)) return undefined;
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(density) || density < 0 || density > 1) return undefined;
  return { type, planet, x, z, density, ...(step !== undefined && Number.isFinite(Number(step)) ? { step: Number(step) } : {}) };
}

/** A density as a person reads it: "87 %". */
export const percent = (density: number): string => `${Math.round(density * 100)} %`;

/**
 * What a density means for someone who would harvest there. The game's own thresholds: sampling by
 * hand needs more than 0.1 at the player's feet, and more than 0.3 before the surveying skill
 * lowers it (script/library/resource.java:115, :119, :380-420).
 */
export function densityWords(density: number): string {
  if (density <= 0) return "none: the type has no pool here, has ended, or the point is indoors";
  if (density <= 0.1) return "too thin to sample by hand";
  if (density <= 0.3) return "thin: only a skilled surveyor samples it by hand";
  if (density < 0.7) return "fair";
  return "rich";
}

// ---------------------------------------------------------------- players' structures

/** How far from a player's structure a world change is placed: creatures that may fight, and an object. */
export const STRUCTURE_CLEAR_M: Readonly<Record<"npc" | "object", number>> = { npc: 150, object: 40 };
/** How far a world change is moved to keep clear of players' structures before it is refused instead. */
export const STRUCTURE_MOVE_MAX = 500;
/** The spacing of the rings the free spot is looked for on, and the directions on each. */
export const STRUCTURE_RING_STEP = 25;
const RING_DIRECTIONS = 16;
/**
 * The margin a moved point keeps beyond the clearance: the place check may move it again by up to
 * PLACE_MOVE_MAX (placecheck.ts) to a point a player can stand on.
 */
export const STRUCTURE_MARGIN = 15;

/**
 * The query for a planet's players' structures, top-level buildings and installations (houses,
 * harvesters, factories, generators) that have an owner. Tables of `game/server/database/schema/`
 * in the game's `src` repository; a harvester has a row in installation_objects as well. Only the
 * point and whether it is a building leave the database: no owner, no name. On the live game's
 * Oracle it completes; that it finds a player's structure is unverified until a game has one. The
 * planet is a game's zone name, checked here, never free text.
 */
export function structureQuery(planet: string): string {
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(planet)) throw new Error(`not a planet: ${planet}`);
  return [
    "select 'S|' || to_char(round(o.x)) || '|' || to_char(round(o.z)) || '|' || case when b.object_id is not null then 'b' else 'i' end",
    "from objects o",
    "join tangible_objects t on t.object_id = o.object_id",
    "left join building_objects b on b.object_id = o.object_id",
    "left join installation_objects i on i.object_id = o.object_id",
    `where o.scene_id = '${planet}' and o.deleted = 0 and nvl(o.contained_by, 0) = 0 and nvl(t.owner_id, 0) <> 0`,
    "and (b.object_id is not null or i.object_id is not null)",
  ].join(" ");
}

/** The sqlplus script for one planet's structures, in one read-only transaction, ending with a line that says it is whole. */
export function structureScript(planet: string): string {
  return [
    "set heading off feedback off pagesize 0 linesize 400 trimspool on trimout on tab off verify off",
    "whenever sqlerror exit 1",
    "set transaction read only;",
    `${structureQuery(planet)};`,
    "select 'E|' from dual;",
    "rollback;",
    "exit",
    "",
  ].join("\n");
}

export interface StructurePoint {
  x: number;
  z: number;
  /** A building (a house, a city's hall) or an installation (a harvester, a factory, a generator). */
  building: boolean;
}

/** The rows of structureScript; throws when the answer was cut short (no `E|` line). */
export function parseStructures(out: string): StructurePoint[] {
  const points: StructurePoint[] = [];
  let whole = false;
  for (const line of out.split("\n").map((l) => l.trim())) {
    if (line === "E|") whole = true;
    const m = /^S\|(-?\d{1,6})\|(-?\d{1,6})\|([bi])$/.exec(line);
    if (m) points.push({ x: Number(m[1]), z: Number(m[2]), building: m[3] === "b" });
  }
  if (!whole) throw new Error(`the answer about players' structures was cut short: ${out.trim().slice(0, 200) || "no output"}`);
  return points;
}

/** The distance from a point to the nearest structure; Infinity when there is none. */
export function nearestStructure(x: number, z: number, structures: readonly StructurePoint[]): number {
  let best = Infinity;
  for (const s of structures) best = Math.min(best, Math.hypot(s.x - x, s.z - z));
  return best;
}

export type Clearance =
  | { state: "clear"; x: number; z: number }
  | { state: "moved"; x: number; z: number; from: { x: number; z: number }; metres: number; direction: string }
  | { state: "none"; x: number; z: number };

/**
 * Whether a point keeps `clear` metres from every structure, and if not, the nearest point that keeps
 * `clear` and the margin: rings STRUCTURE_RING_STEP apart out to STRUCTURE_MOVE_MAX, sixteen
 * directions on each; on the nearest ring with a free point, the one furthest from any structure.
 */
export function clearOf(x: number, z: number, structures: readonly StructurePoint[], clear: number): Clearance {
  if (nearestStructure(x, z, structures) >= clear) return { state: "clear", x, z };
  const want = clear + STRUCTURE_MARGIN;
  const edge = GROUND_EDGE - 100;
  for (let r = STRUCTURE_RING_STEP; r <= STRUCTURE_MOVE_MAX; r += STRUCTURE_RING_STEP) {
    let best: { x: number; z: number; room: number } | undefined;
    for (let i = 0; i < RING_DIRECTIONS; i++) {
      const a = (i / RING_DIRECTIONS) * 2 * Math.PI;
      const px = Math.round(x + r * Math.sin(a));
      const pz = Math.round(z + r * Math.cos(a));
      if (Math.abs(px) > edge || Math.abs(pz) > edge) continue;
      const room = nearestStructure(px, pz, structures);
      if (room >= want && (!best || room > best.room)) best = { x: px, z: pz, room };
    }
    if (best) {
      const dx = best.x - x;
      const dz = best.z - z;
      return { state: "moved", x: best.x, z: best.z, from: { x, z }, metres: Math.round(Math.hypot(dx, dz)), direction: direction(dx, dz) };
    }
  }
  return { state: "none", x, z };
}

/**
 * One line for the result of a world change. It says that players' structures are near, never where
 * one stands or how many: a structure is a player's property.
 */
export function clearanceText(c: Clearance, clear: number, planet: string): string {
  if (c.state === "clear") return "";
  if (c.state === "moved") return `moved ${c.metres} m ${c.direction} from ${c.from.x}, ${c.from.z} to ${c.x}, ${c.z}, to keep ${clear} m from players' structures`;
  return `${c.x}, ${c.z} on ${planet} is within ${clear} m of players' structures, and no point within ${STRUCTURE_MOVE_MAX} m keeps clear of them: pick a place away from players' houses and harvesters`;
}
