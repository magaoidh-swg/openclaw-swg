// What agents and the pages read names no plugin, agent host or gateway (issue #315): since 0.41.0 (#229) this
// service answers every name itself and there is none. docs/tools/*.md are every tool's description as the
// drivers give it (tool-docs.test.ts keeps them so), and guides.generated.ts every guide an agent is served.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REQUIRED_KEYS } from "../drivers/core3/server.ts";
import { consoleLine } from "../drivers/swg-source/parse.ts";

const STALE = /\bplug-?ins?\b|agent host|\bopenclaw\b|\bgateway\b|runs outside|in a host that|openclaw-swg #/i;

const stale = (text: string): string[] => text.split("\n").filter((line) => STALE.test(line));

describe("no wording from before this service answered every name itself (#315)", () => {
  for (const file of ["docs/tools/swg-source.md", "docs/tools/core3.md", "drivers/swg-source/guides.generated.ts", "drivers/core3/guides.generated.ts"]) {
    it(`${file} names no plugin, agent host or gateway`, () => {
      expect(stale(readFileSync(file, "utf8"))).toEqual([]);
    });
  }

  it("Core3's settings and the NGE console's refusal say the same", () => {
    expect(stale(Object.values(REQUIRED_KEYS).join("\n"))).toEqual([]);
    let refused = "";
    try {
      consoleLine("game kill");
    } catch (e) {
      refused = (e as Error).message;
    }
    expect(refused).toContain("is not a read-only console command");
    expect(stale(refused)).toEqual([]);
  });
});
