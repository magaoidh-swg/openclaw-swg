// One Bun version for the image, the tests in CI and the documents: a pin that moves in one place only
// would have CI test another runtime than the image runs.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");

it("the image, the workflows and the documents name one Bun version", () => {
  const images = [...read("Dockerfile").matchAll(/^FROM oven\/bun:(\S+?)-alpine\b/gm)].map((m) => m[1]);
  expect(images).toHaveLength(2);
  const version = images[0] as string;
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(images[1]).toBe(version);
  for (const file of [".github/workflows/ci.yml", ".github/workflows/scenarios.yml"]) {
    const pins = [...read(file).matchAll(/bun-version: (\S+)/g)].map((m) => m[1]);
    expect(pins.length, file).toBeGreaterThan(0);
    for (const pin of pins) expect(pin, file).toBe(version);
  }
  // CI builds the image from the mirror's copy of the same base
  expect(read(".github/workflows/ci.yml")).toContain(`docker tag mirror.gcr.io/oven/bun:${version}-alpine oven/bun:${version}-alpine`);
  for (const file of ["docs/mcp-server.md", ".agents/skills/gm-checks/SKILL.md"]) expect(read(file), file).toContain(`Bun ${version}`);
});
