// A zone in plain words: what its state means for the person reading the page, since when, and
// what waits for it. No React and no imports, so it is tested as it is (packages/web/zones.test.ts).

export type ZoneStateName = "up" | "down" | "off" | "unknown";

/** One zone as the data API lists it (GET /api/zones). */
export interface ZoneLine {
  zone: string;
  state: ZoneStateName;
  /** Whether it runs now; left out when that is not known. */
  up?: boolean;
  /** False when a person switched it off. */
  use: boolean;
  /** A planet with ground to stand on: stories and world changes can name it. */
  ground: boolean;
  processes: number;
  since?: string;
  lastUp?: string;
  wentDown?: string;
  waiting: { changes: number; arcs: string[]; stories: string[] };
}

export const ZONE_STATES: Record<ZoneStateName, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; about: string }> = {
  up: { label: "up", variant: "default", about: "It runs. What is for it is placed." },
  down: { label: "not running now", variant: "secondary", about: "It has not started, or it stopped. It starts when a player travels there. Nothing is tried there; what is for it waits and is placed when it is up." },
  off: { label: "do not use", variant: "outline", about: "You switched it off. Nothing is placed there, and a story or an arc that needs it is refused." },
  unknown: { label: "not known", variant: "outline", about: "The game cannot be asked now." },
};

/** A zone's name as a person reads it: "space_naboo" is "Space naboo". */
export const zoneTitle = (zone: string): string => {
  const words = zone.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Since when a zone is as it is, in a few words. `ago` turns a time into "3 min ago". */
export function zoneSince(z: ZoneLine, ago: (ts: string) => string): string {
  if (z.up === undefined) return "";
  if (z.up) return z.since ? `up since ${ago(z.since)}${z.wentDown ? ` (it was away until then)` : ""}` : "up";
  if (z.wentDown) return `went away ${ago(z.wentDown)}`;
  return "not seen up since this application started";
}

/** How many things wait for a zone. */
export const waitingCount = (z: ZoneLine): number => z.waiting.changes + z.waiting.stories.length;

/** What waits for a zone, in words: "2 world changes, 1 story". Empty when nothing does. */
export function waitingText(z: ZoneLine): string {
  const parts: string[] = [];
  if (z.waiting.changes) parts.push(`${z.waiting.changes} world change${z.waiting.changes === 1 ? "" : "s"}`);
  if (z.waiting.stories.length) parts.push(`${z.waiting.stories.length} ${z.waiting.stories.length === 1 ? "story" : "stories"}`);
  return parts.join(", ");
}

/** The zones in the order a person looks for them: those something waits for, then the planets with ground, then the rest; by name within each. */
export function zoneOrder(zones: readonly ZoneLine[]): ZoneLine[] {
  const rank = (z: ZoneLine) => (waitingCount(z) ? 0 : z.ground ? 1 : 2);
  return [...zones].sort((a, b) => rank(a) - rank(b) || a.zone.localeCompare(b.zone));
}

/** Does a world change's last result say it waits for its zone? The words are the service's (packages/core/zones.ts). */
export const waitsForZone = (result: string | undefined): boolean => /^waiting(:| for) /.test(result ?? "");

/** Why a story's open step waits, as one sentence for its page. */
export function stepWaits(waiting: { zone: string; why: string }): string {
  return waiting.why === "off"
    ? `This step is on ${zoneTitle(waiting.zone)}, which is switched off on this server (World, Zones). Nothing is placed for it until the zone is used again.`
    : `This step is on ${zoneTitle(waiting.zone)}, which is not running now. Nothing is tried there; the step is set up when the zone is up, which it is when a player travels there.`;
}
