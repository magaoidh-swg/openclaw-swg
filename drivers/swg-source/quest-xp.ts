import { LEVEL_MAX } from "../../packages/core/budget.js";
import { questXp, tableRows, type QuestItemsDeps } from "./quest-items.js";

const TABLES = "dsrc/sku.0/sys.shared/compiled/game/datatables";
export const RELIC_TABLE = `${TABLES}/collection/collection.tab`;
export const XP_RATE_BODY = `
String multiplier = getConfigSetting("GameServer", "xpMultiplier");
String gcw = getConfigSetting("GameServer", "gcwXpBonus");
obj_id playerObject = isIdValid(self) && isPlayer(self) ? getPlayerObject(self) : null;
String override = !isIdValid(playerObject) ? "offline"
    : hasObjVar(playerObject, "xp_multiplier") ? "" + getIntObjVar(playerObject, "xp_multiplier") : "none";
return "xpRates=" + (multiplier == null ? "1" : multiplier) + "," + (gcw == null ? "15" : gcw) + "," + override;
`;

/** Operational fallback when a rate cannot be read. Custom servers should expose their actual rates. */
const UNREAD_MULTIPLIER = 20;
const STOCK_GCW_PERCENT = 15;
const STOCK_TIER_ONE_MAX = 501;

export interface XpRates {
  multiplier: number;
  gcwPercent: number;
}

export function xpRates(reply: string | undefined): XpRates | undefined {
  const match = /\bxpRates=(\d+),(\d+(?:\.\d+)?),(none|offline|-?\d+)\b/.exec(reply ?? "");
  if (!match) return undefined;
  return {
    multiplier: Math.max(Number(match[1]), match[3] === "offline" ? UNREAD_MULTIPLIER : Number(match[3]) || 0),
    gcwPercent: Number(match[2]),
  };
}
export const UNREAD_XP_RATES: XpRates = { multiplier: UNREAD_MULTIPLIER, gcwPercent: STOCK_GCW_PERCENT };

export interface Relic {
  type: string;
  level?: number;
  difficulty?: number;
}

/** Collection rows inherit their book and collection from the preceding named rows. */
export function chronicleRelics(text: string): Map<string, Relic> {
  const relics = new Map<string, Relic>();
  let book = "";
  let collection = "";
  for (const row of tableRows(text)) {
    if (row.bookName) book = row.bookName;
    if (row.collectionName) collection = row.collectionName;
    if (book !== "saga_relic_book" || !row.slotName) continue;
    const relic: Relic = { type: collection };
    relics.set(row.slotName, relic);
    const data = Object.entries(row).filter(([name, value]) => /^category\d+$/.test(name) && value.startsWith("relic_data"));
    if (data.length > 1) continue;
    const [, level, difficulty] = data[0]?.[1].split(":") ?? ["", "1", "0"];
    if (!level || !difficulty || !/^\d+$/.test(level) || !/^-?\d+$/.test(difficulty)) continue;
    const taskLevel = Number(level);
    if (taskLevel <= LEVEL_MAX) {
      relic.level = taskLevel;
      relic.difficulty = Math.max(0, Number(difficulty));
    }
  }
  return relics;
}

export type ChronicleXpTask = { relic?: unknown; count?: unknown; drop?: unknown; find?: unknown };

function weight(relic: Relic, task: ChronicleXpTask): number | undefined {
  if (relic.level === undefined || relic.difficulty === undefined) return undefined;
  const level = Math.min(5, Math.trunc(relic.level / 20) + 2);
  const count = typeof task.count === "number" ? task.count : 1;
  const large = count > 10 ? 3 : count > 4 ? 1 : 0;
  switch (relic.type) {
    case "saga_relic_comm_message": return 0;
    case "saga_relic_goto_location": return 0.5;
    case "saga_relic_perform": return level;
    case "saga_relic_craft_item": return (level + (count > 10 ? 5 : count > 6 ? 3 : count > 3 ? 1 : 0)) / 2;
    case "saga_relic_pvp_objective":
    case "saga_relic_retrieve_item": return (level + large) / 2;
    case "saga_relic_destroy_multiple":
    case "saga_relic_destroy_multiple_loot": {
      // getDestroyLootTaskWeight divides by dropRate / 100 using integer division first.
      // A drop rate under 100 gives positive infinity, narrowed to Integer.MAX_VALUE in Java.
      const weightedCount = relic.type.endsWith("_loot") && (task.drop ?? 50) !== 100 ? Infinity : count;
      const counter = relic.difficulty === 2 || weightedCount > 10 ? 2 : weightedCount > 4 ? 1 : 0;
      return (level + counter + relic.difficulty + 1) / 2;
    }
  }
}

// groundquests.java:1022-1035 checks combat before social, so quest_combat and quest_general
// take the combat path even though xp.java also lists them as social.
const SOCIAL_GROUND_XP = new Set(["music", "dance", "juggling", "entertainer", "imagedesigner", "quest_social"]);
export const groundXp = (base: number, type: string | undefined, rates: XpRates): number =>
  modifiedQuestXp(base, rates, SOCIAL_GROUND_XP.has(type ?? ""));

/**
 * The stock xp.java modifiers are at most 3.4 for social XP, 1.10 for species and 2.15 for the
 * two inspiration slots combined. Follow the float rounding and assume the player qualifies for GCW.
 */
function modifiedQuestXp(base: number, rates: XpRates, social: boolean): number {
  const floatProduct = (a: number, b: number) => Math.fround(Math.fround(a) * Math.fround(b));
  const style = social ? Math.round(floatProduct(base, 3.4)) : base;
  const species = Math.trunc(floatProduct(style, 1.10));
  const inspired = Math.round(floatProduct(species, 2.15));
  const scaled = inspired * rates.multiplier;
  return scaled + Math.trunc(floatProduct(scaled, Math.fround(Math.fround(rates.gcwPercent) / 100)));
}

/**
 * player_saga_quest.java:649-805 takes the highest relic level and computes each task's weight.
 * pgc_quests.java:857-1016 drops the lightest 0/1/2 tasks, then :1333-1369 clamps half of their
 * weight to 5..25 and halves XP for the creator (the bridge always uses the recipient's station).
 * groundquests.java:1379-1418 uses tier 1 at that relic level and can only cut it at completion.
 * The player can change levels before then, so count the full tier row. Native XP gains may
 * increase it afterwards (PlayerObject.cpp:782-877), then the native skill cap can only cut it.
 */
export function chronicleXp(tasks: readonly ChronicleXpTask[], relics: ReadonlyMap<string, Relic>, tierOne: (level: number | undefined) => number | undefined, rates: XpRates) {
  let level = 1;
  const weights: number[] = [];
  const unknown: string[] = [];
  for (const task of tasks) {
    const relic = relics.get(String(task.relic));
    const taskWeight = relic && weight(relic, task);
    if (relic?.level === undefined || taskWeight === undefined) {
      unknown.push(`the level or task weight of relic ${String(task.relic)}`);
      weights.push(50); // unknown weight can reach the game's 25x clamp
    } else {
      level = Math.max(level, relic.level);
      weights.push(taskWeight);
    }
  }
  const base = tierOne(unknown.length ? undefined : level);
  if (base === undefined) unknown.push("the game's tier-1 experience table");
  const offset = weights.length > 7 ? 2 : weights.length > 3 ? 1 : 0;
  const sum = weights.sort((a, b) => a - b).slice(offset).reduce((a, b) => a + b, 0);
  const xpWeight = Math.min(25, Math.max(5, sum / 2));
  const beforeStyle = Math.trunc(Math.trunc(Math.fround(Math.fround(base ?? STOCK_TIER_ONE_MAX) * xpWeight)) / 2);
  return { amount: modifiedQuestXp(beforeStyle, rates, true), unknown };
}

export async function readChronicleXpTables(d: QuestItemsDeps, signal?: AbortSignal) {
  const read = async (relative: string) => {
    if (!d.mainPath) return "";
    const r = await d.exec(["cat", "--", d.mainPath(relative)], { allowFail: true }, signal).catch(() => undefined);
    return r?.code === 0 ? r.stdout : "";
  };
  const [relics, experience] = await Promise.all([read(RELIC_TABLE), read(`${TABLES}/quest/quest_experience.tab`)]);
  return {
    relics: chronicleRelics(relics),
    tierOne: (level: number | undefined) => level === undefined
      ? Math.max(STOCK_TIER_ONE_MAX, ...tableRows(experience).map((row) => /^\d+$/.test(row.TIER_1_EXPERIENCE ?? "") ? Number(row.TIER_1_EXPERIENCE) : 0))
      : questXp(experience, level, 1),
  };
}
