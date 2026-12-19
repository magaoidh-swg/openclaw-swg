/**
 * Names checked against the running game before a tool sends anything.
 *
 *   a tool is called → what it names (TOOL_NAMES) → each name looked up in the game's own tables
 *     → the game has it: the tool goes on
 *     → the game does not: refused, with close names, and nothing is sent
 *     → nobody could ask (the game is down, a table cannot be read): the tool goes on, and its
 *       result says which names were not checked
 *
 * The check of a playable story (verifyPlan in gm.ts) asks here too, so there is one lookup. The
 * rules that need no game are in packages/core/names.ts. A place is not a name: placecheck.ts.
 */
import { createNameCache, distinct, NAME_CLOSE_MAX, NAME_SAFE, nameWord, rewardRefs, uncheckedNote, unknownSentence, worldRefs, type NameKind, type NameRef, type NameVerdict } from "../../packages/core/names.js";
import { FIND_TARGET } from "./bridge.js";
import { LOOT_TABLES } from "./loot.js";
import { Refusal } from "./parse.js";
import { CHOICE_TARGET, MESSAGE_TARGET, NOTICE_TARGET, REHEARSAL_TARGET, SCENE_TARGET } from "./storyrun.js";

const GAME = "dsrc/sku.0/sys.server/compiled/game";
const SHARED = "dsrc/sku.0/sys.shared/compiled/game";

/** Where a kind's names are, under the game's main folder. */
type Source =
  /** A column of a tab-separated table (the first column is 1). */
  | { table: string; column: number }
  /** The string constants of a script: `public static final String X = "name";`. */
  | { constants: string }
  /** One file for each name: `<folder>/<name><ext>`. A name with folders in it has them under `folder`. */
  | { folder: string; ext: string; strip?: RegExp; shown: string };

const COLLECTION = `${SHARED}/datatables/collection/collection.tab`;
const SKILLS = `${SHARED}/datatables/skill/skills.tab`;

/** A name is known when any of its kind's sources has it. */
export const NAME_SOURCES: Record<NameKind, readonly Source[]> = {
  creature: [{ table: `${GAME}/datatables/mob/creatures.tab`, column: 1 }],
  item: [{ table: `${GAME}/datatables/item/master_item/master_item.tab`, column: 1 }],
  buff: [{ table: `${SHARED}/datatables/buff/buff.tab`, column: 1 }],
  skill: [{ table: SKILLS, column: 1 }],
  // an xp type is one a skill asks for (the XP_TYPE column), or one the game's own scripts name (quest_combat, prestige_pilot)
  xp: [{ table: SKILLS, column: 13 }, { constants: `${GAME}/script/library/xp.java` }],
  relic: [{ table: COLLECTION, column: 4 }],
  slot: [{ table: COLLECTION, column: 4 }],
  badge: [{ table: COLLECTION, column: 4 }],
  collection: [{ table: COLLECTION, column: 3 }],
  quest: [{ folder: `${SHARED}/datatables/questlist/quest`, ext: ".tab", shown: "" }],
  template: [{ folder: GAME, ext: ".tpf", strip: /\.iff$/, shown: ".iff" }],
  // a lair type is a table of datatables/npc_lair/, as the lair's own script opens it (npc_lair.java:96-97)
  lair: [{ folder: `${GAME}/datatables/npc_lair`, ext: ".tab", shown: "" }],
  loot: [], // Names are reviewed table/column pairs. The grant checks live data after looking for a pending result.
};

/** awk: is the name in that column (exit 0), or not (exit 1). Anything else: the table could not be read. Rows 1 and 2 are the column names and types. */
const HAS = "BEGIN{f=1} NR>2 && $c==n{f=0; exit} END{exit f}";
/** awk: the first names in that column that hold the word, each once. */
const LIKE = `NR>2 && index(tolower($c), w) && !seen[$c]++ && n < ${NAME_CLOSE_MAX} { print $c; n++ }`;
/** The same two for a script's constants: the name is the first thing in quotes on its line. */
const CONSTANT = "/public static final String [A-Z0-9_]+ = \"/";
const HAS_CONSTANT = `BEGIN{f=1} ${CONSTANT} && $2==n{f=0; exit} END{exit f}`;
const LIKE_CONSTANT = `${CONSTANT} && index(tolower($2), w) && !seen[$2]++ && n <${NAME_CLOSE_MAX} { print $2; n++ }`;

export interface NamesDeps {
  /** An exec in the cluster container, as the game master has it. */
  exec: (cmd: string[], opts: { allowFail?: boolean }, signal?: AbortSignal) => Promise<{ code: number; stdout: string }>;
  /** A path under the game's main folder, as the cluster container sees it. Unset: nothing can be looked up. */
  mainPath?: (relative: string) => string;
  now?: () => number;
}

export interface Names {
  /** Does the game have this name? Kept for a few minutes. Never throws. */
  check(kind: NameKind, name: string, signal?: AbortSignal): Promise<NameVerdict>;
  /** What is wrong with each name the game does not have, one sentence each. A name nobody could check is not a problem. */
  problems(refs: readonly NameRef[], signal?: AbortSignal): Promise<string[]>;
  /**
   * Before a tool sends anything: refuses when the game does not have one of the names. Returns the
   * line for the tool's result about names nobody could check, or "" when every name was checked.
   */
  need(refs: readonly NameRef[], signal?: AbortSignal): Promise<string>;
}

export function createNames(d: NamesDeps): Names {
  const cache = createNameCache(d.now ?? (() => Date.now()));
  const lines = (stdout: string) => stdout.split("\n").map((l) => l.replace(/\r$/, "").trim()).filter(Boolean);

  /** One source's answer: true, false, or undefined when it could not be read. */
  async function has(source: Source, name: string, at: (relative: string) => string, signal?: AbortSignal): Promise<boolean | undefined> {
    let cmd: string[];
    if ("table" in source) cmd = ["awk", "-F", "\t", "-v", `n=${name}`, "-v", `c=${source.column}`, HAS, at(source.table)];
    else if ("constants" in source) cmd = ["awk", "-F", '"', "-v", `n=${name}`, HAS_CONSTANT, at(source.constants)];
    else cmd = ["test", "-f", at(`${source.folder}/${source.strip ? name.replace(source.strip, "") : name}${source.ext}`)];
    const r = await d.exec(cmd, { allowFail: true }, signal);
    return r.code === 0 ? true : r.code === 1 ? false : undefined;
  }

  /** The names of one source that hold the word. */
  async function like(source: Source, name: string, word: string, at: (relative: string) => string, signal?: AbortSignal): Promise<string[]> {
    if ("table" in source) return lines((await d.exec(["awk", "-F", "\t", "-v", `w=${word}`, "-v", `c=${source.column}`, LIKE, at(source.table)], { allowFail: true }, signal)).stdout);
    if ("constants" in source) return lines((await d.exec(["awk", "-F", '"', "-v", `w=${word}`, LIKE_CONSTANT, at(source.constants)], { allowFail: true }, signal)).stdout);
    // the files beside the one that is missing
    const inside = name.includes("/") ? name.slice(0, name.lastIndexOf("/") + 1) : "";
    const r = await d.exec(["ls", at(`${source.folder}/${inside}`)], { allowFail: true }, signal);
    if (r.code !== 0) return [];
    return lines(r.stdout)
      .filter((file) => file.endsWith(source.ext) && file.toLowerCase().includes(word))
      .map((file) => `${inside}${file.slice(0, -source.ext.length)}${source.shown}`);
  }

  async function look(kind: NameKind, name: string, signal?: AbortSignal): Promise<NameVerdict> {
    if (kind === "loot") {
      return (LOOT_TABLES as readonly string[]).includes(name) ? { state: "known" } : { state: "unknown", close: [] };
    }
    const at = d.mainPath;
    if (!at) return { state: "unchecked", why: "this server cannot read the game's tables" };
    // never hand a lookup anything but a plain name: the tool's own check says what is wrong with the rest
    if (!NAME_SAFE.test(name) || name.includes("..") || ((kind === "template" || kind === "quest") && name.startsWith("/"))) return { state: "unchecked", why: "not a name that can be looked up" };
    const sources = NAME_SOURCES[kind];
    const answers = await Promise.all(sources.map((source) => has(source, name, at, signal)));
    if (answers.includes(true)) return { state: "known" };
    if (answers.includes(undefined)) return { state: "unchecked", why: "the game's tables could not be read" };
    const word = nameWord(kind, name);
    if (!word) return { state: "unknown", close: [] };
    const close = (await Promise.all(sources.map((source) => like(source, name, word, at, signal).catch(() => [])))).flat();
    return { state: "unknown", word, close: [...new Set(close)].slice(0, NAME_CLOSE_MAX) };
  }

  const names: Names = {
    async check(kind, name, signal) {
      const kept = cache.get(kind, name);
      if (kept) return kept;
      let verdict: NameVerdict;
      try {
        verdict = await look(kind, name, signal);
      } catch (e) {
        // the game is down, or the container is not there: the tool's own call says so
        verdict = { state: "unchecked", why: `the game could not be asked (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})` };
      }
      cache.set(kind, name, verdict);
      return verdict;
    },

    async problems(refs, signal) {
      const asked = distinct(refs);
      const verdicts = await Promise.all(asked.map((ref) => names.check(ref.kind, ref.name, signal)));
      return asked.flatMap((ref, i) => {
        const verdict = verdicts[i];
        return verdict?.state === "unknown" ? [unknownSentence(ref, verdict)] : [];
      });
    },

    async need(refs, signal) {
      const asked = distinct(refs);
      if (!asked.length) return "";
      const verdicts = await Promise.all(asked.map((ref) => names.check(ref.kind, ref.name, signal)));
      const wrong: string[] = [];
      const unchecked: Array<{ ref: NameRef; why: string }> = [];
      asked.forEach((ref, i) => {
        const verdict = verdicts[i];
        if (verdict?.state === "unknown") wrong.push(unknownSentence(ref, verdict));
        else if (verdict?.state === "unchecked") unchecked.push({ ref, why: verdict.why });
      });
      if (wrong.length) throw new Refusal(`${wrong.join(" ")} Nothing was sent to the game.`);
      return uncheckedNote(unchecked);
    },
  };
  return names;
}

// ---------------------------------------------------------------- what each tool names

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const record = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const one = (kind: NameKind, name: string): NameRef[] => (name ? [{ kind, name }] : []);

const GRANT_KIND: Record<string, NameKind> = { skill: "skill", xp: "xp", buff: "buff", badge: "badge", loot: "loot" };

/** Targets of tasks only this server completes: a find, a scene, a choice, a plain message, a notice, and the task that holds a whole rehearsal's quest open (never completed). No creature has these names. */
const RUNNER_TARGETS: ReadonlySet<string> = new Set([FIND_TARGET, SCENE_TARGET, CHOICE_TARGET, MESSAGE_TARGET, NOTICE_TARGET, REHEARSAL_TARGET]);

/** What a chronicle names, with every quest that follows it: each task's relic and target, and what it pays. */
export function chronicleRefs(p: Record<string, unknown>, depth = 0): NameRef[] {
  const refs: NameRef[] = [];
  for (const raw of Array.isArray(p.tasks) ? p.tasks : []) {
    const task = record(raw);
    if (!task) continue;
    // a find task takes no relic: the tool gives it its own
    if (task.find !== true && text(task.relic)) refs.push({ kind: "relic", name: text(task.relic) });
    const target = text(task.target);
    // the targets the story runner uses for the tasks it completes itself are not creatures
    if (task.find !== true && target && !RUNNER_TARGETS.has(target)) refs.push({ kind: "creature", name: target });
  }
  refs.push(...rewardRefs(p.rewards), ...rewardRefs(p.choose));
  const then = record(p.then);
  if (then && depth < 8) refs.push(...chronicleRefs(then, depth + 1));
  return refs;
}

/**
 * What each tool of the game master names, read from its arguments as they arrive. Keyed by the
 * game master's function for the tool. A function reads only what is shaped like a name: an
 * argument that is not is left to the tool's own refusal, which says what it should be.
 */
export const TOOL_NAMES: Record<string, (p: Record<string, unknown>) => NameRef[]> = {
  grant: (p) => (typeof p.kind === "string" && GRANT_KIND[p.kind] ? one(GRANT_KIND[p.kind] as NameKind, text(p.name)) : []),
  spawn: (p) => one("creature", text(p.mobile)),
  scene: (p) => one("creature", text(p.mobile)),
  chronicle: (p) => (p.action === "create" ? chronicleRefs(p) : []),
  world: (p) => (p.action === "place" && p.kind !== "object" ? worldRefs(p) : []),
  quest: (p) => (p.action === "list" || typeof p.action !== "string" ? [] : one("quest", text(p.name).toLowerCase().replace(/^quest\//, ""))),
  badge: (p) => one("badge", text(p.name)),
  collection: (p) => one(p.action === "status" ? "collection" : "slot", text(p.name)),
  narrate: (p) => (p.how === "comm" ? one("template", text(p.portrait)) : []),
};

/** A function of the game master: its arguments and an abort signal, and whatever else it takes (who gives, what it counts against). */
type ToolFn = (p: Record<string, unknown>, signal?: AbortSignal, ...more: unknown[]) => Promise<string>;

/**
 * Puts the check in front of every function of the game master that names game data: the names
 * are looked up before the function runs, so a refusal comes before a guard parks the call for a
 * person and before anything reaches the game. What could not be checked is added to the result.
 * The story runner calls the same functions, so a step it sets up is checked too (from the kept
 * answers, when the story was checked as a draft a few minutes ago).
 */
export function guardNames(api: object, names: Names): void {
  const fns = api as Record<string, unknown>;
  for (const [fn, refsOf] of Object.entries(TOOL_NAMES)) {
    const inner = fns[fn];
    if (typeof inner !== "function") continue;
    const run = inner as ToolFn;
    const guarded: ToolFn = async (p, signal, ...more) => {
      const note = await names.need(refsOf(p), signal);
      const out = await run.call(api, p, signal, ...more);
      return note ? `${out}\n${note}` : out;
    };
    fns[fn] = guarded;
  }
}

