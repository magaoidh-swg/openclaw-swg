/**
 * The ground of a planet, for the tool `resources` and for world changes (packages/core/ground.ts
 * has the rules):
 *
 *   resources action=density|richest → the bridge verb `resource` (bridge 1), on the planet's own
 *     game server, read only. The richest point of a type is kept in the store: a type's density map
 *     is fixed while it lives, so the game is asked once for each type and planet
 *   a world change (gm.ts, putIn) → the planet's players' structures, read from the game's database
 *     and kept for a few minutes → clearOf: the change keeps clear of them, or is moved, or refused
 *
 * Everything the game is asked goes through the functions this is given, so the made-up game of the
 * tests plays the game's part.
 */
import {
  clearanceText,
  clearOf,
  densityWords,
  GROUND_EDGE,
  nearestStructure,
  parseResourceReply,
  parseStructures,
  percent,
  RESOURCE_TYPE_NAME,
  STRUCTURE_CLEAR_M,
  structureScript,
  type DensityReading,
  type StructurePoint,
} from "../../packages/core/ground.js";
import type { Store } from "../../packages/core/store.js";
import type { BridgeMethod, BridgeReply } from "./bridge.js";
import { Refusal } from "./parse.js";

/** How long a planet's players' structures are kept before they are read again. */
export const STRUCTURES_KEEP_MS = 10 * 60_000;
const RICHEST_KEY = (planet: string, type: string) => `ground:richest:${planet}:${type.toLowerCase()}`;

/** What the resource report says of a type: the planets it is live on. `null`: the report has a reading and the type is not in it. Undefined: there is no report. */
export type LiveType = { name: string; planets: string[] } | null | undefined;

export interface GroundDeps {
  bridgeAt?: (scene: string, method: BridgeMethod, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<BridgeReply>;
  /** Refuse, with both versions named, when the game's bridge lacks the verb (verbs.ts). */
  need: (verb: BridgeMethod, signal?: AbortSignal) => Promise<void>;
  /** Why this planet cannot be asked now (not a running zone); undefined when it can. */
  notUp: (planet: string, signal?: AbortSignal) => Promise<string | undefined>;
  /** The resource report's newest reading of a type (resources.ts). */
  liveType: (name: string) => Promise<LiveType>;
  /** Why the game's database cannot be asked at all (a setting is missing); undefined when it can. */
  dbUnset: () => string | undefined;
  /** One sqlplus run in the database container with this script on stdin. */
  sqlplus?: (script: string, signal?: AbortSignal) => Promise<{ code: number; out: string }>;
  store: () => Promise<Store>;
  now: () => number;
  iso: () => string;
}

export const GROUND_ACTIONS = ["density", "richest"] as const;

/** What gm.ts does with a world change's point before it places it: where, and the line to say about it. */
export interface Cleared {
  x: number;
  z: number;
  text: string;
  /** False when the point was moved: the place check is asked again about the new one. */
  same: boolean;
}

export type Ground = ReturnType<typeof createGround>;

export function createGround(d: GroundDeps) {
  const kept = new Map<string, { at: number; points: StructurePoint[] }>();
  const reading = new Map<string, Promise<StructurePoint[]>>();

  function planetOf(value: unknown): string {
    if (typeof value !== "string" || !/^[a-z][a-z0-9_]{1,31}$/.test(value.trim().toLowerCase())) throw new Refusal("planet: a planet as the game names it, such as naboo, tatooine or yavin4");
    return value.trim().toLowerCase();
  }

  function typeOf(value: unknown): string {
    if (typeof value !== "string" || !RESOURCE_TYPE_NAME.test(value.trim())) throw new Refusal("name: the resource type's name as the report gives it, such as Oxaxis (letters, digits and _ only)");
    return value.trim();
  }

  function coordOf(value: unknown, what: string): number {
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > GROUND_EDGE) throw new Refusal(`density needs ${what}: a number from -${GROUND_EDGE} to ${GROUND_EDGE}`);
    return Math.round(value);
  }

  /** What the report knows of the type on this planet, as a refusal or a note. Nothing is invented: a type the report places elsewhere is refused. */
  async function reportNote(type: string, planet: string): Promise<string> {
    const live = await d.liveType(type).catch(() => undefined);
    if (live === undefined) return "\nThe resource report is not read on this server, so the game alone says the type exists; with the game's spawnAllResources on, it answers a density for a type on every planet.";
    if (live === null) return `\nThe resource report's newest reading does not list ${type} as live: it may have arrived since, or ended.`;
    if (!live.planets.includes(planet)) throw new Refusal(`${live.name} is live on ${live.planets.join(", ")}, not on ${planet}: the resource report says so (the game answers a density for every planet while its spawnAllResources is on, so that is not asked)`);
    return "";
  }

  async function ask(planet: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<DensityReading> {
    if (!d.bridgeAt) throw new Refusal("this server cannot ask a planet's game server (no console)");
    await d.need("resource", signal);
    const down = await d.notUp(planet, signal);
    if (down) throw new Refusal(down, 3);
    const reply = await d.bridgeAt(planet, "resource", { scene: planet, ...params }, signal);
    if (!reply.ok) throw new Refusal(`the game refused: ${reply.text}`);
    const r = parseResourceReply(reply.text);
    if (!r) throw new Refusal(`the game's answer could not be read: ${reply.text.slice(0, 200)}`, 5);
    if (r.planet !== planet) throw new Refusal(`the answer came from ${r.planet}, not ${planet}`, 5);
    return r;
  }

  /** The richest point of a type on a planet: from the store when it was found before, otherwise from the game, then kept. */
  async function richest(planet: string, type: string, signal?: AbortSignal): Promise<{ reading: DensityReading; at: string; fresh: boolean }> {
    const store = await d.store();
    const saved = await store.kvGet(RICHEST_KEY(planet, type)).catch(() => undefined);
    if (saved) {
      try {
        const v = JSON.parse(saved) as { reading?: DensityReading; at?: string };
        if (v.reading && typeof v.at === "string") return { reading: v.reading, at: v.at, fresh: false };
      } catch {
        // asked again below
      }
    }
    const reading = await ask(planet, { action: "richest", type }, signal);
    const at = d.iso();
    // a density of 0 is "not here": not kept, so a type that arrives later is asked again
    if (reading.density > 0) await store.kvSet(RICHEST_KEY(planet, type), JSON.stringify({ reading, at }));
    return { reading, at, fresh: true };
  }

  /** The planet's players' structures: kept for a few minutes. Undefined, with why, when the database cannot be read. */
  async function structures(planet: string, signal?: AbortSignal): Promise<{ points?: StructurePoint[]; why?: string }> {
    const unset = d.dbUnset();
    if (unset || !d.sqlplus) return { why: unset ?? "this server has no database container" };
    const now = d.now();
    const k = kept.get(planet);
    if (k && now - k.at < STRUCTURES_KEEP_MS) return { points: k.points };
    const run = d.sqlplus;
    let p = reading.get(planet);
    if (!p) {
      p = (async () => {
        const r = await run(structureScript(planet), signal);
        if (r.code !== 0) throw new Error(`the game's database refused (sqlplus exited ${r.code}): ${r.out.trim().slice(0, 200) || "no output"}`);
        const points = parseStructures(r.out);
        kept.set(planet, { at: d.now(), points });
        return points;
      })().finally(() => reading.delete(planet));
      reading.set(planet, p);
    }
    try {
      return { points: await p };
    } catch (e) {
      return { why: e instanceof Error ? e.message : String(e) };
    }
  }

  return {
    /** The tool `resources`, actions density and richest. Read only. */
    async tool(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const planet = planetOf(p.planet);
      const type = typeOf(p.name);
      const note = await reportNote(type, planet);
      if (p.action === "density") {
        const x = coordOf(p.x, "x");
        const z = coordOf(p.z, "z");
        const r = await ask(planet, { action: "density", type, x, z }, signal);
        return `${r.type} on ${planet} at ${r.x}, ${r.z}: density ${r.density.toFixed(3)} (${percent(r.density)}, ${densityWords(r.density)}).${note}`;
      }
      const { reading: r, at, fresh } = await richest(planet, type, signal);
      if (r.density <= 0) return `${r.type} has no ground on ${planet}: the game reads a density of 0 everywhere (the type has ended, or it has no pool on this planet).${note}`;
      return [
        `${r.type} is richest on ${planet} at x ${r.x}, z ${r.z}: density ${r.density.toFixed(3)} (${percent(r.density)}, ${densityWords(r.density)}).`,
        `The game read a grid over the whole planet and then a finer one around its best point${r.step ? `, ${r.step} m apart: the true best is within about ${r.step} m` : ""}. ${fresh ? "Asked now" : `Found ${at.slice(0, 16)}Z`}; a type's ground does not change while it lives.`,
        "It is the ground, not a place to stand: a world change placed there is checked like any other, and kept clear of players' structures. Where players' harvesters stand is never told.",
      ].join("\n") + note;
    },

    richest,

    /**
     * Where a world change of this kind may go near this point: the point itself when it keeps clear
     * of players' structures, the nearest point that does, or a refusal. When the structures cannot be
     * read, the point as it is, and the text says why; when the database is not set, the point as it
     * is and nothing is said (the rule is off, as the resource report is).
     */
    async clear(planet: string, kind: "npc" | "object", x: number, z: number, signal?: AbortSignal): Promise<Cleared> {
      const clear = STRUCTURE_CLEAR_M[kind];
      const s = await structures(planet, signal);
      if (!s.points) return { x, z, same: true, text: d.dbUnset() ? "" : `players' structures not checked: ${s.why}` };
      const c = clearOf(x, z, s.points, clear);
      if (c.state === "none") throw new Refusal(`not placed: ${clearanceText(c, clear, planet)}`);
      return { x: c.x, z: c.z, same: c.state === "clear", text: clearanceText(c, clear, planet) };
    },

    /** Whether a point keeps clear of the structures last read on this planet (after the place check moved it). */
    keepsClear(planet: string, kind: "npc" | "object", x: number, z: number): boolean {
      const points = kept.get(planet)?.points;
      return !points || nearestStructure(x, z, points) >= STRUCTURE_CLEAR_M[kind];
    },
  };
}
