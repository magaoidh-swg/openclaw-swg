import { describe, expect, it } from "vitest";
import { answerQuestRead, FAKE_QUESTS, fakeQuestFiles } from "./quest-items.fixture.js";
import { readFileSync } from "node:fs";
import { buildStf, createQuestItems, listItems, parseStf, QUEST_LIST_DIR, QUEST_TASK_DIR, QUEST_XP_TABLE, questPayout, questXp, taskItems, titlePattern } from "./quest-items.js";

const at = (relative: string) => `/swg-main/${relative}`;
const files = fakeQuestFiles();
const text = (path: string) => String(files.get(path));

/** The reader against the made-up game's quest tables, with every command it sent. */
function reader(broken?: (cmd: string[]) => boolean) {
  const sent: string[][] = [];
  const q = createQuestItems({
    mainPath: at,
    exec: async (cmd) => {
      sent.push(cmd);
      if (broken?.(cmd)) return { code: 2, stdout: "", stderr: "Permission denied" };
      return answerQuestRead(cmd, at) ?? { code: 2, stdout: "", stderr: `the made-up game does not answer ${cmd[0]}` };
    },
  });
  return { q, sent };
}

describe("a quest's items, from its tables", () => {
  it("tells what each task does with an item, and which support may give back", () => {
    expect(taskItems(text(`${QUEST_TASK_DIR}/lost_datapad.tab`))).toEqual([
      { task: 1, taskKind: "give_item", use: "given", name: "item_quest_datapad", support: true },
      { task: 2, taskKind: "give_item", use: "handed", name: "object/tangible/quest/quest_start/terminal.iff", count: 1, support: true },
    ]);
    // the world's object is only counted (retrieve_item.java), and a reward task pays
    expect(taskItems(text(`${QUEST_TASK_DIR}/speeder_run.tab`))).toEqual([
      { task: 0, taskKind: "retrieve_item", use: "counted", name: "object/tangible/quest/speeder_wiring.iff", count: 1, support: false },
      { task: 1, taskKind: "reward", use: "reward", name: "item_deed_speeder_01", count: 1, support: false },
    ]);
    expect(listItems(text(`${QUEST_LIST_DIR}/lost_datapad.tab`))).toEqual([{ taskKind: "quest", use: "reward", name: "item_reward_medal_01", count: 1, support: false }]);
  });

  it("reads the game's string files", () => {
    const strings = parseStf(buildStf({ journal_entry_title: "A Speeder Run", task01_item_name: "Wiring" }));
    expect(Object.fromEntries(strings)).toEqual({ journal_entry_title: "A Speeder Run", task01_item_name: "Wiring" });
    expect(parseStf(Uint8Array.from([1, 2, 3])).size).toBe(0);
  });

  it("finds a title in UTF-16 with a pattern of plain characters only", () => {
    expect(titlePattern("A Speeder For Me")).toBe("(?i)A\\x00 \\x00S\\x00p\\x00e\\x00e\\x00d\\x00e\\x00r\\x00 \\x00F\\x00o\\x00r\\x00 \\x00M\\x00e\\x00");
    expect(titlePattern("Who's there?")).toContain("\\'\\x00s");
    expect(titlePattern("$(rm -rf /)")).toBeUndefined();
    expect(titlePattern("a\nb")).toBeUndefined();
  });

  it("answers by the quest's name, as the journal names it, with its title", async () => {
    const { q } = reader();
    const out = await q.lines("quest/lost_datapad");
    expect(out).toContain('quest/lost_datapad ("The Lost Datapad")');
    expect(out).toContain("task 1 (give_item): puts item_quest_datapad into the inventory when the task starts. A quest item: support may give it back, one (grant kind=static_item name=item_quest_datapad).");
    expect(out).toContain("grant kind=template name=object/tangible/quest/quest_start/terminal.iff");
    expect(out).toContain("when the quest is completed: pays item_reward_medal_01 as a reward. Not a quest item");
    expect(out).toContain("Support may give back: item_quest_datapad, object/tangible/quest/quest_start/terminal.iff;");
  });

  it("answers by the title a player gives, and says when nothing can be given back", async () => {
    const { q, sent } = reader();
    const out = await q.lines("a speeder run");
    expect(out).toContain('quest/speeder_run ("A Speeder Run")');
    expect(out).toContain("finds object/tangible/quest/speeder_wiring.iff in the world and the journal counts it; nothing is kept");
    expect(out).toContain("Support may give back: nothing of this quest.");
    // the title is looked for in the strings, and its quest is the one whose row names that string
    expect(sent.some((cmd) => cmd[0] === "grep" && cmd[1] === "-rlaP")).toBe(true);
    expect(sent.some((cmd) => cmd[0] === "grep" && cmd[1] === "-rlF" && cmd[3] === "@quest/ground/speeder_run:journal_entry_title")).toBe(true);
  });

  it("says what to give when no quest has that name or title", async () => {
    const { q } = reader();
    expect(await q.lines("The Missing Quest")).toContain('(no ground quest is named or titled "The Missing Quest"');
    expect(await q.lines("rm -rf $(x)")).toContain("(no ground quest is named rm -rf $(x)");
  });

  it("holds support's grant to what a quest's task gives or asks for", async () => {
    const { q } = reader();
    expect(await q.isQuestItem("item_quest_datapad")).toBe(true);
    expect(await q.isQuestItem("object/tangible/quest/quest_start/terminal.iff")).toBe(true);
    // a reward, something only counted, and a name no quest has
    expect(await q.isQuestItem("item_reward_medal_01")).toBe(false);
    expect(await q.isQuestItem("item_deed_speeder_01")).toBe(false);
    expect(await q.isQuestItem("object/tangible/quest/speeder_wiring.iff")).toBe(false);
    expect(await q.isQuestItem("weapon_rifle_02_01")).toBe(false);
    // a part of a name is not the name
    expect(await q.isQuestItem("item_quest")).toBe(false);
  });

  it("is not sure when the tables cannot be read, so that an unknown is refused", async () => {
    expect(await reader((cmd) => cmd[0] === "grep").q.isQuestItem("item_quest_datapad")).toBeUndefined();
    expect(await reader((cmd) => cmd[0] === "awk").q.isQuestItem("item_quest_datapad")).toBeUndefined();
    expect(await createQuestItems({ exec: async () => ({ code: 0, stdout: "" }) }).isQuestItem("item_quest_datapad")).toBeUndefined();
  });

  it("keeps the made-up game's quests made up", () => {
    expect(Object.keys(FAKE_QUESTS)).toEqual(["lost_datapad", "speeder_run", "bounty_board"]);
  });
});

describe("what a quest pays, from its tables (#543)", () => {
  it("reads the payout for ordinary stock task tables while flagging follow-on effects", () => {
    // A projection of stock questtask/quest tables onto the columns that can affect admission.
    const sample = JSON.parse(readFileSync(new URL("./fixtures/stock-quest-tasks.json", import.meta.url), "utf8")) as Record<string, [string[], string[][]]>;
    const list = "LEVEL\tTIER\ni\ti\n1\t0\n";
    const pass = Object.entries(sample).filter(([, [cols, rows]]) => !questPayout(
      [cols, cols.map(() => "s"), ...rows].map((row) => row.join("\t")).join("\n"), list,
    ).unknown.length);
    expect(Object.keys(sample)).toHaveLength(14);
    expect(pass).toHaveLength(8);
    for (const script of ["retrieve_item_on_item_spawned", "retrieve_item_on_item_inventory"]) {
      expect(questPayout(`ATTACH_SCRIPT\tTASK_NAME\ns\ts\nquest.task.ground.${script}\ttask1\n`, list).unknown).toHaveLength(1);
    }
    expect(questPayout("ATTACH_SCRIPT\tREWARD_CREDITS\ns\ti\nquest.task.ground.destroy_multi\t750\n", list)).toEqual({
      paid: [{ kind: "credits", amount: 750 }], unknown: [],
    });
  });

  const tab = (head: string[], rows: string[][]) => [head.join("\t"), head.map(() => "s").join("\t"), ...rows.map((r) => r.join("\t"))].join("\n");
  const xp = (level: number, tier: number) => questXp(text(QUEST_XP_TABLE), level, tier);

  it("counts a reward task as it runs and the quest's own row when it completes: credits, experience by level and tier, items, one exclusive choice", () => {
    expect(questPayout(text(`${QUEST_TASK_DIR}/bounty_board.tab`), text(`${QUEST_LIST_DIR}/bounty_board.tab`), xp)).toEqual({
      paid: [
        { kind: "credits", amount: 250 },
        { kind: "xp", name: "quest_combat", amount: 450 },
        { kind: "credits", amount: 1000 },
        { kind: "static_item", name: "weapon_pistol_01_01", amount: 1 },
      ],
      unknown: [],
    });
    // the loot a quest pays, and a reward task's item
    expect(questPayout(text(`${QUEST_TASK_DIR}/lost_datapad.tab`), text(`${QUEST_LIST_DIR}/lost_datapad.tab`), xp).paid).toEqual([
      { kind: "static_item", name: "item_quest_datapad", amount: 1 }, { kind: "static_item", name: "item_reward_medal_01", amount: 1 },
    ]);
    expect(questPayout(text(`${QUEST_TASK_DIR}/speeder_run.tab`), text(`${QUEST_LIST_DIR}/speeder_run.tab`), xp).paid).toEqual([
      { kind: "static_item", name: "item_deed_speeder_01", amount: 1 },
      { kind: "static_item", name: "item_deed_speeder_01", amount: 1 },
    ]);
  });

  it("says what it cannot read, and pays the row's own experience where the game does, none at tier 0, and none without a type", () => {
    const tasks = tab(["ATTACH_SCRIPT"], [["quest.task.ground.comm_player"]]);
    const list = (level: string, tier: string, type = "quest_combat") => tab(["LEVEL", "TIER", "QUEST_REWARD_EXPERIENCE_TYPE", "QUEST_REWARD_EXPERIENCE_AMOUNT", "QUEST_REWARD_REWARD_BADGE", "REWARD_BADGE"], [[level, tier, type, "75", "", "bdg_made_up"]]);
    expect(questPayout(tasks, list("12", "4"), () => undefined)).toEqual({ paid: [{ kind: "badge", name: "bdg_made_up", amount: 1 }], unknown: ["its experience is the game's table for level 12, tier 4, which cannot be read"] });
    expect(questPayout(tasks, list("0", "4"), xp).paid).toContainEqual({ kind: "xp", name: "quest_combat", amount: 75 });
    expect(questPayout(tasks, list("12", "-1"), xp).paid).toContainEqual({ kind: "xp", name: "quest_combat", amount: 75 });
    expect(questPayout(tasks, list("12", "0"), xp).paid.filter((p) => p.kind === "xp")).toEqual([]);
    expect(questPayout(tasks, list("12", "9"), xp).paid).toContainEqual({ kind: "xp", name: "quest_combat", amount: 1200 });
    expect(questPayout(tasks, list("12", "2", ""), xp).paid.filter((p) => p.kind === "xp")).toEqual([]);
    expect(xp(13, 1)).toBeUndefined();
  });

  it("reads the experience table only for a quest that pays by its tier, and is undefined when the tables cannot be read", async () => {
    const { q, sent } = reader();
    expect((await q.payout("lost_datapad"))?.paid).toHaveLength(2);
    expect(sent.some((cmd) => cmd.at(-1)?.endsWith(QUEST_XP_TABLE))).toBe(false);
    expect((await q.payout("bounty_board"))?.paid).toContainEqual({ kind: "xp", name: "quest_combat", amount: 450 });
    expect(sent.some((cmd) => cmd.at(-1)?.endsWith(QUEST_XP_TABLE))).toBe(true);
    expect(await q.payout("no_such_quest")).toBeUndefined();
    expect((await reader((cmd) => (cmd.at(-1) ?? "").endsWith(QUEST_XP_TABLE)).q.payout("bounty_board"))?.unknown).toEqual(["its experience is the game's table for level 12, tier 2, which cannot be read"]);
  });

  it("keeps a blank XP cell unknown, rejects a malformed table, and identifies follow-on quests", () => {
    expect(questXp(tab(["LEVEL", "TIER_1_EXPERIENCE"], [["12", ""]]), 12, 1)).toBeUndefined();
    expect(questXp(tab(["LEVEL", "TIER_1_EXPERIENCE"], [["12", "0"]]), 12, 1)).toBe(0);
    const list = tab(["LEVEL", "TIER"], [["5", "0"]]);
    expect(questPayout("not a task table", list).unknown).toContain("its task table is empty or malformed");
    expect(questPayout(tab(["ATTACH_SCRIPT", "BANK_CREDITS"], [["quest.task.ground.reward"]]), list).unknown).toContain("its task table is empty or malformed");
    const task = tab(["ATTACH_SCRIPT", "GRANT_QUEST_ON_COMPLETE"], [["quest.task.ground.nothing", "quest/next_pays"]]);
    expect(questPayout(task, list).unknown.join(" ")).toContain("quest/next_pays");
  });
});
