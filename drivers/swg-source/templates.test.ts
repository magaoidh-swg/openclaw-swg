import { describe, expect, it } from "vitest";
import { keepsScripts, templateClass } from "../../packages/core/world.js";
import { createTemplateReader, placedTemplates, readTpf, workingObjects } from "./templates.js";

// The lines below are the game's own files, as SWG Source ships them (dsrc, object/…): a template is read as the game has it.
const FILES: Record<string, string> = {
  "game/object/tangible/terminal/terminal_bank.tpf": [
    "//            Filename:     terminal_bank",
    "@base object/tangible/terminal/base/base_terminal.iff",
    "",
    "@class tangible_object_template 0",
    "@class object_template 2",
    'sharedTemplate = "object/tangible/terminal/shared_terminal_bank.iff"',
    'scripts = +["terminal.bank","planet_map.map_loc"]',
  ].join("\r\n"),
  "game/object/tangible/terminal/base/base_terminal.tpf": ['@base object/tangible/base/tangible_base.iff', "@class tangible_object_template 0", '@class object_template 2', 'sharedTemplate = "object/tangible/terminal/base/shared_base_terminal.iff"', "scripts = [ ]", "moveFlags = [ MF_gm ]"].join("\n"),
  "game/object/tangible/base/tangible_base.tpf": ["@base object/object/base/base_object.iff", "@class tangible_object_template 3"].join("\n"),
  "game/object/object/base/base_object.tpf": ["@class object_template 9", "scripts = [  ]"].join("\n"),
  "shared/object/tangible/terminal/shared_terminal_bank.tpf": ["@base object/tangible/terminal/base/shared_base_terminal.iff", "@class tangible_object_template 0", "gameObjectType = GOT_terminal_bank"].join("\n"),
  "shared/object/tangible/terminal/base/shared_base_terminal.tpf": ["@class tangible_object_template 0", "gameObjectType = GOT_terminal_misc"].join("\n"),
  // the crate a prop is by default: its cash objvars are read by a script it does not list (item.container.loot_crate)
  "game/object/tangible/container/loot/loot_crate.tpf": [
    "@base object/tangible/container/base/base_container.iff",
    "@class tangible_object_template 0",
    "@class object_template 8",
    'sharedTemplate = "object/tangible/container/loot/shared_loot_crate.iff"',
    'scripts =+ [ "item.container.loot_crate_opened" ]',
    'objvars =+ [ "cash_min" = 25,',
    '  \t     "cash_max" = 250 ]',
  ].join("\n"),
  "game/object/tangible/container/base/base_container.tpf": ["@base object/tangible/base/tangible_base.iff", "@class tangible_object_template 0", 'scripts = ["item.container.base.base_container"]'].join("\n"),
  "shared/object/tangible/container/loot/shared_loot_crate.tpf": ["@class tangible_object_template 0", "gameObjectType = GOT_misc_container"].join("\n"),
  "game/object/static/structure/general/camp_tent_s01.tpf": ["@base object/static/structure/base/static_structure_base.iff", "@class static_object_template 0", 'sharedTemplate = "object/static/structure/general/shared_camp_tent_s01.iff"'].join("\n"),
  "game/object/static/structure/base/static_structure_base.tpf": ["@class static_object_template 0", "scripts = [  ]"].join("\n"),
  "shared/object/static/structure/general/shared_camp_tent_s01.tpf": ["@class static_object_template 0"].join("\n"),
};

function reader(files: Record<string, string> = FILES) {
  const asked: string[] = [];
  const read = createTemplateReader({
    mainPath: (relative) => relative.replace("dsrc/sku.0/sys.server/compiled/game/", "game/").replace("dsrc/sku.0/sys.shared/compiled/game/", "shared/"),
    exec: async (cmd) => {
      asked.push(cmd.join(" "));
      const text = files[cmd[2] ?? ""];
      return text === undefined ? { code: 1, stdout: "" } : { code: 0, stdout: text };
    },
  });
  return { read, asked };
}

describe("what a template does, read from the game's files (issue #267)", () => {
  it("reads the lines of a .tpf that say what its object does", () => {
    expect(readTpf(FILES["game/object/tangible/terminal/terminal_bank.tpf"] ?? "")).toEqual({ isTemplate: true, base: "object/tangible/terminal/base/base_terminal.iff", shared: "object/tangible/terminal/shared_terminal_bank.iff", scripts: { add: true, list: ["terminal.bank", "planet_map.map_loc"] } });
    expect(readTpf(FILES["game/object/tangible/container/loot/loot_crate.tpf"] ?? "").scripts).toEqual({ add: true, list: ["item.container.loot_crate_opened"] });
    expect(readTpf('@class x 0\nscripts = [\n  "a.b",\n  "c.d" ]\n').scripts).toEqual({ add: false, list: ["a.b", "c.d"] });
    expect(readTpf('@class x 0\n// scripts = ["commented.out"]\n')).toEqual({ isTemplate: true });
    expect(readTpf("not a template").isTemplate).toBe(false);
  });

  it("classes a template by its scripts and its type", () => {
    expect(templateClass({ scripts: ["terminal.bank", "planet_map.map_loc"], type: "GOT_terminal_bank" })).toEqual({ class: "working", what: "a bank terminal (script terminal.bank)", terminal: true });
    expect(templateClass({ scripts: ["terminal.terminal_character_builder"] })).toMatchObject({ class: "working", what: "the character builder terminal, which hands out items, skills and credits (script terminal.terminal_character_builder)", terminal: true });
    expect(templateClass({ scripts: [], type: "GOT_terminal_travel" })).toEqual({ class: "working", what: "a terminal (type GOT_terminal_travel)", terminal: true });
    expect(templateClass({ scripts: ["item.structure_deed.player_structure_deed"] })).toEqual({ class: "working", what: "a deed (script item.structure_deed.player_structure_deed)" });
    expect(templateClass({ scripts: ["systems.camping.template.camp_spit"] }).what).toContain("has not read");
    expect(templateClass({ scripts: [], type: "GOT_misc_crafting_station" }).class).toBe("working");
    expect(templateClass({ scripts: ["item.container.loot_crate_opened", "item.container.base.base_container"], type: "GOT_misc_container" })).toEqual({ class: "container", what: "a container" });
    expect(templateClass({ scripts: ["object.sign"] })).toEqual({ class: "readable", what: "a sign" });
    expect(templateClass({ scripts: [], type: "GOT_misc_furniture" })).toEqual({ class: "scenery", what: "scenery" });
  });

  it("follows the chain: a base's scripts count until one replaces them; the type comes from the shared template's chain", async () => {
    const { read } = reader();
    expect(await read("object/tangible/terminal/terminal_bank.iff")).toEqual({ class: "working", what: "a bank terminal (script terminal.bank)", terminal: true });
    expect(await read("object/tangible/container/loot/loot_crate.iff")).toEqual({ class: "container", what: "a container" });
    expect(await read("object/static/structure/general/camp_tent_s01.iff")).toEqual({ class: "scenery", what: "scenery" });
  });

  it("says why when the files cannot be read, and asks again next time; a read verdict is kept", async () => {
    const { read, asked } = reader({ ...FILES, "game/object/tangible/base/tangible_base.tpf": undefined as unknown as string });
    expect(await read("object/tangible/terminal/terminal_bank.iff")).toEqual({ class: "unread", why: "its base object/tangible/base/tangible_base.iff could not be read" });
    expect(await read("object/tangible/made_up/nothing.iff")).toEqual({ class: "unread", why: "the game has no readable template object/tangible/made_up/nothing.iff" });
    const before = asked.length;
    await read("object/tangible/made_up/nothing.iff");
    expect(asked.length).toBe(before + 1);
    const kept = reader();
    await kept.read("object/static/structure/general/camp_tent_s01.iff");
    const n = kept.asked.length;
    await kept.read("object/static/structure/general/camp_tent_s01.iff");
    expect(kept.asked.length).toBe(n);
    expect(await createTemplateReader({ exec: async () => ({ code: 0, stdout: "" }) })("object/static/x.iff")).toEqual({ class: "unread", why: "this server cannot read the game's files" });
  });

  it("finds every template a call would place", () => {
    expect(placedTemplates("world", { action: "place", kind: "object", template: " object/static/a.iff " })).toEqual(["object/static/a.iff"]);
    expect(placedTemplates("world", { action: "place", kind: "npc", mobile: "x" })).toEqual([]);
    expect(placedTemplates("prop", { template: "object/tangible/container/loot/loot_crate.iff" })).toEqual([]);
    expect(placedTemplates("prop", { template: "object/tangible/b.iff" })).toEqual(["object/tangible/b.iff"]);
    expect(placedTemplates("draft", { kind: "arc", data: { phases: [{ world: [{ template: "object/tangible/c.iff" }, { template: "object/tangible/c.iff" }] }] } })).toEqual(["object/tangible/c.iff"]);
    expect(placedTemplates("draft", { kind: "story", data: '{"steps":[{"kind":"find","thing":{"template":"object/tangible/d.iff"}}]}' })).toEqual(["object/tangible/d.iff"]);
    expect(placedTemplates("draft", { kind: "story", data: "{not json" })).toEqual([]);
  });

  it("refuses a gift only when it is a terminal: a gift is counted and recorded, a terminal works for whoever holds it", async () => {
    const { read } = reader();
    expect(await workingObjects("grant", { kind: "template", name: "object/tangible/terminal/terminal_bank.iff" }, read)).toContain("works from an inventory too");
    expect(await workingObjects("grant", { kind: "template", name: "object/tangible/container/loot/loot_crate.iff" }, read)).toBeUndefined();
    expect(await workingObjects("grant", { kind: "template", name: "object/tangible/terminal/made_up.iff" }, read)).toContain("a terminal is given by the developer's mode only");
    expect(await workingObjects("grant", { kind: "static_item", name: "item_x" }, read)).toBeUndefined();
    expect(await workingObjects("world", { action: "place", kind: "object", template: "object/static/x.iff" })).toContain("this server cannot read the game's files");
  });
});

describe("which placement keeps its template's scripts on bridge 7 (issue #267)", () => {
  it("only the developer's, and only for a template that does something", () => {
    const bank = templateClass({ scripts: ["terminal.bank"], type: "GOT_terminal_bank" });
    expect(keepsScripts(true, bank)).toBe(true);
    expect(keepsScripts(false, bank)).toBe(false);
    for (const inert of [templateClass({ scripts: [] }), templateClass({ scripts: ["object.sign"] }), templateClass({ scripts: ["item.container.base.base_container"] })]) expect(keepsScripts(true, inert)).toBe(false);
    // files that could not be read: nothing says it does something, so its scripts go
    expect(keepsScripts(true, { class: "unread", why: "x" })).toBe(false);
    expect(keepsScripts(true, undefined)).toBe(false);
  });
});
