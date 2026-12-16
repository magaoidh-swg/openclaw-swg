/**
 * A made-up game's database and resource tables, for the tests of the resource report. The rows
 * are written the way the reader's queries answer (packages/core/resources.ts), from the game's
 * schema files; the tables have the columns and the Windows line endings of the game's own. Every
 * name is made up.
 */

export const PLANET_IDS: Record<string, string> = { naboo: "10000003", tatooine: "10000004", lok: "10000005" };

export interface MadeUpType {
  id: string;
  name: string;
  class: string;
  /** Seconds of the game's clock. */
  ends: number;
  attributes: string;
  planets: string[];
}

/** The game's clock in the made-up game when the tests begin. */
export const GAME_TIME = 400_000_000;
const DAY = 86_400;

export const OXAXIS: MadeUpType = { id: "20000001", name: "Oxaxis", class: "iron_kammris", ends: GAME_TIME + 6.5 * DAY, attributes: "res_decay_resist 900:res_quality 962:res_cold_resist 700:", planets: ["naboo", "tatooine"] };
export const VENDU: MadeUpType = { id: "20000002", name: "Vendu", class: "fiberplast_naboo", ends: GAME_TIME + 12 * DAY, attributes: "res_decay_resist 300:res_quality 410:", planets: ["naboo"] };
export const LOWPET: MadeUpType = { id: "20000003", name: "Lowpet", class: "petrochem_inert_polymer", ends: GAME_TIME + 1.5 * DAY, attributes: "res_decay_resist 120:res_quality 233:", planets: ["naboo", "lok"] };
/** What follows Oxaxis in its class. */
export const QUADRENE: MadeUpType = { id: "20000009", name: "Quadrene", class: "iron_kammris", ends: GAME_TIME + 20 * DAY, attributes: "res_decay_resist 890:res_quality 905:res_cold_resist 710:", planets: ["tatooine"] };

export interface MadeUpGame {
  gameTime: number;
  saveAge: number;
  types: MadeUpType[];
  /** planet, type id, and the count as the query sends it: "" when fewer than three owners stand behind it. */
  harvesters: Array<[planet: string, type: string, count: string]>;
  /** type id, then listings, lowest, median and highest as the query sends them: all "" under three sellers. */
  market: Array<[type: string, lots: string, low: string, median: string, high: string]>;
}

export const madeUpGame = (): MadeUpGame => ({
  gameTime: GAME_TIME,
  saveAge: 240,
  types: [OXAXIS, VENDU, LOWPET],
  harvesters: [
    ["naboo", OXAXIS.id, "14"],
    ["tatooine", OXAXIS.id, ""],
    ["naboo", "29999999", "5"],
  ],
  market: [
    [OXAXIS.id, "6", "4", "5.25", "9.5"],
    [VENDU.id, "", "", "", ""],
  ],
});

/** What sqlplus prints for the reader's script against this game: one row a line, and a blank line as sqlplus leaves one. */
export function answer(game: MadeUpGame, cut = false): string {
  const lines = [
    `C|${game.gameTime}|${game.saveAge}`,
    ...Object.entries(PLANET_IDS).map(([planet, id]) => `P|${id}|${planet}`),
    ...game.types.map((t) => `R|${t.id}|${t.name}|${t.class}|${t.ends}|${t.attributes}|${t.planets.map((p, i) => `${PLANET_IDS[p]} ${1000 + i}:`).join("")}`),
    ...game.harvesters.map((h) => `H|${h.join("|")}`),
    ...game.market.map((m) => `M|${m.join("|")}`),
    ...(cut ? [] : ["E|"]),
  ];
  return `\n${lines.join("\n")}\n`;
}

const TREE_HEAD = [
  "INDEX", "ENUM", ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `CLASS ${n}`), "Maximum # types", "Minimum # types", "Minimum # Pools", "Maximum # Pools", "Recycled", "Permanent",
  ...Array.from({ length: 11 }, (_, i) => `Attribute ${i + 1}`),
  ...Array.from({ length: 11 }, (_, i) => [`Att ${i + 1} min`, `Att ${i + 1} max`]).flat(),
  "Resource Container Type", "Random Name Class",
];

function treeRow(index: number, name: string, depth: number, label: string, attributes: Array<[string, number, number]>): string {
  const row = TREE_HEAD.map(() => "");
  row[0] = String(index);
  row[1] = name;
  row[1 + depth] = label;
  attributes.forEach(([attribute, min, max], i) => {
    row[TREE_HEAD.indexOf(`Attribute ${i + 1}`)] = attribute;
    row[TREE_HEAD.indexOf(`Att ${i + 1} min`)] = String(min);
    row[TREE_HEAD.indexOf(`Att ${i + 1} max`)] = String(max);
  });
  row[TREE_HEAD.indexOf("Resource Container Type")] = "object/resource_container/inorganic_minerals.iff";
  return row.join("\t");
}

/** `resource_tree.tab` as the game ships it: a header, a row of types, the classes; CRLF. */
export const TREE_TAB = [
  TREE_HEAD.join("\t"),
  TREE_HEAD.map(() => "s").join("\t"),
  treeRow(507, "iron_kammris", 7, "Kammris Iron", [["res_decay_resist", 886, 1000], ["res_quality", 1, 1000], ["res_cold_resist", 670, 800]]),
  treeRow(601, "fiberplast_naboo", 6, "Nabooian Fiberplast", [["res_decay_resist", 1, 1000], ["res_quality", 1, 1000]]),
  treeRow(650, "petrochem_inert_polymer", 6, "Polymer", [["res_decay_resist", 1, 1000], ["res_quality", 200, 200]]),
  "",
].join("\r\n");

/** `resource_distribution.tab`: the planets a class may appear on, by the tree's index; a list is in quotes. */
export const DISTRIBUTION_TAB = [
  "Resource Index#\tPlanet\tPool Size Min\tPool Size Max",
  "i\ts\ti\ti",
  '507\t"naboo,tatooine,lok"\t7\t21',
  "601\tnaboo\t7\t10",
  '650\t"naboo,tatooine,lok"\t7\t21',
  "",
].join("\r\n");
