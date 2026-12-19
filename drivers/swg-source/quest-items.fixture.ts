/**
 * The made-up game's ground quests, as their tables and string files are in the game's folders
 * (quest-items.ts reads them): what the tests and the scenarios' made-up game answer when the
 * service reads which items a quest gives. Every name is made up.
 */
import { buildStf, QUEST_LIST_DIR, QUEST_STRING_DIR, QUEST_TASK_DIR, QUEST_XP_TABLE } from "./quest-items.js";

import { RELIC_TABLE } from "./quest-xp.js";

const TASK_HEAD = ["ATTACH_SCRIPT", "JOURNAL_ENTRY_TITLE", "TASK_NAME", "SERVER_TEMPLATE", "NUM_REQUIRED", "ITEM_NAME", "ITEM_TO_GIVE", "NUM_TO_GIVE", "CREATE_ITEM", "DESTROY_ITEM", "ITEM", "COUNT", "LOOT_NAME", "LOOT_COUNT", "EXPERIENCE_TYPE", "EXPERIENCE_AMOUNT", "BANK_CREDITS"];
const LIST_HEAD = ["LEVEL", "TIER", "JOURNAL_ENTRY_TITLE", "QUEST_REWARD_EXPERIENCE_TYPE", "QUEST_REWARD_EXPERIENCE_AMOUNT", "QUEST_REWARD_BANK_CREDITS", "QUEST_REWARD_LOOT_NAME", "QUEST_REWARD_LOOT_COUNT", "QUEST_REWARD_EXCLUSIVE_LOOT_NAME", "QUEST_REWARD_EXCLUSIVE_LOOT_COUNT", "QUEST_REWARD_EXCLUSIVE_LOOT_NAME_2", "QUEST_REWARD_EXCLUSIVE_LOOT_COUNT_2"];

const table = (head: readonly string[], rows: ReadonlyArray<Record<string, string>>): string =>
  [head.join("\t"), head.map(() => "s").join("\t"), ...rows.map((row) => head.map((col) => row[col] ?? "").join("\t"))].map((line) => `${line}\r`).join("\n") + "\n";

export interface FakeQuest {
  title: string;
  tasks: ReadonlyArray<Record<string, string>>;
  rewards?: Record<string, string>;
}

/** The made-up game's ground quests, by name. */
export const FAKE_QUESTS: Record<string, FakeQuest> = {
  // a datapad the quest puts into the inventory, a terminal handed in, a medal as its reward
  lost_datapad: {
    title: "The Lost Datapad",
    tasks: [
      { ATTACH_SCRIPT: "quest.task.ground.comm_player", TASK_NAME: "call" },
      { ATTACH_SCRIPT: "quest.task.ground.give_item", TASK_NAME: "carry", ITEM_TO_GIVE: "item_quest_datapad", NUM_TO_GIVE: "1", CREATE_ITEM: "1", DESTROY_ITEM: "1" },
      { ATTACH_SCRIPT: "quest.task.ground.give_item", TASK_NAME: "hand_in", ITEM_TO_GIVE: "object/tangible/quest/quest_start/terminal.iff", NUM_TO_GIVE: "1" },
    ],
    rewards: { QUEST_REWARD_LOOT_NAME: "item_reward_medal_01", QUEST_REWARD_LOOT_COUNT: "1" },
  },
  // parts found in the world, only counted; a deed as its reward
  speeder_run: {
    title: "A Speeder Run",
    tasks: [
      { ATTACH_SCRIPT: "quest.task.ground.retrieve_item", TASK_NAME: "wiring", SERVER_TEMPLATE: "object/tangible/quest/speeder_wiring.iff", NUM_REQUIRED: "1", ITEM_NAME: "@quest/ground/speeder_run:task01_item_name" },
      { ATTACH_SCRIPT: "quest.task.ground.reward", TASK_NAME: "paid", ITEM: "item_deed_speeder_01", COUNT: "1" },
    ],
    rewards: { QUEST_REWARD_LOOT_NAME: "item_deed_speeder_01", QUEST_REWARD_LOOT_COUNT: "1" },
  },
  // a bounty: a reward task that pays credits as it runs, then the quest's own credits and experience by its level and
  // tier (the game's table, QUEST_XP), and one of two weapons to choose
  bounty_board: {
    title: "The Bounty Board",
    tasks: [
      { ATTACH_SCRIPT: "quest.task.ground.comm_player", TASK_NAME: "call" },
      { ATTACH_SCRIPT: "quest.task.ground.reward", TASK_NAME: "advance", BANK_CREDITS: "250" },
    ],
    rewards: { LEVEL: "12", TIER: "2", QUEST_REWARD_EXPERIENCE_TYPE: "quest_combat", QUEST_REWARD_BANK_CREDITS: "1000", QUEST_REWARD_EXCLUSIVE_LOOT_NAME: "weapon_pistol_01_01", QUEST_REWARD_EXCLUSIVE_LOOT_COUNT: "1", QUEST_REWARD_EXCLUSIVE_LOOT_NAME_2: "weapon_rifle_01_01", QUEST_REWARD_EXCLUSIVE_LOOT_COUNT_2: "1" },
  },
};

/** The made-up game's quest experience, by level and tier (datatables/quest/quest_experience.tab). */
export const QUEST_XP: ReadonlyArray<Record<string, string>> = [
  { LEVEL: "1", TIER_1_EXPERIENCE: "72" },
  { LEVEL: "10", TIER_1_EXPERIENCE: "111" },
  { LEVEL: "30", TIER_1_EXPERIENCE: "201" },
  { LEVEL: "90", TIER_1_EXPERIENCE: "501" },
  { LEVEL: "5", TIER_1_EXPERIENCE: "100", TIER_2_EXPERIENCE: "150", TIER_3_EXPERIENCE: "200", TIER_4_EXPERIENCE: "250", TIER_5_EXPERIENCE: "300", TIER_6_EXPERIENCE: "400" },
  { LEVEL: "12", TIER_1_EXPERIENCE: "300", TIER_2_EXPERIENCE: "450", TIER_3_EXPERIENCE: "600", TIER_4_EXPERIENCE: "750", TIER_5_EXPERIENCE: "900", TIER_6_EXPERIENCE: "1200" },
];
const XP_HEAD = ["LEVEL", "TIER_1_EXPERIENCE", "TIER_2_EXPERIENCE", "TIER_3_EXPERIENCE", "TIER_4_EXPERIENCE", "TIER_5_EXPERIENCE", "TIER_6_EXPERIENCE"];

/** Their files, by path under the game's main folder. */
export function fakeQuestFiles(quests: Record<string, FakeQuest> = FAKE_QUESTS): Map<string, string | Uint8Array> {
  const files = new Map<string, string | Uint8Array>();
  for (const [name, q] of Object.entries(quests)) {
    files.set(`${QUEST_TASK_DIR}/${name}.tab`, table(TASK_HEAD, q.tasks));
    files.set(`${QUEST_LIST_DIR}/${name}.tab`, table(LIST_HEAD, [{ LEVEL: "5", JOURNAL_ENTRY_TITLE: `@quest/ground/${name}:journal_entry_title`, ...q.rewards }]));
    files.set(`${QUEST_STRING_DIR}/${name}.stf`, buildStf({ journal_entry_title: q.title, journal_entry_description: `Something to do in ${q.title}.` }));
  }
  files.set(QUEST_XP_TABLE, table(XP_HEAD, QUEST_XP));
  files.set(RELIC_TABLE, table(["bookName", "collectionName", "slotName", "category2"], [
    { bookName: "saga_relic_book", collectionName: "saga_relic_destroy_multiple", slotName: "relic_destroy_tusken_raider", category2: "relic_data:30:0:0:0" },
    { collectionName: "saga_relic_comm_message", slotName: "relic_comm_message_box", category2: "relic_data:1:0:0:0" },
    { slotName: "relic_perform_named_message" },
    { slotName: "relic_comm_trandoshan_male", category2: "relic_data:1:0:0:0" },
    { collectionName: "saga_relic_goto_location", slotName: "relic_goto_global_generic", category2: "relic_data:10:0:0:0" },
    { slotName: "relic_goto_tatooine_jabba", category2: "relic_data:1:0:0:0" },
    { collectionName: "saga_relic_perform", slotName: "relic_perform_eisley_cantina", category2: "quest_data:5:0:0:0" },
    { slotName: "custom_cantina_set" },
    { slotName: "relic_perform_darklighter_estate" },
    { slotName: "relic_perform_kaadara_cantina" },
    { collectionName: "saga_relic_retrieve_item", slotName: "saga_test_retrieve_item_01" },
    { slotName: "custom_recovery" },
  ]));
  return files;
}

const textOf = (body: string | Uint8Array) => (typeof body === "string" ? body : Buffer.from(body).toString("latin1"));

/**
 * The made-up game's answer to an exec that reads the quest tables, or undefined when the command is
 * not one of those. `at` turns a path under the main folder into the container's path.
 */
export function answerQuestRead(cmd: readonly string[], at: (relative: string) => string, files = fakeQuestFiles()): { code: number; stdout: string; stderr?: string } | undefined {
  const byPath = new Map([...files].map(([path, body]) => [at(path), body]));
  const under = (dir: string) => [...byPath].filter(([path]) => path.startsWith(`${dir}/`));
  const list = (paths: string[]) => ({ code: paths.length ? 0 : 1, stdout: paths.map((p) => `${p}\n`).join("") });
  const [c0, c1] = cmd;
  if (c0 === "grep" && (c1 === "-rlwF" || c1 === "-rlF")) {
    const word = cmd[3] ?? "";
    const whole = (text: string) => (c1 === "-rlwF" ? new RegExp(`(^|[^A-Za-z0-9_])${word.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}($|[^A-Za-z0-9_])`).test(text) : text.includes(word));
    return list(under(cmd[5] ?? "").filter(([, body]) => whole(textOf(body))).map(([p]) => p));
  }
  if (c0 === "grep" && c1 === "-rlaP") {
    // a title in UTF-16, case ignored: the pattern is the title with a zero byte after each character (a text may start at an odd byte)
    const title = (cmd[3] ?? "").replace(/^\(\?i\)/, "").replace(/\\x00/g, "").replace(/\\(.)/g, "$1").toLowerCase();
    return list(under(cmd[5] ?? "").filter(([, body]) => typeof body !== "string" && [0, 1].some((skip) => Buffer.from(body.subarray(skip)).toString("utf16le").toLowerCase().includes(title))).map(([p]) => p));
  }
  if (c0 === "base64") {
    const body = byPath.get(cmd[3] ?? "");
    return body === undefined ? { code: 1, stdout: "", stderr: "base64: No such file or directory" } : { code: 0, stdout: Buffer.from(body).toString("base64") };
  }
  if (c0 === "cat" && (cmd[2] ?? "").endsWith(".tab") && [QUEST_TASK_DIR, QUEST_LIST_DIR, QUEST_XP_TABLE, RELIC_TABLE].some((dir) => (cmd[2] ?? "").includes(dir))) {
    const body = byPath.get(cmd[2] ?? "");
    return body === undefined ? { code: 1, stdout: "", stderr: "cat: No such file or directory" } : { code: 0, stdout: textOf(body) };
  }
  if (c0 === "awk" && (cmd[1] ?? "").startsWith("FNR==1{print")) {
    const mark = /print "(.)" FILENAME/.exec(cmd[1] ?? "")?.[1] ?? "";
    const out = cmd.slice(2).map((path) => {
      const body = byPath.get(path);
      return body === undefined ? "" : `${mark}${path}\n${textOf(body)}`;
    });
    return { code: 0, stdout: out.join("") };
  }
  return undefined;
}
