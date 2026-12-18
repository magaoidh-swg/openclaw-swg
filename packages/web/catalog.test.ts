// The rules of the catalog select (apps/web/src/lib/catalog.ts), held to the service's own (packages/core/catalog.ts)
// and to the descriptions of the tools the forms are drawn from.
import { describe, expect, it } from "vitest";
import { LOOKUP_ID, LOOKUP_KINDS, LOOKUP_QUERY, readable } from "../core/catalog.ts";
import { createTools, resolveSettings } from "../../drivers/swg-source/tools.ts";
import { CATALOG_ID, CATALOG_KINDS, CATALOG_QUERY, catalogKindOf, isCatalogKind, isFixed, readableId, savedWords, typedProblem, type CatalogKind } from "../../apps/web/src/lib/catalog.ts";

describe("the kinds a form picks from", () => {
  it("are the kinds the route answers, with the same words and the same fixed lists", () => {
    expect(Object.keys(CATALOG_KINDS)).toEqual(Object.keys(LOOKUP_KINDS));
    for (const kind of Object.keys(CATALOG_KINDS) as CatalogKind[]) {
      expect(isFixed(kind), kind).toBe("fixed" in LOOKUP_KINDS[kind]);
      // prop is "object" to a person: the route's word says what it is for
      if (kind !== "prop") expect(CATALOG_KINDS[kind].what, kind).toBe(LOOKUP_KINDS[kind].what);
      // the example a field shows is a name the route would take
      expect(CATALOG_KINDS[kind].example, kind).toMatch(LOOKUP_ID);
      expect(CATALOG_KINDS[kind].search, kind).toMatch(LOOKUP_QUERY);
    }
    expect(isCatalogKind("place")).toBe(false);
    expect(isCatalogKind("constructor")).toBe(false);
  });

  it("take the text and the names the route takes", () => {
    expect(CATALOG_QUERY.source).toBe(LOOKUP_QUERY.source);
    expect(CATALOG_ID.source).toBe(LOOKUP_ID.source);
  });

  it("make a name readable as the service does", () => {
    for (const id of ["tusken_raider", "object/static/structure/general/camp_tent_s01.iff", "burstRun", "naboo/legacy_borvos_vault", "___"]) expect(readableId(id), id).toBe(readable(id));
  });
});

describe("the kind a field of a tool's schema takes", () => {
  it("is read from its description, where an agent reads it too", () => {
    expect(catalogKindOf("A creature name (catalog kind=creature).")).toBe("creature");
    expect(catalogKindOf("hunt: the creature to defeat (catalog kind=creature).", ["hunt"])).toBe("creature");
    expect(catalogKindOf("npc: the creature (catalog kind=creature). Or give cast.", ["place", "npc"])).toBe("creature");
    expect(catalogKindOf("Relic name from catalog kind=relic. Every task needs one, except a find task.")).toBe("relic");
    expect(catalogKindOf("The objective's title, up to 60 characters.")).toBeUndefined();
    expect(catalogKindOf(undefined)).toBeUndefined();
    // a place is picked with the place picker, not from this catalog
    expect(catalogKindOf("go, hunt, find, scene: east-west, from catalog kind=place or situation. Never made up.", ["go"])).toBeUndefined();
  });

  it("follows the group's kind when the description names a list for each", () => {
    const name = "static_item: the item (catalog kind=item). xp: the xp type (catalog kind=xp). buff: the buff (catalog kind=buff). Not used for credits.";
    expect(catalogKindOf(name, ["static_item"])).toBe("item");
    expect(catalogKindOf(name, ["xp"])).toBe("xp");
    expect(catalogKindOf(name, ["buff"])).toBe("buff");
    // credits name nothing, and nothing chosen yet is not a guess
    expect(catalogKindOf(name, ["credits"])).toBeUndefined();
    expect(catalogKindOf(name, [])).toBeUndefined();
    // a value with no list of its own: a text box
    expect(catalogKindOf("static_item: the item (catalog kind=item). badge: the badge's collection slot.", ["badge"])).toBeUndefined();
  });

  it("every list a tool's description names for a text field is one the route answers, or a place", () => {
    const tools = createTools(resolveSettings({}), {} as never);
    const seen = new Set<string>();
    const walk = (spec: unknown, at: string): void => {
      if (typeof spec !== "object" || spec === null) return;
      const s = spec as { type?: string; description?: string; properties?: Record<string, unknown>; items?: unknown };
      if (s.type === "string" && s.description) {
        for (const m of s.description.matchAll(/\bcatalog kind=([a-z_]+)/g)) {
          seen.add(m[1] ?? "");
          expect(isCatalogKind(m[1]) || m[1] === "place", `${at}: catalog kind=${m[1]}`).toBe(true);
        }
      }
      for (const [key, child] of Object.entries(s.properties ?? {})) walk(child, `${at}.${key}`);
      walk(s.items, `${at}[]`);
    };
    for (const tool of tools) walk(tool.parameters, tool.name);
    // the fields of the lore's forms that are drawn from the draft tool's schema, and the tools a person runs by hand
    for (const kind of ["creature", "item", "buff", "xp", "relic", "template", "prop", "lair", "mood", "skill"]) expect([...seen], kind).toContain(kind);
    const draft = tools.find((t) => t.name === "draft")?.parameters as { properties: { data: { properties: { quests: { items: { properties: { rewards: { items: { properties: { name: { description: string } } } }; steps: { items: { properties: Record<string, { description?: string; properties?: Record<string, { description?: string }>; items?: { properties: Record<string, { description?: string }> } }> } } } } } } } } };
    const quest = draft.properties.data.properties.quests.items.properties;
    const step = quest.steps.items.properties;
    expect(catalogKindOf(step.creature?.description, ["hunt"])).toBe("creature");
    expect(catalogKindOf(step.speaker?.description, ["message"])).toBe("relic");
    expect(catalogKindOf(step.thing?.properties?.template?.description, ["find"])).toBe("template");
    expect(catalogKindOf(step.cast?.items?.properties.creature?.description, ["scene"])).toBe("creature");
    expect(catalogKindOf(quest.rewards.items.properties.name.description, ["buff"])).toBe("buff");
    const grant = (tools.find((t) => t.name === "grant")?.parameters as { properties: { name: { description: string } } }).properties.name.description;
    expect((["static_item", "template", "skill", "xp", "buff", "badge", "credits"] as const).map((k) => catalogKindOf(grant, [k]))).toEqual(["item", "template", "skill", "xp", "buff", undefined, undefined]);
  });
});

describe("what a field says about a saved name", () => {
  it("nothing when the game has it, the close names when it does not, and that it is not checked when nobody could ask", () => {
    expect(savedWords("creature", "known")).toBeUndefined();
    expect(savedWords("creature", undefined)).toBeUndefined();
    expect(savedWords("creature", "unknown", ["tusken_raider", "tusken_chief"])).toBe("The game has no creature of this name. Close: tusken_raider, tusken_chief.");
    expect(savedWords("lair", "unknown")).toBe("The game has no lair type of this name.");
    expect(savedWords("item", "unchecked")).toBe("Not checked: the game is not answering. It is checked when the entry is saved.");
  });

  it("a name typed while the list cannot be read must be one the game could have", () => {
    expect(typedProblem("creature", "")).toBeUndefined();
    expect(typedProblem("creature", "tusken_raider")).toBeUndefined();
    expect(typedProblem("creature", "tusken raider")).toBe("The game's own name for the creature, with no spaces, such as tusken_raider.");
  });
});
