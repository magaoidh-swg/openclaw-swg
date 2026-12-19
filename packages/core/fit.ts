/**
 * Whether an object fits a use, and why (issue #557): the four answers a writer needs before "a crate beside the
 * cantina" is placed or given (docs/proposals/game-systems-and-hooks.md, "How the service can learn what fits").
 * No I/O: the driver reads the game's files and tables and asks the game (drivers/swg-source/fit.ts); this file
 * decides from what was read, and says why in words an agent repeats.
 *
 *   name     does the name resolve in this build: the compiled template (or the static item's row) the game loads
 *   factory  which of the game's factories makes it: a world object from its template, a static item from its
 *            master_item row, a creature from its creatures.tab row, or a datapad object only a game system makes
 *   use      is this use allowed for this object: what its template does, who may move it, whether it can be traded
 *   site     (to place, at a point) is this use allowed here: water and slope, a player's building, a player city,
 *            a region where the game itself refuses a story's props
 *   arrival  how the service reads back that it arrived, after it is made
 *
 * A step the service cannot answer from what it read is "not known", and the decision is then "refused": nothing is
 * guessed. The service decides; a model is only told the reason.
 */
import { placeName } from "./places.js";
import { placeSentence, type PlaceVerdict } from "./placecheck.js";
import { WORLD_TEMPLATE, type TemplateRead } from "./world.js";

/** What an object is asked to be used for: placed in the world (world kind=object, prop) or given (grant). */
export const FIT_USES = ["place", "give"] as const;
export type FitUse = (typeof FIT_USES)[number];

/** One answer: yes, no, or not known (which refuses, as no does). */
export type FitAnswer = "yes" | "no" | "unknown";

export interface FitStep {
  step: "name" | "factory" | "use" | "site" | "arrival";
  answer: FitAnswer;
  why: string;
}

export interface FitVerdict {
  name: string;
  use: FitUse;
  decision: "allowed" | "refused";
  steps: FitStep[];
}

// ---------------------------------------------------------------- the factory, by the shape of the name

/** The factories of the game that make something from a name the service can be given. */
export type FactoryKind = "static_item" | "world_object" | "template" | "intangible" | "creature" | "structure" | "none";

/** A static item's key: master_item.tab's first column (weapon_pistol_02_01). */
export const STATIC_ITEM_KEY = /^[a-z0-9_]{2,80}$/;
/** An object template, as the tools take it. */
const OBJECT_TEMPLATE = /^object\/[a-z0-9_/]{1,150}\.iff$/;

/** Which factory makes this name, by its shape alone: what can be said before anything is read. */
export function factoryOf(name: string): FactoryKind {
  if (STATIC_ITEM_KEY.test(name)) return "static_item";
  if (!OBJECT_TEMPLATE.test(name)) return "none";
  if (WORLD_TEMPLATE.test(name)) return "world_object";
  if (name.startsWith("object/intangible/")) return "intangible";
  if (/^object\/(mobile|creature)\//.test(name)) return "creature";
  if (/^object\/(building|installation)\//.test(name)) return "structure";
  return "template";
}

/** The factory in words, with where the game does it. */
export const FACTORY_WORDS: Readonly<Record<FactoryKind, string>> = {
  static_item: "the static item factory: its master_item.tab row names the template, and the factory adds the row's scripts, objvars, charges and the no-trade mark (library/static_item.java)",
  world_object: "the template itself: createObject makes it with every script its template lists (gm_bridge.java world, gm_bridge_player.java grant and prop)",
  template: "the template itself, made in an inventory by createObject (gm_bridge_player.java grant)",
  intangible:
    "a game system, in context: a datapad object (a control device, a schematic, a quest's internal object) is made by the system that owns it, which sets its owner, its state and its scripts (a vendor's control device: library/vendor_lib.java)",
  creature: "the creature factory: a creature is made from its creatures.tab row, which adds its AI, level and scripts to the template (library/create.java)",
  structure: "the structure system: a building or an installation is placed from a deed by its owner (library/player_structure.java)",
  none: "no factory: it is neither a static item's key nor an object template",
};

// ---------------------------------------------------------------- what the game's files say of an object

/** What the game's files say of one object template, beyond what it does (templateClass). */
export interface ObjectFacts {
  /** What it does: scenery, a container, a sign, working, or why it could not be read. */
  read: TemplateRead;
  /**
   * Who may move it, from its chain's moveFlags (tangible_base.tpf: MF_player, so a player may pick it up; a terminal's
   * base: MF_gm, staff only). Undefined: no template in its chain sets it.
   */
  moveFlags?: readonly string[];
  /** Its template sets the objvar noTrade: the one who holds it cannot trade it. */
  noTrade?: boolean;
  /** The compiled template the game loads, and when it was built (the file's time, ISO); undefined when it is not there. */
  built?: { path: string; at?: string };
  /** The static item that makes this template, when master_item.tab has one: give that instead of the bare template. */
  staticItem?: string;
}

/** A static item's row, as master_item.tab has it. */
export interface StaticItemFacts {
  name: string;
  template: string;
  /** The row's unique column: a character holds one. */
  unique: boolean;
  requiredLevel?: number;
  requiredSkill?: string;
  /** In no_trade_shared.tab or no_trade_removable.tab: the factory marks it noTrade. */
  noTrade: boolean;
  /** The compiled table the game loads, and when it was built. */
  built?: { path: string; at?: string };
}

/** What the read of a name gave: an object's template, a static item's row, or why there is none. */
export type NameRead =
  | { kind: "template"; template: string; facts: ObjectFacts }
  | { kind: "static_item"; item: StaticItemFacts; facts?: ObjectFacts }
  | { kind: "missing"; why: string }
  | { kind: "unknown"; why: string };

const yes = (step: FitStep["step"], why: string): FitStep => ({ step, answer: "yes", why });
const no = (step: FitStep["step"], why: string): FitStep => ({ step, answer: "no", why });
const unknown = (step: FitStep["step"], why: string): FitStep => ({ step, answer: "unknown", why });

const builtWords = (b: { path: string; at?: string } | undefined): string => (b ? `${b.path}${b.at ? `, built ${b.at}` : ""}` : "");

/** May a player move it: undefined when the template does not say. */
export function playerMoves(flags: readonly string[] | undefined): boolean | undefined {
  if (!flags) return undefined;
  return flags.includes("MF_player");
}

/** The name step: does the game this service talks to load what the name names. */
function nameStep(read: NameRead): FitStep {
  if (read.kind === "missing") return no("name", read.why);
  if (read.kind === "unknown") return unknown("name", read.why);
  if (read.kind === "static_item") return yes("name", `master_item.tab has the row ${read.item.name} (template ${read.item.template})${read.item.built ? `; the game loads ${builtWords(read.item.built)}` : ""}`);
  return read.facts.built ? yes("name", `the game loads ${builtWords(read.facts.built)}`) : unknown("name", `${read.template} has a source file, but its compiled template could not be found, so whether this build has it is not known`);
}

/** What one object does with this use, from its facts: the use step. */
function objectUse(name: string, use: FitUse, facts: ObjectFacts, factory: FactoryKind): FitStep {
  const r = facts.read;
  if (r.class === "unread") return unknown("use", `what ${name} does could not be read from the game's files (${r.why}), and an object is ${use === "place" ? "placed" : "given"} only when its files say what it does`);
  const moves = playerMoves(facts.moveFlags);
  const trade = facts.noTrade ? "; it cannot be traded (objvar noTrade)" : "";
  if (use === "place") {
    if (factory !== "world_object") return no("use", `only a template under object/static/ or object/tangible/ is placed in the world (gm_bridge.java world refuses any other)`);
    if (r.class === "working") return no("use", `it is ${r.what}: a working object, which would work for anyone who reaches it. Only scenery, containers and signs are placed outside the developer's mode`);
    return yes("use", `it is ${r.what}, which does nothing a player can take anything from${moves === true ? "; a player can pick it up (moveFlags MF_player)" : moves === false ? "; only staff can move it (moveFlags MF_gm)" : ""}${trade}`);
  }
  // given: it lands in an inventory, where a terminal still works and an object a player cannot move is stuck
  if (r.terminal) return no("use", `it is ${r.what}, which works from an inventory too: only the developer's mode gives one`);
  if (moves === false) return no("use", `only staff can move it (moveFlags ${facts.moveFlags?.join(", ")}): in an inventory the player could neither drop, trade nor use it`);
  if (moves === undefined) return unknown("use", "no template in its chain says who may move it (moveFlags), so whether the player could ever take it out of the inventory is not known");
  return yes("use", `it is ${r.what}, and a player can move it (moveFlags MF_player)${trade}`);
}

/**
 * The name, factory and use steps of one name, for one use: everything that can be decided without a place. The
 * place's own step is `siteStep`; the read-back is `arrivalStep`.
 */
export function objectSteps(name: string, use: FitUse, read: NameRead): FitStep[] {
  const steps: FitStep[] = [nameStep(read)];
  if (read.kind === "missing" || read.kind === "unknown") return steps;
  if (read.kind === "static_item") {
    const item = read.item;
    steps.push(yes("factory", FACTORY_WORDS.static_item));
    if (use === "place") {
      steps.push(no("use", `a static item is given, not placed: to place its object use its template ${item.template} (catalog kind=fit query=${item.template} use=place)`));
      return steps;
    }
    const template = read.facts?.read;
    if (!template || template.class === "unread") {
      steps.push(unknown("use", template?.class === "unread"
        ? `what its template ${item.template} does could not be read from the game's files (${template.why})`
        : "the row does not name an object template, so what it does is not known"));
      return steps;
    }
    if (template.class === "working") {
      const why = template.terminal ? "which works from an inventory too" : "a working object";
      steps.push(no("use", `its template ${item.template} is ${template.what}, ${why}: only the developer's mode gives one`));
      return steps;
    }
    const notes = [
      item.unique ? "unique: a character holds one, and the factory makes no second" : "",
      item.requiredLevel ? `usable from level ${item.requiredLevel}` : "",
      item.requiredSkill ? `needs the skill ${item.requiredSkill}` : "",
      item.noTrade ? "the factory marks it noTrade (no_trade tables): the one who holds it cannot trade it" : "",
    ].filter(Boolean);
    steps.push(yes("use", `the factory makes it with what its row says${notes.length ? `; ${notes.join("; ")}` : ""}`));
    return steps;
  }
  const factory = factoryOf(read.template);
  if (factory === "intangible" || factory === "creature" || factory === "structure" || factory === "none") {
    steps.push(no("factory", `${FACTORY_WORDS[factory]}. The service cannot rebuild that, so it is neither placed nor given${factory === "creature" ? " (world kind=npc and spawn take the creature's row)" : ""}`));
    return steps;
  }
  if (use === "give" && read.facts.staticItem) steps.push(yes("factory", `${FACTORY_WORDS.template}. A bare template skips the factory's work: master_item.tab makes it as ${read.facts.staticItem}, so give kind=static_item name=${read.facts.staticItem} instead`));
  else steps.push(yes("factory", FACTORY_WORDS[factory]));
  steps.push(objectUse(read.template, use, read.facts, factory));
  return steps;
}

// ---------------------------------------------------------------- the place: is this use allowed here

/** One row of a planet's region table (datatables/region/region_<planet>.tab). */
export interface RegionRow {
  name: string;
  shape: "circle" | "rectangle";
  /** Circle: centre x, centre z, radius. Rectangle: min x, min z, max x, max z. */
  a: number;
  b: number;
  c: number;
  d: number;
  buildable: boolean;
  municipal: boolean;
  spawnable: string;
}

/** A planet's region table as text (Windows line endings): every row, by the game's own column names. */
export function parseRegions(tab: string): RegionRow[] {
  const rows = tab
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "")
    .map((l) => l.split("\t"));
  const head = (rows[0] ?? []).map((h) => h.trim());
  const at = (n: string) => head.indexOf(n);
  const [iName, iGeo, iA, iB, iC, iD, iBuild, iMuni, iSpawn] = ["regionName", "geometry", "minX_or_centerX", "minZ_or_centerZ", "maxX_or_radius", "maxZ", "buildable", "municipal", "spawnableType"].map(at);
  if ([iName, iGeo, iA, iB, iC].some((i) => i === undefined || i < 0)) return [];
  const num = (cells: string[], i: number | undefined) => (i !== undefined && i >= 0 ? Number((cells[i] ?? "").trim()) : Number.NaN);
  const out: RegionRow[] = [];
  for (const cells of rows.slice(2)) {
    const name = (cells[iName ?? 0] ?? "").trim();
    const geo = (cells[iGeo ?? 0] ?? "").trim();
    if (!name || (geo !== "circle" && geo !== "rectangle")) continue;
    const a = num(cells, iA);
    const b = num(cells, iB);
    const c = num(cells, iC);
    const d = geo === "rectangle" ? num(cells, iD) : 0;
    if (![a, b, c, d].every(Number.isFinite)) continue;
    out.push({ name, shape: geo, a, b, c, d, buildable: (cells[iBuild ?? -1] ?? "1").trim() !== "0", municipal: (cells[iMuni ?? -1] ?? "0").trim() === "1", spawnable: (cells[iSpawn ?? -1] ?? "").trim() });
  }
  return out;
}

/** The regions a point is in. */
export function regionsAt(regions: readonly RegionRow[], x: number, z: number): RegionRow[] {
  return regions.filter((r) => (r.shape === "circle" ? Math.hypot(x - r.a, z - r.b) <= r.c : x >= Math.min(r.a, r.c) && x <= Math.max(r.a, r.c) && z >= Math.min(r.b, r.d) && z <= Math.max(r.b, r.d)));
}

/** The widest a player city reaches, in metres: the largest RADIUS of the game's city_rank.tab. Undefined when it is not that table. */
export function cityReach(tab: string): number | undefined {
  const rows = tab
    .split("\n")
    .map((l) => l.replace(/\r$/, "").split("\t"))
    .filter((r) => r.length > 1);
  const i = (rows[0] ?? []).map((h) => h.trim()).indexOf("RADIUS");
  if (i < 0) return undefined;
  const radii = rows.slice(2).map((r) => Number((r[i] ?? "").trim())).filter((n) => Number.isFinite(n) && n > 0);
  return radii.length ? Math.max(...radii) : undefined;
}

/** What is known of a place before something is put there. */
export interface SiteFacts {
  planet: string;
  x: number;
  z: number;
  /** What the game said of the point (packages/core/placecheck.ts). */
  verdict: PlaceVerdict;
  /** The regions of the planet's table at the point; undefined when the table could not be read. */
  regions?: readonly RegionRow[];
  /** The player cities' halls on the planet's map as the service remembers it; undefined when no map was read. */
  cityHalls?: ReadonlyArray<{ name: string; x: number; z: number }>;
  /** The widest a player city reaches (city_rank.tab); undefined when it could not be read. */
  cityReach?: number;
  /** When the map was read (ISO). */
  mapRead?: string;
}

/** A building of a player's own: the template the place check names it by is under object/building/player/ (a house, a guild hall, a city's buildings) or faction_perk/ (a faction base). */
export const PLAYER_BUILDING = /^(?:object\/building\/)?(?:player|faction_perk)\//;

/** Bridge 9 sends the final 40 characters. Some house names retain only the end of the directory. */
const TRUNCATED_HOUSE = /^(?:ayer|yer|er|r)?\/player_house_/;

/** The site step: may something be placed at this point. A step that cannot be answered refuses. */
export function siteStep(f: SiteFacts): FitStep {
  const at = `${f.planet} ${f.x}, ${f.z}`;
  const v = f.verdict;
  if (v.state === "unchecked") return unknown("site", `whether a player can stand at ${at} is not known: ${v.why}`);
  if (v.state === "bad") return no("site", `${at} is ${placeSentence(v)}`);
  const b = v.building;
  if (b && b.radius > 0 && b.distance <= b.radius) {
    if (PLAYER_BUILDING.test(b.name) || (b.name.length === 40 && TRUNCATED_HOUSE.test(b.name))) {
      return no("site", `${at} is within the bounds of ${b.name}, a player's building (${Math.round(b.distance)} m from its centre, its bounds reach ${Math.round(b.radius)} m): its cells and bounds are private`);
    }
    if (b.name.length === 40) return unknown("site", `${at} is within the bounds of ${b.name}, and the game's shortened building name does not establish whether it belongs to a player`);
  }
  if (!f.regions) return unknown("site", `the region table of ${f.planet} could not be read, so whether the game blocks a story's props at ${at} is not known`);
  const blocked = f.regions.find((r) => r.name.includes("storytellerblocked"));
  if (blocked) return no("site", `${at} is in the region ${blocked.name}, where the game refuses a story's props (library/storyteller.java isInStorytellerBlockedRegion)`);
  if (!f.cityHalls) return unknown("site", `the map of ${f.planet} has not been read, so whether a player city stands at ${at} is not known`);
  if (f.cityHalls.length) {
    if (f.cityReach === undefined) return unknown("site", `${f.planet} has player cities, and how far a city reaches (datatables/city/city_rank.tab) could not be read`);
    const near = f.cityHalls.map((h) => ({ h, m: Math.round(Math.hypot(h.x - f.x, h.z - f.z)) })).sort((p, q) => p.m - q.m)[0];
    if (near && near.m <= f.cityReach) {
      return no("site", `${at} is ${near.m} m from the city hall of ${placeName(near.h.name)}, a player city: its zoning is its mayor's (the game asks a player for zoning rights there, library/storyteller.java), and a city reaches up to ${f.cityReach} m (city_rank.tab), so the service keeps out of all of it`);
    }
  }
  const city = f.regions.find((r) => r.municipal);
  const town = city ? `; it is in ${placeName(city.name)}, a city of the game's own, where its decorations stand too` : "";
  return yes("site", `a player can stand at ${at}, no player's building or city reaches it, and no region there blocks a story's props${town}${v.cautions?.length ? `; but ${v.cautions.join("; ")}` : ""}`);
}

// ---------------------------------------------------------------- the read-back after it is made

/** What the service reads back after it made the object, as a step: it is a plan, said before anything is made. */
export function arrivalStep(use: FitUse): FitStep {
  if (use === "place") {
    return yes(
      "arrival",
      "after it is placed, the service reads the new object back from the planet's game server (world action=read, bridge 10): whether it holds it, where it stands (outdoors, the cell or the container that holds it), how far from where it was placed, and the change and the lease it is tagged with",
    );
  }
  return yes("arrival", "after it is given, the service compares what the game made with what was asked (the result's count and object ids), records only what was made, and reads the character's inventory for each new id (the first 60 items); a reply that never came is not sent again");
}

/** The decision: allowed only when every step says yes. */
export function decideFit(name: string, use: FitUse, steps: readonly FitStep[]): FitVerdict {
  const refused = steps.some((s) => s.answer !== "yes");
  return { name, use, decision: refused ? "refused" : "allowed", steps: [...steps] };
}

const STEP_WORDS: Readonly<Record<FitStep["step"], string>> = { name: "name", factory: "factory", use: "use", site: "place", arrival: "read-back" };

/** The same refusal for the catalog and the tool that would act on it. */
export const fitRefusal = (step: FitStep): string => `${step.answer === "unknown" ? "not known: " : ""}refused (${STEP_WORDS[step.step]}: ${step.why})`;

/** The verdict as the lines an agent reads. */
export function fitLines(v: FitVerdict): string {
  const first = v.steps.find((s) => s.answer !== "yes");
  const head = `[fit] ${v.name}: ${first ? fitRefusal(first) : v.use === "place" ? "may be placed" : "may be given"}`;
  return [head, ...v.steps.map((s) => `  ${STEP_WORDS[s.step]}: ${s.answer === "unknown" ? "not known" : s.answer}: ${s.why}`)].join("\n");
}

// ---------------------------------------------------------------- a gift's delivery

/** What the game made of a grant of several objects. */
export interface Delivery {
  asked: number;
  /** How many it made; undefined when its answer does not say. */
  made?: number;
  state: "whole" | "partial" | "none" | "unsaid";
}

/**
 * What a grant's result says was made: the bridge's detail `granted <kind> <name> x<made>[ of <asked>]`
 * (gm_bridge_player.java doGrant), else its object ids, else nothing said.
 */
export function deliveryOf(asked: number, ok: boolean, detail: string | undefined, objects: readonly string[] | undefined): Delivery {
  if (!ok) return { asked, made: 0, state: "none" };
  const m = /\bgranted (?:static_item|template) \S+ x(\d+)(?: of (\d+))?/.exec(detail ?? "");
  const made = m ? Number(m[1]) : objects?.length ? objects.length : undefined;
  if (made === undefined) return { asked, state: "unsaid" };
  return { asked, made, state: made >= asked ? "whole" : made > 0 ? "partial" : "none" };
}

/** A partial delivery as one line an agent reads. Empty for a whole one, or one the game did not count. */
export function deliveryLine(d: Delivery, what: string, player: string): string {
  if (d.state !== "partial" || d.made === undefined) return "";
  const rest = d.asked - d.made;
  return `partial: the game made ${d.made} of ${d.asked} ${what} for ${player} (an inventory that is full, or an object the game could not make); only ${d.made} are recorded as given. Do not send the whole grant again: if the rest is still wanted, grant count=${rest} once there is room`;
}
