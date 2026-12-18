// drivers/<driver>/guides.generated.ts must be what scripts/gen.mjs makes from
// skills/<driver>/ and prompts/<driver>.md (run `bun run gen` after editing them).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gen = (await import("../scripts/gen.mjs" as string)) as { DRIVERS: string[]; guidesModule: (driver: string) => string; CONTENT_FORM_FILE: string; contentFormModule: () => Promise<string> };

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
