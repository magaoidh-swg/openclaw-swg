// drivers/<driver>/guides.generated.ts must be what scripts/gen.mjs makes from
// skills/<driver>/ and prompts/<driver>.md (run `bun run gen` after editing them).
// The same for the pages' copy of the content form, the Studio's copy of what each page is, and for the field tables
// of docs/design/domain.md.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkContent } from "../packages/core/content.js";
import { dataFields, KIND_DATA_FIELDS } from "../packages/core/content-form.js";
import { PLAN_FIELDS } from "../packages/core/plan.js";
import { CONTENT_KINDS } from "../packages/core/store.js";

const gen = (await import("../scripts/gen.mjs" as string)) as {
  DRIVERS: string[];
  guidesModule: (driver: string) => string;
  CONTENT_FORM_FILE: string;
  contentFormModule: () => Promise<string>;
  PAGES_FILE: string;
  pagesFile: () => Promise<string>;
  DOMAIN_FILE: string;
  ENTRY_REQUIRED: string[];
  domainFieldBlocks: () => Promise<Record<string, string>>;
  domainMarkers: (text: string) => string[];
  domainDocument: (text: string, blocks: Record<string, string>) => string;
};

describe("generated guides", () => {
  it("there is at least one driver with skills", () => {
    expect(gen.DRIVERS).toContain("swg-source");
  });
  for (const driver of gen.DRIVERS) {
    it(`${driver}: guides.generated.ts is up to date`, () => {
      expect(readFileSync(`drivers/${driver}/guides.generated.ts`, "utf8").replace(/\r\n/g, "\n")).toBe(gen.guidesModule(driver));
    });
  }
});

describe("the content form's fields for the pages", () => {
  it("content-form.generated.ts is what packages/core/content-form.ts says now (bun run gen)", async () => {
    expect(readFileSync(gen.CONTENT_FORM_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(await gen.contentFormModule());
  });
});

describe("what each page is, for the Studio", () => {
  it("apps/studio/src/studio/pages.json is what apps/web/src/lib/page-context.ts and nav.ts say now (bun run gen)", async () => {
    expect(readFileSync(gen.PAGES_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(await gen.pagesFile());
  });
});

// docs/design/domain.md says, for every kind of the lore, which fields it has. Those tables are written by
// `bun run gen` from what the forms and the tool `draft` read, so the document cannot say less than the code.
describe("the domain model's field tables", () => {
  const text = readFileSync(gen.DOMAIN_FILE, "utf8").replace(/\r\n/g, "\n");

  it("docs/design/domain.md is what the code describes now (bun run gen)", async () => {
    expect(gen.domainDocument(text, await gen.domainFieldBlocks())).toBe(text);
  });

  it("has a table for every kind of the lore, and for each part that has fields of its own", async () => {
    const blocks = await gen.domainFieldBlocks();
    const marked = gen.domainMarkers(text);
    for (const name of [...CONTENT_KINDS, "entry", "phase", "reward", "world_change", "headline"]) {
      expect(Object.keys(blocks), name).toContain(name);
      expect(marked, name).toContain(name);
    }
    expect([...marked].sort()).toEqual(Object.keys(blocks).sort());
  });

  it("every field the form describes belongs to a kind, and every field of a kind is in its table", async () => {
    const blocks = await gen.domainFieldBlocks();
    const held = Object.values(KIND_DATA_FIELDS).flatMap((k) => [...k.fields]);
    expect([...new Set(held)].sort()).toEqual(Object.keys(dataFields()).sort());
    // a field several kinds share is whole in one of them and narrowed to its own words in the others (`only`), or
    // narrowed in every one of them, which together take each of its words (a schedule: a theme, an event, an arc)
    for (const field of new Set(held.filter((f, i) => held.indexOf(f) !== i))) {
      const sharing = Object.values(KIND_DATA_FIELDS).filter((k) => k.fields.includes(field));
      const whole = sharing.filter((k) => !k.only?.[field]);
      if (whole.length) expect(whole, field).toHaveLength(1);
      else expect([...new Set(sharing.flatMap((k) => [...(k.only?.[field] ?? [])]))].sort(), field).toEqual(Object.keys((dataFields()[field] as { properties: Record<string, unknown> }).properties).sort());
    }
    for (const [kind, { fields, service = {} }] of Object.entries(KIND_DATA_FIELDS)) {
      for (const field of fields) expect(blocks[kind], `${kind}.${field}`).toContain(`| \`data.${field}\` |`);
      // a field the service writes itself is in the table as such, and is no field the form describes
      for (const field of Object.keys(service)) expect(blocks[kind], `${kind}.${field}`).toContain(`| \`data.${field}\` | written by the service |`);
      // and the table has no row for anything else: what it lists is what a save takes (#494)
      const rows = [...(blocks[kind] ?? "").matchAll(/^\| `data\.([a-zA-Z]+)` \|/gm)].map((m) => m[1]);
      expect(rows, kind).toEqual([...fields, ...Object.keys(service)]);
    }
    for (const fields of Object.values(PLAN_FIELDS)) for (const field of fields) expect(blocks.story, field).toContain(`\`${field}\``);
  });

  it("a schedule is the words of when each timed kind takes, in its table and at a save (#495, #486)", async () => {
    const blocks = await gen.domainFieldBlocks();
    expect(KIND_DATA_FIELDS.event.only).toEqual({ schedule: ["repeat"] });
    expect(KIND_DATA_FIELDS.theme.only).toEqual({ schedule: ["repeat", "during", "with", "follows", "maxDays", "until"] });
    const words = Object.keys((dataFields().schedule as { properties: Record<string, unknown> }).properties);
    expect(words).toContain("hold");
    const entries = {
      event: { kind: "event", title: "The fete", summary: "Lanterns.", text: "Come.", starts: "2026-12-20T00:00:00Z", ends: "2027-01-06T00:00:00Z" },
      theme: { kind: "theme", title: "The fete", summary: "Lanterns.", text: "Come.", starts: "2026-12-20T00:00:00Z", ends: "2027-01-06T00:00:00Z" },
    };
    const a = { event: "a server event", theme: "a theme" } as const;
    for (const kind of ["event", "theme", "arc"] as const) {
      for (const word of words) {
        const taken = KIND_DATA_FIELDS[kind].only?.schedule?.includes(word) ?? false;
        expect(blocks[kind]?.includes(`\`data.schedule.${word}\``), `${kind} ${word}`).toBe(taken);
        if (kind !== "arc" && !taken) expect(() => checkContent({ ...entries[kind], data: { schedule: { [word]: 1 } } }, "the-fete"), `${kind} ${word}`).toThrow(new RegExp(`schedule\\.${word}: ${a[kind]} does not take it`));
      }
    }
    // every word some kind takes
    expect(words.filter((w) => !(["event", "theme", "arc"] as const).some((k) => KIND_DATA_FIELDS[k].only?.schedule?.includes(w)))).toEqual([]);
    expect(() => checkContent({ ...entries.event, data: { schedule: { repeat: "yearly" } } }, "the-fete")).not.toThrow();
    expect(() => checkContent({ ...entries.theme, data: { schedule: { repeat: "yearly" }, headlines: { begins: "The lanterns are lit." } } }, "the-fete")).not.toThrow();
  });

  it("a kind or a field the code gains and the document lacks fails", async () => {
    const blocks = await gen.domainFieldBlocks();
    // a new kind, or a new part: there is no marker for its table
    expect(() => gen.domainDocument(text, { ...blocks, faction: "| `data.side` |" })).toThrow(/no field table for: faction/);
    // a new field of a kind there is: its table is another, so the document is stale
    expect(gen.domainDocument(text, { ...blocks, cast: `${blocks.cast}\n| \`data.voice\` | text | no | its type only | - |` })).not.toBe(text);
    // a table the code has nothing for
    expect(() => gen.domainDocument(`${text}\n<!-- fields:ghost -->\n<!-- /fields:ghost -->\n`, blocks)).toThrow(/nothing for: ghost/);
  });

  it("a save refuses an entry without what the tables say it needs", () => {
    const entry = { kind: "setting", title: "The year", summary: "A year after Yavin.", text: "The Empire rules." };
    expect(() => checkContent(entry, "the-year")).not.toThrow();
    for (const field of gen.ENTRY_REQUIRED) expect(() => checkContent({ ...entry, [field]: undefined }, "the-year"), field).toThrow();
    const spot = { planet: "tatooine", x: 10, z: 20 };
    expect(() => checkContent({ ...entry, kind: "place", data: spot }, "a-spot")).not.toThrow();
    for (const field of KIND_DATA_FIELDS.place.required ?? []) expect(() => checkContent({ ...entry, kind: "place", data: { ...spot, [field]: undefined } }, "a-spot"), field).toThrow();
    expect(KIND_DATA_FIELDS.arc.required).toEqual(["phases"]);
    expect(() => checkContent({ ...entry, kind: "arc", data: {} }, "an-arc")).toThrow(/phases/);
  });

  it("a save refuses a field of data that the kind's table does not list, and takes every field it does (#494)", async () => {
    const blocks = await gen.domainFieldBlocks();
    const entry = { title: "The year", summary: "A year after Yavin.", text: "The Empire rules.", starts: "2026-12-19T18:00:00Z" };
    const least: Record<string, Record<string, unknown>> = { place: { planet: "tatooine", x: 10, z: 20 }, arc: { phases: [{ title: "The raids", text: "Raiders gather." }] } };
    for (const kind of CONTENT_KINDS) {
      if (kind === "story") continue;
      const { fields, service = {} } = KIND_DATA_FIELDS[kind];
      // a kind with no field of its own takes no field at all, and its table says so
      if (!fields.length) expect(blocks[kind], kind).toContain("a save refuses any field in `data`");
      else expect(blocks[kind], kind).toContain("A save refuses a field of `data` that is not in this table.");
      expect(() => checkContent({ ...entry, kind, data: { ...least[kind], anything: 1 } }, "an-entry"), kind).toThrow(new RegExp(`data\\.anything is not a field of .*${fields.length ? fields[fields.length - 1] : "has no fields in data"}`));
      // what the service writes itself is taken as it stands
      for (const field of Object.keys(service)) expect(() => checkContent({ ...entry, kind, data: { ...least[kind], [field]: { at: "2026-12-18T10:00:00.000Z" } } }, "an-entry"), `${kind}.${field}`).not.toThrow();
      // every field of every other kind is refused here
      for (const other of Object.keys(dataFields()).filter((f) => !fields.includes(f))) expect(() => checkContent({ ...entry, kind, data: { ...least[kind], [other]: 1 } }, "an-entry"), `${kind}.${other}`).toThrow();
    }
  });
});
