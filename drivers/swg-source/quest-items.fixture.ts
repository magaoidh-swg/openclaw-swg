/**
 * The made-up game's ground quests, as their tables and string files are in the game's folders
 * (quest-items.ts reads them): what the tests and the scenarios' made-up game answer when the
 * service reads which items a quest gives. Every name is made up.
 */
import { buildStf, QUEST_LIST_DIR, QUEST_STRING_DIR, QUEST_TASK_DIR } from "./quest-items.js";

const TASK_HEAD = ["ATTACH_SCRIPT", "JOURNAL_ENTRY_TITLE", "TASK_NAME", "SERVER_TEMPLATE", "NUM_REQUIRED", "ITEM_NAME", "ITEM_TO_GIVE", "NUM_TO_GIVE", "CREATE_ITEM", "DESTROY_ITEM", "ITEM", "COUNT", "LOOT_NAME", "LOOT_COUNT"];
const LIST_HEAD = ["LEVEL", "JOURNAL_ENTRY_TITLE", "QUEST_REWARD_BANK_CREDITS", "QUEST_REWARD_LOOT_NAME", "QUEST_REWARD_LOOT_COUNT", "QUEST_REWARD_EXCLUSIVE_LOOT_NAME", "QUEST_REWARD_EXCLUSIVE_LOOT_COUNT"];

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
};

/** Their files, by path under the game's main folder. */
export function fakeQuestFiles(quests: Record<string, FakeQuest> = FAKE_QUESTS): Map<string, string | Uint8Array> {
  const files = new Map<string, string | Uint8Array>();
  for (const [name, q] of Object.entries(quests)) {
    files.set(`${QUEST_TASK_DIR}/${name}.tab`, table(TASK_HEAD, q.tasks));
    files.set(`${QUEST_LIST_DIR}/${name}.tab`, table(LIST_HEAD, [{ LEVEL: "5", JOURNAL_ENTRY_TITLE: `@quest/ground/${name}:journal_entry_title`, ...q.rewards }]));
    files.set(`${QUEST_STRING_DIR}/${name}.stf`, buildStf({ journal_entry_title: q.title, journal_entry_description: `Something to do in ${q.title}.` }));
  }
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
  if (c0 === "cat" && (cmd[2] ?? "").endsWith(".tab") && [QUEST_TASK_DIR, QUEST_LIST_DIR].some((dir) => (cmd[2] ?? "").includes(dir))) {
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
