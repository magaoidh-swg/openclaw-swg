// The game's names as rows a form picks from, against a made-up container.
import { describe, expect, it } from "vitest";
import { XP_TYPES } from "../../packages/core/game-lists.generated.ts";
import { createLookup } from "./lookup.ts";
import { createNames } from "./names.ts";

const at = (relative: string) => `/swg-main/${relative}`;
const GAME = "/swg-main/dsrc/sku.0/sys.server/compiled/game";
const row = (cells: Record<number, string>) => `${Array.from({ length: 16 }, (_, i) => cells[i] ?? "").join("\t")}\r\n`;

const CREATURES = [
  { 0: "womp_rat", 1: "3", 9: "tatooine", 10: "womprat" },
  { 0: "tusken_raider", 1: "22", 9: "tatooine", 10: "tusken" },
  { 0: "tusken_raider_elite", 1: "40", 9: "tatooine", 10: "tusken" },
  { 0: "bantha", 1: "14", 9: "tatooine", 10: "bantha" },
];
const FILES = [`${GAME}/object/static/structure/general/camp_tent_s01.tpf`, `${GAME}/object/tangible/furniture/all/frn_all_chair_s01.tpf`, `${GAME}/object/tangible/terminal/terminal_bank.tpf`, `${GAME}/object/mobile/dressed_noble.tpf`];
const LAIRS = [`${GAME}/datatables/npc_lair/bantha_herd.tab`, `${GAME}/datatables/npc_lair/bandit_camp.tab`];

/** A container that holds the creatures and files above. `down`: every read fails; `gone`: the container is not there. */
function container() {
  const state = { down: false, gone: false, cmds: [] as string[][] };
  const exec = async (cmd: string[]) => {
    state.cmds.push(cmd);
    if (state.gone) throw new Error("container nge is not running");
    if (state.down) return { code: 2, stdout: "" };
    const file = cmd.at(-1) ?? "";
    const v = (name: string) => cmd.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
    if (cmd[0] === "awk" && file.endsWith("creatures.tab")) {
      const n = v("n");
      const w = v("w");
      const u = v("u");
      // the name check's own two questions: is it there (no column list), and which names hold the word
      if (n !== undefined && v("cols") === undefined && !cmd.some((c) => c.includes("print; exit"))) return { code: CREATURES.some((c) => c[0] === n) ? 0 : 1, stdout: "" };
      if (n !== undefined) return { code: 0, stdout: CREATURES.filter((c) => c[0] === n).map(row).join("") };
      if (v("cols") === undefined) return { code: 0, stdout: CREATURES.filter((c) => c[0].includes(w ?? "")).map((c) => `${c[0]}\r\n`).join("") };
      return { code: 0, stdout: CREATURES.filter((c) => !w || c[0].includes(w) || c[0].includes(u ?? w)).slice(0, Number(v("max"))).map(row).join("") };
    }
    if (cmd[0] === "awk" && file.endsWith("skills.tab")) return { code: 0, stdout: "combat_general\r\nmade_up_xp\r\nunobtainable\r\n" };
    if (cmd[0] === "awk" && file.endsWith("xp.java")) return { code: 0, stdout: "xp\nquest_combat\ncombat_general\n" };
    if (cmd[0] === "find") return { code: 0, stdout: (cmd[1]?.includes("npc_lair") ? LAIRS : FILES.filter((f) => cmd.slice(1).some((folder) => f.startsWith(`${folder}/`)))).join("\n") };
    if (cmd[0] === "test") return { code: [...FILES, ...LAIRS].includes(cmd[2] ?? "") ? 0 : 1, stdout: "" };
    if (cmd[0] === "ls") return { code: 0, stdout: "" };
    return { code: 127, stdout: "" };
  };
  return { state, exec };
}

function boot(where: ((relative: string) => string) | null = at) {
  const c = container();
  const mainPath = where ?? undefined;
  let now = 1_000_000;
  const names = createNames({ exec: c.exec, mainPath, now: () => now });
  const lookup = createLookup({ exec: c.exec, mainPath, names, now: () => now });
  return { ...c, lookup, tick: (ms: number) => (now += ms) };
}

describe("a search of the game's names", () => {
  it("reads a table's rows that hold the text, the best first, with what a person reads", async () => {
    const { lookup, state } = boot();
    expect(await lookup.search("creature", "Tusken Raider", 10)).toEqual({
      rows: [
        { id: "tusken_raider", label: "Tusken raider", detail: "level 22 · tatooine · tusken" },
        { id: "tusken_raider_elite", label: "Tusken raider elite", detail: "level 40 · tatooine · tusken" },
      ],
      more: false,
    });
    // the text goes to awk as a variable, in lower case and with the game's underscore; never into the program
    const cmd = state.cmds[0] ?? [];
    expect(cmd.slice(0, 3)).toEqual(["awk", "-F", "\t"]);
    expect(cmd).toContain("w=tusken raider");
    expect(cmd).toContain("u=tusken_raider");
    expect(cmd).toContain("cols=1");
    expect(cmd.at(-1)).toBe(`${GAME}/datatables/mob/creatures.tab`);
    expect(cmd.at(-2)).not.toContain("tusken");
  });

  it("no text lists the first rows, and says when there are more", async () => {
    const { lookup } = boot();
    const found = await lookup.search("creature", "", 2);
    expect(found.rows.map((r) => r.id)).toEqual(["womp_rat", "tusken_raider"]);
    expect(found.more).toBe(true);
  });

  it("a text that is not a name's finds nothing and is never sent", async () => {
    const { lookup, state } = boot();
    expect(await lookup.search("creature", "a$(reboot)", 10)).toEqual({ rows: [], more: false });
    expect(await lookup.search("creature", "x\\y", 10)).toEqual({ rows: [], more: false });
    expect(state.cmds).toEqual([]);
  });

  it("lists a folder's files once and searches them here", async () => {
    const { lookup, state, tick } = boot();
    expect((await lookup.search("lair", "bantha", 10)).rows).toEqual([{ id: "bantha_herd", label: "Bantha herd" }]);
    expect((await lookup.search("lair", "", 10)).rows.map((r) => r.id)).toEqual(["bandit_camp", "bantha_herd"]);
    expect(state.cmds.filter((c) => c[0] === "find")).toHaveLength(1);
    // an object that can be placed is under object/static/ or object/tangible/ only; a template is any
    expect((await lookup.search("prop", "", 10)).rows.map((r) => r.id)).toEqual(["object/static/structure/general/camp_tent_s01.iff", "object/tangible/furniture/all/frn_all_chair_s01.iff", "object/tangible/terminal/terminal_bank.iff"]);
    expect((await lookup.search("template", "noble", 10)).rows).toEqual([{ id: "object/mobile/dressed_noble.iff", label: "Dressed noble", detail: "object/mobile" }]);
    expect(state.cmds.find((c) => c[0] === "find" && c.includes(`${GAME}/object/static`))?.slice(1, 3)).toEqual([`${GAME}/object/static`, `${GAME}/object/tangible`]);
    // the listing is kept for a day
    tick(25 * 60 * 60_000);
    await lookup.search("lair", "bantha", 10);
    expect(state.cmds.filter((c) => c[0] === "find" && c[1]?.includes("npc_lair"))).toHaveLength(2);
  });

  it("the experience types are the running game's, without what is not a type", async () => {
    const { lookup } = boot();
    expect((await lookup.search("xp", "", 200)).rows).toEqual([
      { id: "combat_general", label: "Combat general" },
      { id: "made_up_xp", label: "Made up xp" },
      { id: "quest_combat", label: "Quest combat" },
    ]);
  });
});

describe("a game that is not answering", () => {
  it("answers no rows and a sentence, and asks again a minute later", async () => {
    const { lookup, state, tick } = boot();
    state.down = true;
    const said = await lookup.search("creature", "tusken", 10);
    expect(said).toEqual({ rows: [], more: false, problem: "The game is not answering, so its creatures cannot be listed now. A name typed here is saved as it is and checked when the game is back." });
    expect((await lookup.search("lair", "bantha", 10)).problem).toContain("its lair types cannot be listed now");
    state.gone = true;
    expect((await lookup.search("item", "rifle", 10)).problem).toContain("its items cannot be listed now");
    // back again: a folder that could not be listed is asked for again after a minute, not after a day
    state.down = false;
    state.gone = false;
    expect((await lookup.search("lair", "bantha", 10)).rows).toEqual([]);
    tick(61_000);
    expect((await lookup.search("lair", "bantha", 10)).rows.map((r) => r.id)).toEqual(["bantha_herd"]);
  });

  it("still offers a fixed list, from what the service ships, and says so", async () => {
    const { lookup, state } = boot();
    state.down = true;
    const xp = await lookup.search("xp", "quest", 200);
    expect(xp.shipped).toBe(true);
    expect(xp.problem).toBeUndefined();
    expect(xp.rows.map((r) => r.id)).toContain("quest_combat");
    expect((await lookup.search("xp", "", 200)).rows).toHaveLength(XP_TYPES.length);
  });

  it("a server that does not say where the game's files are lists nothing, and sends nothing", async () => {
    const { lookup, state } = boot(null);
    expect((await lookup.search("creature", "tusken", 10)).problem).toContain("this server does not say where the game's files are");
    expect(state.cmds).toEqual([]);
  });

  it("a bearing is the shipped list whatever the game says", async () => {
    const { lookup, state } = boot();
    state.gone = true;
    const moods = await lookup.search("mood", "sitting", 200);
    expect(moods).toEqual({ rows: [{ id: "npc_sitting_chair", label: "Sitting chair", detail: "a pose" }], more: false });
  });
});

describe("one name, asked with nothing saved", () => {
  it("is known with its row, by the check the tools use", async () => {
    const { lookup } = boot();
    expect(await lookup.one("creature", "tusken_raider")).toEqual({ state: "known", row: { id: "tusken_raider", label: "Tusken raider", detail: "level 22 · tatooine · tusken" } });
    expect(await lookup.one("prop", "object/static/structure/general/camp_tent_s01.iff")).toEqual({ state: "known", row: { id: "object/static/structure/general/camp_tent_s01.iff", label: "Camp tent s01", detail: "object/static/structure/general" } });
    expect(await lookup.one("lair", "bantha_herd")).toEqual({ state: "known", row: { id: "bantha_herd", label: "Bantha herd" } });
    expect(await lookup.one("xp", "quest_combat")).toMatchObject({ state: "known" });
  });

  it("is unknown with the names that are close", async () => {
    const { lookup } = boot();
    expect(await lookup.one("creature", "tusken_raidr")).toEqual({ state: "unknown", close: ["tusken_raider", "tusken_raider_elite"] });
    // a template outside the folders the world takes is not an object that can be placed, whatever the game has
    expect(await lookup.one("prop", "object/mobile/dressed_noble.iff")).toEqual({ state: "unknown", close: [] });
    expect(await lookup.one("creature", "a b")).toEqual({ state: "unknown", close: [] });
  });

  it("is unchecked when nobody could ask, and never throws", async () => {
    const { lookup, state } = boot();
    state.gone = true;
    expect(await lookup.one("creature", "tusken_raider")).toMatchObject({ state: "unchecked" });
    // a bearing outside the shipped list cannot be checked: the game's data has no table of them all
    expect(await lookup.one("mood", "npc_sitting_chair")).toMatchObject({ state: "known" });
    expect(await lookup.one("mood", "npc_dancing")).toEqual({ state: "unchecked", why: "the game's data has no table of every bearing, so one outside the list cannot be checked" });
  });
});
