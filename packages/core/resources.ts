/**
 * The resource report: what the ground and the market hold, read from the game's own database.
 *
 * The game writes every resource type it spawns (its name, its class, its attributes, the planets
 * it is on and the moment it ends) into its database, with players' harvesters and the market's
 * listings in tables beside it (docs/proposals/resources.md). The service reads them on a timer
 * with the queries below and keeps readings, because the game keeps asking prices and no history.
 *
 *   the queries (constants) → one sqlplus run → parseReading → what changed since the last reading
 *     → the store (the newest reading whole, prices and changes by time)
 *     → the tool `resources`, two lines of `situation`, the Resources page
 *
 * Privacy is in the queries: no owner's or seller's column is selected, and a number about
 * harvesters or about listings leaves the database only when at least three different owners
 * stand behind it. Below that the service is told that there are some, and says "a few".
 *
 * Everything here is pure: the queries are text, and the rules take text or readings.
 */

/** Different owners that must stand behind a number about harvesters or sellers before it is shown. */
export const RESOURCE_FLOOR = 3;
/** What is said in place of a number that fewer owners stand behind. */
export const A_FEW = "a few";
/** Minutes between two readings, unless the settings say otherwise. */
export const RESOURCE_MINUTES_DEFAULT = 15;
/** Seconds of the game's clock in one unit of a type's life: the game's `resourceTimeScale`, one day unless its configuration says otherwise. */
export const RESOURCE_TIME_SCALE_DEFAULT = 86_400;
/** Days a reading's prices and changes are kept. */
export const RESOURCE_KEEP_DAYS = 30;
/** A type with this many days left or fewer is about to leave. */
export const LEAVING_DAYS = 2;
/** A lowest asking price that moved by more than this part of what it was is a change. */
export const PRICE_MOVE = 1 / 3;
/** The folder of every resource crate's object template. */
export const RESOURCE_CRATE_FOLDER = "object/resource_container/";
/** Why nobody but the developer is given a crate of a resource. */
export const CRATE_REFUSAL = "the game master does not add resources to the economy";

export class ResourceProblem extends Error {}

// ---------------------------------------------------------------- the queries

/** One of the reader's queries: a constant. Nothing an agent or a person types is ever part of it. */
export interface ResourceQuery {
  /** The letter its rows start with. */
  tag: string;
  what: string;
  sql: string;
  /** What a correct answer looks like, for whoever runs it by hand. */
  expect: string;
}

const ENOUGH_OWNERS = `count(distinct t.owner_id) >= ${RESOURCE_FLOOR}`;
const ENOUGH_SELLERS = `count(distinct a.creator_id) >= ${RESOURCE_FLOOR}`;
const A_UNIT = "a.buy_now_price / c.quantity";

/**
 * The queries, in the order they run. Each row is one line of text, its fields joined with `|`,
 * so that nothing depends on how sqlplus lays out columns. Tables and columns are those of
 * `game/server/database/schema/` in the game's `src` repository.
 */
export const RESOURCE_QUERIES: readonly ResourceQuery[] = [
  {
    tag: "C",
    what: "The game's clock at its last save, and how many seconds ago that was by the database's own clock.",
    sql: "select 'C|' || to_char(c.last_save_time) || '|' || to_char(round((sysdate - c.last_save_timestamp) * 86400)) from clock c",
    expect: "One row, such as C|412345678|212: the game time in seconds, and a small number of seconds while the game runs. The second number grows and the first stays while the game is down.",
  },
  {
    tag: "P",
    what: "The id of each planet, which is how a type names the planets it is on.",
    sql: "select 'P|' || to_char(p.object_id) || '|' || p.planet_name from planet_objects p",
    expect: "One row for each zone the galaxy has, such as P|10000003|naboo. The ids are those in resource_types.fractal_seeds.",
  },
  {
    tag: "R",
    what: "The resource types that are live: name, class, the game-clock moment each ends, attributes, and the planets it is on.",
    sql: [
      "select 'R|' || to_char(r.resource_id) || '|' || r.resource_name || '|' || r.resource_class || '|' || to_char(r.depleted_timestamp) || '|' || r.attributes || '|' || r.fractal_seeds",
      "from resource_types r cross join clock c",
      "where r.depleted_timestamp > c.last_save_time and r.resource_name not like '@%'",
      "order by r.depleted_timestamp",
    ].join(" "),
    expect: "Several hundred rows, such as R|10000123|Oxaxis|iron_kammris|412900000|res_quality 962:res_decay_resist 400:|10000003 1804289383:. No name starts with @ (the recycled and the space resources), and every moment is later than the clock's.",
  },
  {
    tag: "H",
    what: "Harvesters that are switched on, by planet and by the type they extract, as a count. The count is empty when fewer than three owners stand behind it.",
    sql: [
      `select 'H|' || o.scene_id || '|' || to_char(h.resource_type) || '|' || to_char(case when ${ENOUGH_OWNERS} then count(*) end)`,
      "from harvester_installation_objects h",
      "join objects o on o.object_id = h.object_id",
      "join installation_objects i on i.object_id = h.object_id",
      "join tangible_objects t on t.object_id = h.object_id",
      "where o.deleted = 0 and i.activated = 'Y'",
      "group by o.scene_id, h.resource_type",
    ].join(" "),
    expect: "One row for each planet and type that has a running harvester, such as H|naboo|10000123|14, or H|naboo|10000123| when one or two owners have them all. No owner is in any row.",
  },
  {
    tag: "M",
    what: "What is offered for instant sale on the bazaar and on vendors, by resource type: the listings, and the lowest, median and highest asking price a unit. All four are empty when fewer than three sellers stand behind them.",
    sql: [
      "select 'M|' || to_char(c.resource_type)",
      `|| '|' || to_char(case when ${ENOUGH_SELLERS} then count(*) end)`,
      `|| '|' || to_char(case when ${ENOUGH_SELLERS} then round(min(${A_UNIT}), 2) end)`,
      `|| '|' || to_char(case when ${ENOUGH_SELLERS} then round(median(${A_UNIT}), 2) end)`,
      `|| '|' || to_char(case when ${ENOUGH_SELLERS} then round(max(${A_UNIT}), 2) end)`,
      "from market_auctions a",
      "join resource_container_objects c on c.object_id = a.item_id",
      "where bitand(a.active, 1) = 1 and a.buy_now_price > 0 and c.quantity > 0",
      "group by c.resource_type",
    ].join(" "),
    expect: "One row for each type that has a crate on offer, such as M|10000123|6|4|5.25|9.5, or M|10000123|||| when one or two sellers offer them all. No seller, no vendor and no place is in any row.",
  },
  {
    tag: "E",
    what: "The end of the answer: a reading without it was cut short and is not kept.",
    sql: "select 'E|' from dual",
    expect: "One row: E|",
  },
];

/**
 * The sqlplus script for one reading (piped on stdin): every query in one read-only transaction,
 * so the rows belong to one moment of the database. No heading, no feedback, one row a line.
 */
export function resourceScript(): string {
  return [
    "set heading off feedback off pagesize 0 linesize 4000 trimspool on trimout on tab off verify off",
    "whenever sqlerror exit 1",
    "set transaction read only;",
    ...RESOURCE_QUERIES.map((q) => `${q.sql};`),
    "rollback;",
    "exit",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- a reading

export interface ResourceType {
  /** The game's id of the type. */
  id: string;
  name: string;
  /** The class as the game's tables name it: iron_kammris. */
  class: string;
  /** The planets it is on, as the game names its zones. */
  planets: string[];
  /** Its attributes as rolled, in the game's order. */
  attributes: Array<[name: string, value: number]>;
  /** The moment it ends, in seconds of the game's clock. */
  ends: number;
}

export interface HarvesterLine {
  planet: string;
  /** The type's id. */
  type: string;
  /** How many run; null when fewer than three owners stand behind the number. */
  count: number | null;
}

export interface MarketLine {
  /** The type's id. */
  type: string;
  /** How many listings; null when fewer than three sellers stand behind the numbers: then no price is known either. */
  lots: number | null;
  low?: number;
  median?: number;
  high?: number;
}

export interface Reading {
  /** When the service read it (ISO). */
  at: string;
  /** The game's clock at its last save, in seconds. */
  gameTime: number;
  /** Seconds between the game's last save and the reading, by the database's clock; undefined when the game never wrote one. */
  saveAge?: number;
  /** The game did not save between the reading before this one and this one: it may be down, and its clock stands still while it is. */
  stands?: boolean;
  types: ResourceType[];
  harvesters: HarvesterLine[];
  market: MarketLine[];
}

const whole = (text: string | undefined): number | undefined => (text !== undefined && /^\d{1,15}$/.test(text) ? Number(text) : undefined);
const price = (text: string | undefined): number | undefined => (text !== undefined && /^\d{0,12}(\.\d+)?$/.test(text) && text !== "" ? Number(text) : undefined);

/** `name value:name value:` as the game packs a type's attributes (ResourceTypeBuffer.cpp). */
export function parseAttributes(packed: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const part of packed.split(":")) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*) (-?\d+)\s*$/.exec(part);
    if (m) out.push([m[1] as string, Number(m[2])]);
  }
  return out;
}

/** `planet id seed:planet id seed:` as the game packs the planets a type is on: the ids. */
export function parseSeeds(packed: string): string[] {
  const out: string[] = [];
  for (const part of packed.split(":")) {
    const m = /^\s*(\d+) -?\d+\s*$/.exec(part);
    if (m && !out.includes(m[1] as string)) out.push(m[1] as string);
  }
  return out;
}

/**
 * What the queries answered, as a reading. Lines that are not rows of the queries are passed
 * over. Throws ResourceProblem when the answer has no clock or was cut short. A harvester or a
 * listing of a type that is not live is left out.
 */
export function parseReading(text: string, at: string): Reading {
  const rows = text
    .split("\n")
    .map((l) => l.replace(/\r$/, "").trimEnd())
    .filter((l) => /^[A-Z]\|/.test(l))
    .map((l) => l.split("|"));
  const clock = rows.find((r) => r[0] === "C");
  const gameTime = whole(clock?.[1]);
  if (!clock || gameTime === undefined) throw new ResourceProblem("the game's database answered without its clock: the table clock has no row, or the answer was not the reader's");
  if (!rows.some((r) => r[0] === "E")) throw new ResourceProblem("the game's database answered only in part: the reading was cut short and is not kept");
  const planets = new Map<string, string>();
  for (const r of rows) if (r[0] === "P" && r[1] && /^[a-z][a-z0-9_]{1,31}$/.test(r[2] ?? "")) planets.set(r[1], r[2] as string);
  const types: ResourceType[] = [];
  for (const r of rows) {
    if (r[0] !== "R") continue;
    const [, id, name, cls, ends, attributes, seeds] = r;
    const end = whole(ends);
    if (!id || !/^\d+$/.test(id) || !name || !cls || end === undefined || end <= gameTime) continue;
    types.push({
      id,
      name,
      class: cls,
      ends: end,
      attributes: parseAttributes(attributes ?? ""),
      planets: parseSeeds(seeds ?? "")
        .map((p) => planets.get(p))
        .filter((p): p is string => p !== undefined)
        .sort(),
    });
  }
  const live = new Set(types.map((t) => t.id));
  const harvesters: HarvesterLine[] = [];
  const market: MarketLine[] = [];
  for (const r of rows) {
    if (r[0] === "H" && r[1] && r[2] && live.has(r[2])) harvesters.push({ planet: r[1], type: r[2], count: floored(whole(r[3])) });
    if (r[0] === "M" && r[1] && live.has(r[1])) {
      const lots = floored(whole(r[2]));
      const [low, median, high] = [price(r[3]), price(r[4]), price(r[5])];
      market.push(lots === null || low === undefined || median === undefined || high === undefined ? { type: r[1], lots: null } : { type: r[1], lots, low, median, high });
    }
  }
  const saveAge = whole(clock[2]);
  return { at, gameTime, ...(saveAge !== undefined ? { saveAge } : {}), types, harvesters, market };
}

/**
 * The floor of three, held a second time by the service: a count is a number only when the
 * database gave one, and a number under the floor (which the query never sends) is not kept.
 */
export function floored(count: number | undefined): number | null {
  return count === undefined || count < RESOURCE_FLOOR ? null : count;
}

/** A count as a page or an agent reads it: the number, or "a few". */
export const countWord = (count: number | null): string => (count === null ? A_FEW : String(count));

/**
 * Days a type has left, in days of the game's clock, to one decimal. It is an estimate: the clock
 * is the game's as of its last save, it stands still while the game is down, and `scale` is the
 * server's `resourceTimeScale`.
 */
export function daysLeft(type: Pick<ResourceType, "ends">, gameTime: number, scale = RESOURCE_TIME_SCALE_DEFAULT): number {
  return Math.max(0, Math.round(((type.ends - gameTime) / (scale > 0 ? scale : RESOURCE_TIME_SCALE_DEFAULT)) * 10) / 10);
}

// ---------------------------------------------------------------- classes, and what is rare

/** What the game's tables say about a class of resource. */
export interface ResourceClass {
  /** iron_kammris */
  name: string;
  /** Kammris Iron: what a player sees. */
  label: string;
  /** For each attribute a type of this class has, the range it is rolled in. */
  ranges: Record<string, [min: number, max: number]>;
  /** The planets a type of this class may appear on; empty when the distribution table has no row for it. */
  planets: string[];
  /**
   * Whether the game makes types of this class: a row of the tree with no class under it, and not one that only
   * recycling makes (the column Recycled). "Iron" has classes under it and never names a type; "Kammris Iron" does.
   */
  spawns: boolean;
}

function tabRows(tab: string): string[][] {
  return tab
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "")
    .map((l) => l.split("\t").map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
}

/**
 * The classes, from the game's two tables as text: `resource_tree.tab` (the class, its name for
 * players, the attributes with their ranges) and `resource_distribution.tab` (the planets a class
 * may appear on, by the tree's index). Both have Windows line endings, and a list of planets is in
 * quotes.
 */
export function parseClasses(tree: string, distribution: string): Map<string, ResourceClass> {
  const out = new Map<string, ResourceClass>();
  const rows = tabRows(tree);
  const head = rows[0] ?? [];
  const col = (name: string) => head.indexOf(name);
  const index = col("INDEX");
  const name = col("ENUM");
  if (index < 0 || name < 0) return out;
  const labels = head.map((h, i) => (/^CLASS \d+$/.test(h) ? i : -1)).filter((i) => i >= 0);
  const byIndex = new Map<string, ResourceClass>();
  const recycled = col("Recycled");
  // how deep a row is in the tree: the last CLASS column it fills
  const depth = (r: string[] | undefined): number => (r ? labels.reduce((d, i, n) => (r[i] ? n + 1 : d), 0) : 0);
  const body = rows.slice(2).filter((r) => r[name]);
  for (const [n, r] of body.entries()) {
    const id = r[name];
    if (!id) continue;
    const ranges: Record<string, [number, number]> = {};
    for (let n = 1; n <= 11; n++) {
      const attribute = r[col(`Attribute ${n}`)];
      const min = Number(r[col(`Att ${n} min`)]);
      const max = Number(r[col(`Att ${n} max`)]);
      if (attribute && Number.isFinite(min) && Number.isFinite(max) && r[col(`Att ${n} min`)] !== "") ranges[attribute] = [min, max];
    }
    const label = labels.map((i) => r[i] ?? "").filter(Boolean).pop() ?? id;
    const made = recycled >= 0 && r[recycled] !== undefined && r[recycled] !== "" && r[recycled] !== "0";
    const cls: ResourceClass = { name: id, label, ranges, planets: [], spawns: depth(body[n + 1]) <= depth(r) && !made };
    out.set(id, cls);
    if (r[index]) byIndex.set(r[index] as string, cls);
  }
  for (const r of tabRows(distribution).slice(2)) {
    const cls = byIndex.get(r[0] ?? "");
    if (cls && r[1]) cls.planets = r[1].split(",").map((p) => p.trim()).filter(Boolean);
  }
  return out;
}

/** What makes a type rare. The game has no flag for it: both are computed from its tables. */
export interface Rarity {
  /** Its class exists on one planet only. */
  onePlanet: boolean;
  /** The attributes it rolled in the top tenth of its class's range, with their values. */
  top: Array<[name: string, value: number]>;
}

/** Is a value in the top tenth of the range it was rolled in? A range of one value has no top. */
export function topTenth(value: number, min: number, max: number): boolean {
  return max > min && value >= max - (max - min) / 10;
}

/** What is rare about a type; undefined when its class is not in the tables that were read. */
export function rarity(type: ResourceType, classes: ReadonlyMap<string, ResourceClass>): Rarity | undefined {
  const cls = classes.get(type.class);
  if (!cls) return undefined;
  const top = type.attributes.filter(([name, value]) => {
    const range = cls.ranges[name];
    return range !== undefined && topTenth(value, range[0], range[1]);
  });
  return { onePlanet: cls.planets.length === 1, top };
}

export const isRare = (r: Rarity | undefined): boolean => r !== undefined && (r.onePlanet || r.top.length > 0);

/** An attribute as people call it: res_decay_resist is "decay resistance". */
export function attributeLabel(name: string): string {
  return name
    .replace(/^res_/, "")
    .replace(/_resist$/, "_resistance")
    .replace(/_/g, " ");
}

/** What is rare about a type, in words; "" when nothing is. */
export function rareText(r: Rarity | undefined): string {
  if (!r) return "";
  const parts: string[] = [];
  if (r.top.length) parts.push(`top tenth of its class in ${r.top.map(([n, v]) => `${attributeLabel(n)} ${v}`).join(", ")}`);
  if (r.onePlanet) parts.push("its class is found on one planet only");
  return parts.join("; ");
}

// ---------------------------------------------------------------- what changed

/** One thing that changed between two readings. Issue #171 makes headlines and a clerk's answers from these. */
export type ResourceChange =
  | { kind: "arrived"; name: string; class: string; planets: string[]; daysLeft: number }
  | { kind: "ended"; name: string; class: string; planets: string[]; /** The types of its class that arrived in the same reading. */ followed: string[] }
  | { kind: "price"; name: string; class: string; planets: string[]; /** The lowest asking price a unit, before and now. */ from: number; to: number };

/**
 * What changed from one reading to the next: a type arrived, a type ended (and what followed it
 * in its class), the lowest asking price of a type moved by more than a third. Nothing when there
 * is no reading before: a first reading is not news.
 */
export function changesBetween(before: Reading | undefined, after: Reading, scale = RESOURCE_TIME_SCALE_DEFAULT): ResourceChange[] {
  if (!before) return [];
  const was = new Map(before.types.map((t) => [t.id, t]));
  const is = new Map(after.types.map((t) => [t.id, t]));
  const arrived = after.types.filter((t) => !was.has(t.id));
  const out: ResourceChange[] = [];
  for (const t of arrived) out.push({ kind: "arrived", name: t.name, class: t.class, planets: t.planets, daysLeft: daysLeft(t, after.gameTime, scale) });
  for (const t of before.types) {
    if (is.has(t.id)) continue;
    out.push({ kind: "ended", name: t.name, class: t.class, planets: t.planets, followed: arrived.filter((a) => a.class === t.class).map((a) => a.name) });
  }
  const asked = new Map(before.market.map((m) => [m.type, m.low]));
  for (const m of after.market) {
    const from = asked.get(m.type);
    const t = is.get(m.type);
    if (!t || from === undefined || m.low === undefined || from <= 0) continue;
    if (Math.abs(m.low - from) / from > PRICE_MOVE) out.push({ kind: "price", name: t.name, class: t.class, planets: t.planets, from, to: m.low });
  }
  return out;
}

const credits = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const onPlanets = (planets: readonly string[]): string => (planets.length ? ` on ${planets.join(", ")}` : "");

/** A change as one sentence. `label`: the class's name for players, when the tables were read. */
export function changeSentence(c: ResourceChange, label?: string): string {
  const cls = label ?? c.class;
  if (c.kind === "arrived") return `${c.name}, a ${cls}, arrived${onPlanets(c.planets)} with about ${c.daysLeft} days.`;
  if (c.kind === "ended") return `${c.name}, a ${cls}, ended${onPlanets(c.planets)}.${c.followed.length ? ` ${c.followed.join(", ")} followed it.` : " Nothing has followed it yet."}`;
  return `The lowest asking price of ${c.name}, a ${cls}, ${c.to > c.from ? "rose" : "fell"} from ${credits(c.from)} to ${credits(c.to)} credits a unit.`;
}

// ---------------------------------------------------------------- the report

/** One live type as the report shows it. */
export interface TypeView {
  name: string;
  class: string;
  /** The class's name for players; the class itself when the tables could not be read. */
  label: string;
  planets: string[];
  /** An estimate, in days of the game's clock. */
  daysLeft: number;
  leaving: boolean;
  attributes: Array<{ name: string; label: string; value: number; top: boolean }>;
  /** Undefined when the game's tables could not be read: then nobody knows. */
  rare?: { onePlanet: boolean; top: string[]; text: string };
  /** Harvesters that run on this type, by planet: a number, or "a few". A planet that is not named has none that the game saved. */
  harvesters: Record<string, number | typeof A_FEW>;
  /** What is offered, anywhere in the galaxy; undefined when nothing is. `lots` is a number or "a few", and prices are there only with a number. */
  market?: { lots: number | typeof A_FEW; low?: number; median?: number; high?: number };
}

/** A reading as the tool, the situation report and the page show it. */
export function typeViews(reading: Reading, classes: ReadonlyMap<string, ResourceClass>, scale = RESOURCE_TIME_SCALE_DEFAULT): TypeView[] {
  const market = new Map(reading.market.map((m) => [m.type, m]));
  return reading.types.map((t) => {
    const cls = classes.get(t.class);
    const rare = rarity(t, classes);
    const top = new Set((rare?.top ?? []).map(([n]) => n));
    const left = daysLeft(t, reading.gameTime, scale);
    const harvesters: Record<string, number | typeof A_FEW> = {};
    for (const h of reading.harvesters) if (h.type === t.id) harvesters[h.planet] = h.count ?? A_FEW;
    const m = market.get(t.id);
    return {
      name: t.name,
      class: t.class,
      label: cls?.label ?? t.class,
      planets: t.planets,
      daysLeft: left,
      leaving: left <= LEAVING_DAYS,
      attributes: t.attributes.map(([name, value]) => ({ name, label: attributeLabel(name), value, top: top.has(name) })),
      ...(rare ? { rare: { onePlanet: rare.onePlanet, top: rare.top.map(([n]) => n), text: rareText(rare) } } : {}),
      harvesters,
      ...(m ? { market: m.lots === null ? { lots: A_FEW } : { lots: m.lots, low: m.low, median: m.median, high: m.high } } : {}),
    };
  });
}

/** What a type's market line says in words. */
export function marketText(m: TypeView["market"]): string {
  if (!m) return "nothing on offer";
  if (m.lots === A_FEW || m.low === undefined) return `${A_FEW} listings (fewer than ${RESOURCE_FLOOR} sellers: no prices are shown)`;
  return `${m.lots} listings, ${credits(m.low)} to ${credits(m.high ?? m.low)} credits a unit, median ${credits(m.median ?? m.low)}`;
}

/** How fresh a reading is, in one or two sentences every report opens with. */
export function freshText(reading: Reading, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(reading.at)) / 60_000));
  const saved = reading.saveAge === undefined ? "" : ` The game had last saved ${Math.round(reading.saveAge / 60)} min before that.`;
  const stands = reading.stands ? " The game did not save between the last two readings: it may be down, and its clock, which the days are counted on, stands still while it is." : "";
  return `Read ${reading.at.slice(0, 16)}Z, ${minutes} min ago.${saved}${stands} Days left are an estimate: they are days of the game's clock, which stands still while the game is down.`;
}

const brief = (t: TypeView, planet: string): string => {
  const marks = [t.leaving ? "LEAVING" : "", t.rare && (t.rare.onePlanet || t.rare.top.length) ? `RARE: ${t.rare.text}` : ""].filter(Boolean);
  const h = t.harvesters[planet];
  return `  ${t.name}  ${t.label} (${t.class})  about ${t.daysLeft} days left${marks.length ? `  ${marks.join("; ")}` : ""}\n    harvesters here: ${h === undefined ? "none saved" : h}; on offer: ${marketText(t.market)}`;
};

/** One planet's report for an agent: every live type, the ones that leave first on top. `filter`: a word of a type's name or class. */
export function planetReport(views: readonly TypeView[], planet: string, reading: Reading, now: number, filter?: string): string {
  const word = filter?.trim().toLowerCase();
  const here = views.filter((t) => t.planets.includes(planet)).filter((t) => !word || `${t.name} ${t.label} ${t.class}`.toLowerCase().includes(word));
  const head = `Resources on ${planet}${word ? ` matching "${word}"` : ""}: ${here.length} live type(s). ${freshText(reading, now)}`;
  if (!here.length) {
    const known = [...new Set(views.flatMap((t) => t.planets))].sort();
    return `${head}\n${known.includes(planet) || word ? "Nothing matches." : `The report has no planet named ${planet}. It has: ${known.join(", ") || "none"}.`}`;
  }
  return [head, `Counts are of every player together; a count that fewer than ${RESOURCE_FLOOR} owners stand behind is "${A_FEW}". Prices are asking prices across the galaxy: the game keeps no record of sales.`, ...[...here].sort((a, b) => a.daysLeft - b.daysLeft).map((t) => brief(t, planet)), "One type in full: resources action=type name=<name>."].join("\n");
}

/** One type in detail; undefined when no live type has that name. */
export function typeReport(views: readonly TypeView[], name: string, reading: Reading, now: number): string | undefined {
  const t = views.find((v) => v.name.toLowerCase() === name.trim().toLowerCase());
  if (!t) return undefined;
  const harvesters = Object.entries(t.harvesters);
  return [
    `${t.name}: ${t.label} (${t.class}). ${freshText(reading, now)}`,
    `  on: ${t.planets.join(", ") || "no planet"}`,
    `  about ${t.daysLeft} days left${t.leaving ? " (leaving)" : ""}`,
    `  attributes: ${t.attributes.map((a) => `${a.label} ${a.value}${a.top ? " (top tenth)" : ""}`).join(", ") || "none"}`,
    `  rare: ${t.rare ? t.rare.text || "no" : "not known (the game's resource tables could not be read)"}`,
    `  harvesters running: ${harvesters.length ? harvesters.map(([p, n]) => `${p} ${n}`).join(", ") : "none saved"}`,
    `  on offer: ${marketText(t.market)}`,
  ].join("\n");
}

/** The two lines the situation report gains for a character's planet; none when the planet has no live type. */
export function situationLines(views: readonly TypeView[], planet: string): string[] {
  const here = views.filter((t) => t.planets.includes(planet));
  if (!here.length) return [];
  const rare = here.filter((t) => t.rare && (t.rare.onePlanet || t.rare.top.length)).sort((a, b) => (b.rare?.top.length ?? 0) - (a.rare?.top.length ?? 0) || a.daysLeft - b.daysLeft);
  const leaving = here.filter((t) => t.leaving).sort((a, b) => a.daysLeft - b.daysLeft);
  const some = (list: readonly TypeView[], line: (t: TypeView) => string) => (list.length ? `${list.slice(0, 4).map(line).join("; ")}${list.length > 4 ? `; and ${list.length - 4} more` : ""}` : "nothing");
  return [
    `rare and present: ${some(rare, (t) => `${t.name} (${t.label}${t.rare?.top.length ? `, ${t.rare.top.map(attributeLabel).join(" and ")} in the top tenth` : ", found on this planet only"})`)}`,
    `about to leave: ${some(leaving, (t) => `${t.name} (${t.label}, about ${t.daysLeft} days)`)}`,
  ];
}

// ---------------------------------------------------------------- the guard on grant

/** Does this grant give a crate of a resource? Read from the call's arguments alone. */
export function isResourceCrate(args: Record<string, unknown>): boolean {
  if (args.kind !== "template" || typeof args.name !== "string") return false;
  return args.name.trim().replace(/^\/+/, "").toLowerCase().startsWith(RESOURCE_CRATE_FOLDER);
}

// ---------------------------------------------------------------- what a character that answers is told

/** Lines a character that answers is told, at most: what fits in what it hears of the world. */
export const VOICE_RESOURCE_LINES = 10;

/**
 * What a character that answers by itself is told of the ground and the market on its planet
 * (issue #171): the types a player asked about by name or class, those of rare quality, those that
 * leave soon, and the five most on offer, each with its asking prices when three or more sellers
 * stand behind them. Prices are asked across the galaxy; the game keeps no record of sales. No
 * owner, seller or place of a player's harvester is in it: the report has none. Empty when the
 * planet has no live type.
 */
export function voiceLines(views: readonly TypeView[], planet: string, asked = ""): string[] {
  const here = views.filter((t) => t.planets.includes(planet));
  if (!here.length) return [];
  const words = asked.toLowerCase();
  const named = here.filter((t) => words.includes(t.name.toLowerCase()) || (t.label.length > 3 && words.includes(t.label.toLowerCase())));
  const fine = here.filter((t) => (t.rare?.top.length ?? 0) > 0);
  const leaving = here.filter((t) => t.leaving).sort((a, b) => a.daysLeft - b.daysLeft);
  const offered = here.filter((t) => t.market && t.market.low !== undefined).sort((a, b) => Number(b.market?.lots) - Number(a.market?.lots) || a.name.localeCompare(b.name)).slice(0, 5);
  const line = (t: TypeView): string => {
    const marks = [(t.rare?.top.length ?? 0) > 0 ? `of rare quality (${t.rare?.top.map(attributeLabel).join(", ")})` : "", t.leaving ? `leaves within ${LEAVING_DAYS} days` : `about ${Math.round(t.daysLeft)} days left`].filter(Boolean).join(", ");
    const m = t.market;
    const offer = !m ? "nobody is selling it" : m.low === undefined ? `${A_FEW} lots on offer, prices not known` : `on offer from ${credits(m.low)} to ${credits(m.high ?? m.low)} credits a unit (${m.lots} lots, middle price ${credits(m.median ?? m.low)})`;
    return `${t.name}, a ${t.label}: ${marks}; ${offer}.`;
  };
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const t of [...named, ...fine, ...leaving, ...offered]) {
    if (seen.has(t.name) || lines.length >= VOICE_RESOURCE_LINES) continue;
    seen.add(t.name);
    lines.push(line(t));
  }
  return lines;
}
