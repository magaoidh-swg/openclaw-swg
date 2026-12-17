/**
 * How far and which way a place is from the player a turn answers (issue #249). A model asked for
 * a compass direction from two coordinates got north and south the wrong way round; the service
 * works it out instead and hands the turn the words. No I/O.
 *
 * The game's axes: x grows to the east and z to the north, on every planet. The game's own scripts
 * say so: `utils.getHeadingToLocation` (swgsource-dsrc, script/library/utils.java) is
 * `atan2(-dx, dz)` with `dx = there.x - here.x` and `dz = there.z - here.z`, and
 * `utils.getStringCardinalDirection` calls a heading near 0 "north" and one near -90 (dx > 0)
 * "east". Core3 names its axes differently: there `y` is north-south (skills/core3).
 */
import { direction } from "./placecheck.js";

/** A point on a planet's ground. */
export interface Spot {
  planet: string;
  x: number;
  z: number;
}

/**
 * Where a character stands, from the WHERE lines of the bridge's `situation` (`planet: naboo`,
 * `position: -4898 4101, day`): the world position, also inside a building. A space scene has no
 * ground to measure on: undefined.
 */
export function spotFrom(where: string | undefined | null): Spot | undefined {
  if (!where) return undefined;
  const planet = /^\s*planet:\s*([a-z0-9_]+)\s*$/m.exec(where)?.[1];
  const at = /^\s*position:\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/m.exec(where);
  if (!planet || !at) return undefined;
  return { planet, x: Number(at[1]), z: Number(at[2]) };
}

/** The distance in whole metres and the compass word, from one spot to another on the same planet. */
export function bearing(from: Spot, to: Spot): { metres: number; direction: string } | undefined {
  if (from.planet !== to.planet) return undefined;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const metres = Math.round(Math.hypot(dx, dz));
  return { metres, direction: metres === 0 ? "here" : direction(dx, dz) };
}

/** The words a turn gives the player: "84 m north-east of kira", or why there are none. Plain ASCII: the chat shows a box for typographic characters. */
export function bearingWords(from: Spot, to: Spot, who: string): string {
  const b = bearing(from, to);
  if (!b) return `on ${to.planet}, and ${who} is on ${from.planet}: no distance`;
  if (b.metres < 2) return `where ${who} stands`;
  return `${b.metres} m ${b.direction} of ${who}`;
}

/** A place's planet and coordinates in a line of the place lookup (the game's tables, the planets' maps, the canon's places, a checked point). */
const PLACE_IN_LINE: readonly RegExp[] = [
  /planet ([a-z0-9_]+), x (-?\d+(?:\.\d+)?), z (-?\d+(?:\.\d+)?)/,
  /^\s*\[canon place\] [^\n]*?: ([a-z0-9_]+) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)(?:\s|$)/,
  /^\s*\[place\] ([a-z0-9_]+) (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?):/,
];

/** The spot a line of the place lookup names, if it names one. */
export function spotInLine(line: string): Spot | undefined {
  for (const re of PLACE_IN_LINE) {
    const m = re.exec(line);
    if (m) return { planet: m[1] ?? "", x: Number(m[2]), z: Number(m[3]) };
  }
  return undefined;
}

/**
 * The place lookup's answer with, on every line that names a place, how far and which way it is
 * from the player, and a first line that says where they stand and that the words are to be used
 * as they are.
 */
export function withBearings(text: string, from: Spot, who: string): string {
  let named = 0;
  const lines = text.split("\n").map((line) => {
    const to = spotInLine(line);
    if (!to) return line;
    named++;
    return `${line}  | ${bearingWords(from, to, who)}`;
  });
  if (!named) return text;
  return [`[from ${who}] ${who} stands on ${from.planet} at x ${Math.round(from.x)}, z ${Math.round(from.z)}, read from the game now. Each place below says how far and which way it is from ${who}, worked out by this server: give those words as they are, and never work out a distance or a direction yourself.`, ...lines].join("\n");
}
