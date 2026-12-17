// A tool's name says what it does, never the driver or the era: an instance offers one driver's
// tools, and a program that connects to several MCP servers tells them apart by itself.
import { describe, expect, it } from "vitest";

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
