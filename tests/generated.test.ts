// drivers/<driver>/guides.generated.ts must be what scripts/gen.mjs makes from
// skills/<driver>/ and prompts/<driver>.md (run `npm run gen` after editing them).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gen = (await import("../scripts/gen.mjs" as string)) as { DRIVERS: string[]; guidesModule: (driver: string) => string; webAssetsModule: () => string };

describe("generated web assets", () => {
  it("packages/web/assets.generated.ts is up to date with web/ (run npm run gen)", () => {
    expect(readFileSync("packages/web/assets.generated.ts", "utf8").replace(/\r\n/g, "\n")).toBe(gen.webAssetsModule());
  });
});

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
