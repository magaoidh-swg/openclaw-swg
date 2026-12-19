/**
 * The game's names as rows a form picks from (issue #432): each kind of packages/core/catalog.ts,
 * read from the game's own tables and files in the cluster container, where the name check of a
 * save reads them too (NAME_SOURCES in names.ts).
 *
 *   search(kind, text, limit) → the rows that answer the text, the best first
 *     a table (creature, item, buff, skill, relic): awk over the name columns, at most LOOKUP_READ_MAX rows
 *     files (template, prop, lair, quest): the folder's listing, read once a day and searched here
 *     a fixed list (xp, mood): the game's files when they can be read, else the list shipped with the service
 *   one(kind, id) → known with its row, unknown with close names, or unchecked: names.check, nothing saved
 *
 * Nothing here throws for a game that is down: the answer carries `problem`, a sentence, and no rows.
 */
import {
  fileRow,
  fixedRows,
  LOOKUP_ID,
  LOOKUP_KINDS,
  LOOKUP_LIMIT_MAX,
  LOOKUP_QUERY,
  LOOKUP_READ_MAX,
  NOT_XP_TYPES,
  notAnswering,
  PROP_FOLDERS,
  ranked,
  readable,
  squash,
  TABLE_ROWS,
  type CatalogFound,
  type CatalogRow,
  type CatalogVerdict,
  type LookupKind,
} from "../../packages/core/catalog.js";
import { NAME_SOURCES, type Names } from "./names.js";
import type { createLoot } from "./loot.js";

const GAME = "dsrc/sku.0/sys.server/compiled/game";

/** The table a kind's rows are read from: the one its names are checked in. */
const tableOf = (kind: LookupKind): string | undefined => {
  const checks = LOOKUP_KINDS[kind];
  if (!("checks" in checks)) return undefined;
  const source = NAME_SOURCES[checks.checks][0];
  return source && "table" in source ? source.table : undefined;
};

/** The folders a kind's files are listed from, and what the listed paths are relative to. */
const FOLDERS: Partial<Record<LookupKind, { base: string; under: readonly string[]; ext: string }>> = {
  template: { base: GAME, under: ["object"], ext: ".tpf" },
  prop: { base: GAME, under: PROP_FOLDERS, ext: ".tpf" },
  lair: { base: `${GAME}/datatables/npc_lair`, under: ["."], ext: ".tab" },
  quest: { base: "dsrc/sku.0/sys.shared/compiled/game/datatables/questlist/quest", under: ["."], ext: ".tab" },
};

/**
 * awk: the rows whose name columns hold the text, at most `max`. `w` is the text in lower case and
 * `u` the same with _ for each space; `cols` the columns (the first is 1); `p` a prefix the first of
 * them must start with. Rows 1 and 2 are the column names and types.
 */
const MATCH =
  'BEGIN { n = split(cols, c, ",") } NR > 2 { if (p != "" && index($c[1], p) != 1) next; hit = (w == ""); for (i = 1; i <= n && !hit; i++) { v = tolower($c[i]); if (index(v, w) || index(v, u)) hit = 1 } if (hit) { print; if (++m >= max) exit } }';
/** awk: the row whose column `c` is exactly the name. */
const EXACT = "NR > 2 && $c == n { print; exit }";
/** awk: each experience type a skill asks for, once (skills.tab, column 13). */
const XP_SKILLS = 'NR > 2 && $13 != "" && !seen[$13]++ { print $13 }';
/** awk: each string constant of a script, once. */
const XP_CONSTANTS = '/public static final String [A-Z0-9_]+ = "/ && !seen[$2]++ { print $2 }';

/** A listing is kept for a day; one that could not be read is asked for again after a minute. */
const KEEP_MS = 24 * 60 * 60_000;
const RETRY_MS = 60_000;

export interface LookupDeps {
  /** An exec in the cluster container, as the game master has it (argv, never a shell string). */
  exec: (cmd: string[], opts: { allowFail?: boolean; timeoutMs?: number }, signal?: AbortSignal) => Promise<{ code: number; stdout: string }>;
  /** A path under the game's main folder, as the cluster container sees it. Unset: nothing can be read. */
  mainPath?: (relative: string) => string;
  /** The name check the tools use (names.ts): what `one` asks. */
  names: Pick<Names, "check">;
  loot?: Pick<ReturnType<typeof createLoot>, "search" | "one">;
  now?: () => number;
}

export interface Lookup {
  /** The rows of a kind that answer the text (empty: the first rows). Never throws. */
  search(kind: LookupKind, text: string, limit: number, signal?: AbortSignal): Promise<CatalogFound>;
  /** Does the game have this name? Saves nothing. Never throws. */
  one(kind: LookupKind, id: string, signal?: AbortSignal): Promise<CatalogVerdict>;
}

export function createLookup(d: LookupDeps): Lookup {
  const now = d.now ?? (() => Date.now());
  const lines = (stdout: string) => stdout.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l.trim());
  const kept = new Map<string, { at: number; rows: CatalogRow[] | undefined }>();

  /** A list read once and kept: undefined when it could not be read. */
  async function keep(key: string, read: () => Promise<CatalogRow[] | undefined>): Promise<CatalogRow[] | undefined> {
    const hit = kept.get(key);
    if (hit && now() - hit.at < (hit.rows ? KEEP_MS : RETRY_MS)) return hit.rows;
    const rows = await read().catch(() => undefined);
    kept.set(key, { at: now(), rows });
    return rows;
  }

  /** Every file of a kind's folders, as rows. */
  const files = (kind: LookupKind, at: (relative: string) => string, signal?: AbortSignal) =>
    keep(`files:${kind}`, async () => {
      const spec = FOLDERS[kind];
      if (!spec) return undefined;
      const base = at(spec.base);
      const r = await d.exec(["find", ...spec.under.map((u) => (u === "." ? base : `${base}/${u}`)), "-type", "f", "-name", `*${spec.ext}`], { allowFail: true, timeoutMs: 60_000 }, signal);
      const found = lines(r.stdout);
      // find answers 1 when one folder is missing and still lists the others: no file at all is "could not be read"
      if (!found.length) return undefined;
      const rows = found.flatMap((path) => fileRow(kind, path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path) ?? []);
      return rows.sort((a, b) => a.id.localeCompare(b.id));
    });

  /** The game's experience types as it has them now. */
  const xp = (at: (relative: string) => string, signal?: AbortSignal) =>
    keep("xp", async () => {
      const [skills, script] = NAME_SOURCES.xp;
      if (!skills || !("table" in skills) || !script || !("constants" in script)) return undefined;
      const a = await d.exec(["awk", "-F", "\t", XP_SKILLS, at(skills.table)], { allowFail: true }, signal);
      const b = await d.exec(["awk", "-F", '"', XP_CONSTANTS, at(script.constants)], { allowFail: true }, signal);
      if (a.code !== 0 && b.code !== 0) return undefined;
      const names = [...new Set([...lines(a.code === 0 ? a.stdout : ""), ...lines(b.code === 0 ? b.stdout : "")].map((n) => n.trim()))].filter((n) => /^[a-z0-9_]{1,40}$/.test(n) && !(NOT_XP_TYPES as readonly string[]).includes(n));
      return names.length ? names.sort().map((id) => ({ id, label: readable(id) })) : undefined;
    });

  /** The rows of a table that hold the text. Undefined: the table could not be read. */
  async function table(kind: LookupKind, text: string, at: (relative: string) => string, signal?: AbortSignal): Promise<CatalogRow[] | undefined> {
    const path = tableOf(kind);
    const spec = TABLE_ROWS[kind];
    if (!path || !spec) return undefined;
    const w = text.trim().toLowerCase();
    const r = await d.exec(
      ["awk", "-F", "\t", "-v", `w=${w}`, "-v", `u=${squash(w)}`, "-v", `cols=${spec.columns.map((c) => c + 1).join(",")}`, "-v", `p=${kind === "relic" ? "relic_" : ""}`, "-v", `max=${LOOKUP_READ_MAX}`, MATCH, at(path)],
      { allowFail: true },
      signal,
    );
    if (r.code !== 0) return undefined;
    return lines(r.stdout).flatMap((line) => spec.row(line.split("\t")) ?? []);
  }

  /** The row of one name the game has, for its label and second line. */
  async function rowOf(kind: LookupKind, name: string, signal?: AbortSignal): Promise<CatalogRow | undefined> {
    const at = d.mainPath;
    if (!at) return undefined;
    const path = tableOf(kind);
    const spec = TABLE_ROWS[kind];
    if (path && spec) {
      const r = await d.exec(["awk", "-F", "\t", "-v", `n=${name}`, "-v", `c=${(spec.columns[0] ?? 0) + 1}`, EXACT, at(path)], { allowFail: true }, signal);
      const line = lines(r.stdout)[0];
      return line ? spec.row(line.split("\t")) : undefined;
    }
    const rows = kind === "xp" ? await xp(at, signal) : FOLDERS[kind] ? await files(kind, at, signal) : undefined;
    return rows?.find((r) => r.id === name);
  }

  const lookup: Lookup = {
    async search(kind, text, limit, signal) {
      const q = text.trim();
      const max = Math.min(Math.max(1, Math.floor(limit) || 1), LOOKUP_LIMIT_MAX);
      const shipped = fixedRows(kind);
      // a text that is not a name's is never handed to a lookup: it finds nothing
      if (q && !LOOKUP_QUERY.test(q)) return { rows: [], more: false };
      const at = d.mainPath;
      try {
        let rows: CatalogRow[] | undefined;
        if (kind === "loot" && d.loot) return await d.loot.search(q, max, signal);
        if (kind === "mood") rows = shipped;
        else if (!at) rows = undefined;
        else if (kind === "xp") rows = await xp(at, signal);
        else if (FOLDERS[kind]) rows = await files(kind, at, signal);
        else rows = await table(kind, q, at, signal);
        if (rows) return ranked(rows, q, max);
      } catch {
        // the container is not there: said below
      }
      // a fixed list is still offered from what the service ships; the save checks the name when the game is back
      if (shipped) return { ...ranked(shipped, q, max), shipped: true };
      return { rows: [], more: false, problem: notAnswering(kind, at ? undefined : "this server does not say where the game's files are") };
    },

    async one(kind, id, signal) {
      const name = id.trim();
      if (!LOOKUP_ID.test(name)) return { state: "unknown", close: [] };
      if (kind === "loot" && d.loot) return d.loot.one(name, signal);
      const spec = LOOKUP_KINDS[kind];
      if (!("checks" in spec)) {
        const hit = fixedRows(kind)?.find((r) => r.id === name);
        return hit ? { state: "known", row: hit } : { state: "unchecked", why: `the game's data has no table of every ${spec.what}, so one outside the list cannot be checked` };
      }
      // an object that is placed is under the folders the world takes (packages/core/world.ts)
      if (kind === "prop" && !PROP_FOLDERS.some((folder) => name.startsWith(`${folder}/`))) return { state: "unknown", close: [] };
      const verdict = await d.names.check(spec.checks, name, signal);
      if (verdict.state === "unchecked") return { state: "unchecked", why: verdict.why };
      if (verdict.state === "unknown") return { state: "unknown", close: verdict.close };
      return { state: "known", row: (await rowOf(kind, name, signal).catch(() => undefined)) ?? { id: name, label: readable(name) } };
    },
  };
  return lookup;
}
