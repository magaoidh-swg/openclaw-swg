// One plugin per game era. A plugin is a channel (in-game tells to an agent) and nothing else: the
// tools come from the MCP server, whose host names them `<server name>__<tool>`. A plugin that
// registered tools would put bare names such as `read` or `status` into the host's own list.
// Each plugin's id, package name and version follow the same rules, so deploy scripts can derive
// the tarball name from the id.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ERAS = {
  "swg-emu-precu": { era: "SWGEmu Pre-CU (Core3)" },
} as const;

const root = new URL("../plugins/", import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
/**
 * The plugins of this checkout: a folder with a package.json. A build leaves `plugins/<id>/dist/`
 * behind, ignored by git, after a plugin is renamed or removed (swg-source-cuh, swg-source-nge):
 * an old clone still has that folder, and it is no plugin.
 */
const plugins = () => readdirSync(root).filter((id) => existsSync(new URL(`${id}/package.json`, root)));

describe("per-era plugins", () => {
  it("plugins/ holds exactly one plugin per era", () => {
    expect(plugins().sort()).toEqual(Object.keys(ERAS).sort());
  });

  for (const id of Object.keys(ERAS)) {
    describe(id, () => {
      const pkg = json(`${id}/package.json`);
      const manifest = json(`${id}/openclaw.plugin.json`);

      it("manifest id is the folder name; package name and versions match", () => {
        expect(manifest.id).toBe(id);
        expect(pkg.name).toBe(`openclaw-${id}`);
        expect(manifest.version).toBe(pkg.version);
        expect(pkg.openclaw.extensions).toEqual(["./index.ts"]);
      });

      it("is a channel and registers no tools, and ships no skills", () => {
        expect(manifest.contracts?.tools ?? []).toEqual([]);
        expect(manifest.skills).toBeUndefined();
        expect(existsSync(new URL(`${id}/skills`, root))).toBe(false);
        expect(readFileSync(new URL(`${id}/index.ts`, root), "utf8")).not.toMatch(/registerTool|registerFull/);
        expect(manifest.channels).toEqual([id]);
      });

      it("the channel is named after the plugin", () => {
        expect(pkg.openclaw.channel.id).toBe(id);
      });
    });
  }
});

describe("tool names", () => {
  it("no driver's tool carries an era's prefix", async () => {
    const source = await import("../drivers/swg-source/tools.ts");
    const core3 = await import("../drivers/core3/tools.ts");
    const { createDockerClient } = await import("../packages/docker-engine/docker.ts");
    const docker = createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 });
    const names = [...source.createTools(source.resolveSettings({}), docker), ...core3.createTools(core3.resolveSettings({}), docker)].map((t) => t.name);
    expect(names.length).toBeGreaterThan(55);
    for (const name of names) expect(name).toMatch(/^(?!nge_|precu_)[a-z]+(?:_[a-z]+)*$/);
  });
});
