// One plugin per game era. Each plugin's id, package name, version and tool
// prefix follow the same rules, so an agent's allow-list can pick its era by
// prefix and deploy scripts can derive the tarball name from the id.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ERAS = {
  "swg-emu-precu": { prefix: "precu_", era: "SWGEmu Pre-CU (Core3)" },
  "swg-source-nge": { prefix: "nge_", era: "SWG Source pure NGE" },
  "swg-source-cuh": { prefix: "cuh_", era: "SWG Source CU hybrid" },
} as const;

const root = new URL("../plugins/", import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8"));

describe("per-era plugins", () => {
  it("plugins/ holds exactly one folder per era", () => {
    expect(readdirSync(root).sort()).toEqual(Object.keys(ERAS).sort());
  });

  for (const [id, { prefix }] of Object.entries(ERAS)) {
    describe(id, () => {
      const pkg = json(`${id}/package.json`);
      const manifest = json(`${id}/openclaw.plugin.json`);

      it("manifest id is the folder name; package name and versions match", () => {
        expect(manifest.id).toBe(id);
        expect(pkg.name).toBe(`openclaw-${id}`);
        expect(manifest.version).toBe(pkg.version);
        expect(pkg.openclaw.extensions).toEqual(["./index.ts"]);
      });

      it(`every tool is ${prefix}*`, () => {
        for (const tool of manifest.contracts.tools as string[]) expect(tool.startsWith(prefix), tool).toBe(true);
      });

      it("a channel, when declared, is named after the plugin", () => {
        for (const channel of (manifest.channels ?? []) as string[]) expect(channel).toBe(id);
        if (pkg.openclaw.channel) expect(pkg.openclaw.channel.id).toBe(id);
      });
    });
  }
});
