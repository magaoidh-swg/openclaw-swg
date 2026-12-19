/**
 * Is a point somewhere a player can stand? The game is asked, on the planet's own game server,
 * the way the planets' maps are read (places.ts): a method body compiled in the game's script
 * folder and run through the bridge's eval. Nothing in this file talks to the game: it holds the
 * body, reads its reply, and decides what to do with a point.
 *
 * What the game can and cannot tell (read from its source, see docs/design/game-master.md):
 * - terrain height, water and slope are exact;
 * - "inside a building" is an estimate. The natives that sound like the answer do not work:
 *   isValidLocation always says yes, getCollidesWithObject always says no. What is left is
 *   (a) which buildings' bounds reach the point, with the distance to each one's centre and its
 *   bounding radius, and (b) getCoverAtLocation, the one native that runs a real collision query,
 *   with a fixed sphere of 4 m. So a point is called bad when it is in the inner quarter of a
 *   building's bounds, or when something solid is within 4 m on every side of it and an object's
 *   bounds reach it. A narrow street can be called bad; the middle of a very large hall can pass.
 * - From a known good point the line of sight can be asked: canSee(object, location) runs the
 *   server's own line-of-sight query (ServerObject::checkLOSTo, LineOfSightCache::checkLOS: a
 *   collision query between the object's head and the point, both ways; terrain only when the server
 *   is configured for it, which it is not by default). When an
 *   anchor is given (a character who stands in the open), a point it cannot see from where it
 *   stands is bad: something solid is between them, and the point may be inside a wall or behind
 *   one. With no anchor this is not asked. canSee says yes when the anchor does not exist, so the
 *   body asks only of one that exists and is in the world.
 * - What is not an object is not seen at all. Tried against a live game: two points on a palace
 *   plaza that were believed to be inside the palace wall read exactly like the open plaza beside
 *   them (no collision, no building in reach). Either that wall is part of the world's own
 *   geometry, or the points were never in it. The check does not catch that case.
 * - What the line of sight cannot see (issue #238, docs/knowledge/what-the-line-of-sight-sees.md):
 *   its answer is cached for 1.5 s for every point with the same x rounded to 5 m (a strip across the
 *   planet), so the points of one call can share the first one's answer; a point is asked as a point
 *   of the open world, so a wall is seen only when it is an object's collision in the open world or
 *   the line passes a door into a building; hills are not seen. A good answer near a building is
 *   therefore not proof: `placeCautions` says so, and the agents are told to prefer a good spot or a
 *   point beside a character.
 * - From bridge 6 the verb place says so itself (`v=@`: within a building's bounds; `v=~`: the
 *   answer was shared with a point asked earlier). Read only from a game that reports bridge 6
 *   (`sightMarks`); the eval body never answers them. Too many shared answers around a character
 *   are asked again after the game has forgotten them (`sharedToAskAgain`).
 */

/** Points asked in one call: the game cuts a reply at 1500 characters, and each point is two lines. */
export const PLACE_BATCH = 6;
/** A bad point is moved by itself to a good one this near, in metres. Further away, it is refused. */
export const PLACE_MOVE_MAX = 15;
/** How far around a bad point the game looks for a good one, in metres: eight directions at each distance. */
export const PLACE_RINGS = [3, 6, 9, 12, 15, 20, 30, 40] as const;
/** Water at least this deep is not a place to stand, in metres. */
export const PLACE_WATER_DEPTH = 0.5;
/** The ground may rise or fall this much within PLACE_PROBE metres; more is too steep. */
export const PLACE_RISE_MAX = 2.5;
/** How far from the point the ground and the collision are sampled, in metres (eight directions). */
export const PLACE_PROBE = 3;
/**
 * A point nearer to a building's centre than this share of its bounding radius is inside it.
 * A quarter, because the bounds the live game reports are far wider than the walls: 73 m for a
 * cantina, 149 m for a hangar, and a cantina's own point on the planet's map, where players are
 * sent, is 52 m from its centre. A map point must pass.
 */
export const PLACE_INSIDE = 0.25;
/** The game may spend this long looking for good points near bad ones in one call, in milliseconds. */
export const PLACE_SEARCH_MS = 400;
/** Every one of the nine collision samples hit something: the centre and eight around it. */
export const PLACE_COVER_ALL = 511;
/** How high above the ground the line of sight from an anchor ends, in metres: a standing player's chest. */
export const PLACE_SIGHT_HEIGHT = 1.5;

/**
 * The body of the method run on a planet's game server. Argument `pts`: "x,z;x,z;…" (at most
 * PLACE_BATCH points), and `anchor`, the object id of an anchor, when there is one. It only reads.
 * Reply: "scene=<planet> n=<points>", then for each point
 *   p|x|z|h=<terrain height>|w=<1 below water, 0 not>|d=<water depth>|r=<largest height difference PLACE_PROBE m away>|c=<collision samples that hit, bits 0-8>|n=<objects whose bounds reach the point>|b=<building>:<metres to its centre>:<its bounding radius>|v=<1 the anchor sees the point, 0 not, - no anchor>
 * and, when the point is bad, the nearest good point it found in the same form starting with
 * "s|", or "s|none", or "s|late" when it ran out of time. A question the game could not answer is "?".
 * The depth is asked only of a point below water: for any other it is "-" (it was "?" until the
 * first run against a live game, where it read as a question that had failed).
 */
export const PLACE_EVAL_BODY = `
String scene = getCurrentSceneName();
String asked = args.getString("pts");
String[] pts = asked == null ? new String[0] : asked.split(";");
float[] DX = { 0f, 0.7071f, 1f, 0.7071f, 0f, -0.7071f, -1f, -0.7071f };
float[] DZ = { 1f, 0.7071f, 0f, -0.7071f, -1f, -0.7071f, 0f, 0.7071f };
float[] RINGS = { ${PLACE_RINGS.map((r) => `${r}f`).join(", ")} };
obj_id anchor = null;
try {
    String from = args.getString("anchor");
    if (from != null && from.length() > 0) {
        obj_id o = obj_id.getObjId(Long.parseLong(from));
        if (isIdValid(o) && exists(o) && isInWorld(o)) anchor = o;
    }
} catch (Throwable t) { }
long began = System.currentTimeMillis();
StringBuilder sb = new StringBuilder();
int count = 0;
for (int i = 0; i < pts.length && count < ${PLACE_BATCH}; i++) {
    String[] xz = pts[i].split(",");
    if (xz.length != 2) continue;
    float x0 = 0f;
    float z0 = 0f;
    try { x0 = Float.parseFloat(xz[0].trim()); z0 = Float.parseFloat(xz[1].trim()); } catch (Exception e) { continue; }
    count++;
    boolean firstBad = false;
    String near = null;
    for (int k = 0; k <= RINGS.length * 8; k++) {
        float px = x0;
        float pz = z0;
        if (k > 0) {
            if (System.currentTimeMillis() - began > ${PLACE_SEARCH_MS}L) { near = "s|late"; break; }
            px = Math.round(x0 + DX[(k - 1) % 8] * RINGS[(k - 1) / 8]);
            pz = Math.round(z0 + DZ[(k - 1) % 8] * RINGS[(k - 1) / 8]);
            if (px < -8000f || px > 8000f || pz < -8000f || pz > 8000f) continue;
        }
        float h = Float.NaN;
        try { h = getHeightAtLocation(px, pz); } catch (Throwable t) { }
        location at = new location(px, Float.isNaN(h) ? 0f : h, pz, scene);
        int w = -1;
        try { w = isBelowWater(at) ? 1 : 0; } catch (Throwable t) { }
        float d = Float.NaN;
        if (w == 1) { try { d = getWaterTableHeight(at) - h; } catch (Throwable t) { } }
        float rise = Float.NaN;
        try {
            float most = 0f;
            for (int j = 0; j < 8; j++) {
                float sh = getHeightAtLocation(px + DX[j] * ${PLACE_PROBE}f, pz + DZ[j] * ${PLACE_PROBE}f);
                if (Math.abs(sh - h) > most) most = Math.abs(sh - h);
            }
            if (!Float.isNaN(h)) rise = most;
        } catch (Throwable t) { }
        int c = -1;
        try {
            int mask = 0;
            for (int j = 0; j < 9; j++) {
                float sx = j == 8 ? px : px + DX[j] * ${PLACE_PROBE}f;
                float sz = j == 8 ? pz : pz + DZ[j] * ${PLACE_PROBE}f;
                if (getCoverAtLocation(sx, sz) >= 99.5f) mask |= 1 << j;
            }
            c = mask;
        } catch (Throwable t) { }
        int n = -1;
        String b = "";
        float inside = Float.MAX_VALUE;
        try {
            obj_id[] close = getNonCreaturesInRange(at, 1f);
            n = 0;
            if (close != null) {
                for (obj_id o : close) {
                    try {
                        if (!isIdValid(o)) continue;
                        location ol = getLocation(o);
                        if (ol == null || isIdValid(ol.cell)) continue;
                        n++;
                        String tpl = getTemplateName(o);
                        if (tpl == null) tpl = "";
                        if (!isGameObjectTypeOf(getGameObjectType(o), GOT_building) && !tpl.contains("/building/")) continue;
                        float radius = getObjectCollisionRadius(o);
                        float dist = (float)Math.sqrt((ol.x - px) * (ol.x - px) + (ol.z - pz) * (ol.z - pz));
                        float share = radius > 0f ? dist / radius : Float.MAX_VALUE / 2f;
                        if (share < inside) {
                            inside = share;
                            String name = tpl.replace("object/building/", "").replace(".iff", "").replace('|', ' ').replace(':', ' ');
                            if (name.length() > 40) name = name.substring(name.length() - 40);
                            b = name + ":" + (Math.round(dist * 10f) / 10f) + ":" + (Math.round(radius * 10f) / 10f);
                        }
                    } catch (Throwable t) { }
                }
            }
        } catch (Throwable t) { }
        int v = -1;
        if (anchor != null) {
            try { v = canSee(anchor, new location(px, (Float.isNaN(h) ? 0f : h) + ${PLACE_SIGHT_HEIGHT}f, pz, scene)) ? 1 : 0; } catch (Throwable t) { }
        }
        boolean bad = (w == 1 && !(d < ${PLACE_WATER_DEPTH}f)) || rise > ${PLACE_RISE_MAX}f || (c == ${PLACE_COVER_ALL} && n > 0) || inside <= ${PLACE_INSIDE}f || v == 0;
        String line = (Math.round(px * 10f) / 10f) + "|" + (Math.round(pz * 10f) / 10f)
            + "|h=" + (Float.isNaN(h) ? "?" : String.valueOf(Math.round(h * 10f) / 10f))
            + "|w=" + (w < 0 ? "?" : String.valueOf(w))
            + "|d=" + (w == 0 ? "-" : Float.isNaN(d) ? "?" : String.valueOf(Math.round(d * 10f) / 10f))
            + "|r=" + (Float.isNaN(rise) ? "?" : String.valueOf(Math.round(rise * 10f) / 10f))
            + "|c=" + (c < 0 ? "?" : String.valueOf(c))
            + "|n=" + (n < 0 ? "?" : String.valueOf(n))
            + "|b=" + b
            + "|v=" + (anchor == null ? "-" : v < 0 ? "?" : String.valueOf(v));
        if (k == 0) {
            sb.append("p|").append(line).append("\\n");
            firstBad = bad;
            if (!bad) break;
        } else if (!bad) {
            near = "s|" + line;
            break;
        }
    }
    if (firstBad) sb.append(near == null ? "s|none" : near).append("\\n");
}
return "scene=" + scene + " n=" + count + "\\n" + sb.toString();
`.trim();

/** What the game said about one point. A field that is missing is a question the game could not answer. */
export interface PlaceFacts {
  x: number;
  z: number;
  /** The height of the ground. */
  height?: number;
  /** The ground is below the water table. */
  water?: boolean;
  /** How deep the water is, in metres. */
  depth?: number;
  /** The largest difference in the ground's height PLACE_PROBE metres away. */
  rise?: number;
  /** Which of the nine collision samples hit something solid within 4 m: bits 0-7 around, bit 8 the point itself. */
  cover?: number;
  /** How many objects' bounds reach the point (buildings, walls, lamps, terminals: not creatures). */
  objects?: number;
  /** The building whose centre is nearest for its size: its name, metres to its centre, and its bounding radius. */
  building?: { name: string; distance: number; radius: number };
  /** Whether the anchor sees the point from where it stands; undefined when there was no anchor, or the game could not say. */
  sight?: boolean;
  /**
   * Why the game's line of sight is not counted, from bridge 6 (`v=@`, `v=~`): `building`, the point is within a
   * building's bounds and was asked as open world; `shared`, its answer was the engine's cached answer for a point
   * asked earlier with the same x strip. `sight` is then undefined.
   */
  sightNot?: "building" | "shared";
}

export interface PlaceAnswer {
  facts: PlaceFacts;
  /** For a bad point: the nearest good one the game found; "none" within reach; "late" when it ran out of time. */
  near?: PlaceFacts | "none" | "late";
}

const num = (text: string | undefined): number | undefined => (text !== undefined && /^-?\d+(\.\d+)?(E-?\d+)?$/.test(text) ? Number(text) : undefined);

/** How to read a reply: `sightMarks`, the game runs bridge 6 or later and its `v=@` and `v=~` mean something. */
export interface PlaceReading {
  sightMarks?: boolean;
}

function factsOf(cells: string[], reading: PlaceReading = {}): PlaceFacts | undefined {
  const x = num(cells[0]);
  const z = num(cells[1]);
  if (x === undefined || z === undefined) return undefined;
  const facts: PlaceFacts = { x, z };
  for (const cell of cells.slice(2)) {
    const at = cell.indexOf("=");
    if (at < 1) continue;
    const key = cell.slice(0, at);
    const value = cell.slice(at + 1).trim();
    if (key === "v") {
      if (value === "1" || value === "0") facts.sight = value === "1";
      else if (reading.sightMarks && value === "@") facts.sightNot = "building";
      else if (reading.sightMarks && value === "~") facts.sightNot = "shared";
      continue;
    }
    if (key === "b") {
      const m = /^(.*):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/.exec(value);
      if (m) facts.building = { name: (m[1] ?? "").trim() || "a building", distance: Number(m[2]), radius: Number(m[3]) };
      continue;
    }
    const n = num(value);
    if (n === undefined) continue;
    if (key === "h") facts.height = n;
    else if (key === "w") facts.water = n === 1;
    else if (key === "d") facts.depth = n;
    else if (key === "r") facts.rise = n;
    else if (key === "c") facts.cover = n;
    else if (key === "n") facts.objects = n;
  }
  return facts;
}

/** The reply of PLACE_EVAL_BODY, or of the verb place. Throws when the text is not one. */
export function parsePlaceReply(text: string, reading: PlaceReading = {}): { planet: string; answers: PlaceAnswer[] } {
  const lines = text.split("\n").map((l) => l.trim());
  const head = /^scene=([a-z0-9_]+) n=(\d+)$/.exec(lines[0] ?? "");
  if (!head) throw new Error(`not an answer about places: ${(lines[0] ?? "").slice(0, 120)}`);
  const answers: PlaceAnswer[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split("|");
    const last = answers[answers.length - 1];
    if (cells[0] === "p") {
      const facts = factsOf(cells.slice(1), reading);
      if (facts) answers.push({ facts });
    } else if (cells[0] === "s" && last && last.near === undefined) {
      if (cells[1] === "none" || cells[1] === "late") last.near = cells[1];
      else last.near = factsOf(cells.slice(1), reading) ?? "none";
    }
  }
  return { planet: head[1] ?? "", answers };
}

/** The points of one call, as the body takes them. */
export function pointsArg(points: ReadonlyArray<{ x: number; z: number }>): string {
  return points.map((p) => `${p.x},${p.z}`).join(";");
}

/** A query that is a point, such as "naboo -4860 4160" or "naboo, -4860, 4160": its planet, x and z. Undefined for anything else (a search). */
export function pointQuery(query: string): { planet: string; x: number; z: number } | undefined {
  const m = /^\s*([a-z][a-z0-9_]{1,31})[\s,]+(-?\d{1,4}(?:\.\d+)?)[\s,]+(-?\d{1,4}(?:\.\d+)?)\s*$/.exec(query.toLowerCase());
  if (!m) return undefined;
  const x = Math.round(Number(m[2]));
  const z = Math.round(Number(m[3]));
  return Math.abs(x) <= 8000 && Math.abs(z) <= 8000 ? { planet: m[1] ?? "", x, z } : undefined;
}

const metres = (n: number) => `${Math.round(n * 10) / 10} m`;

/** What is wrong with a point, in words. Empty: nothing the game can see. */
export function placeProblems(f: PlaceFacts): string[] {
  const out: string[] = [];
  if (f.water === true && !(f.depth !== undefined && f.depth < PLACE_WATER_DEPTH)) out.push(f.depth === undefined ? "under water" : `under water (${metres(f.depth)} deep)`);
  if (f.rise !== undefined && f.rise > PLACE_RISE_MAX) out.push(`on a steep slope (the ground changes by ${metres(f.rise)} within ${PLACE_PROBE} m)`);
  const b = f.building;
  if (b && b.radius > 0 && b.distance / b.radius <= PLACE_INSIDE) {
    out.push(`inside a building (${b.name}: ${metres(b.distance)} from its centre, and its bounds reach ${metres(b.radius)}; an estimate from the building's bounds)`);
  } else if (f.cover === PLACE_COVER_ALL && (f.objects ?? 0) > 0) {
    out.push(`inside or against something solid (${b ? `at ${b.name}; ` : ""}the game finds something to collide with within 4 m on every side; an estimate, and a narrow street reads the same)`);
  }
  if (f.sight === false) out.push("out of sight of the one it is beside: something solid stands between them, so it may be inside a wall or behind one");
  return out;
}

/** How near a building's centre, for its bounds, the line of sight is not trusted to have seen its walls. */
export const PLACE_SIGHT_BLIND = 1;

/**
 * What a good answer does not prove, in words (issue #238). Near a building (inside its bounds) the
 * game's line of sight may not have seen its walls: a point there is good by the check, and may still
 * be in or behind a wall. Empty: nothing to add.
 */
export function placeCautions(f: PlaceFacts): string[] {
  const b = f.building;
  // bridge 6 says it itself: the line of sight to a point within a building's bounds is asked as open ground, and not counted
  if (f.sightNot === "building") return [`it is within the bounds of ${b?.name ?? "a building"}, where the game asks its line of sight as if it were open ground, so whether it is in sight was not counted: prefer a good spot or a point beside a character there, and look in game`];
  if (!b || !(b.radius > 0) || b.distance / b.radius > PLACE_SIGHT_BLIND) return [];
  return [`it is within the bounds of ${b.name}, and the game's check cannot see every wall of a building: prefer a good spot or a point beside a character there, and look in game`];
}

/** What the game's line of sight did not check for a good point, in words (bridge 6, `v=~`). Empty: nothing. */
export function placeNotChecked(f: PlaceFacts): string[] {
  return f.sightNot === "shared" ? ["whether it is in sight (the game gave this point the answer of a point asked just before it: ask again in a few seconds)"] : [];
}

/** The engine's line of sight to a point is cached under the x rounded toward zero to this many metres (issue #238). */
export const PLACE_SIGHT_ROUND = 5;
/** How long the bridge says a later point of the same x strip is shared, in milliseconds: twice the engine's 1.5 s cache. */
export const PLACE_SIGHT_SHARED_MS = 3000;
/** Shared answers are too many, and asked again, when more than this share of the points asked with an anchor came back so. */
export const PLACE_SHARED_TOO_MANY = 0.25;
/** How many times shared points are asked again, each after PLACE_SIGHT_SHARED_MS. What is still shared then is "not checked". */
export const PLACE_SHARED_ROUNDS = 2;
/** Waited on top of PLACE_SIGHT_SHARED_MS before asking again, in milliseconds: the game forgets only what is older. */
export const PLACE_SHARED_MARGIN_MS = 500;

/** The x strip the engine caches a line of sight under: x rounded toward zero to PLACE_SIGHT_ROUND (Java's float % is JavaScript's). */
export const sightStrip = (x: number): number => x - (x % PLACE_SIGHT_ROUND);

/**
 * Of the points whose line of sight came back shared, those to ask again in one call, after the game has forgotten
 * them: one for each x strip, so that none shares another's answer. `first`: the first time, they are asked again only
 * when they are too many of the `asked` points; a few are said to be not checked.
 */
export function sharedToAskAgain(shared: ReadonlyArray<{ x: number; z: number }>, asked: number, first: boolean): Array<{ x: number; z: number }> {
  if (!shared.length || (first && shared.length <= asked * PLACE_SHARED_TOO_MANY)) return [];
  const strips = new Map<number, { x: number; z: number }>();
  for (const p of shared) if (!strips.has(sightStrip(p.x))) strips.set(sightStrip(p.x), { x: p.x, z: p.z });
  return [...strips.values()];
}

/** The questions the game could not answer for a point. */
export function placeUnknowns(f: PlaceFacts): string[] {
  const out: string[] = [];
  if (f.height === undefined) out.push("the ground's height");
  if (f.water === undefined) out.push("water");
  if (f.rise === undefined) out.push("the slope");
  if (f.cover === undefined || f.objects === undefined) out.push("buildings and objects");
  return out;
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;

/** Which way, for a person: x grows to the east and z to the north. */
export function direction(dx: number, dz: number): string {
  const turn = Math.round((Math.atan2(dx, dz) * 4) / Math.PI);
  return COMPASS[((turn % 8) + 8) % 8] ?? "north";
}

export interface NearPlace {
  x: number;
  z: number;
  /** How far from the point that was asked about, in whole metres. */
  metres: number;
  direction: string;
}

export type PlaceVerdict =
  | { state: "ok"; x: number; z: number; height?: number; unknown: string[]; cautions?: string[]; notChecked?: string[]; building?: PlaceFacts["building"] }
  | { state: "bad"; x: number; z: number; reasons: string[]; near?: NearPlace; searched: boolean }
  | { state: "unchecked"; x: number; z: number; why: string };

/** What an answer of the game means for a point. The same rule is applied to the point the game offers instead. */
export function judgePlace(answer: PlaceAnswer): PlaceVerdict {
  const f = answer.facts;
  const reasons = placeProblems(f);
  const unknown = placeUnknowns(f);
  if (!reasons.length) {
    if (unknown.length === 4) return { state: "unchecked", x: f.x, z: f.z, why: "the game answered none of the questions about this point" };
    const cautions = placeCautions(f);
    const notChecked = placeNotChecked(f);
    // the building whose bounds reach the point: a player's own is a private lot (packages/core/fit.ts)
    return { state: "ok", x: f.x, z: f.z, ...(f.height !== undefined ? { height: f.height } : {}), unknown, ...(cautions.length ? { cautions } : {}), ...(notChecked.length ? { notChecked } : {}), ...(f.building ? { building: f.building } : {}) };
  }
  const n = answer.near;
  if (n !== undefined && n !== "none" && n !== "late" && !placeProblems(n).length) {
    const dx = n.x - f.x;
    const dz = n.z - f.z;
    return { state: "bad", x: f.x, z: f.z, reasons, near: { x: Math.round(n.x), z: Math.round(n.z), metres: Math.max(1, Math.round(Math.hypot(dx, dz))), direction: direction(dx, dz) }, searched: true };
  }
  return { state: "bad", x: f.x, z: f.z, reasons, searched: n !== "late" && n !== undefined };
}

/** A point nobody could ask the game about. */
export function unchecked(x: number, z: number, why: string): PlaceVerdict {
  return { state: "unchecked", x, z, why };
}

const reach = PLACE_RINGS[PLACE_RINGS.length - 1] ?? 0;

/** One line for a person or an agent: "a player can stand here", or what is wrong and where the nearest good point is. */
export function placeSentence(v: PlaceVerdict): string {
  if (v.state === "unchecked") return `not checked: ${v.why}`;
  if (v.state === "ok") return `a player can stand here${v.unknown.length ? ` (the game could not say: ${v.unknown.join(", ")})` : ""}${v.notChecked?.length ? `; not checked: ${v.notChecked.join("; ")}` : ""}${v.cautions?.length ? `; but ${v.cautions.join("; ")}` : ""}`;
  const where = v.near
    ? `nearest good point ${v.near.metres} m ${v.near.direction}: x ${v.near.x}, z ${v.near.z}`
    : v.searched
      ? `no good point within ${reach} m`
      : "the game had no time to look for a good point nearby: ask again";
  return `${v.reasons.join("; ")}; ${where}`;
}

export type PlaceDecision =
  | { action: "ok"; x: number; z: number; text: string }
  | { action: "moved"; x: number; z: number; from: { x: number; z: number }; text: string }
  | { action: "refused"; x: number; z: number; text: string }
  | { action: "unchecked"; x: number; z: number; text: string };

/**
 * What to do with a point before something is placed there: use it, use the good point the game
 * offered when that is within PLACE_MOVE_MAX metres, or refuse. A point that could not be checked
 * is used as it is, and the text says so.
 */
export function decidePlace(v: PlaceVerdict, planet = ""): PlaceDecision {
  const on = planet ? ` on ${planet}` : "";
  if (v.state === "unchecked") return { action: "unchecked", x: v.x, z: v.z, text: `place not checked: ${v.why}` };
  if (v.state === "ok") return { action: "ok", x: v.x, z: v.z, text: "" };
  const why = v.reasons.join("; ");
  if (v.near && v.near.metres <= PLACE_MOVE_MAX) {
    return { action: "moved", x: v.near.x, z: v.near.z, from: { x: v.x, z: v.z }, text: `moved from ${v.x}, ${v.z} to ${v.near.x}, ${v.near.z} (${v.near.metres} m ${v.near.direction}) because ${v.x}, ${v.z}${on} is ${why}` };
  }
  const instead = v.near
    ? `The nearest good point the game found is ${v.near.metres} m ${v.near.direction}, further than the ${PLACE_MOVE_MAX} m a place is moved by itself: use x ${v.near.x}, z ${v.near.z}`
    : v.searched
      ? `The game found no good point within ${reach} m: pick another place (the planets' maps, or a point beside a character who stands in the open)`
      : "The game had no time to look for a good point nearby: ask again, or pick another place";
  return { action: "refused", x: v.x, z: v.z, text: `${v.x}, ${v.z}${on} is ${why}. ${instead}` };
}

/** What is wrong with a place of a draft, as one problem line; undefined when nothing is. A draft is never moved by itself. */
export function draftProblem(what: string, planet: string, v: PlaceVerdict): string | undefined {
  if (v.state !== "bad") return undefined;
  const instead = v.near ? `Use x ${v.near.x}, z ${v.near.z} instead (${v.near.metres} m ${v.near.direction}), which the game finds good` : v.searched ? `The game found no good point within ${reach} m: pick another place` : "Save again to have the game look for a good point nearby, or pick another place";
  return `${what} is at ${planet} ${v.x}, ${v.z}, which is ${v.reasons.join("; ")}. ${instead}.`;
}

/** How far from a character the points beside them are, in metres: eight directions at each. */
export const BESIDE_RINGS = [4, 8] as const;
/** The eight directions, north first, as steps of one metre on x (east) and z (north). */
export const COMPASS_STEPS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0.7071, 0.7071],
  [1, 0],
  [0.7071, -0.7071],
  [0, -1],
  [-0.7071, -0.7071],
  [-1, 0],
  [-0.7071, 0.7071],
];
