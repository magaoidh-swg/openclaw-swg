// World changes: what the game master puts into the world for everyone, not for one player's
// scene. A character who stands in a town, a patrol that walks its streets and comes back when
// defeated, a tent, a barricade, a push on a region's war score that its guards follow. The game
// keeps the characters and objects of none of them over a restart, so this side remembers each
// change and puts it back; ending an arc takes its changes out again.
//
// This file is the part that knows no game: what a change may say, and how it reads. A driver
// places it (drivers/swg-source: the bridge's "world" verb).

import { ATTENDANCE_WORD } from "./attendance.js";
import { categoryLabel, MAP_CATEGORIES } from "./places.js";

export const WORLD_KINDS = ["npc", "object", "gcw", "weather", "lair"] as const;
/** The game's weather indexes 0 to 3, by name (setWeatherData; the bridge verb weather, bridge 3). */
export const WORLD_WEATHERS = ["clear", "mild", "heavy", "severe"] as const;
export type Weather = (typeof WORLD_WEATHERS)[number];
/** A lair type: a table of the game's datatables/npc_lair/ (bantha_herd, bandit_camp …). */
export const LAIR_TYPE = /^[a-z0-9_]{1,64}$/;
/**
 * How far a lair keeps from a town, by what the planet's map lists there: a city's centre, and the buildings a town has.
 * A lair placed in a mission city destroys itself at once (poi_object.java:41-54); outside one it is a hunting ground.
 */
export const LAIR_TOWN_CLEAR: Readonly<Record<string, number>> = { city: 500, starport: 300, shuttleport: 250, cantina: 250, bank: 250, cloningfacility: 250, hotel: 250, medicalcenter: 250, capitol: 300 };
export const WORLD_SIDES = ["imperial", "rebel"] as const;
/** Most war points one change adds. 5,000 moved a quiet region to 100% for a side in a test. */
export const WORLD_POINTS_MAX = 20000;
export type WorldKind = (typeof WORLD_KINDS)[number];

/** Most changes one phase of an arc may list. */
export const WORLD_CHANGES_MAX = 8;
/** Most characters one change keeps. */
export const WORLD_COUNT_MAX = 8;
export const WORLD_RADIUS_MAX = 60;
export const WORLD_NAME_MAX = 40;
export const WORLD_ABOUT_MAX = 1000;
/** Seconds before a defeated character is put back: the least, the most, and when none is given. */
export const WORLD_RESPAWN_MIN = 30;
export const WORLD_RESPAWN_MAX = 3600;
export const WORLD_RESPAWN_DEFAULT = 300;

/** The shapes a world change's names are taken in (the form's rules and the draft's schema read them: content-form.ts). */
export const WORLD_PLANET = /^[a-z0-9_]{2,32}$/;
export const WORLD_MOBILE = /^[a-z0-9_]{1,64}$/;
export const WORLD_MOOD = /^[a-z0-9_]{1,40}$/;
export const WORLD_CAST = /^[a-z0-9-]{3,60}$/;
/** The id of the story a character offers: an entry of the lore (#500). */
export const WORLD_OFFER_STORY = /^[a-z0-9-]{3,60}$/;
/** A war score category, as a push on the war score names it. */
export const WORLD_REGION = /^[a-z0-9_]{3,64}$/;
/** A coordinate is on the map: from minus this to this. */
export const WORLD_COORDINATE_MAX = 8000;
export const WORLD_YAW_MIN = -180;
export const WORLD_YAW_MAX = 360;
export const WORLD_LEVEL_MAX = 90;
const PLANET = WORLD_PLANET;
const MOBILE = WORLD_MOBILE;
const MOOD = WORLD_MOOD;
const CAST = WORLD_CAST;
/**
 * The shape of a template an object may be placed from: a path under object/static/ or object/tangible/, so never a
 * building, a creature, a ship or a player. The shape says nothing of what the object does: a bank terminal is under
 * object/tangible/ too. What it does is read from the game's own files (templateClass below, read by the driver), and
 * every mode but the developer's places only what is read to do nothing (drivers/swg-source/templates.ts).
 */
export const WORLD_TEMPLATE = /^object\/(static|tangible)\/[a-z0-9_/]{1,140}\.iff$/;

// ---------------------------------------------------------------- what a template does (issue #267)

/**
 * What an object made from a template does, as its own files say. `scenery`, `container` and `readable` do nothing a
 * player could take anything from; `working` is a terminal or anything whose scripts bank, sell, give, build
 * characters, travel, craft or grant, or a script nobody here has read.
 */
export type TemplateClass = "scenery" | "container" | "readable" | "working";

/** What the game's files say of one template: the scripts its object gets, and its shared template's game object type. */
export interface TemplateFacts {
  scripts: readonly string[];
  /** gameObjectType of its shared template, such as GOT_terminal_bank; undefined when none is set in its chain. */
  type?: string;
}

export interface TemplateVerdict {
  class: TemplateClass;
  /** What it is, in a few words a person reads: "a bank terminal (script terminal.bank)". */
  what: string;
  /** A terminal: it works from an inventory too, for the one who holds it (the blue frog is one). */
  terminal?: true;
  /** The scripts its object gets (its own and its bases'), as the game's files list them: the game runs these at creation. */
  scripts: readonly string[];
}

/** What the driver could tell of a template: its verdict, or why its files could not be read. */
export type TemplateRead = TemplateVerdict | { class: "unread"; why: string };

/**
 * Scripts read and found to do nothing a player can take from (the game's dsrc, script/…). Every other script on a
 * template makes it working, because nobody here has read what it does.
 */
export const INERT_SCRIPTS: Readonly<Record<string, Exclude<TemplateClass, "working">>> = {
  // opens the container and lists what is inside; the bridge puts nothing inside (item/container/base/base_container.java)
  "item.container.base.base_container": "container",
  // OnAttach only, which does nothing (item/container/loot_crate_opened.java:10-13); the cash and loot objvars of
  // loot_crate.tpf are read by item.container.loot_crate, which that template does not list
  "item.container.loot_crate_opened": "container",
  // names itself after the city it stands in (object/sign.java)
  "object.sign": "readable",
};

/** Scripts that work, by what a person would call them. Read in the game's templates and scripts. */
const WORKING_SCRIPTS: ReadonlyArray<[RegExp, string]> = [
  // every menu is open to anyone when [CharacterBuilder] builderEnabled is on (terminal/terminal_character_builder.java:2059-2083)
  [/^terminal\.terminal_character_builder$/, "the character builder terminal, which hands out items, skills and credits"],
  [/^terminal\.bank$/, "a bank terminal"],
  [/^terminal\.bazaar$/, "a bazaar terminal"],
  [/^terminal\./, "a terminal"],
  [/^systems\.missions\./, "a mission terminal"],
  [/^(systems\.crafting|space\.crafting|item\.tool)\./, "a crafting station or tool"],
  [/^(item\.structure_deed|player_structure\.deed|npc\.pet_deed)\b/, "a deed"],
  [/^item\.travel_ticket\./, "a travel ticket"],
  [/^(structure|player_structure)\./, "a structure"],
  [/^(npc\.junk_dealer|npc\.jawa_traders|vendor)\b/, "a vendor"],
  [/^systems\.(event_perk|veteran_reward)\./, "a reward or perk"],
];

/** Game object types that work whatever scripts a template lists (shared templates, gameObjectType). */
const WORKING_TYPES: ReadonlyArray<[RegExp, string]> = [
  [/^GOT_terminal/, "a terminal"],
  [/^GOT_vendor/, "a vendor"],
  [/^GOT_deed/, "a deed"],
  [/^GOT_(building|installation)/, "a structure"],
  [/^GOT_ship/, "a ship or a part of one"],
  [/^GOT_(misc_crafting_station|tool_crafting|misc_community_crafting_project)/, "a crafting station or tool"],
  [/^GOT_resource_container/, "a crate of a resource"],
  [/^GOT_(camp|tool_camp_kit)$/, "a camp"],
  [/^GOT_lair$/, "a lair, which spawns creatures (place it as kind lair)"],
];

/** What a template does, from its facts. A template is working unless every script it lists is read to do nothing. */
export function templateClass(facts: TemplateFacts): TemplateVerdict {
  const terminal = /^GOT_terminal/.test(facts.type ?? "") || facts.scripts.some((s) => /^(terminal|systems\.missions)\./.test(s));
  const mark = { ...(terminal ? { terminal: true as const } : {}), scripts: [...facts.scripts] };
  // a script names what it is better than its type: "a bank terminal" before "a terminal"
  for (const script of facts.scripts) {
    const known = WORKING_SCRIPTS.find(([re]) => re.test(script));
    if (known) return { class: "working", what: `${known[1]} (script ${script})`, ...mark };
  }
  const type = facts.type ? WORKING_TYPES.find(([re]) => re.test(facts.type ?? "")) : undefined;
  if (type) return { class: "working", what: `${type[1]} (type ${facts.type})`, ...mark };
  const unread = facts.scripts.find((s) => !INERT_SCRIPTS[s]);
  if (unread) return { class: "working", what: `an object with the script ${unread}, which this service has not read and so cannot vouch for`, ...mark };
  const kinds = facts.scripts.map((s) => INERT_SCRIPTS[s]);
  if (kinds.includes("readable") || facts.type === "GOT_misc_sign") return { class: "readable", what: "a sign", scripts: [...facts.scripts] };
  if (kinds.includes("container") || /^GOT_misc_container/.test(facts.type ?? "")) return { class: "container", what: "a container", scripts: [...facts.scripts] };
  return { class: "scenery", what: "scenery", scripts: [...facts.scripts] };
}

/**
 * How a world object or a prop is sent, by its template's scripts (GM bridge 10, issue #566): the game refuses a template
 * with scripts of its own unless the call says `scripts=keep`, and their OnAttach and OnInitialize have run by then, so
 * the service decides before it sends.
 *
 * - `plain`: its files list no script; sent without `scripts`.
 * - `keep`: sent with `scripts=keep`. A template whose every script is read to do nothing a player can take from (a
 *   container, a sign: INERT_SCRIPTS) is kept for anyone; a working one for the developer's mode alone (issue #267).
 *   The developer's mode also keeps a template whose files could not be read: it may place any template, scripts and all.
 * - a refusal, in words a person reads: a working template outside the developer's mode, or one whose files could not
 *   be read (nobody can then say what its scripts would do when the game makes it).
 */
export function scriptsFor(template: string, developer: boolean, read: TemplateRead | undefined): "plain" | "keep" | { refusal: string } {
  if (!read || read.class === "unread") {
    if (developer) return "keep";
    return { refusal: `what ${template} does could not be read from the game's files (${read?.class === "unread" ? read.why : "not asked"}): the game runs a template's own scripts as it makes the object, before it could refuse it, so nothing is sent for a template whose scripts are not known` };
  }
  if (!read.scripts.length) return "plain";
  if (read.class !== "working" || developer) return "keep";
  return { refusal: `${workingRefusal(template, read)}. The game would run its scripts (${read.scripts.join(", ")}) as it made the object, before refusing it, so nothing was sent` };
}

/** The sentence a refusal of a working template gives. */
export function workingRefusal(template: string, verdict: TemplateVerdict): string {
  return `${template} is ${verdict.what}: a working object, which would work for anyone who reaches it, with no gift recorded and no budget counted. Only scenery, containers and signs are placed outside the developer's mode, and no approval changes that`;
}

/** One row of the game's war score table (datatables/gcw/gcw_score_category.tab). */
export interface WarRegion {
  /** The category as the table names it, and as a gcw change's `region` gives it: gcw_region_tatooine_9. */
  name: string;
  /** The planet it belongs to: the table's RegionPlanet, or the planet among its groups; undefined when it names none. */
  planet?: string;
  /** A region of a planet's ground that a side holds (GcwRegionDefender), not a total such as tatooine_pvp. */
  region: boolean;
  /** The name the game gives it, from its own string file (string/en/gcw_regions.stf): "Tatooine Bestine". None when that file could not be read or has no such name. */
  label?: string;
}

/** A name of the game's is shown as one line of ordinary length: nothing else is taken from a file as a label. */
const REGION_LABEL = /^[^\u0000-\u001f\u007f]{1,80}$/;

/**
 * The war score categories, from the game's table as text (Windows line endings): each row's name, its planet and
 * whether it is a region of a planet. Nothing when it is not that table. `names`: the strings of the game's file
 * gcw_regions, by category, which is where the game itself takes a region's name from (its scripts print
 * `string_id("gcw_regions", <category>)`); a category the file does not name has no label.
 */
export function parseWarRegions(tab: string, names?: ReadonlyMap<string, string>): WarRegion[] {
  const rows = tab
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "")
    .map((l) => l.split("\t").map((c) => c.trim()));
  const head = rows[0] ?? [];
  const name = head.indexOf("CategoryName");
  if (name < 0) return [];
  const planetAt = head.indexOf("RegionPlanet");
  const defender = head.indexOf("GcwRegionDefender");
  const groups = head.map((h, i) => (/^GcwGroup\d+$/.test(h) ? i : -1)).filter((i) => i >= 0);
  const out: WarRegion[] = [];
  for (const r of rows.slice(2)) {
    const id = r[name] ?? "";
    if (!/^[a-z0-9_]{3,64}$/.test(id)) continue;
    // a group may carry a weight of its own after a colon: tatooine:250000
    const group = groups.map((i) => (r[i] ?? "").split(":")[0] ?? "").find((g) => g && g !== "galaxy");
    const planet = (planetAt >= 0 ? r[planetAt] : "") || group;
    const label = names?.get(id)?.trim();
    out.push({ name: id, ...(planet && PLANET.test(planet) ? { planet } : {}), region: defender >= 0 && r[defender] === "1", ...(label && REGION_LABEL.test(label) ? { label } : {}) });
  }
  return out;
}

export interface WorldSpec {
  kind: WorldKind;
  /** Where. A gcw change may name its region instead. */
  planet?: string;
  x?: number;
  z?: number;
  /** gcw: the war score category, such as gcw_region_tatooine_9; or give planet, x and z for the war region at that point. */
  region?: string;
  /**
   * weather: the planet's weather while the change stands. The game does not save it (every planet starts clear) and no
   * native reads it, so the service sets it again after a restart, and takes it out by setting what the verb said was there.
   */
  weather?: Weather;
  /**
   * lair: the game's own hunting ground, a lair of this type (a table of datatables/npc_lair/) whose creatures spawn at
   * `level`, come back when killed, and can be destroyed by players. The game does not save it: placed again after a
   * restart, and never twice in one run of its zone.
   */
  lair?: string;
  /** gcw: who gains, and how many points. Taken back by the same points for the other side. */
  side?: (typeof WORLD_SIDES)[number];
  points?: number;
  /** Which way it faces, in degrees. */
  yaw?: number;
  /** The name shown over it. */
  name?: string;
  /** npc: the creature (the game's creature table), or a cast entry of the lore that names one. */
  mobile?: string;
  cast?: string;
  /** npc: how many, spread over `radius` metres around the place. */
  count?: number;
  radius?: number;
  /** npc: its level. Without one, the creature's own. */
  level?: number;
  /** npc: can be fought. A defeated one is put back after `respawn` seconds. */
  attackable?: boolean;
  respawn?: number;
  /** npc: walks around its place instead of standing. */
  wander?: boolean;
  /** npc: reports what players say near it as scene events, so an agent can answer through it. */
  listens?: boolean;
  /** npc: answers players by itself. A model this application asks says one line back; no agent is woken. */
  answers?: boolean;
  /** npc that answers: who it is, in a few sentences, when no cast entry says so. */
  about?: string;
  /** npc: an animation mood, such as npc_sitting_chair. */
  mood?: string;
  /**
   * npc of an arc's phase (#500): offers that phase's playable story `story` to whoever says `word` near it, in the
   * game's own yes/no window, while the server's switch "Characters that offer stories" is on. The service checks who
   * the arc is for, the budgets and the journal first, and starts the story only on the player's Yes (offers.ts).
   */
  offers?: { story: string; word: string };
  /**
   * npc, lair (GM bridge 10): what a placed creature pays when a player kills it. `loot` none (the default: no corpse
   * loot and no cash) or stock (the creature's own loot table and cash, a gift the ruleset may hold back); `xp` stock
   * (the default: the game's own combat XP) or none. A placed creature respawns, so stock loot has no bound.
   */
  loot?: "none" | "stock";
  xp?: "stock" | "none";
  /** object: the server object template. */
  template?: string;
  /**
   * npc, object: list the place on the planetary map of every player there, under one of the game's
   * map categories, for as long as the change is in the game. The game does not save it: it is
   * added after the change is placed, again after a restart, and taken off before the change leaves.
   */
  onMap?: { name: string; category: string };
}

export class WorldProblem extends Error {}

function whole(value: unknown, what: string, min: number, max: number): number {
  const n = typeof value === "string" && /^-?[0-9]+$/.test(value.trim()) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new WorldProblem(`${what}: a whole number from ${min} to ${max}`);
  return n;
}

function coordinate(value: unknown, what: string): number {
  const n = typeof value === "string" && /^-?[0-9]+([.][0-9]+)?$/.test(value.trim()) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < -WORLD_COORDINATE_MAX || n > WORLD_COORDINATE_MAX) throw new WorldProblem(`${what}: a number from -${WORLD_COORDINATE_MAX} to ${WORLD_COORDINATE_MAX}`);
  return Math.round(n);
}

const flag = (value: unknown, what: string): boolean => {
  if (value === true || value === false) return value;
  throw new WorldProblem(`${what}: true or false`);
};

/** npc, lair: `loot` and `xp`, in the bridge's own refusal words (GM bridge 10). Kept only when not the default. */
function payoutOf(r: Record<string, unknown>, what: string, spec: WorldSpec): void {
  // read as the service reads them everywhere (#566): trimmed and lower-cased, so " STOCK " is stock, never a way past the gift rule
  const value = (v: unknown): string => (v === undefined || v === null || v === "" ? "" : typeof v === "string" ? v.trim().toLowerCase() : "?");
  const loot = value(r.loot);
  if (loot) {
    if (loot !== "none" && loot !== "stock") throw new WorldProblem(`${what} loot: none (the default) or stock`);
    if (loot === "stock") spec.loot = "stock";
  }
  const xp = value(r.xp);
  if (xp) {
    if (xp !== "stock" && xp !== "none") throw new WorldProblem(`${what} xp: stock (the default) or none`);
    if (xp === "none") spec.xp = "none";
  }
}

/** What a placed creature pays, for a line a person reads; empty for the defaults (no loot, the game's own XP). */
export function payoutText(spec: WorldSpec): string {
  return [spec.loot === "stock" ? "drops its own loot" : "", spec.xp === "none" ? "gives no XP" : ""].filter(Boolean).join(", ");
}

/** One change, checked. Throws WorldProblem naming what is wrong. */
export function checkWorldSpec(raw: unknown, what = "change"): WorldSpec {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new WorldProblem(`${what}: an object with kind, planet, x and z`);
  const r = raw as Record<string, unknown>;
  const given = (key: string) => r[key] !== undefined && r[key] !== null && r[key] !== "";
  if (typeof r.kind !== "string" || !(WORLD_KINDS as readonly string[]).includes(r.kind)) throw new WorldProblem(`${what} kind must be one of ${WORLD_KINDS.join(", ")}`);
  const kind = r.kind as WorldKind;
  if (kind === "gcw") {
    if (typeof r.side !== "string" || !(WORLD_SIDES as readonly string[]).includes(r.side)) throw new WorldProblem(`${what} side: imperial or rebel`);
    const out: WorldSpec = { kind, side: r.side as (typeof WORLD_SIDES)[number], points: whole(r.points, `${what} points`, 1, WORLD_POINTS_MAX) };
    if (given("region")) {
      if (typeof r.region !== "string" || !WORLD_REGION.test(r.region.trim())) throw new WorldProblem(`${what} region: a war score category, such as gcw_region_tatooine_9`);
      out.region = r.region.trim();
    } else {
      if (typeof r.planet !== "string" || !PLANET.test(r.planet.trim().toLowerCase())) throw new WorldProblem(`${what}: give region (a war score category), or planet, x and z for the war region at that point`);
      out.planet = r.planet.trim().toLowerCase();
      out.x = coordinate(r.x, `${what} x`);
      out.z = coordinate(r.z, `${what} z`);
    }
    for (const key of ["template", "mobile", "cast", "count", "radius", "level", "attackable", "respawn", "wander", "listens", "answers", "about", "mood", "name", "yaw", "onMap", "offers", "loot", "xp"]) {
      if (given(key)) throw new WorldProblem(`${what}: ${key} is not for kind gcw`);
    }
    return out;
  }
  for (const key of ["region", "side", "points"]) {
    if (given(key)) throw new WorldProblem(`${what}: ${key} is for kind gcw`);
  }
  if (kind === "weather") {
    if (typeof r.planet !== "string" || !PLANET.test(r.planet.trim().toLowerCase())) throw new WorldProblem(`${what} planet: the planet whose weather it sets, such as tatooine`);
    if (typeof r.weather !== "string" || !(WORLD_WEATHERS as readonly string[]).includes(r.weather.trim().toLowerCase())) throw new WorldProblem(`${what} weather: one of ${WORLD_WEATHERS.join(", ")}`);
    for (const key of ["x", "z", "template", "mobile", "cast", "count", "radius", "level", "attackable", "respawn", "wander", "listens", "answers", "about", "mood", "name", "yaw", "onMap", "offers", "loot", "xp"]) {
      if (given(key)) throw new WorldProblem(`${what}: ${key} is not for kind weather (it is the whole planet's)`);
    }
    return { kind, planet: r.planet.trim().toLowerCase(), weather: r.weather.trim().toLowerCase() as Weather };
  }
  if (given("weather")) throw new WorldProblem(`${what}: weather is for kind weather`);
  if (kind === "lair") {
    if (typeof r.planet !== "string" || !PLANET.test(r.planet.trim().toLowerCase())) throw new WorldProblem(`${what} planet: the planet's name, such as tatooine`);
    if (typeof r.lair !== "string" || !LAIR_TYPE.test(r.lair.trim())) throw new WorldProblem(`${what} lair: a lair type, a table of the game's datatables/npc_lair/ such as bantha_herd (find lair)`);
    const lair: WorldSpec = { kind, planet: r.planet.trim().toLowerCase(), x: coordinate(r.x, `${what} x`), z: coordinate(r.z, `${what} z`), lair: r.lair.trim(), level: whole(r.level, `${what} level`, 1, WORLD_LEVEL_MAX) };
    for (const key of ["template", "mobile", "cast", "count", "radius", "attackable", "respawn", "wander", "listens", "answers", "about", "mood", "name", "yaw", "offers"]) {
      if (given(key)) throw new WorldProblem(`${what}: ${key} is not for kind lair (the lair's table says what spawns)`);
    }
    if (given("onMap")) {
      const m = r.onMap;
      const { name, category } = (typeof m === "object" && m !== null && !Array.isArray(m) ? m : {}) as Record<string, unknown>;
      if (typeof name !== "string" || !name.trim() || name.trim().length > WORLD_NAME_MAX || /[\r\n]/.test(name)) throw new WorldProblem(`${what} onMap name: one line of 1 to ${WORLD_NAME_MAX} characters, as players read it on the map`);
      if (typeof category !== "string" || !MAP_CATEGORIES.includes(category.trim())) throw new WorldProblem(`${what} onMap category: one of the game's map categories (${MAP_CATEGORIES.join(", ")})`);
      lair.onMap = { name: name.trim(), category: category.trim() };
    }
    payoutOf(r, what, lair);
    return lair;
  }
  if (given("lair")) throw new WorldProblem(`${what}: lair is for kind lair`);
  if (typeof r.planet !== "string" || !PLANET.test(r.planet.trim().toLowerCase())) throw new WorldProblem(`${what} planet: the planet's name, such as tatooine`);
  const spec: WorldSpec = { kind, planet: r.planet.trim().toLowerCase(), x: coordinate(r.x, `${what} x`), z: coordinate(r.z, `${what} z`) };
  if (given("yaw")) spec.yaw = whole(r.yaw, `${what} yaw`, WORLD_YAW_MIN, WORLD_YAW_MAX);
  if (given("name")) {
    if (typeof r.name !== "string" || r.name.trim().length > WORLD_NAME_MAX || /[\r\n]/.test(r.name)) throw new WorldProblem(`${what} name: one line of up to ${WORLD_NAME_MAX} characters`);
    spec.name = r.name.trim();
  }
  if (given("onMap")) {
    const m = r.onMap;
    if (typeof m !== "object" || m === null || Array.isArray(m)) throw new WorldProblem(`${what} onMap: {name, category}: the name the place has on the planetary map, and the game's map category it is listed under`);
    const { name, category } = m as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || name.trim().length > WORLD_NAME_MAX || /[\r\n]/.test(name)) throw new WorldProblem(`${what} onMap name: one line of 1 to ${WORLD_NAME_MAX} characters, as players read it on the map`);
    if (typeof category !== "string" || !MAP_CATEGORIES.includes(category.trim())) throw new WorldProblem(`${what} onMap category: one of the game's map categories (${MAP_CATEGORIES.join(", ")})`);
    spec.onMap = { name: name.trim(), category: category.trim() };
  }
  if (kind === "object") {
    if (typeof r.template !== "string" || !WORLD_TEMPLATE.test(r.template.trim())) throw new WorldProblem(`${what} template: a server object template under object/static/ or object/tangible/, ending in .iff`);
    spec.template = r.template.trim();
    for (const key of ["mobile", "cast", "count", "radius", "level", "attackable", "respawn", "wander", "listens", "answers", "about", "mood", "offers"]) {
      if (given(key)) throw new WorldProblem(`${what}: ${key} is for kind npc`);
    }
    for (const key of ["loot", "xp"]) {
      if (given(key)) throw new WorldProblem(`${what}: ${key} is for kind npc or lair (what a placed creature pays)`);
    }
    return spec;
  }
  if (given("template")) throw new WorldProblem(`${what}: template is for kind object`);
  if (given("mobile") === given("cast")) throw new WorldProblem(`${what}: give mobile (a creature name) or cast (the id of a cast entry in the lore), one of them`);
  if (given("mobile")) {
    if (typeof r.mobile !== "string" || !MOBILE.test(r.mobile.trim())) throw new WorldProblem(`${what} mobile: a creature name of lower-case letters, digits and _`);
    spec.mobile = r.mobile.trim();
  } else {
    if (typeof r.cast !== "string" || !CAST.test(r.cast.trim())) throw new WorldProblem(`${what} cast: the id of a cast entry in the lore`);
    spec.cast = r.cast.trim();
  }
  if (given("count")) spec.count = whole(r.count, `${what} count`, 1, WORLD_COUNT_MAX);
  if (given("radius")) spec.radius = whole(r.radius, `${what} radius`, 0, WORLD_RADIUS_MAX);
  if (given("level")) spec.level = whole(r.level, `${what} level`, 1, WORLD_LEVEL_MAX);
  if (given("attackable")) spec.attackable = flag(r.attackable, `${what} attackable`);
  if (given("wander")) spec.wander = flag(r.wander, `${what} wander`);
  if (given("listens")) spec.listens = flag(r.listens, `${what} listens`);
  if (given("answers")) spec.answers = flag(r.answers, `${what} answers`);
  if (given("about")) {
    if (typeof r.about !== "string" || r.about.trim().length > WORLD_ABOUT_MAX) throw new WorldProblem(`${what} about: who the character is, up to ${WORLD_ABOUT_MAX} characters`);
    if (r.about.trim()) spec.about = r.about.trim();
  }
  if (given("respawn")) spec.respawn = whole(r.respawn, `${what} respawn`, WORLD_RESPAWN_MIN, WORLD_RESPAWN_MAX);
  if (given("mood")) {
    if (typeof r.mood !== "string" || !MOOD.test(r.mood.trim())) throw new WorldProblem(`${what} mood: lower-case letters, digits and _`);
    spec.mood = r.mood.trim();
  }
  if (given("offers")) {
    const o = r.offers;
    const { story, word } = (typeof o === "object" && o !== null && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
    if (typeof o !== "object" || o === null || Array.isArray(o)) throw new WorldProblem(`${what} offers: {story, word}: the id of a playable story the phase names, and the word a player says near the character to be offered it`);
    for (const key of Object.keys(o)) if (key !== "story" && key !== "word") throw new WorldProblem(`${what} offers: ${key} is not a field of it (story and word)`);
    if (typeof story !== "string" || !WORLD_OFFER_STORY.test(story.trim())) throw new WorldProblem(`${what} offers story: the id of a playable story of the lore that this phase names`);
    if (typeof word !== "string" || !ATTENDANCE_WORD.test(word.trim())) throw new WorldProblem(`${what} offers word: one word of 2 to 30 letters (and ' or -), such as Bounty`);
    spec.offers = { story: story.trim(), word: word.trim() };
  }
  payoutOf(r, what, spec);
  if (spec.offers && spec.attackable) throw new WorldProblem(`${what}: a character that offers a story cannot also be attackable`);
  if (spec.offers && (spec.count ?? 1) > 1) throw new WorldProblem(`${what}: a character that offers a story is one character (count 1)`);
  if (spec.offers && spec.listens) throw new WorldProblem(`${what}: offers (the service answers its word) or listens (an agent speaks through it), not both`);
  if (spec.listens && spec.attackable) throw new WorldProblem(`${what}: a character that listens cannot also be attackable (a defeated one comes back as another object, and the agent would lose it)`);
  if (spec.listens && (spec.count ?? 1) > 1) throw new WorldProblem(`${what}: a character that listens is one character (count 1)`);
  if (spec.answers && spec.attackable) throw new WorldProblem(`${what}: a character that answers cannot also be attackable`);
  if (spec.answers && (spec.count ?? 1) > 1) throw new WorldProblem(`${what}: a character that answers is one character (count 1)`);
  if (spec.answers && spec.listens) throw new WorldProblem(`${what}: answers (it speaks for itself) or listens (an agent speaks through it), not both`);
  if (spec.about && !spec.answers) throw new WorldProblem(`${what}: about is for a character that answers`);
  if (spec.answers && !spec.cast && !spec.about) throw new WorldProblem(`${what}: a character that answers needs cast (an entry of the lore that says who it is) or about (who it is, in a few sentences)`);
  return spec;
}

/** A list of changes, checked: what a phase of an arc carries. */
export function checkWorld(value: unknown, what: string, max = WORLD_CHANGES_MAX): WorldSpec[] {
  if (!Array.isArray(value) || value.length > max) throw new WorldProblem(`${what}: a list of up to ${max} changes, each {kind, planet, x, z, …}`);
  return value.map((raw, i) => checkWorldSpec(raw, `${what} ${i + 1}`));
}

/** One line a person can read: `3 x tusken_raider "Sand raiders" on tatooine at -1300 -3600 (can be fought, walking 12 m around)`. */
/**
 * The last look at a world change's place on the planetary map, by the minute's loop (issue #298): whether the game
 * had it (`on`: null when the game did not answer) and when it was looked at. Kept in the store's key-value table.
 */
export interface MapLook {
  on: boolean | null;
  at: string;
}
export const MAP_LOOK_KEY = (change: string) => `world.map.${change}`;

/** A war region for a sentence: the game's name with the id after it, or the id alone when the game's name is not known. */
export const regionWords = (region: string, label: string | undefined): string => (label ? `${label} (${region})` : region);

/** The words a change's result has while the game has not yet shown its place on the map. */
const NOT_THERE = /sent to the map as ("[^"]*") \(([^)]*)\), not there yet: looked at again in a minute/;

/** A change's result once the game has its place on the map: "not there yet" becomes "on the map". Unchanged otherwise. */
export function mapSeen(result: string): string {
  return result.replace(NOT_THERE, "on the map as $1 ($2)");
}

/**
 * A change in one line. `regionName`: the game's name for a war region (WarRegion.label), for a line a person reads;
 * the id stays beside it, since the id is what the change holds.
 */
export function worldText(spec: WorldSpec, regionName?: (region: string) => string | undefined): string {
  const where = `on ${spec.planet} at ${spec.x} ${spec.z}`;
  if (spec.kind === "weather") return `${spec.weather} weather on ${spec.planet}`;
  if (spec.kind === "lair") return `lair ${spec.lair} at level ${spec.level} on ${spec.planet} at ${spec.x} ${spec.z}${payoutText(spec) ? ` (${payoutText(spec)})` : ""}${spec.onMap ? `; listed on the map as "${spec.onMap.name}" (${categoryLabel(spec.onMap.category)})` : ""}`;
  if (spec.kind === "gcw") return `${spec.points} war points for the ${spec.side === "imperial" ? "Empire" : "Rebellion"} in ${spec.region ? regionWords(spec.region, regionName?.(spec.region)) : `the war region ${where}`}`;
  const onMap = spec.onMap ? `; listed on the map as "${spec.onMap.name}" (${categoryLabel(spec.onMap.category)})` : "";
  if (spec.kind === "object") return `${spec.template}${spec.name ? ` "${spec.name}"` : ""} ${where}${onMap}`;
  const notes = [
    spec.attackable ? `can be fought, back ${spec.respawn ?? WORLD_RESPAWN_DEFAULT} s after a defeat` : "cannot be attacked",
    spec.wander ? `walking${spec.radius ? ` ${spec.radius} m around` : ""}` : "standing",
    spec.listens ? "listens" : "",
    spec.answers ? "answers by itself" : "",
    spec.offers ? `offers the story ${spec.offers.story} to whoever says "${spec.offers.word}"` : "",
    spec.level ? `level ${spec.level}` : "",
    payoutText(spec),
  ].filter(Boolean);
  return `${(spec.count ?? 1) > 1 ? `${spec.count} x ` : ""}${spec.mobile ?? `cast ${spec.cast}`}${spec.name ? ` "${spec.name}"` : ""} ${where} (${notes.join(", ")})${onMap}`;
}

/** The town a point is too near for a lair, by the planet's map: its name and how far; undefined when none is. */
export function townNear(places: ReadonlyArray<{ name: string; category: string; x: number; z: number }>, x: number, z: number): { name: string; category: string; metres: number } | undefined {
  let near: { name: string; category: string; metres: number } | undefined;
  for (const p of places) {
    const clear = LAIR_TOWN_CLEAR[p.category];
    if (clear === undefined) continue;
    const metres = Math.round(Math.hypot(p.x - x, p.z - z));
    if (metres < clear && (!near || metres < near.metres)) near = { name: p.name, category: p.category, metres };
  }
  return near;
}

/** The id of a change whose character answers by itself. The prefix tells an agent's channel that those events are not for it. */
export const ANSWERS_ID = /^wv-[a-z0-9]{8}$/;
/** The id of a change whose character offers a story (#500): `wo-`, or `wv-` when it answers too. No agent is woken by it. */
export const OFFERS_ID = /^w[ov]-[a-z0-9]{8}$/;

/** The id prefix of a change of this spec: a character that answers is `wv-`, one that only offers a story `wo-`. */
export const worldIdFor = (spec: Pick<WorldSpec, "answers" | "offers">, random: () => number = Math.random): string => worldId(random, spec.answers === true, spec.offers !== undefined);

/** A short id for a change; it is also the name of the scene a listening or answering character reports under. */
export function worldId(random: () => number = Math.random, answers = false, offers = false): string {
  let out = answers ? "wv-" : offers ? "wo-" : "w-";
  for (let i = 0; i < 8; i++) out += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36)];
  return out;
}
