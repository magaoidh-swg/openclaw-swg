/**
 * The news from the resource report (issue #171): headlines made by rule from two readings, with
 * no model. What a type is called, its class, its planets and its prices are read from the game;
 * nobody is named (the report holds no owner and no seller), and a count or a price is only what
 * the report's floor of three let through.
 *
 *   a type of rare quality arrived on a planet       -> "Quadrene, a Kammris Iron of rare quality, has been found on Tatooine."
 *   one of rare quality leaves within two days       -> "Oxaxis, a Kammris Iron of rare quality, leaves Naboo within two days."
 *   a type players worked or sold is gone, and what followed it there
 *                                                    -> "Oxaxis, a Kammris Iron, is gone from Tatooine. Quadrene has taken its place."
 *   its lowest asking price moved by a third         -> "Vendu, a Nabooian Fiberplast, is offered from 4 credits a unit, up from 2."
 *
 * Each is for one planet, written once (its key), and news for a short time: a price for a day.
 * An edition carries two of them at most (packages/core/news.ts, `edition`).
 */
import { checkHeadline, expiresFrom, newsId } from "./news.js";
import { daysLeft, LEAVING_DAYS, PRICE_MOVE, typeViews, type Reading, type ResourceClass, type TypeView } from "./resources.js";
import type { Store } from "./store.js";

/** Headlines one reading may write, at most: the ends of worked types first, then arrivals, departures and prices. */
export const RESOURCE_NEWS_PER_READING = 4;
/** Days each kind is news. A number in a headline is a reading with a date: a price is news for a day. */
export const RESOURCE_NEWS_DAYS = { ended: 3, arrived: 3, leaving: 2, price: 1 } as const;

export interface ResourceHeadline {
  kind: keyof typeof RESOURCE_NEWS_DAYS;
  text: string;
  planet: string;
  /** The type's name: the headline's source. */
  type: string;
  /** What it is about; the same fact is never news twice. */
  key: string;
  days: number;
}

/** A planet as a sentence names it: "Naboo", "Yavin 4". */
export function planetName(planet: string): string {
  const name = planet.replace(/_/g, " ").replace(/([a-z])([0-9])/g, "$1 $2");
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

const credits = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));
/** Of rare quality: an attribute in the top tenth of its class. A class found on one planet only is not news by itself: each planet has several. */
const fine = (t: TypeView | undefined): boolean => (t?.rare?.top.length ?? 0) > 0;
/** Players had a part in it: harvesters ran on it, or it was on offer. */
const worked = (t: TypeView): boolean => Object.keys(t.harvesters).length > 0 || t.market !== undefined;
const list = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * The headlines between two readings; none for a first reading, and none from a reading the game
 * did not save before (it may be down, and its clock stands still).
 */
export function resourceHeadlines(before: Reading | undefined, after: Reading, classes: ReadonlyMap<string, ResourceClass>, scale?: number): ResourceHeadline[] {
  if (!before || after.stands) return [];
  const viewsBefore = typeViews(before, classes, scale);
  const was = new Map(before.types.map((t, i) => [t.id, { type: t, view: viewsBefore[i] as TypeView }]));
  const viewsAfter = typeViews(after, classes, scale);
  const is = new Map(after.types.map((t, i) => [t.id, { type: t, view: viewsAfter[i] as TypeView }]));
  const arrived = after.types.filter((t) => !was.has(t.id));
  const out: ResourceHeadline[] = [];
  const add = (kind: ResourceHeadline["kind"], text: string, planet: string, type: string, key: string) => out.push({ kind, text: checkHeadline(text), planet, type, key, days: RESOURCE_NEWS_DAYS[kind] });

  // a type that players worked is gone: on each of its planets, with what of its class came there
  for (const { type, view } of was.values()) {
    if (is.has(type.id) || !(worked(view) || fine(view))) continue;
    for (const planet of type.planets) {
      const followed = arrived.filter((a) => a.class === type.class && a.planets.includes(planet)).map((a) => a.name);
      const tail = followed.length ? ` ${list(followed)} ${followed.length === 1 ? "has" : "have"} taken its place.` : " Nothing has taken its place yet.";
      add("ended", `${type.name}, a ${view.label}, is gone from ${planetName(planet)}.${tail}`, planet, type.name, `resource:${type.id}:ended:${planet}`);
    }
  }
  // a type of rare quality arrived
  for (const type of arrived) {
    const view = is.get(type.id)?.view;
    if (!view || !fine(view)) continue;
    for (const planet of type.planets) add("arrived", `${type.name}, a ${view.label} of rare quality, has been found on ${planetName(planet)}.`, planet, type.name, `resource:${type.id}:arrived:${planet}`);
  }
  // one of rare quality leaves soon: written once, when it first comes within two days
  for (const { type, view } of is.values()) {
    if (!fine(view) || !view.leaving) continue;
    const old = was.get(type.id);
    if (old && daysLeft(old.type, before.gameTime, scale) <= LEAVING_DAYS) continue;
    for (const planet of type.planets) add("leaving", `${type.name}, a ${view.label} of rare quality, leaves ${planetName(planet)} within two days.`, planet, type.name, `resource:${type.id}:leaving:${planet}`);
  }
  // the lowest asking price moved by more than a third; across the galaxy, told on the type's planets
  const asked = new Map(before.market.map((m) => [m.type, m.low]));
  for (const m of after.market) {
    const from = asked.get(m.type);
    const now = is.get(m.type);
    if (!now || from === undefined || m.low === undefined || from <= 0 || Math.abs(m.low - from) / from <= PRICE_MOVE) continue;
    const day = after.at.slice(0, 10);
    for (const planet of now.type.planets) {
      add("price", `${now.type.name}, a ${now.view.label}, is offered from ${credits(m.low)} credits a unit, ${m.low > from ? "up" : "down"} from ${credits(from)}.`, planet, now.type.name, `resource:${now.type.id}:price:${day}:${planet}`);
    }
  }
  return out.slice(0, RESOURCE_NEWS_PER_READING);
}

/** Publish them; the same fact is written once. Answers how many were new. */
export async function postResourceNews(store: Store, headlines: readonly ResourceHeadline[], now: string, random: () => number = Math.random): Promise<number> {
  let added = 0;
  for (const h of headlines) {
    if (await store.addNews({ id: newsId(random), text: h.text, planet: h.planet, sourceKind: "resources", sourceId: h.type, key: h.key, expires: expiresFrom(now, h.days) }, now)) added++;
  }
  return added;
}
