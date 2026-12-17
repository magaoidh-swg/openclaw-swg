// The lookups of names, against a made-up container. The tools with the made-up game: story.test.ts.
import { describe, expect, it } from "vitest";
import { NAME_CACHE_MS } from "../../packages/core/names.ts";
import { chronicleRefs, createNames, guardNames, NAME_SOURCES, TOOL_NAMES } from "./names.ts";

/** A container whose tables hold `known`; `down` makes every read fail. */
function container(known: string[], files: string[] = []) {
  const state = { down: false, throws: false, cmds: [] as string[][] };
  const exec = async (cmd: string[]) => {
    state.cmds.push(cmd);
    if (state.throws) throw new Error("container nge is not running");
    if (state.down) return { code: 2, stdout: "" };
    const name = cmd.find((c) => c.startsWith("n="))?.slice(2);
    const word = cmd.find((c) => c.startsWith("w="))?.slice(2);
    if (cmd[0] === "awk" && name !== undefined) return { code: known.includes(name) ? 0 : 1, stdout: "" };
    if (cmd[0] === "awk" && word !== undefined) return { code: 0, stdout: known.filter((k) => k.includes(word.slice(0, 4))).map((k) => `${k}\r\n`).join("") };
    if (cmd[0] === "test") return { code: files.some((f) => cmd[2]?.endsWith(f)) ? 0 : 1, stdout: "" };
    if (cmd[0] === "ls") return { code: 0, stdout: files.map((f) => `${f.split("/").pop()}\n`).join("") };
    return { code: 127, stdout: "" };
  };
  return { state, exec };
}

const at = (relative: string) => `/swg-main/${relative}`;

describe("a name looked up in the game's tables", () => {
  it("is known, or unknown with the names that are close", async () => {
    const { exec, state } = container(["criminal", "crimelord_guard", "thug"]);
    const names = createNames({ exec, mainPath: at });
    expect(await names.check("creature", "thug")).toEqual({ state: "known" });
    expect(await names.check("creature", "crime_lord")).toEqual({ state: "unknown", word: "crime", close: ["criminal", "crimelord_guard"] });
    expect(state.cmds[0]?.at(-1)).toBe("/swg-main/dsrc/sku.0/sys.server/compiled/game/datatables/mob/creatures.tab");
    expect(state.cmds[0]).toContain("c=1");
  });

  it("is asked once in a few minutes, whatever the answer was", async () => {
    let now = 0;
    const { exec, state } = container(["thug"]);
    const names = createNames({ exec, mainPath: at, now: () => now });
    await names.check("creature", "thug");
    await names.check("creature", "nobody_here");
    const asked = state.cmds.length;
    await names.check("creature", "thug");
    await names.check("creature", "nobody_here");
    expect(state.cmds.length).toBe(asked);
    now += NAME_CACHE_MS + 1;
    await names.check("creature", "thug");
    expect(state.cmds.length).toBe(asked + 1);
  });

  it("is not checked when the table cannot be read or the game cannot be asked, and is asked again the next time", async () => {
    const { exec, state } = container(["thug"]);
    const names = createNames({ exec, mainPath: at });
    state.down = true;
    expect(await names.check("creature", "thug")).toEqual({ state: "unchecked", why: "the game's tables could not be read" });
    state.throws = true;
    expect(await names.check("creature", "thug")).toMatchObject({ state: "unchecked", why: expect.stringContaining("container nge is not running") });
    state.down = false;
    state.throws = false;
    expect(await names.check("creature", "thug")).toEqual({ state: "known" });
    expect(await createNames({ exec }).check("creature", "thug")).toMatchObject({ state: "unchecked" });
  });

  it("never hands a lookup anything but a plain name", async () => {
    const { exec, state } = container([]);
    const names = createNames({ exec, mainPath: at });
    for (const bad of ["a b", "x\\y", "../../etc/passwd", "a;b", ""]) expect((await names.check("quest", bad)).state).toBe("unchecked");
    expect((await names.check("template", "/etc/passwd.iff")).state).toBe("unchecked");
    expect(state.cmds).toHaveLength(0);
  });

  it("knows an xp type a skill asks for or one the game's scripts name, and a collection apart from its slots", async () => {
    const { exec, state } = container(["quest_combat"]);
    const names = createNames({ exec, mainPath: at });
    expect(await names.check("xp", "quest_combat")).toEqual({ state: "known" });
    expect(state.cmds.map((c) => c.at(-1))).toEqual(["/swg-main/dsrc/sku.0/sys.shared/compiled/game/datatables/skill/skills.tab", "/swg-main/dsrc/sku.0/sys.server/compiled/game/script/library/xp.java"]);
    expect(state.cmds[0]).toContain("c=13");
    expect(NAME_SOURCES.collection).toEqual([{ table: expect.stringContaining("collection.tab"), column: 3 }]);
    expect(NAME_SOURCES.badge).toEqual([{ table: expect.stringContaining("collection.tab"), column: 4 }]);
  });

  it("finds a quest and an object template by their file, and offers the files beside a missing one", async () => {
    const { exec, state } = container([], ["questlist/quest/legacy_head_start.tab", "object/tangible/container/loot/loot_crate.tpf"]);
    const names = createNames({ exec, mainPath: at });
    expect(await names.check("quest", "legacy_head_start")).toEqual({ state: "known" });
    expect(await names.check("template", "object/tangible/container/loot/loot_crate.iff")).toEqual({ state: "known" });
    expect(state.cmds.at(-1)).toEqual(["test", "-f", "/swg-main/dsrc/sku.0/sys.server/compiled/game/object/tangible/container/loot/loot_crate.tpf"]);
    expect(await names.check("template", "object/tangible/container/loot/crate_of_gold.iff")).toEqual({ state: "unknown", word: "crate", close: ["object/tangible/container/loot/loot_crate.iff"] });
    expect(await names.check("quest", "legacy_tail_end")).toEqual({ state: "unknown", word: "legacy", close: ["legacy_head_start"] });
  });
});

describe("before a tool sends anything", () => {
  it("an unknown name is a refusal that reads like the story check's, and a name nobody could check is a line of the result", async () => {
    const { exec, state } = container(["criminal", "crimelord_guard", "thug"]);
    const names = createNames({ exec, mainPath: at });
    await expect(names.need([{ kind: "creature", name: "crime_lord" }, { kind: "creature", name: "thug" }])).rejects.toThrow('the game has no creature named "crime_lord". Names with "crime": criminal, crimelord_guard. Nothing was sent to the game.');
    expect(await names.need([{ kind: "creature", name: "thug" }, { kind: "creature", name: "thug" }])).toBe("");
    expect(await names.need([])).toBe("");
    expect(await names.problems([{ kind: "creature", name: "crime_lord" }, { kind: "creature", name: "thug" }])).toEqual(['the game has no creature named "crime_lord". Names with "crime": criminal, crimelord_guard.']);
    state.down = true;
    expect(await names.need([{ kind: "item", name: "item_a" }])).toBe('name not checked: item "item_a" (the game\'s tables could not be read)');
    expect(await names.problems([{ kind: "item", name: "item_a" }])).toEqual([]);
  });

  it("the check stands in front of the game master's function, and adds what was not checked to its result", async () => {
    const { exec, state } = container(["thug"]);
    const sent: unknown[] = [];
    const api = {
      async spawn(p: Record<string, unknown>) {
        sent.push(p);
        return "spawned";
      },
      async inspect() {
        return "read";
      },
    };
    guardNames(api, createNames({ exec, mainPath: at }));
    await expect(api.spawn({ player: "kira", mobile: "crime_lord" })).rejects.toThrow(/the game has no creature named "crime_lord"/);
    expect(sent).toHaveLength(0);
    expect(await api.spawn({ player: "kira", mobile: "thug" })).toBe("spawned");
    state.down = true;
    expect(await api.spawn({ player: "kira", mobile: "womp_rat" })).toBe('spawned\nname not checked: creature "womp_rat" (the game\'s tables could not be read)');
    expect(sent).toHaveLength(2);
    expect(await api.inspect()).toBe("read");
  });
});

describe("what each tool names", () => {
  const of = (tool: string, p: Record<string, unknown>) => TOOL_NAMES[tool]?.(p);

  it("a grant names by its kind; credits and a frog name nothing", () => {
    expect(of("grant", { kind: "static_item", name: "item_a" })).toEqual([{ kind: "item", name: "item_a" }]);
    expect(of("grant", { kind: "buff", name: "b" })).toEqual([{ kind: "buff", name: "b" }]);
    expect(of("grant", { kind: "skill", name: "s" })).toEqual([{ kind: "skill", name: "s" }]);
    expect(of("grant", { kind: "xp", name: "combat_general", count: 5 })).toEqual([{ kind: "xp", name: "combat_general" }]);
    expect(of("grant", { kind: "template", name: "object/tangible/x.iff" })).toEqual([{ kind: "template", name: "object/tangible/x.iff" }]);
    expect(of("grant", { kind: "credits", count: 5 })).toEqual([]);
    expect(of("grant", { kind: "frog" })).toEqual([]);
    expect(of("grant", { kind: "nonsense", name: "x" })).toEqual([]);
  });

  it("a scene, a spawn and a world change name a creature; an object and a prop a template", () => {
    expect(of("scene", { mobile: "thug" })).toEqual([{ kind: "creature", name: "thug" }]);
    expect(of("spawn", { mobile: " thug " })).toEqual([{ kind: "creature", name: "thug" }]);
    expect(of("spawn", { mobile: 7 })).toEqual([]);
    expect(of("world", { action: "place", kind: "npc", mobile: "noble", mood: "npc_sitting_chair" })).toEqual([{ kind: "creature", name: "noble" }]);
    expect(of("world", { action: "place", kind: "object", template: "object/static/x.iff" })).toEqual([{ kind: "template", name: "object/static/x.iff" }]);
    expect(of("world", { action: "list" })).toEqual([]);
    expect(of("world", {})).toEqual([]);
    expect(of("prop", { name: "A crate" })).toEqual([]);
    expect(of("prop", { template: "object/tangible/container/loot/loot_crate.iff" })).toEqual([]);
    expect(of("prop", { template: "object/tangible/x.iff" })).toEqual([{ kind: "template", name: "object/tangible/x.iff" }]);
    expect(of("narrate", { how: "comm", portrait: "object/mobile/x.iff" })).toEqual([{ kind: "template", name: "object/mobile/x.iff" }]);
    expect(of("narrate", { how: "mail", text: "x" })).toEqual([]);
  });

  it("a quest, a badge and a collection name what the game's tables call them", () => {
    expect(of("quest", { action: "grant", name: "quest/Legacy_Head_Start" })).toEqual([{ kind: "quest", name: "legacy_head_start" }]);
    expect(of("quest", { action: "list", match: "legacy" })).toEqual([]);
    expect(of("badge", { action: "grant", name: "exp_tat_bens_hut" })).toEqual([{ kind: "badge", name: "exp_tat_bens_hut" }]);
    expect(of("collection", { action: "status", name: "col_a" })).toEqual([{ kind: "collection", name: "col_a" }]);
    expect(of("collection", { action: "add", name: "slot_a" })).toEqual([{ kind: "slot", name: "slot_a" }]);
  });

  it("a chronicle names each task's relic and target and what it pays, in every quest of its chain", () => {
    const quest = {
      action: "create",
      tasks: [
        { relic: "relic_comm_a", title: "t", text: "x" },
        { relic: "relic_destroy_b", target: "thug", title: "t", text: "x" },
        { find: true, planet: "naboo", x: 1, z: 2, place: "p", title: "t", text: "x" },
        { relic: "relic_destroy_tusken_raider", target: "gm_find", title: "t", text: "x" },
        { relic: "relic_destroy_tusken_raider", target: "gm_scene", title: "t", text: "x" },
        // a story's choice and its plain message are completed by this server: no creature has these names (#304)
        { relic: "relic_destroy_tusken_raider", target: "gm_choice", title: "t", text: "x" },
        { relic: "relic_destroy_tusken_raider", target: "gm_message", title: "t", text: "x" },
        "not a task",
      ],
      rewards: [{ kind: "static_item", name: "item_a" }, { kind: "credits", count: 100 }],
      then: { tasks: [{ relic: "relic_goto_c", title: "t", text: "x" }], rewards: [{ kind: "xp", name: "quest_combat", count: 10 }] },
    };
    expect(chronicleRefs(quest)).toEqual([
      { kind: "relic", name: "relic_comm_a" },
      { kind: "relic", name: "relic_destroy_b" },
      { kind: "creature", name: "thug" },
      { kind: "relic", name: "relic_destroy_tusken_raider" },
      { kind: "relic", name: "relic_destroy_tusken_raider" },
      { kind: "relic", name: "relic_destroy_tusken_raider" },
      { kind: "relic", name: "relic_destroy_tusken_raider" },
      { kind: "item", name: "item_a" },
      { kind: "relic", name: "relic_goto_c" },
      { kind: "xp", name: "quest_combat" },
    ]);
    expect(of("chronicle", { action: "status" })).toEqual([]);
    expect(of("chronicle", quest)).toHaveLength(10);
  });
});

describe("what the tools say about the check", () => {
  it("every function that is checked has a tool that says so, and draft says what it checks itself", async () => {
    const { NAMES_CHECKED } = await import("./tools.ts");
    const said = Object.keys(NAMES_CHECKED).filter((tool) => tool !== "draft");
    expect(said.sort()).toEqual(Object.keys(TOOL_NAMES).sort());
  });
});

describe("a guarded function that takes more than its arguments", () => {
  it("is handed everything it was called with: who gives, what it counts against", async () => {
    const { exec } = container(["item_a"]);
    const seen: unknown[][] = [];
    const api = {
      async grant(...all: unknown[]) {
        seen.push(all);
        return "granted";
      },
    };
    guardNames(api, createNames({ exec, mainPath: at }));
    const signal = new AbortController().signal;
    await (api.grant as (...all: unknown[]) => Promise<string>)({ kind: "static_item", name: "item_a" }, signal, { source: "arc" });
    expect(seen).toEqual([[{ kind: "static_item", name: "item_a" }, signal, { source: "arc" }]]);
  });
});
