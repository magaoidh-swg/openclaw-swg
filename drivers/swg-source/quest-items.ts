/**
 * Which items a ground quest gives, asks for, counts or pays, read from the game's own quest tables
 * (issue #339). Support gives back a quest item only when this reader finds it is one: the read an
 * agent makes (`catalog kind=quest_item`) and the check of its grant (`questItem` in gm.ts) use the
 * same rule.
 *
 * What the game does with each kind of task row (SWG Source, script/quest/task/ground/):
 *
 * | Task | Columns | What the game does | Support gives it back |
 * |---|---|---|---|
 * | give_item, CREATE_ITEM=1 | ITEM_TO_GIVE | Puts the first item of the list into the inventory when the task starts (give_item.java:34-56) | Yes |
 * | give_item | ITEM_TO_GIVE | The player hands each item of the list to a character; the task counts them (give_item.java:79-101) | Yes: the quest cannot go on without it |
 * | retrieve_item and its kinds | SERVER_TEMPLATE, ITEM_NAME | The player uses an object in the world; the task only counts it (retrieve_item.java:57-97) | No: nothing is kept |
 * | destroy_multi_and_loot | LOOT_ITEM_NAME | A kill counts as a find; nothing is put in the inventory (destroy_multi_and_loot.java:76-100) | No: nothing is kept |
 * | reward | ITEM, WEAPON, ARMOR, LOOT_NAME | Paid when the task runs (reward.java:22-49) | No: a reward |
 * | the quest's own row (questlist) | QUEST_REWARD_*LOOT_NAME* | Paid when the quest is completed (groundquests.java:106-120) | No: a reward |
 *
 * An item a character's conversation gives is in that character's script, not in these tables: it is
 * not found here, and Support does not give it back.
 */

import { creditValue } from "../../packages/core/budget.js";

/** Where the ground quests' tables and their English strings are, under the game's main folder. */
export const QUEST_TASK_DIR = "dsrc/sku.0/sys.shared/compiled/game/datatables/questtask/quest";
export const QUEST_LIST_DIR = "dsrc/sku.0/sys.shared/compiled/game/datatables/questlist/quest";
export const QUEST_STRING_DIR = "serverdata/string/en/quest/ground";

/** A ground quest's name as the game and the quest tool write it: `speeder_quest` or `quest/speeder_quest`. */
export const QUEST_FILE = /^(?:quest\/)?([a-z0-9_]{1,100})$/;
/** A journal title an agent may look a quest up by: what a player reads in the journal. */
export const QUEST_TITLE = /^[A-Za-z0-9][A-Za-z0-9 '.,:!?&()-]{1,79}$/;
/** How many quests one title may lead to, and how many string files are read to find them. */
const TITLE_FILES_MAX = 6;
/** How many quests' tables naming an item are read to find whether one of them gives it. */
const ITEM_FILES_MAX = 200;
/** The line that starts each table when several are read at once: a character no table holds. */
const TABLE_MARK = "\u001e";

export type QuestItemUse = "given" | "handed" | "counted" | "reward";

/** One item a quest's tables name, and what the game does with it. */
export interface QuestItemLine {
  /** The task's number in the quest (0 is the first), or undefined for the quest's own reward. */
  task?: number;
  /** The task's kind, the last part of its script (give_item, retrieve_item, reward). */
  taskKind: string;
  use: QuestItemUse;
  /** A static item name or an object template. */
  name: string;
  count?: number;
  /** Whether support may give it back (one, after its plan is approved). */
  support: boolean;
}

/** The rows of a tab-separated table of the game: line 1 names the columns, line 2 gives their types. */
export function tableRows(text: string): Array<Record<string, string>> {
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  const head = (lines[0] ?? "").split("\t");
  if (head.length < 2) return [];
  return lines
    .slice(2)
    .filter((line) => line.trim())
    .map((line) => {
      const cells = line.split("\t");
      return Object.fromEntries(head.map((col, i) => [col, (cells[i] ?? "").trim()]));
    });
}

const SAFE_ITEM = /^[A-Za-z0-9_./:-]{3,200}$/;
const items = (cell: string | undefined): string[] => (cell ?? "").split(",").map((s) => s.trim()).filter((s) => SAFE_ITEM.test(s));
const countOf = (cell: string | undefined): number | undefined => {
  const n = Number(cell);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
const truthy = (cell: string | undefined) => cell === "1" || cell?.toLowerCase() === "true";

/** What a quest's task table says of items, row by row. */
export function taskItems(text: string): QuestItemLine[] {
  const out: QuestItemLine[] = [];
  tableRows(text).forEach((row, task) => {
    const taskKind = (row.ATTACH_SCRIPT ?? "").split(".").pop() ?? "";
    if (taskKind === "give_item") {
      const list = items(row.ITEM_TO_GIVE);
      const count = countOf(row.NUM_TO_GIVE);
      // give_item.java:34-56: with CREATE_ITEM the first item of the list is made in the inventory
      if (truthy(row.CREATE_ITEM) && list[0]) out.push({ task, taskKind, use: "given", name: list[0], support: true });
      for (const name of list) if (!out.some((l) => l.task === task && l.name === name)) out.push({ task, taskKind, use: "handed", name, ...(count ? { count } : {}), support: true });
    } else if (taskKind.startsWith("retrieve_item")) {
      for (const name of items(row.SERVER_TEMPLATE)) out.push({ task, taskKind, use: "counted", name, ...(countOf(row.NUM_REQUIRED) ? { count: countOf(row.NUM_REQUIRED) } : {}), support: false });
    } else if (taskKind === "reward") {
      for (const [col, num] of [["ITEM", "COUNT"], ["WEAPON", "COUNT_WEAPON"], ["ARMOR", "COUNT_ARMOR"], ["LOOT_NAME", "LOOT_COUNT"]] as const) {
        for (const name of items(row[col])) out.push({ task, taskKind, use: "reward", name, ...(countOf(row[num]) ? { count: countOf(row[num]) } : {}), support: false });
      }
    }
  });
  return out;
}

/** The rewards of a quest's own row of the quest list: paid when the quest is completed. */
export function listItems(text: string): QuestItemLine[] {
  const row = tableRows(text)[0];
  if (!row) return [];
  return Object.entries(row)
    .filter(([col, cell]) => /REWARD.*LOOT_NAME/.test(col) && cell)
    .flatMap(([col, cell]) => items(cell).map((name) => ({ taskKind: "quest", use: "reward" as const, name, ...(countOf(row[col.replace("NAME", "COUNT")]) ? { count: countOf(row[col.replace("NAME", "COUNT")]) } : {}), support: false })));
}

/** The game's table of what a quest pays in experience, by its level and tier (groundquests.java:1379). */
export const QUEST_XP_TABLE = "dsrc/sku.0/sys.shared/compiled/game/datatables/quest/quest_experience.tab";

/** One thing a quest pays, as the budgets count it (packages/core/budget.ts `GiftItem`). */
export interface PaidLine {
  kind: string;
  name?: string;
  amount: number;
}

function payoutRows(text: string, required: readonly string[]): Array<Record<string, string>> | undefined {
  const [header, types, ...body] = text.split(/\r?\n/);
  const columns = header?.split("\t") ?? [];
  const fieldTypes = types?.split("\t") ?? [];
  if (columns.some((c) => !/^[A-Za-z_][A-Za-z_0-9]*$/.test(c)) || new Set(columns).size !== columns.length ||
      required.some((c) => !columns.includes(c)) || fieldTypes.length !== columns.length ||
      fieldTypes.some((type) => !/^[a-zA-Z](?:\([^\r\n]*\))?(?:\[[^\r\n]*\])?$/.test(type))) return undefined;
  const rows = body.filter((line) => line.trim()).map((line) => line.split("\t"));
  // A short row could be a truncated read. Defaulted payout columns need the compiled table.
  if (rows.some((cells) => cells.length !== columns.length || fieldTypes.some((type, i) => type.includes("[") && !cells[i]?.trim() &&
    /(?:EXPERIENCE|LOOT|BANK_CREDITS|ALLOW_REPEATS|CREATE_ITEM|GRANT_QUEST|SIGNALS_ON_|REWARD|^(?:LEVEL|TIER|ITEM|WEAPON|ARMOR|COUNT))/.test(columns[i] ?? "")))) return undefined;
  return rows.map((cells) => Object.fromEntries(columns.map((c, i) => [c, (cells[i] ?? "").trim()])));
}

function payoutInteger(cell: string | undefined): number | undefined {
  if (!cell || !/^-?\d+$/.test(cell)) return undefined;
  const n = Number(cell);
  return n >= -2_147_483_648 && n <= 2_147_483_647 ? n : undefined;
}

/**
 * What a ground quest pays (#543), read from its tables as the game pays it: each reward task's row when that task runs
 * (reward.java:19-49: no level or tier, so its experience is the row's amount), and the quest's own row of the quest
 * list when it is completed (groundquests.java:1004-1070: its experience is the game's table for the quest's level and
 * tier, `xp`, unless the level is below 1 or the tier below 0; a tier of 0 pays none). Credits, experience (only with a
 * type, as the game pays it), items, weapons, armour, loot, one of the exclusive loot to choose, and a badge. A count of
 * -1 or none is counted as one. Faction standing and Galactic Civil War points have no budget value.
 * `unknown` names fields and script paths whose full payout requires a person's review.
 */
// These scripts only stage objectives, count progress, or clear their own quest. base_task.java:91-162
// handles their common quest grants and signals separately, from the task columns below.
const NO_TASK_PAYOUT = new Set([
  "assassinate", "clear_quest", "comm_player", "craft", "defend", "escort", "go_to_location", "nothing",
  "perform", "perform_action_on_npc", "retrieve_item", "show_message_box", "static_escort", "talk_to_npc",
  "timer", "wait_for_signal", "wait_for_tasks",
].map((name) => `quest.task.ground.${name}`));

export function questPayout(taskText: string, listText: string, xp?: (level: number, tier: number) => number | undefined): { paid: PaidLine[]; unknown: string[] } {
  const paid: PaidLine[] = [];
  const unknown: string[] = [];
  const tasks = payoutRows(taskText, ["ATTACH_SCRIPT"]);
  const list = payoutRows(listText, ["LEVEL", "TIER"]);
  if (!tasks?.length) unknown.push("its task table is empty or malformed");
  if (list?.length !== 1) unknown.push("its quest list needs one valid row");
  const whole = (row: Record<string, string>, col: string, required = false) => {
    const n = payoutInteger(row[col]);
    if (n === undefined && (required || row[col])) unknown.push(`the ${col} value is missing or invalid`);
    return n;
  };
  const line = (name: string, amount: number) => ({ kind: grantKind(name), name, amount });
  const readItems = (row: Record<string, string>, col: string) => {
    const names = (row[col] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (names.some((n) => !SAFE_ITEM.test(n))) unknown.push(`the ${col} item name is invalid`);
    return names.filter((n) => SAFE_ITEM.test(n));
  };
  const loot = (row: Record<string, string>, col: string, num: string) => readItems(row, col).map((name) => line(name, Math.max(1, whole(row, num) ?? 1)));
  const pays = (row: Record<string, string>, p: string, xpAmount: number | undefined) => {
    if (xpAmount && xpAmount > 0 && row[`${p}EXPERIENCE_TYPE`]) paid.push({ kind: "xp", name: row[`${p}EXPERIENCE_TYPE`], amount: xpAmount });
    const credits = whole(row, `${p}BANK_CREDITS`) ?? 0;
    if (credits > 0) paid.push({ kind: "credits", amount: credits });
    for (const [col, num] of [["ITEM", "COUNT"], ["WEAPON", "COUNT_WEAPON"], ["ARMOR", "COUNT_ARMOR"], ["LOOT_NAME", "LOOT_COUNT"], ["LOOT_NAME_2", "LOOT_COUNT_2"], ["LOOT_NAME_3", "LOOT_COUNT_3"]] as const) paid.push(...loot(row, p + col, p + num));
    const value = (g: PaidLine) => creditValue(g.kind, g.amount, g.name);
    const choice = Object.entries(row)
      .filter(([col, cell]) => col.startsWith(`${p}EXCLUSIVE_LOOT_NAME`) && cell)
      .flatMap(([col]) => loot(row, col, col.replace("NAME", "COUNT")))
      .sort((a, b) => value(b) - value(a))[0];
    if (choice) paid.push(choice);
    const badge = (row.REWARD_BADGE ?? "").trim();
    if (badge) paid.push({ kind: "badge", name: badge, amount: 1 });
  };
  for (const [i, row] of (tasks ?? []).entries()) {
    const task = row.ATTACH_SCRIPT;
    if (task === "quest.task.ground.reward") pays(row, "", whole(row, "EXPERIENCE_AMOUNT", !!row.EXPERIENCE_TYPE));
    else if (task === "quest.task.ground.destroy_multi" || task === "quest.task.ground.destroy_multi_and_loot") {
      // destroy_multi.java:117-126 deposits this column on completion.
      const credits = whole(row, "REWARD_CREDITS") ?? 0;
      if (credits > 0) paid.push({ kind: "credits", amount: credits });
      if (task.endsWith("_loot")) unknown.push(`task ${i + 1} uses a kill and loot script`);
    } else if (task === "quest.task.ground.give_item") {
      if (truthy(row.CREATE_ITEM)) {
        const [name] = readItems(row, "ITEM_TO_GIVE");
        if (name) paid.push(line(name, 1));
        else unknown.push(`task ${i + 1} creates an item it does not name`);
      } else if (row.CREATE_ITEM && row.CREATE_ITEM !== "0" && row.CREATE_ITEM.toLowerCase() !== "false") unknown.push(`task ${i + 1} has an invalid CREATE_ITEM value`);
    } else if (!NO_TASK_PAYOUT.has(task ?? "")) {
      unknown.push(`task ${i + 1}'s script ${task || "(missing)"} has no payout rule`);
    }
    for (const [key, cell] of Object.entries(row)) {
      // Display flags only decide whether to put the grant in chat (base_task.java).
      if (cell && /^(GRANT_QUEST_|SIGNALS_)/.test(key) && !key.endsWith("_SHOW_SYSTEM_MESSAGE")) {
        unknown.push(`task ${i + 1} can trigger another payout via ${key} (${cell})`);
      }
    }
    if (row.ALLOW_REPEATS && row.ALLOW_REPEATS !== "0" && row.ALLOW_REPEATS.toLowerCase() !== "false") unknown.push(`task ${i + 1} can repeat`);
  }
  const own = list?.[0];
  if (own) {
    let amount: number | undefined;
    if (own.QUEST_REWARD_EXPERIENCE_TYPE) {
      const level = whole(own, "LEVEL", true);
      const tier = whole(own, "TIER", true);
      if (level !== undefined && tier !== undefined) {
        amount = level < 1 || tier < 0 ? whole(own, "QUEST_REWARD_EXPERIENCE_AMOUNT", true)
          : tier === 0 ? 0 : xp?.(level, Math.min(6, tier));
        if (level >= 1 && tier > 0 && amount === undefined) unknown.push(`its experience is the game's table for level ${level}, tier ${tier}, which cannot be read`);
      }
    }
    if (own.CONDITIONAL_QUEST_GRANT_QUEST) unknown.push(`its conditional follow-on ${own.CONDITIONAL_QUEST_GRANT_QUEST} can pay`);
    if (Object.entries(own).some(([col, cell]) => cell && /^(?:QUEST_REWARD_)?GCW.*REWARD/.test(col))) unknown.push("it can pay faction-specific items");
    pays(own, "QUEST_REWARD_", amount);
  }
  return { paid, unknown };
}

/** The experience of the game's quest table at a level and a tier (1 to 6); undefined when that row is not there. */
export function questXp(text: string, level: number, tier: number): number | undefined {
  const column = `TIER_${tier}_EXPERIENCE`;
  const rows = payoutRows(text, ["LEVEL", column])?.filter((r) => payoutInteger(r.LEVEL) === level);
  const n = payoutInteger(rows?.[0]?.[column]);
  return rows?.length === 1 && n !== undefined && n >= 0 ? n : undefined;
}

/** The string reference of a quest's journal title, such as `@quest/ground/speeder_quest:journal_entry_title`. */
export function titleRef(listText: string): { file: string; key: string } | undefined {
  const m = /^@quest\/ground\/([a-z0-9_]+):([a-z0-9_]+)$/.exec(tableRows(listText)[0]?.JOURNAL_ENTRY_TITLE ?? "");
  return m ? { file: m[1] ?? "", key: m[2] ?? "" } : undefined;
}

/**
 * A string file of the game (.stf): the magic 0xABCD, a version byte, the next id, the count, then
 * each entry (id, crc, length, UTF-16 text), then each name (id, length, ASCII name). Its strings
 * by name; an empty map for a file that is not one.
 */
export function parseStf(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => (at + 4 <= bytes.byteLength ? view.getUint32(at, true) : -1);
  if (u32(0) !== 0xabcd) return out;
  const count = u32(9);
  if (count < 0 || count > 100_000) return out;
  let at = 13;
  const texts = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const id = u32(at);
    const length = u32(at + 8);
    at += 12;
    if (id < 0 || length < 0 || at + length * 2 > bytes.byteLength) return out;
    let text = "";
    for (let c = 0; c < length; c++) text += String.fromCharCode(view.getUint16(at + c * 2, true));
    texts.set(id, text);
    at += length * 2;
  }
  for (let i = 0; i < count; i++) {
    const id = u32(at);
    const length = u32(at + 4);
    at += 8;
    if (id < 0 || length < 0 || at + length > bytes.byteLength) return out;
    const name = String.fromCharCode(...bytes.subarray(at, at + length));
    at += length;
    const text = texts.get(id);
    if (text !== undefined) out.set(name, text);
  }
  return out;
}

/** A string file built from names and texts: the made-up game's, and the tests'. */
export function buildStf(strings: Record<string, string>): Uint8Array {
  const entries = Object.entries(strings);
  const parts: number[] = [];
  const u32 = (n: number) => parts.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  u32(0xabcd);
  parts.push(1);
  u32(entries.length + 1);
  u32(entries.length);
  entries.forEach(([, text], i) => {
    u32(i + 1);
    u32(0xffffffff);
    u32(text.length);
    for (const ch of text) parts.push(ch.charCodeAt(0) & 255, ch.charCodeAt(0) >>> 8);
  });
  entries.forEach(([name], i) => {
    u32(i + 1);
    u32(name.length);
    for (const ch of name) parts.push(ch.charCodeAt(0));
  });
  return Uint8Array.from(parts);
}

/**
 * A PCRE pattern (grep -P) that finds a title in a string file, whose text is UTF-16: each
 * character followed by a zero byte, case ignored. Undefined for a title that is not a plain one.
 */
export function titlePattern(title: string): string | undefined {
  const t = title.trim();
  if (!QUEST_TITLE.test(t)) return undefined;
  return `(?i)${[...t].map((ch) => `${/[A-Za-z0-9 ]/.test(ch) ? ch : `\\${ch}`}\\x00`).join("")}`;
}

/** How a grant of this item is written, for a plan's call. */
export const grantKind = (name: string) => (name.startsWith("object/") ? "template" : "static_item");

/** One line for an agent: what the game does with the item, and whether support gives it back. `tasks`: every task that does the same with it. */
export function itemLine(line: QuestItemLine, tasks: readonly number[] = line.task === undefined ? [] : [line.task]): string {
  const where = !tasks.length ? "when the quest is completed" : `${tasks.length > 1 ? "tasks" : "task"} ${tasks.join(", ")} (${line.taskKind})`;
  const n = line.count && line.count > 1 ? ` x${line.count}` : "";
  switch (line.use) {
    case "given":
      return `- ${where}: puts ${line.name} into the inventory when ${tasks.length > 1 ? "each" : "the task"} starts. A quest item: support may give it back, one (grant kind=${grantKind(line.name)} name=${line.name}).`;
    case "handed":
      return `- ${where}: the player hands in ${line.name}${n}. A quest item the quest needs: support may give it back, one (grant kind=${grantKind(line.name)} name=${line.name}).`;
    case "counted":
      return `- ${where}: the player finds ${line.name}${n} in the world and the journal counts it; nothing is kept, so nothing can be given back. A step that will not advance is fixed with quest (complete, or grant again).`;
    case "reward":
      return `- ${where}: pays ${line.name}${n} as a reward. Not a quest item: support does not give it back.`;
  }
}

/** Lines that say the same of the same item, one after the other, as one line with every task. */
function grouped(lines: readonly QuestItemLine[]): Array<{ line: QuestItemLine; tasks: number[] }> {
  const out: Array<{ line: QuestItemLine; tasks: number[] }> = [];
  for (const line of lines) {
    const last = out[out.length - 1];
    if (last && line.task !== undefined && last.line.task !== undefined && last.line.use === line.use && last.line.name === line.name && last.line.count === line.count && last.line.taskKind === line.taskKind) last.tasks.push(line.task);
    else out.push({ line, tasks: line.task === undefined ? [] : [line.task] });
  }
  return out;
}

/** The read's answer for one quest. */
export function questItemsText(quest: string, title: string | undefined, lines: readonly QuestItemLine[]): string {
  const head = `quest/${quest}${title ? ` ("${title}")` : ""}`;
  const back = [...new Set(lines.filter((l) => l.support).map((l) => l.name))];
  return [
    head,
    ...(lines.length ? grouped(lines).map(({ line, tasks }) => itemLine(line, tasks)) : ["- its tables name no item"]),
    back.length
      ? `Support may give back: ${back.join(", ")}; one, when the inventory does not hold it; the same item again to the same character within 30 days always waits for a person.`
      : "Support may give back: nothing of this quest. An item a character gave in conversation is in that character's script, not in these tables, and is not given back.",
  ].join("\n");
}

/** What the reader needs of the game: an exec in its container, and its main folder. */
export interface QuestItemsDeps {
  exec: (cmd: string[], opts: { allowFail?: boolean }, signal?: AbortSignal) => Promise<{ code: number; stdout: string; stderr?: string }>;
  mainPath?: (relative: string) => string;
}

export function createQuestItems(d: QuestItemsDeps) {
  const fileOf = (stdout: string): string[] => stdout.split("\n").map((l) => l.replace(/\r$/, "").trim()).filter(Boolean);
  const nameOf = (path: string) => path.split("/").pop()?.replace(/\.(tab|stf)$/, "") ?? "";

  async function read(path: string, signal?: AbortSignal): Promise<string | undefined> {
    const r = await d.exec(["cat", "--", path], { allowFail: true }, signal);
    return r.code === 0 ? r.stdout : undefined;
  }

  async function strings(file: string, signal?: AbortSignal): Promise<Map<string, string>> {
    if (!d.mainPath) return new Map();
    const r = await d.exec(["base64", "-w0", "--", d.mainPath(`${QUEST_STRING_DIR}/${file}.stf`)], { allowFail: true }, signal);
    return r.code === 0 ? parseStf(Uint8Array.from(Buffer.from(r.stdout.trim(), "base64"))) : new Map();
  }

  /** One quest by its file name: its items and its journal title, or undefined when the game has no such quest. */
  async function quest(name: string, signal?: AbortSignal): Promise<{ lines: QuestItemLine[]; title?: string } | undefined> {
    if (!d.mainPath) return undefined;
    const tasks = await read(d.mainPath(`${QUEST_TASK_DIR}/${name}.tab`), signal);
    if (tasks === undefined) return undefined;
    const list = (await read(d.mainPath(`${QUEST_LIST_DIR}/${name}.tab`), signal)) ?? "";
    const ref = titleRef(list);
    const title = ref ? (await strings(ref.file, signal)).get(ref.key) : undefined;
    return { lines: [...taskItems(tasks), ...listItems(list)], ...(title ? { title } : {}) };
  }

  /** The quests whose journal title is this one. */
  async function byTitle(title: string, signal?: AbortSignal): Promise<string[]> {
    const pattern = titlePattern(title);
    if (!pattern || !d.mainPath) return [];
    const found = await d.exec(["grep", "-rlaP", "-e", pattern, "--", d.mainPath(QUEST_STRING_DIR)], { allowFail: true }, signal);
    const want = title.trim().toLowerCase();
    const quests: string[] = [];
    for (const path of fileOf(found.stdout).slice(0, TITLE_FILES_MAX)) {
      const file = nameOf(path);
      for (const [key, text] of await strings(file, signal)) {
        if (text.trim().toLowerCase() !== want) continue;
        // the quest whose own row names this string as its journal title
        const ref = `@quest/ground/${file}:${key}`;
        const lists = await d.exec(["grep", "-rlF", "-e", ref, "--", d.mainPath(QUEST_LIST_DIR)], { allowFail: true }, signal);
        for (const list of fileOf(lists.stdout).slice(0, TITLE_FILES_MAX)) {
          const text2 = await read(list, signal);
          const r = text2 === undefined ? undefined : titleRef(text2);
          if (r && r.file === file && r.key === key && !quests.includes(nameOf(list))) quests.push(nameOf(list));
        }
      }
    }
    return quests;
  }

  return {
    /**
     * What a ground quest pays when it is completed and as its tasks run, read from its tables (#543). Undefined when the
     * game has no such quest, or its tables cannot be read.
     */
    async payout(name: string, signal?: AbortSignal): Promise<{ paid: PaidLine[]; unknown: string[] } | undefined> {
      if (!d.mainPath) return undefined;
      const tasks = await read(d.mainPath(`${QUEST_TASK_DIR}/${name}.tab`), signal);
      const list = await read(d.mainPath(`${QUEST_LIST_DIR}/${name}.tab`), signal);
      if (tasks === undefined || list === undefined) return undefined;
      // the experience table is read only for a quest that pays by its level and tier
      let byTier = false;
      const first = questPayout(tasks, list, () => {
        byTier = true;
        return undefined;
      });
      if (!byTier) return first;
      const table = await read(d.mainPath(QUEST_XP_TABLE), signal);
      return questPayout(tasks, list, (level, tier) => (table === undefined ? undefined : questXp(table, level, tier)));
    },

    /** The answer of `catalog kind=quest_item query=<quest name or journal title>`. */
    async lines(query: string, signal?: AbortSignal): Promise<string> {
      if (!d.mainPath) return "(this server cannot read the game's quest tables)";
      const q = query.trim();
      const file = QUEST_FILE.exec(q.toLowerCase())?.[1];
      if (file) {
        const one = await quest(file, signal);
        if (one) return questItemsText(file, one.title, one.lines);
      }
      if (!titlePattern(q)) return `(no ground quest is named ${q}: give its name as quest action=list shows it, such as quest/speeder_quest, or its title as the journal shows it)`;
      const named = await byTitle(q, signal);
      if (!named.length) return `(no ground quest is named or titled "${q}": give its name as quest action=list shows it, such as quest/speeder_quest, or its title exactly as the journal shows it)`;
      const out: string[] = [];
      for (const name of named) {
        const one = await quest(name, signal);
        if (one) out.push(questItemsText(name, one.title ?? q, one.lines));
      }
      return out.join("\n\n") || `(the quest titled "${q}" has no task table the game can read)`;
    },

    /**
     * Is this item one a ground quest puts into the inventory or asks the player to hand in? That is
     * what makes it a quest item for support. Undefined when the tables cannot be read.
     */
    async isQuestItem(name: string, signal?: AbortSignal): Promise<boolean | undefined> {
      const n = name.trim();
      if (!SAFE_ITEM.test(n) || n.length < 4) return false;
      if (!d.mainPath) return undefined;
      const found = await d.exec(["grep", "-rlwF", "-e", n, "--", d.mainPath(QUEST_TASK_DIR)], { allowFail: true }, signal);
      const files = fileOf(found.stdout);
      if (!files.length) return found.code === 1 ? false : undefined;
      // every table that names it, in one read: each starts with a line of its own that says which it is
      const all = await d.exec(["awk", `FNR==1{print "${TABLE_MARK}" FILENAME} {print}`, ...files.slice(0, ITEM_FILES_MAX)], { allowFail: true }, signal);
      const tables = all.stdout.split(`${TABLE_MARK}`).slice(1);
      if (!tables.length) return undefined;
      return tables.some((table) => taskItems(table.slice(table.indexOf("\n") + 1)).some((l) => l.support && l.name === n));
    },
  };
}
