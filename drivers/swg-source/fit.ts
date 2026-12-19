/**
 * What fits, read from the game (issue #557; packages/core/fit.ts has the rules): the four answers of one name for one
 * use, from the game's own files and tables in the cluster container and the bridge's place check.
 *
 *   catalog kind=fit query=<name> use=place|give [at=<planet x z>]
 *     → read(name): the compiled template the game loads (data/…/x.iff, its time), its .tpf chain (what it does, who may
 *       move it, noTrade), the static item that makes it; or a static item's master_item.tab row and its no-trade tables
 *     → site(planet, x, z): the place check, the region table at the point, the player cities on the remembered map and
 *       how far a city reaches (city_rank.tab)
 *     → objectSteps + siteStep + arrivalStep → decideFit → fitLines
 *   grant, world objects and props use the same decisions before anything is sent to the game.
 *
 * Nothing here throws: what cannot be read is "not known", with why.
 */
import {
  arrivalStep,
  cityReach,
  decideFit,
  factoryOf,
  fitRefusal,
  objectSteps,
  parseRegions,
  regionsAt,
  siteStep,
  STATIC_ITEM_KEY,
  type FitStep,
  type FitUse,
  type FitVerdict,
  type NameRead,
  type ObjectFacts,
  type RegionRow,
  type SiteFacts,
} from "../../packages/core/fit.js";
import type { PlaceVerdict } from "../../packages/core/placecheck.js";
import { templateClass, type TemplateRead } from "../../packages/core/world.js";
import { chainMoveFlags, chainScripts, TEMPLATE_ROOTS, tpfChain } from "./templates.js";

const SERVER_DATA = "data/sku.0/sys.server/compiled/game";
const TABLES = "dsrc/sku.0/sys.server/compiled/game/datatables";
export const MASTER_ITEM_TABLE = `${TABLES}/item/master_item/master_item.tab`;
/** The stock value column is i[0]. An empty cell uses its zero default. */
export function masterItemLoot(cells: readonly string[]): { value: number; maxUnits: number; stacks: boolean } | undefined {
  const cell = cells[9]?.trim();
  if (cell === undefined || (cell !== "" && !/^-?\d+$/.test(cell))) return undefined;
  const value = Number(cell);
  if (!Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) return undefined;
  const charges = cells[7]?.trim();
  if (charges === undefined || !/^-?\d*$/.test(charges) || !Number.isSafeInteger(Number(charges))) return undefined;
  const count = Number(charges);
  return {
    value,
    maxUnits: count > 0 && count <= 500 ? count : 1,
    stacks: cells[10]?.split(",").some((script) => script.trim() === "object.autostack") ?? false,
  };
}
export const NO_TRADE_TABLES = [`${TABLES}/no_trade/no_trade_shared.tab`, `${TABLES}/no_trade/no_trade_removable.tab`] as const;
export const REGION_TABLE = (planet: string) => `${TABLES}/region/region_${planet}.tab`;
export const CITY_RANK_TABLE = `${TABLES}/city/city_rank.tab`;
/** What one read is kept for: a template or a table changes only when the game is built again. */
const KEEP_MS = 10 * 60_000;

/** awk: the row whose column `c` is exactly the name (rows 1 and 2 are the column names and types). */
const EXACT = "NR > 2 && $c == n { print; exit }";

export interface FitDeps {
  /** An exec in the cluster container (argv, never a shell string). */
  exec: (cmd: string[], opts: { allowFail?: boolean; timeoutMs?: number }, signal?: AbortSignal) => Promise<{ code: number; stdout: string }>;
  /** A path under the game's main folder, as the cluster container sees it. Unset: nothing can be read. */
  mainPath?: (relative: string) => string;
  /** The place check of gm.ts (placecheck.ts): never throws. */
  checkPlace: (planet: string, x: number, z: number, signal?: AbortSignal) => Promise<PlaceVerdict>;
  /**
   * The player cities' halls on the planet's map as the service remembers it, and when it was read; undefined when no
   * map was read. Read the planet on demand when its map is missing.
   */
  cityHalls: (planet: string, signal?: AbortSignal) => Promise<{ read: string; halls: Array<{ name: string; x: number; z: number }> } | undefined>;
  now?: () => number;
}

export interface Fit {
  /** What one name is, as the game has it. */
  read(name: string, signal?: AbortSignal): Promise<NameRead>;
  /** What is known of a place, reading its map on demand. */
  site(planet: string, x: number, z: number, signal?: AbortSignal): Promise<SiteFacts>;
  /** The value of a static item in master_item.tab. */
  staticItemLoot(name: string, signal?: AbortSignal): Promise<ReturnType<typeof masterItemLoot>>;
  /** The whole answer for one name and one use, and the place when one is given. */
  answer(name: string, use: FitUse, at?: { planet: string; x: number; z: number }, signal?: AbortSignal): Promise<FitVerdict>;
  /** The first step that refuses an object for this use, in the catalog's words. */
  objectRefusal(name: string, use: FitUse, signal?: AbortSignal): Promise<string | undefined>;
  /** The site step of a point something is about to be placed at. */
  siteCheck(planet: string, x: number, z: number, signal?: AbortSignal, verdict?: PlaceVerdict): Promise<FitStep>;
}

export function createFit(d: FitDeps): Fit {
  const now = d.now ?? (() => Date.now());
  const kept = new Map<string, { at: number; value: unknown }>();
  async function keep<T>(key: string, read: () => Promise<T>, good: (v: T) => boolean): Promise<T> {
    const hit = kept.get(key);
    if (hit && now() - hit.at < KEEP_MS) return hit.value as T;
    const value = await read();
    // what could not be read is asked again next time: the game may be back
    if (good(value)) kept.set(key, { at: now(), value });
    if (kept.size > 500) kept.clear();
    return value;
  }
  const lines = (stdout: string) => stdout.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim());

  async function file(relative: string, signal?: AbortSignal): Promise<string | undefined> {
    if (!d.mainPath) return undefined;
    const r = await d.exec(["cat", "--", d.mainPath(relative)], { allowFail: true }, signal).catch(() => ({ code: 1, stdout: "" }));
    return r.code === 0 ? r.stdout : undefined;
  }

  /** The compiled file the game loads, and its time; undefined when it is not there. */
  async function built(relative: string, signal?: AbortSignal): Promise<{ path: string; at?: string } | undefined> {
    if (!d.mainPath) return undefined;
    const r = await d.exec(["stat", "-c", "%Y", "--", d.mainPath(relative)], { allowFail: true }, signal).catch(() => ({ code: 1, stdout: "" }));
    if (r.code !== 0) return undefined;
    const secs = Number(r.stdout.trim());
    return { path: relative, ...(Number.isFinite(secs) && secs > 0 ? { at: new Date(secs * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" } : {}) };
  }

  /** The first column of a table, as a set. Undefined: it could not be read. */
  async function column(relative: string, signal?: AbortSignal): Promise<Set<string> | undefined> {
    const text = await file(relative, signal);
    if (text === undefined) return undefined;
    return new Set(lines(text).slice(2).map((l) => (l.split("\t")[0] ?? "").trim()).filter(Boolean));
  }

  /** One row of a table whose column `c` (from 1) is exactly the name: its cells; null when there is none; undefined when the table could not be read. */
  async function row(relative: string, c: number, name: string, signal?: AbortSignal): Promise<string[] | null | undefined> {
    if (!d.mainPath) return undefined;
    const r = await d.exec(["awk", "-F", "\t", "-v", `n=${name}`, "-v", `c=${c}`, EXACT, d.mainPath(relative)], { allowFail: true }, signal).catch(() => ({ code: 2, stdout: "" }));
    if (r.code !== 0) return undefined;
    const line = lines(r.stdout)[0];
    return line ? line.split("\t") : null;
  }

  /** What the game's files say of one object template. */
  async function objectFacts(template: string, signal?: AbortSignal): Promise<ObjectFacts> {
    return keep(
      `object:${template}`,
      async () => {
        const at = await built(`${SERVER_DATA}/${template}`, signal);
        const chain = await tpfChain((relative) => file(relative, signal), TEMPLATE_ROOTS.server, template);
        if (typeof chain === "string") return { read: { class: "unread", why: chain }, ...(at ? { built: at } : {}) } satisfies ObjectFacts;
        const scripts = chainScripts(chain);
        const shared = chain.find((f) => f.shared)?.shared;
        let read: TemplateRead;
        if (!shared) read = templateClass({ scripts });
        else {
          const look = await tpfChain((relative) => file(relative, signal), TEMPLATE_ROOTS.shared, shared);
          const type = typeof look === "string" ? undefined : look.find((f) => f.type)?.type;
          read = typeof look === "string" ? { class: "unread", why: `its shared template: ${look}` } : templateClass(type ? { scripts, type } : { scripts });
        }
        const moveFlags = chainMoveFlags(chain);
        return {
          read,
          ...(moveFlags ? { moveFlags } : {}),
          ...(chain.some((f) => f.noTrade) ? { noTrade: true } : {}),
          ...(at ? { built: at } : {}),
        } satisfies ObjectFacts;
      },
      (f) => f.read.class !== "unread",
    );
  }

  async function read(name: string, signal?: AbortSignal): Promise<NameRead> {
    const n = name.trim();
    if (!d.mainPath) return { kind: "unknown", why: "this server does not say where the game's files are" };
    const factory = factoryOf(n);
    if (factory === "none") return { kind: "missing", why: `${n} is neither a static item's key (master_item.tab) nor an object template (object/…/x.iff)` };
    if (factory === "static_item" && STATIC_ITEM_KEY.test(n)) {
      const cells = await row(MASTER_ITEM_TABLE, 1, n, signal);
      if (cells === undefined) return { kind: "unknown", why: `the game's master_item.tab could not be read, so whether it has ${n} is not known` };
      if (cells === null) return { kind: "missing", why: `master_item.tab has no row ${n}: look the name up with catalog kind=item` };
      const cell = (i: number) => (cells[i] ?? "").trim();
      const shared = await Promise.all(NO_TRADE_TABLES.map((t) => column(t, signal)));
      const template = cell(1);
      const facts = template ? await objectFacts(template, signal) : undefined;
      const level = Number(cell(4));
      const table = await built(MASTER_ITEM_TABLE.replace(/^dsrc\//, "data/").replace(/\.tab$/, ".iff"), signal);
      return {
        kind: "static_item",
        item: {
          name: n,
          template,
          unique: cell(3) === "1",
          ...(Number.isFinite(level) && level > 0 ? { requiredLevel: level } : {}),
          ...(cell(5) ? { requiredSkill: cell(5) } : {}),
          noTrade: shared.some((s) => s?.has(n)),
          ...(table ? { built: table } : {}),
        },
        ...(facts ? { facts } : {}),
      };
    }
    const facts = await objectFacts(n, signal);
    if (!facts.built && facts.read.class === "unread" && /has no readable template/.test(facts.read.why)) return { kind: "missing", why: `the game has neither a compiled template nor a source file ${n}: look the name up with catalog kind=template` };
    return { kind: "template", template: n, facts };
  }

  async function regions(planet: string, signal?: AbortSignal): Promise<RegionRow[] | undefined> {
    return keep(`regions:${planet}`, async () => {
      const text = await file(REGION_TABLE(planet), signal);
      const rows = text === undefined ? undefined : parseRegions(text);
      return rows?.length ? rows : undefined;
    }, (v) => v !== undefined);
  }

  async function reach(signal?: AbortSignal): Promise<number | undefined> {
    return keep("city-reach", async () => {
      const text = await file(CITY_RANK_TABLE, signal);
      return text === undefined ? undefined : cityReach(text);
    }, (v) => v !== undefined);
  }

  async function site(planet: string, x: number, z: number, signal?: AbortSignal, known?: PlaceVerdict): Promise<SiteFacts> {
    const [verdict, rows, halls, widest] = await Promise.all([known ?? d.checkPlace(planet, x, z, signal), regions(planet, signal), d.cityHalls(planet, signal).catch(() => undefined), reach(signal)]);
    return {
      planet,
      x,
      z,
      verdict,
      ...(rows ? { regions: regionsAt(rows, x, z) } : {}),
      ...(halls ? { cityHalls: halls.halls, mapRead: halls.read } : {}),
      ...(widest !== undefined ? { cityReach: widest } : {}),
    };
  }

  const fit: Fit = {
    read,
    site,
    async staticItemLoot(name, signal) {
      const cells = await row(MASTER_ITEM_TABLE, 1, name, signal);
      return cells ? masterItemLoot(cells) : undefined;
    },
    async answer(name, use, at, signal) {
      let r = await read(name, signal);
      // a bare template that a static item makes: the catalog says to give the item instead
      if (use === "give" && r.kind === "template") {
        const item = await row(MASTER_ITEM_TABLE, 2, r.template, signal);
        if (item?.[0]?.trim()) r = { ...r, facts: { ...r.facts, staticItem: item[0].trim() } };
      }
      const steps = objectSteps(name.trim(), use, r);
      const objectOk = steps.every((s) => s.answer === "yes");
      if (use === "place" && at && objectOk) steps.push(siteStep(await site(at.planet, at.x, at.z, signal)));
      if (steps.every((s) => s.answer === "yes")) steps.push(arrivalStep(use));
      return decideFit(name.trim(), use, steps);
    },
    async objectRefusal(name, use, signal) {
      const first = (await fit.answer(name, use, undefined, signal)).steps.find((s) => s.answer !== "yes");
      return first ? `${name}: ${fitRefusal(first)}` : undefined;
    },
    async siteCheck(planet, x, z, signal, verdict) {
      return siteStep(await site(planet, x, z, signal, verdict));
    },
  };
  return fit;
}
