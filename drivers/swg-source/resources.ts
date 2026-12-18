/**
 * The resource report's reader: the one part of the report that does I/O.
 *
 *   every minute (main.ts) → due()? → one sqlplus run in the database container (the constant
 *     queries of packages/core/resources.ts, read only) → parseReading → what changed since the
 *     reading before → the store: the reading, the prices that moved, the changes
 *   the tool `resources`, `situation` and the Resources page read the newest reading from the store
 *
 * It is switched off, and says why, when the database container or its connect string is not set.
 * A database that cannot be read costs nothing else: the last reading stays, with its age.
 * The classes (a class's name for players, its attributes' ranges, its planets) are the game's own
 * two tables, read from the cluster container and kept for a day; without them the report stands
 * and "rare" is not known.
 */
import {
  changesBetween,
  changeSentence,
  parseClasses,
  parseReading,
  planetReport,
  RESOURCE_KEEP_DAYS,
  resourceScript,
  situationLines,
  typeReport,
  typeViews,
  voiceLines,
  type Reading,
  type ResourceChange,
  type ResourceClass,
  type TypeView,
} from "../../packages/core/resources.js";
import { postResourceNews, resourceHeadlines } from "../../packages/core/resource-news.js";
import type { ResourcePrice, Store } from "../../packages/core/store.js";
import type { ResourceFacts } from "../../packages/core/arc.js";
import { Refusal } from "./parse.js";

export const RESOURCE_ACTIONS = ["report", "type", "changes", "refresh"] as const;
/** A reading on demand is not made more often than this: the newest one is given instead. */
export const RESOURCE_REFRESH_MIN_MS = 60_000;
/** A reading that failed is tried again after this long, not at every tick. */
const RETRY_MS = 5 * 60_000;
const CLASSES_KEEP_MS = 24 * 60 * 60_000;
/**
 * One of the game's own tables that could not be read at all is asked for again by the next call after this long,
 * not kept empty for minutes: the service often starts a second before its game, and the first try then finds no
 * container (#454). A read costs one `cat` in the game's container, and only when something asks.
 */
export const TABLES_RETRY_MS = 10_000;
const DAY_MS = 24 * 60 * 60_000;

export const RESOURCE_TREE = "dsrc/sku.0/sys.shared/compiled/game/datatables/resource/resource_tree.tab";
export const RESOURCE_DISTRIBUTION = "dsrc/sku.0/sys.server/compiled/game/datatables/resource/resource_distribution.tab";

export interface ResourcesDeps {
  /** Why the game's database cannot be asked at all (a setting is missing); undefined when it can. */
  unset: () => string | undefined;
  /** One sqlplus run in the database container with this script on stdin. */
  sqlplus: (script: string, signal?: AbortSignal) => Promise<{ code: number; out: string }>;
  /** A file under the game's main folder, from the cluster container; undefined when it cannot be read. */
  readFile: (relative: string, signal?: AbortSignal) => Promise<string | undefined>;
  store: () => Promise<Store>;
  now: () => number;
  /** Minutes between two readings. */
  minutes: number;
  /** The server's resourceTimeScale: seconds of the game's clock in one day of a type's life. */
  timeScale: number;
  /** Called when a reading wrote news, so the NewsNet terminals are sent it without waiting for the next minute. */
  newsChanged?: () => void;
  /** Called after each reading is kept: arc patterns are looked at against it (gm.ts). */
  afterReading?: () => void;
}

/** What the Resources page is given. */
export interface ResourcesView {
  on: boolean;
  /** Why the report is off, or why the last reading failed. */
  why?: string;
  minutes: number;
  read?: string;
  gameTime?: number;
  saveAge?: number;
  stands?: boolean;
  /** False when the game's resource tables could not be read: then nothing is marked rare. */
  classes: boolean;
  planets: Array<{ planet: string; types: TypeView[] }>;
  /** For each type's name, what was asked for it over the days kept: the lowest price a unit at each change. */
  trends: Record<string, Array<{ ts: string; low?: number; lots: number | null }>>;
  changes: Array<{ ts: string; kind: string; text: string }>;
}

export type Resources = ReturnType<typeof createResources>;

export function createResources(d: ResourcesDeps) {
  let reading: Promise<Reading> | undefined;
  let lastTry: { at: number; ok: boolean; why?: string } | undefined;
  let classes: { at: number; map: Map<string, ResourceClass> } | undefined;

  const stored = async (): Promise<Reading | undefined> => {
    const row = await (await d.store()).lastResourceReading();
    if (!row?.data) return undefined;
    try {
      return JSON.parse(row.data) as Reading;
    } catch {
      return undefined;
    }
  };

  async function classMap(signal?: AbortSignal): Promise<Map<string, ResourceClass>> {
    if (classes && d.now() - classes.at < (classes.map.size > 0 ? CLASSES_KEEP_MS : TABLES_RETRY_MS)) return classes.map;
    let map = new Map<string, ResourceClass>();
    try {
      const tree = await d.readFile(RESOURCE_TREE, signal);
      const distribution = tree ? await d.readFile(RESOURCE_DISTRIBUTION, signal) : undefined;
      if (tree) map = parseClasses(tree, distribution ?? "");
    } catch {
      // The cluster container is not there: the report stands without the classes.
    }
    classes = { at: d.now(), map };
    return map;
  }

  /** What was offered for each type, as rows to keep: only where it differs from the reading before. */
  function priceRows(before: Reading | undefined, after: Reading): ResourcePrice[] {
    const same = (a: ResourcePrice, b: ResourcePrice | undefined) => b !== undefined && a.lots === b.lots && a.low === b.low && a.median === b.median && a.high === b.high;
    const rowsOf = (r: Reading | undefined): Map<string, ResourcePrice> => {
      const names = new Map((r?.types ?? []).map((t) => [t.id, t]));
      const out = new Map<string, ResourcePrice>();
      for (const m of r?.market ?? []) {
        const t = names.get(m.type);
        if (t) out.set(t.name, { ts: after.at, resource: t.name, class: t.class, lots: m.lots, ...(m.low !== undefined ? { low: m.low, median: m.median, high: m.high } : {}) });
      }
      return out;
    };
    const was = rowsOf(before);
    const is = rowsOf(after);
    const out = [...is.values()].filter((row) => !same(row, was.get(row.resource)));
    // What was on offer and is not any more: a row that says so, while the type still lives.
    const live = new Set(after.types.map((t) => t.name));
    for (const row of was.values()) if (!is.has(row.resource) && live.has(row.resource)) out.push({ ts: after.at, resource: row.resource, class: row.class, lots: 0 });
    return out;
  }

  async function readOnce(signal?: AbortSignal): Promise<Reading> {
    const unset = d.unset();
    if (unset) throw new Refusal(unset);
    const at = d.now();
    try {
      const r = await d.sqlplus(resourceScript(), signal);
      if (r.code !== 0) throw new Refusal(`the game's database refused the reading (sqlplus exited ${r.code}): ${r.out.trim().slice(0, 300) || "no output"}`, 5);
      const store = await d.store();
      const before = await stored();
      const after = parseReading(r.out, new Date(at).toISOString());
      if (before && before.gameTime === after.gameTime) after.stands = true;
      const map = await classMap(signal);
      const changes = changesBetween(before, after, d.timeScale);
      await store.addResourceReading(
        { ts: after.at, gameTime: after.gameTime, ...(after.saveAge !== undefined ? { saveAge: after.saveAge } : {}), types: after.types.length, data: JSON.stringify(after) },
        {
          prices: priceRows(before, after),
          changes: changes.map((c) => ({ ts: after.at, kind: c.kind, resource: c.name, class: c.class, planets: c.planets.join(","), data: JSON.stringify({ ...c, label: map.get(c.class)?.label }) })),
          keepSince: new Date(at - RESOURCE_KEEP_DAYS * DAY_MS).toISOString(),
        },
      );
      lastTry = { at, ok: true };
      // the news: rule-made headlines from what changed (packages/core/resource-news.ts). Never fails the reading.
      try {
        if (await postResourceNews(store, resourceHeadlines(before, after, map, d.timeScale), after.at)) d.newsChanged?.();
      } catch (e) {
        console.error(`[swg-gamemaster] the news of the resource report could not be written: ${e instanceof Error ? e.message : String(e)}`);
      }
      d.afterReading?.();
      return after;
    } catch (e) {
      lastTry = { at, ok: false, why: e instanceof Error ? e.message : String(e) };
      throw e;
    }
  }

  /** Read now; two callers at once share one reading. */
  function readNow(signal?: AbortSignal): Promise<Reading> {
    reading ??= readOnce(signal).finally(() => {
      reading = undefined;
    });
    return reading;
  }

  const changeText = (row: { data: string }): string => {
    try {
      const c = JSON.parse(row.data) as ResourceChange & { label?: string };
      return changeSentence(c, c.label);
    } catch {
      return "";
    }
  };

  const offText = (why: string) => `The resource report is off: ${why}. Nothing else depends on it.`;
  const noReading = () => `There is no reading yet${lastTry && !lastTry.ok ? `: the last try failed (${lastTry.why})` : ""}. resources action=refresh reads now.`;
  const failedNote = () => (lastTry && !lastTry.ok ? `\nThe last try to read again failed: ${lastTry.why}` : "");

  const api = {
    /** Why the report is off; undefined when it is on. */
    off: (): string | undefined => d.unset(),

    /**
     * Is there a report to show? Not when a setting is missing, and not when the database has never
     * been read and the last try failed: then the page is hidden, and the tool says why.
     */
    async on(): Promise<boolean> {
      if (d.unset()) return false;
      if (!lastTry || lastTry.ok) return true;
      return (await stored().catch(() => undefined)) !== undefined;
    },

    lastTry: () => lastTry,

    /**
     * The timer's part, called every minute: reads when the newest reading is older than the
     * interval. The store says how old it is, so a restart does not read early. Never throws.
     */
    async tick(signal?: AbortSignal): Promise<Reading | undefined> {
      try {
        if (d.unset()) return undefined;
        if (lastTry && !lastTry.ok && d.now() - lastTry.at < RETRY_MS) return undefined;
        const last = await (await d.store()).lastResourceReading();
        if (last && d.now() - Date.parse(last.ts) < d.minutes * 60_000) return undefined;
        return await readNow(signal);
      } catch {
        return undefined;
      }
    },

    readNow,

    /**
     * A type in the newest reading, by its name (any case): the planets it is live on. `null` when
     * there is a reading and the type is not in it; undefined when the report is off or has no reading.
     */
    async liveType(name: string): Promise<{ name: string; planets: string[] } | null | undefined> {
      if (d.unset()) return undefined;
      const r = await stored();
      if (!r) return undefined;
      const t = r.types.find((type) => type.name.toLowerCase() === name.toLowerCase());
      return t ? { name: t.name, planets: t.planets } : null;
    },

    /**
     * The facts a phase's `until` is checked against (packages/core/conditions.ts): each type of the
     * newest reading with its planets and days left. Undefined when there is no reading: unknown, so
     * nothing ends on it. Never throws.
     */
    async facts(): Promise<ResourceFacts | undefined> {
      try {
        if (d.unset()) return undefined;
        const r = await stored();
        if (!r) return undefined;
        const by = new Map(typeViews(r, new Map(), d.timeScale).map((v) => [v.name.toLowerCase(), { name: v.name, planets: v.planets, daysLeft: v.daysLeft }]));
        return { resourceRead: r.at, resource: (type: string) => by.get(type.toLowerCase()) ?? null };
      } catch {
        return undefined;
      }
    },

    /**
     * The classes the game makes types of, from its own resource tree, by the name players see: what a pattern's
     * class is picked from. Empty when the tables cannot be read. Never throws.
     */
    async classes(signal?: AbortSignal): Promise<Array<{ name: string; label: string; planets: string[] }>> {
      const map = await classMap(signal).catch(() => new Map<string, ResourceClass>());
      return [...map.values()]
        .filter((c) => c.spawns)
        .map((c) => ({ name: c.name, label: c.label, planets: c.planets }))
        .sort((a, b) => a.label.localeCompare(b.label));
    },

    /** The live types of the newest reading as the tool shows them, with what is rare; none when there is no reading. Never throws. */
    async views(): Promise<TypeView[]> {
      try {
        if (d.unset()) return [];
        const r = await stored();
        return r ? typeViews(r, await classMap(), d.timeScale) : [];
      } catch {
        return [];
      }
    },

    /** The two lines of `situation` for a planet; none when there is no report or nothing lives there. Never throws. */
    async situation(planet: string): Promise<string[]> {
      try {
        if (d.unset()) return [];
        const r = await stored();
        if (!r) return [];
        const lines = situationLines(typeViews(r, await classMap(), d.timeScale), planet);
        return lines.length ? [`RESOURCES on ${planet} (read ${r.at.slice(0, 16)}Z; resources planet=${planet} has the rest)`, ...lines] : [];
      } catch {
        return [];
      }
    },

    /**
     * What a character that answers by itself is told of its planet's ground and market, with the
     * types a player named; none when there is no report or nothing lives there. Never throws.
     */
    async voice(planet: string, asked = ""): Promise<string[]> {
      try {
        if (d.unset()) return [];
        const r = await stored();
        if (!r) return [];
        const lines = voiceLines(typeViews(r, await classMap(), d.timeScale), planet, asked);
        return lines.length ? [`What the surveyors and the bazaar say on ${planet} (as of ${r.at.slice(0, 16).replace("T", " ")} UTC; asking prices across the galaxy, nobody's sales):`, ...lines.map((l) => `- ${l}`)] : [];
      } catch {
        return [];
      }
    },

    /** The tool `resources`. */
    async tool(p: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
      const action = p.action === undefined || p.action === null ? "report" : p.action;
      if (typeof action !== "string" || !(RESOURCE_ACTIONS as readonly string[]).includes(action)) throw new Refusal(`action must be one of ${RESOURCE_ACTIONS.join(", ")}`);
      const unset = d.unset();
      if (unset) return offText(unset);
      const store = await d.store();
      if (action === "refresh") {
        const last = await store.lastResourceReading();
        const age = last ? d.now() - Date.parse(last.ts) : undefined;
        if (age !== undefined && age < RESOURCE_REFRESH_MIN_MS) return `The report was read ${Math.round(age / 1000)} s ago: it is not read again within a minute. It holds ${last?.types} live type(s).`;
        const r = await readNow(signal);
        const changes = (await store.resourceChanges({ since: r.at })).filter((c) => c.ts === r.at);
        return [`Read: ${r.types.length} live type(s) on ${new Set(r.types.flatMap((t) => t.planets)).size} planet(s), ${r.harvesters.length} harvester line(s), ${r.market.length} type(s) on offer.`, ...(changes.length ? ["Since the reading before:", ...changes.map((c) => `  ${changeText(c)}`)] : ["Nothing changed since the reading before."])].join("\n");
      }
      if (action === "changes") {
        const days = p.days === undefined || p.days === null ? 2 : p.days;
        if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > RESOURCE_KEEP_DAYS) throw new Refusal(`days: a whole number from 1 to ${RESOURCE_KEEP_DAYS}`);
        const planet = planetArg(p.planet, false);
        const rows = (await store.resourceChanges({ since: new Date(d.now() - days * DAY_MS).toISOString(), limit: 300 })).filter((c) => !planet || c.planets.split(",").includes(planet));
        if (!rows.length) return `Nothing changed${planet ? ` on ${planet}` : ""} in the last ${days} day(s) that the readings saw.${failedNote()}`;
        return [`What changed${planet ? ` on ${planet}` : ""} in the last ${days} day(s), newest first:`, ...rows.map((c) => `  ${c.ts.slice(0, 16)}Z  ${changeText(c)}`)].join("\n") + failedNote();
      }
      const r = await stored();
      if (!r) return noReading();
      const views = typeViews(r, await classMap(signal), d.timeScale);
      if (action === "type") {
        if (typeof p.name !== "string" || !/^[A-Za-z][A-Za-z0-9' -]{1,60}$/.test(p.name.trim())) throw new Refusal("name: the type's name as the report gives it, such as Oxaxis");
        const name = p.name.trim();
        const found = views.find((v) => v.name.toLowerCase() === name.toLowerCase());
        const text = found ? typeReport(views, name, r, d.now()) : undefined;
        if (!found || !text) return `No live type is named ${name}. The report names the types of a planet: resources planet=<planet>.`;
        const prices = await store.resourcePrices({ resource: found.name, limit: 12 });
        const trend = prices.filter((row) => row.low !== undefined).map((row) => `${row.ts.slice(5, 16).replace("T", " ")}Z ${row.low}`);
        return `${text}${trend.length > 1 ? `\n  lowest asking price at each change, oldest first: ${trend.join("; ")}` : ""}${failedNote()}`;
      }
      const planet = planetArg(p.planet, true);
      const filter = typeof p.filter === "string" ? p.filter.slice(0, 40) : undefined;
      return planetReport(views, planet, r, d.now(), filter) + failedNote();
    },

    /** What the Resources page shows. Never throws. */
    async view(): Promise<ResourcesView> {
      const unset = d.unset();
      const base = { minutes: d.minutes, classes: false, planets: [], trends: {}, changes: [] };
      if (unset) return { on: false, why: unset, ...base };
      try {
        const store = await d.store();
        const r = await stored();
        const why = lastTry && !lastTry.ok ? lastTry.why : undefined;
        if (!r) return { on: !why, ...(why ? { why } : {}), ...base };
        const map = await classMap();
        const views = typeViews(r, map, d.timeScale);
        const planets = [...new Set(views.flatMap((t) => t.planets))].sort();
        const trends: ResourcesView["trends"] = {};
        for (const row of await store.resourcePrices({ since: new Date(d.now() - RESOURCE_KEEP_DAYS * DAY_MS).toISOString() })) {
          (trends[row.resource] ??= []).push({ ts: row.ts, lots: row.lots, ...(row.low !== undefined ? { low: row.low } : {}) });
        }
        const changes = (await store.resourceChanges({ since: new Date(d.now() - 7 * DAY_MS).toISOString(), limit: 60 })).map((c) => ({ ts: c.ts, kind: c.kind, text: changeText(c) }));
        return {
          on: true,
          ...(why ? { why } : {}),
          minutes: d.minutes,
          read: r.at,
          gameTime: r.gameTime,
          ...(r.saveAge !== undefined ? { saveAge: r.saveAge } : {}),
          ...(r.stands ? { stands: true } : {}),
          classes: map.size > 0,
          planets: planets.map((planet) => ({ planet, types: views.filter((t) => t.planets.includes(planet)).sort((a, b) => a.daysLeft - b.daysLeft) })),
          trends,
          changes,
        };
      } catch (e) {
        return { on: false, why: e instanceof Error ? e.message : String(e), ...base };
      }
    },
  };
  return api;
}

function planetArg(value: unknown, required: true): string;
function planetArg(value: unknown, required: false): string | undefined;
function planetArg(value: unknown, required: boolean): string | undefined {
  if ((value === undefined || value === null || value === "") && !required) return undefined;
  if (typeof value !== "string" || !/^[a-z][a-z0-9_]{1,31}$/.test(value.trim().toLowerCase())) throw new Refusal("planet: a planet as the game names it, such as naboo, tatooine or yavin4");
  return value.trim().toLowerCase();
}
