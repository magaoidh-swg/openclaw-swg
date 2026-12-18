// A field in a lore entry's data that its kind does not have is refused (#494): which fields each kind has
// (KIND_DATA_FIELDS), what the refusal says, and that the two fields the service writes itself are still taken.
import { describe, expect, it } from "vitest";
import { checkContent, ContentProblem } from "./content.ts";
import { dataFields, KIND_DATA_FIELDS as HANDED_ON } from "./content-form.ts";
import { KIND_DATA_FIELDS, KIND_WORDS, strayFields, strayRefusal } from "./kind-fields.ts";
import { fillPattern } from "./pattern.ts";
import { spotFrom } from "./spots.ts";
import { CONTENT_KINDS, RETIRED_KINDS, type ContentKind, type LiveKind, type WorldChange } from "./store.ts";

const entry = { title: "The year", summary: "A year after Yavin.", text: "The Empire rules." };
/** The least `data` each kind is saved with. */
const LEAST: Record<Exclude<LiveKind, "story">, Record<string, unknown>> = {
  setting: {},
  theme: {},
  event: {},
  cast: {},
  place: { planet: "tatooine", x: 10, z: 20 },
  arc: { phases: [{ title: "The raids", text: "Raiders gather." }] },
};
const KINDS = CONTENT_KINDS.filter((kind): kind is Exclude<LiveKind, "story"> => kind !== "story");
const save = (kind: ContentKind, data: unknown, more: Record<string, unknown> = {}) => checkContent({ ...entry, kind, data, ...(kind === "event" ? { starts: "2026-12-19T18:00:00Z" } : {}), ...more }, "an-entry");
const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    if (e instanceof ContentProblem) return e.message;
    throw e;
  }
  return "";
};

describe("a field in data that the kind does not have (#494)", () => {
  it("is refused for every kind, with the field and the fields the kind does have", () => {
    for (const kind of KINDS) {
      expect(() => save(kind, LEAST[kind]), kind).not.toThrow();
      const said = refusal(() => save(kind, { ...LEAST[kind], anything: 1 }));
      expect(said, kind).toContain(`data.anything is not a field of ${KIND_WORDS[kind]}`);
      const { fields } = KIND_DATA_FIELDS[kind];
      for (const field of fields) expect(said, `${kind}.${field}`).toContain(field);
      if (!fields.length) expect(said, kind).toContain("has no fields in data");
      expect(said, kind).toMatch(/take it out/);
    }
  });

  it("a cast entry saved with data.creature is refused, and the refusal says mobile", () => {
    const said = refusal(() => save("cast", { creature: "commoner" }));
    expect(said).toBe("data.creature is not a field of a cast entry. The data of a cast entry has mobile, mood and knows: take it out, and put what it says in one of those or in the entry's text");
    expect(() => save("cast", { mobile: "commoner", mood: "nervous", knows: ["The well went dry."] })).not.toThrow();
  });

  it("a setting takes no field at all; a theme takes its time and its headlines and nothing else (#486)", () => {
    expect(KIND_DATA_FIELDS.theme.fields).toEqual(["schedule", "headlines"]);
    expect(refusal(() => save("theme", { tone: "grim" }))).toBe("data.tone is not a field of a theme. The data of a theme has schedule and headlines: take it out, and put what it says in one of those or in the entry's text");
    for (const kind of ["setting"] as const) {
      expect(KIND_DATA_FIELDS[kind].fields, kind).toEqual([]);
      expect(refusal(() => save(kind, { faction: "hutt" })), kind).toBe(`data.faction is not a field of ${KIND_WORDS[kind]}. ${KIND_WORDS[kind][0]?.toUpperCase()}${KIND_WORDS[kind].slice(1)} has no fields in data: take it out, and put what it says in the entry's text`);
      // no data, an empty one and one given as text are the same thing
      for (const none of [undefined, null, "", {}, "{}"]) expect(() => save(kind, none), `${kind} ${JSON.stringify(none)}`).not.toThrow();
      expect(refusal(() => save(kind, '{"faction":"hutt"}')), kind).toContain("data.faction is not a field");
    }
  });

  it("a retired template kind is refused whatever its data, by the sentence that says it is retired (#482)", () => {
    for (const kind of RETIRED_KINDS) {
      expect(kind in KIND_DATA_FIELDS, kind).toBe(false);
      expect(strayFields(kind, { faction: "hutt" }), kind).toEqual([]);
      for (const data of [undefined, {}, { faction: "hutt" }]) expect(refusal(() => save(kind, data)), kind).toBe(`a ${kind.replace(/_/g, " ")} is a retired kind: the store keeps such an entry archived, to be read with its versions, and nothing new is saved with it. Write a playable story (kind story), or copy an approved one, instead`);
    }
  });

  it("names every field that is not the kind's in one sentence, whatever it holds", () => {
    expect(refusal(() => save("cast", { mobile: "commoner", creature: "commoner", voice: null, owes: "" }))).toBe(
      "data.creature, data.voice and data.owes are not fields of a cast entry. The data of a cast entry has mobile, mood and knows: take them out, and put what they say in one of those or in the entry's text",
    );
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}`, i]));
    expect(refusal(() => save("theme", many))).toMatch(/^data\.f0, data\.f1, .*data\.f7 and 3 more are not fields of a theme\. /);
    // a name of any length is said short
    expect(refusal(() => save("theme", { ["x".repeat(300)]: 1 }))).toContain(`data.${"x".repeat(40)} is not`);
  });

  it("a field of another kind is refused like any other", () => {
    expect(refusal(() => save("place", { ...LEAST.place, mobile: "commoner" }))).toContain("data.mobile is not a field of a place. The data of a place has planet, x and z");
    expect(refusal(() => save("event", { phases: LEAST.arc.phases }))).toContain("data.phases is not a field of a server event. The data of a server event has holiday, attendance and schedule");
    expect(refusal(() => save("arc", { ...LEAST.arc, holiday: "lifeday" }))).toContain("data.holiday is not a field of an arc. The data of an arc has phases, outcomes, audience, schedule and pattern");
  });

  it("what is wrong with a field the kind has is said first: the stray field does not hide it", () => {
    expect(refusal(() => save("place", { planet: "tatooine", x: 10, creature: "commoner" }))).toMatch(/^a place needs data: planet/);
    expect(refusal(() => save("arc", { phase: [] }))).toMatch(/^an arc needs data\.phases/);
    expect(refusal(() => save("event", { holiday: "no_such_day", extra: 1 }))).not.toContain("data.extra");
  });

  it("a playable story's fields are its plan's: the plan's own check names what it does not take", () => {
    expect(strayFields("story", { quests: [], anything: 1 })).toEqual([]);
    expect(refusal(() => save("story", { quests: [{ title: "The well", text: "Find it.", steps: [{ kind: "message", title: "Go", text: "Go on." }] }], anything: 1 }))).toMatch(/the story is not complete\.[\s\S]*"anything", which it does not take/);
  });
});

describe("the fields the service writes itself", () => {
  it("are named as such, and are no field a form or a tool describes", () => {
    expect(Object.keys(KIND_DATA_FIELDS.place.service ?? {})).toEqual(["seen"]);
    expect(Object.keys(KIND_DATA_FIELDS.arc.service ?? {})).toEqual(["from"]);
    for (const kind of KINDS) {
      const { fields, service = {}, required = [] } = KIND_DATA_FIELDS[kind];
      for (const name of Object.keys(service)) {
        expect(fields, `${kind}.${name}`).not.toContain(name);
        expect(Object.keys(dataFields()), `${kind}.${name}`).not.toContain(name);
        expect(service[name]?.length, `${kind}.${name}`).toBeGreaterThan(20);
      }
      for (const name of required) expect(fields, `${kind}.${name}`).toContain(name);
      if (kind !== "place" && kind !== "arc") expect(service, kind).toEqual({});
    }
  });

  it("a good spot kept from a world change is saved, and saved again when a person edits it", () => {
    const change: WorldChange = { id: "arc:the-raids:1:0", key: "the-raids:1:0", arc: "the-raids", phase: 0, kind: "npc", state: "applied", spec: JSON.stringify({ kind: "npc", mobile: "tusken_raider", planet: "tatooine", x: 60.4, z: -5100.2 }), objects: "[]", created: "2026-12-18T09:00:00.000Z", updated: "2026-12-18T09:00:00.000Z" };
    const spot = spotFrom(change, "2026-12-18T10:00:00.000Z");
    expect(JSON.parse(spot.data)).toMatchObject({ planet: "tatooine", x: 60, z: -5100, seen: { at: "2026-12-18T10:00:00.000Z", from: "arc:the-raids:1:0" } });
    const saved = checkContent({ ...spot }, "a-good-spot");
    expect(JSON.parse(saved.data)).toHaveProperty("seen");
    // the Lore page sends the entry's data back whole when its title is changed
    expect(() => checkContent({ ...spot, title: "The ridge above the well", data: JSON.parse(saved.data) }, "a-good-spot")).not.toThrow();
    // and it is a place's field only
    expect(refusal(() => save("cast", { seen: { at: "2026-12-18T10:00:00.000Z" } }))).toContain("data.seen is not a field of a cast entry");
  });

  it("an arc drafted from a pattern is saved with where it came from, and saved again when a person edits it", () => {
    const pattern = { id: "a-rare-vein", title: "The {type} rush", summary: "{type} was found on {planet}.", text: "Miners race for {type}.", data: JSON.stringify({ pattern: { classes: ["iron_kammris"] }, phases: [{ title: "The rush", text: "{type} is dug on {planet}." }] }) };
    const filled = fillPattern(pattern, { type: "Oxaxis", class: "Kammris Iron", planet: "tatooine" });
    expect(JSON.parse(filled.data).from).toEqual({ pattern: "a-rare-vein", type: "Oxaxis", planet: "tatooine" });
    const saved = checkContent({ kind: "arc", ...filled }, "the-oxaxis-rush");
    expect(() => checkContent({ kind: "arc", ...filled, title: "The Oxaxis rush, told again", data: JSON.parse(saved.data) }, "the-oxaxis-rush")).not.toThrow();
    expect(refusal(() => save("place", { ...LEAST.place, from: { pattern: "a-rare-vein" } }))).toContain("data.from is not a field of a place");
  });

  it("a draft a pattern writes does not carry a field the pattern holds and an arc does not have", () => {
    // a pattern saved by an earlier version may hold one: its drafts are still written, without it
    const pattern = { id: "a-rare-vein", title: "The {type} rush", summary: "{type} was found.", text: "Miners race for {type}.", data: JSON.stringify({ pattern: { classes: ["iron_kammris"] }, mood: "tense on {planet}", phases: [{ title: "The rush", text: "{type} is dug." }] }) };
    const filled = fillPattern(pattern, { type: "Oxaxis", class: "Kammris Iron", planet: "tatooine" });
    expect(Object.keys(JSON.parse(filled.data)).sort()).toEqual(["from", "phases"]);
    expect(() => checkContent({ kind: "arc", ...filled }, "the-oxaxis-rush")).not.toThrow();
  });
});

describe("the list itself", () => {
  it("is the one content-form.ts hands on, for the field tables and the pages", () => {
    expect(HANDED_ON).toBe(KIND_DATA_FIELDS);
    expect(Object.keys(KIND_DATA_FIELDS).sort()).toEqual([...KINDS].sort());
  });

  it("strayFields reads the object, in the order it was written; what is no object has none", () => {
    expect(strayFields("cast", { voice: "low", mobile: "commoner", creature: "commoner" })).toEqual(["voice", "creature"]);
    expect(strayFields("place", { planet: "tatooine", x: 1, z: 2, seen: {} })).toEqual([]);
    for (const none of [undefined, null, "text", 3, ["a"]]) expect(strayFields("cast", none)).toEqual([]);
    // a name every object answers to is no field the service writes
    const odd = JSON.parse('{"planet":"tatooine","x":1,"z":2,"constructor":1,"toString":"x","__proto__":{"seen":1}}') as Record<string, unknown>;
    expect(strayFields("place", odd)).toEqual(["constructor", "toString", "__proto__"]);
    expect(refusal(() => save("place", odd))).toMatch(/^data\.constructor, data\.toString and data\.__proto__ are not fields of a place\./);
    expect(refusal(() => save("arc", { ...LEAST.arc, hasOwnProperty: 1 }))).toContain("data.hasOwnProperty is not a field of an arc");
    expect(strayRefusal("event", ["extra"])).toBe("data.extra is not a field of a server event. The data of a server event has holiday, attendance and schedule: take it out, and put what it says in one of those or in the entry's text");
  });
});
