// Zones that come and go. A game server is made of zones (a planet's ground, a space zone, a
// dungeon), each a process of its own. Some start with the game, others when a player first
// travels there; one can stop and be started again alone, and one can be switched off for good.
//
// This file is the one place that says which zones are up now. It knows no game: a driver gives
// it a way to ask (drivers/swg-source: the console's `game enumerate`). Everything that acts on a
// planet asks here first and follows one rule: on a zone that is not up, nothing is tried, nothing
// fails, the thing waits, and a person can see that it is waiting and why.

/** Where the store keeps the zones a person switched off ("do not use"): a JSON list of names. */
export const ZONES_OFF_KEY = "zones:off";
export const ZONE_NAME = /^[a-z][a-z0-9_]{1,39}$/;
/** A look at the game is good for this long; a change that matters asks again with `fresh`. */
export const ZONES_KEEP_MS = 10_000;

/** One process of a zone, as the game lists it: the zone's name and the number the game gave the process. */
export interface ZoneRow {
  scene: string;
  pid: string;
}

export interface ZoneState {
  zone: string;
  up: boolean;
  /** The processes that run it now, by the game's number for each. More than one for a busy planet. */
  pids: string[];
  /**
   * Which run of the zone this is: the game's start and the zone's processes. It changes when the
   * zone was started again, alone or with the whole game, and what was placed there is gone.
   */
  mark?: string;
  /** When its state last changed, as this service saw it (ISO). */
  since: string;
  /** When it was last seen up, and when it was seen to go away. */
  lastUp?: string;
  wentDown?: string;
}

export type ZoneChange = { kind: "up" | "down" | "restarted"; zone: string } | { kind: "game_down" | "game_up" };

/** Why something for a zone waits: it is not up now, or a person said not to use it. */
export type ZoneWait = "down" | "off";

export interface ZoneView {
  /** When the game was asked (ms). */
  at: number;
  /** False when this server cannot ask which zones run: nothing is known, and everything is tried as if up. */
  known: boolean;
  /** Which start of the whole game this is; undefined while it is not up. */
  boot?: string;
  zones: ReadonlyMap<string, ZoneState>;
  off: ReadonlySet<string>;
  /** Is the zone running now? True when nothing is known. */
  up(zone: string): boolean;
  /** May the service use it? Not when a person switched it off. */
  usable(zone: string): boolean;
  /** The run of the zone that things placed now belong to; the game's start when the zone is not known. */
  mark(zone: string | undefined): string;
  /** Why something for this zone must wait; undefined when it can be done now. */
  wait(zone: string | undefined): ZoneWait | undefined;
}

// ── the sentences ────────────────────────────────────────────────────────────────────────────
// One wording, used by every tool, every check and every page.

const NOT_RUNNING = (zone: string) => `${zone} is not running now; it starts when a player travels there.`;

/** A tool that would have placed something on a zone that is not up. */
export const notPlacedYet = (zone: string): string => `${NOT_RUNNING(zone)} Nothing was placed; it will be placed when it is up`;
/** A tool or a check that would have read from a zone that is not up. */
export const cannotReadNow = (zone: string): string => `${NOT_RUNNING(zone)} It cannot be read now`;
/** A zone a person switched off. */
export const switchedOff = (zone: string): string => `${zone} is switched off on this server (Zones, on the World page: "do not use"). Nothing is placed there`;
/** The short form, kept with the waiting thing and shown on pages. */
export const waitingFor = (zone: string, why: ZoneWait = "down"): string => (why === "off" ? `waiting: ${zone} is switched off` : `waiting for ${zone}`);
/** Does a stored result say the thing waits for its zone? */
export const isWaiting = (result: string | undefined): boolean => /^waiting(:| for) /.test(result ?? "");
/** The whole sentence for whoever asked, from why it waits. */
export const waitSentence = (zone: string, why: ZoneWait): string => (why === "off" ? switchedOff(zone) : notPlacedYet(zone));

/** The mark of a zone's run: the game's start, then the zone's processes. */
export const zoneMark = (boot: string, pids: readonly string[]): string => (pids.length ? `${boot}#${[...pids].sort((a, b) => Number(a) - Number(b)).join("+")}` : boot);
/** Were both marks made in the same start of the whole game? Then an object id of one is still an id the game knows. */
export const sameGame = (a: string | undefined, b: string | undefined): boolean => a !== undefined && b !== undefined && a.split("#")[0] === b.split("#")[0];
/**
 * Does something recorded under `placed` belong to the run `now` of its zone? A record that names
 * no process (made before zones were told apart) belongs to the game's start, and whether it is
 * still there is asked of the game.
 */
export const placedIn = (placed: string | undefined, now: string): boolean => placed === now || (placed !== undefined && !placed.includes("#") && sameGame(placed, now));

/** The names a person switched off, from what the store holds. */
export function parseOff(raw: string | undefined): string[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(list) ? [...new Set(list.filter((z): z is string => typeof z === "string" && ZONE_NAME.test(z)))].sort() : [];
  } catch {
    return [];
  }
}

/**
 * What changed between two looks at the game, and the states after it. `rows` undefined: the game
 * is not up. Pure: the tracker below keeps the result.
 */
export function step(
  before: ReadonlyMap<string, ZoneState>,
  wasBoot: string | undefined,
  boot: string | undefined,
  rows: readonly ZoneRow[] | undefined,
  now: string,
): { zones: Map<string, ZoneState>; changes: ZoneChange[] } {
  const zones = new Map<string, ZoneState>();
  const changes: ZoneChange[] = [];
  const running = new Map<string, string[]>();
  if (boot !== undefined) for (const row of rows ?? []) if (ZONE_NAME.test(row.scene) && row.scene !== "database") running.set(row.scene, [...(running.get(row.scene) ?? []), row.pid]);
  if (wasBoot !== undefined && boot === undefined) changes.push({ kind: "game_down" });
  if (boot !== undefined && wasBoot !== boot) changes.push({ kind: "game_up" });
  for (const zone of new Set([...before.keys(), ...running.keys()])) {
    const old = before.get(zone);
    const pids = running.get(zone);
    if (pids) {
      const mark = zoneMark(boot as string, pids);
      if (!old?.up) {
        zones.set(zone, { zone, up: true, pids, mark, since: now, lastUp: now, wentDown: old?.wentDown });
        changes.push({ kind: "up", zone });
      } else if (old.mark !== mark) {
        // up before and up now, as other processes: it was started again between two looks
        zones.set(zone, { zone, up: true, pids, mark, since: now, lastUp: now, wentDown: now });
        changes.push({ kind: "restarted", zone });
      } else zones.set(zone, { ...old, lastUp: now });
    } else if (old?.up) {
      zones.set(zone, { zone, up: false, pids: [], since: now, lastUp: old.lastUp, wentDown: now });
      // with the whole game down, one line says it for every zone
      if (boot !== undefined) changes.push({ kind: "down", zone });
    } else if (old) zones.set(zone, old);
  }
  return { zones, changes };
}

export interface ZonesDeps {
  /**
   * Ask the game: which start of it this is, and the processes of its zones. Undefined when the
   * game is not up. Throws when it is up and did not answer: then nothing is changed. Unset: this
   * server cannot ask, and every zone is taken to be up.
   */
  ask?: (signal?: AbortSignal) => Promise<{ boot: string; rows: ZoneRow[] } | undefined>;
  /** The zones a person switched off. */
  off: () => Promise<string[]>;
  now: () => number;
}

export type ZoneListener = (changes: readonly ZoneChange[], view: ZoneView) => void;

function viewOf(at: number, known: boolean, boot: string | undefined, zones: ReadonlyMap<string, ZoneState>, off: ReadonlySet<string>): ZoneView {
  const up = (zone: string) => !known || zones.get(zone)?.up === true;
  return {
    at,
    known,
    boot,
    zones,
    off,
    up,
    usable: (zone) => !off.has(zone),
    mark: (zone) => (zone && zones.get(zone)?.mark) || boot || "",
    wait: (zone) => (!zone ? undefined : off.has(zone) ? "off" : up(zone) ? undefined : "down"),
  };
}

/** The tracker: asks on demand (and so on whatever timer calls it), remembers, and tells its listeners what changed. */
export function createZones(d: ZonesDeps) {
  let zones = new Map<string, ZoneState>();
  let boot: string | undefined;
  let last: ZoneView | undefined;
  let looking: Promise<ZoneView> | undefined;
  const listeners: ZoneListener[] = [];

  async function lookNow(signal?: AbortSignal): Promise<ZoneView> {
    const at = d.now();
    let off: string[] = [];
    try {
      off = await d.off();
    } catch {
      off = [...(last?.off ?? [])]; // no store this moment: as it was
    }
    if (!d.ask) return (last = viewOf(at, false, undefined, zones, new Set(off)));
    let answer: { boot: string; rows: ZoneRow[] } | undefined;
    try {
      answer = await d.ask(signal);
    } catch {
      // The game is up and did not say: what was known stands until it does.
      return (last = viewOf(at, true, boot, zones, new Set(off)));
    }
    const next = step(zones, boot, answer?.boot, answer?.rows, new Date(at).toISOString());
    zones = next.zones;
    boot = answer?.boot;
    last = viewOf(at, true, boot, zones, new Set(off));
    if (next.changes.length) {
      for (const tell of listeners) {
        try {
          tell(next.changes, last);
        } catch {
          // a listener's trouble is its own
        }
      }
    }
    return last;
  }

  return {
    /** The zones as they are: asked of the game when the last look is older than a few seconds, or when `fresh`. Never throws. */
    look(fresh = false, signal?: AbortSignal): Promise<ZoneView> {
      if (!fresh && last && d.now() - last.at < ZONES_KEEP_MS) return Promise.resolve(last);
      return (looking ??= lookNow(signal).finally(() => (looking = undefined)));
    },
    /** What the last look saw, without asking. */
    last: (): ZoneView | undefined => last,
    /** Be told what changed, after each look that saw a change. */
    on(listener: ZoneListener): void {
      listeners.push(listener);
    },
  };
}

export type Zones = ReturnType<typeof createZones>;

/** One line for each zone, for an agent: `status` and `situation` print these. */
export function zoneLines(view: ZoneView, also: readonly string[] = []): string[] {
  if (!view.known) return ["zones: this server cannot ask which zones run"];
  if (view.boot === undefined) return ["zones: the game is not up"];
  const names = [...new Set([...view.zones.keys(), ...also, ...view.off])].sort();
  const up = names.filter((z) => view.up(z) && !view.off.has(z));
  const down = names.filter((z) => !view.up(z) && !view.off.has(z));
  const out = [`zones up: ${up.join(", ") || "none"}`];
  if (down.length) out.push(`zones not running now: ${down.join(", ")} (one starts when a player travels there; what is for it waits and is placed when it is up)`);
  if (view.off.size) out.push(`zones switched off (do not use): ${[...view.off].sort().join(", ")}`);
  return out;
}

/** What waits for one zone: world changes (and the arcs they belong to) and the stories whose open step is there. */
export interface ZoneWaiting {
  changes: number;
  arcs: string[];
  stories: string[];
}

/** One zone as a page shows it. */
export interface ZoneLine {
  zone: string;
  /** up, down (not running now), off (a person said not to use it), or unknown (the game cannot be asked). */
  state: "up" | "down" | "off" | "unknown";
  /** Whether it runs now; undefined when that is not known. */
  up?: boolean;
  /** False when a person switched it off. */
  use: boolean;
  /** A planet with ground to stand on (stories and world changes can name it). */
  ground: boolean;
  processes: number;
  since?: string;
  lastUp?: string;
  wentDown?: string;
  waiting: ZoneWaiting;
}

/** Every zone the service knows of: those the game listed, the planets with ground, those switched off, and those something waits for. */
export function zoneTable(view: ZoneView | undefined, off: readonly string[], ground: readonly string[], waiting: ReadonlyMap<string, ZoneWaiting>): ZoneLine[] {
  const asked = view?.known === true && view.boot !== undefined;
  const names = [...new Set([...(view?.zones.keys() ?? []), ...ground, ...off, ...waiting.keys()])].filter((z) => ZONE_NAME.test(z)).sort();
  return names.map((zone) => {
    const st = view?.zones.get(zone);
    const use = !off.includes(zone);
    const up = asked ? st?.up === true : undefined;
    return {
      zone,
      state: !use ? "off" : up === undefined ? "unknown" : up ? "up" : "down",
      up,
      use,
      ground: ground.includes(zone),
      processes: st?.pids.length ?? 0,
      since: st?.since,
      lastUp: st?.lastUp,
      wentDown: st?.wentDown,
      waiting: waiting.get(zone) ?? { changes: 0, arcs: [], stories: [] },
    };
  });
}
