// What the Resources page says, as rules without React: a count behind the floor of three, an
// asking price, the small trend of a type's lowest price, and how fresh the report is. No imports,
// so it is tested as it is (packages/web/resources.test.ts).

/** What a count is when fewer than three owners stand behind it: the service never sends the number. */
export const A_FEW = "a few";

export interface ResourceMarket {
  lots: number | typeof A_FEW;
  low?: number;
  median?: number;
  high?: number;
}

/** One live resource type, as the service's report holds it. */
export interface ResourceTypeView {
  name: string;
  class: string;
  label: string;
  planets: string[];
  daysLeft: number;
  leaving: boolean;
  attributes: Array<{ name: string; label: string; value: number; top: boolean }>;
  rare?: { onePlanet: boolean; top: string[]; text: string };
  harvesters: Record<string, number | typeof A_FEW>;
  market?: ResourceMarket;
}

export interface TrendPoint {
  ts: string;
  low?: number;
  lots: number | null;
}

/** What `GET /api/resources` answers. */
export interface ResourcesView {
  on: boolean;
  why?: string;
  minutes?: number;
  read?: string;
  gameTime?: number;
  saveAge?: number;
  stands?: boolean;
  classes?: boolean;
  planets: Array<{ planet: string; types: ResourceTypeView[] }>;
  trends: Record<string, TrendPoint[]>;
  changes: Array<{ ts: string; kind: string; text: string }>;
}

/** Credits a unit: whole numbers as they are, parts of a credit with two places. */
export const credits = (n: number): string => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(2));

/** Harvesters on a planet: a number, "a few", or none the game has saved. */
export function harvesterWords(count: number | typeof A_FEW | undefined): string {
  if (count === undefined) return "none";
  return count === A_FEW ? A_FEW : count.toLocaleString("en-US");
}

/** What a row sorts by under "Harvesters": the count; "a few" is under three and above none. */
export const harvesterOrder = (count: number | typeof A_FEW | undefined): number => (count === undefined ? 0 : count === A_FEW ? 1 : count);

/** What a row sorts by under the asking price: the lowest price a unit; a type with no price shown sorts last either way. */
export const priceOrder = (m: ResourceMarket | undefined): number | undefined => (m && m.lots !== A_FEW ? m.low : undefined);

/** What a type is marked as, for the "Marked" filter: rare (a top-tenth attribute, or a class of one planet) and leaving. */
export function marksOf(t: Pick<ResourceTypeView, "rare" | "leaving">): string[] {
  return [...(t.rare && (t.rare.onePlanet || t.rare.top.length > 0) ? ["rare"] : []), ...(t.leaving ? ["leaving"] : [])];
}

/** What a type is offered for: the listings and the lowest, median and highest price a unit; "a few" shows no price. */
export function marketWords(m: ResourceMarket | undefined): { listings: string; prices: string } {
  if (!m) return { listings: "none", prices: "" };
  if (m.lots === A_FEW || m.low === undefined) return { listings: A_FEW, prices: "fewer than 3 sellers: no price shown" };
  return { listings: m.lots.toLocaleString("en-US"), prices: `${credits(m.low)} · ${credits(m.median ?? m.low)} · ${credits(m.high ?? m.low)}` };
}

/** Days left as a person reads them: always "about", because the game's clock stands still while the game is down. */
export function daysWords(days: number): string {
  if (days < 1) return "under a day";
  return `about ${days} day${days === 1 ? "" : "s"}`;
}

/**
 * The small trend of a type's lowest asking price from the readings kept: the points of a line in
 * a box of `width` by `height`, and which way it went in words. Undefined when fewer than two
 * readings showed a price: one point is not a trend.
 */
export function trendOf(points: readonly TrendPoint[], width = 72, height = 18): { line: string; words: string; direction: "up" | "down" | "level" } | undefined {
  const priced = points.filter((p): p is TrendPoint & { low: number } => p.low !== undefined);
  if (priced.length < 2) return undefined;
  const first = priced[0] as { low: number; ts: string };
  const last = priced[priced.length - 1] as { low: number; ts: string };
  const lows = priced.map((p) => p.low);
  const min = Math.min(...lows);
  const max = Math.max(...lows);
  const t0 = Date.parse(first.ts);
  const span = Math.max(1, Date.parse(last.ts) - t0);
  const x = (ts: string) => Math.round(((Date.parse(ts) - t0) / span) * (width - 2) * 10) / 10 + 1;
  const y = (low: number) => (max === min ? height / 2 : Math.round((height - 2 - ((low - min) / (max - min)) * (height - 4)) * 10) / 10);
  // A price holds until the next reading that changed it: a step, not a slope.
  const steps: string[] = [];
  priced.forEach((p, i) => {
    if (i > 0) steps.push(`${x(p.ts)},${y((priced[i - 1] as { low: number }).low)}`);
    steps.push(`${x(p.ts)},${y(p.low)}`);
  });
  const direction = last.low > first.low ? "up" : last.low < first.low ? "down" : "level";
  const words = direction === "level" ? `level at ${credits(last.low)} over ${priced.length} readings` : `${direction === "up" ? "up" : "down"} from ${credits(first.low)} to ${credits(last.low)} over ${priced.length} readings`;
  return { line: steps.join(" "), words, direction };
}

/** How fresh the report is, in a sentence. `now` in milliseconds. */
export function freshWords(view: Pick<ResourcesView, "read" | "minutes" | "saveAge" | "stands">, now: number): string {
  if (!view.read) return "The game's database has not been read yet.";
  const minutes = Math.max(0, Math.round((now - Date.parse(view.read)) / 60_000));
  const age = minutes < 1 ? "just now" : minutes < 90 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
  const saved = view.saveAge === undefined ? "" : ` The game had saved ${Math.round(view.saveAge / 60)} min before that.`;
  const stands = view.stands ? " The game did not save between the last two readings: it may be down, and the days left do not run while it is." : "";
  return `Read ${age}${view.minutes ? `, and again every ${view.minutes} min` : ""}.${saved}${stands}`;
}
