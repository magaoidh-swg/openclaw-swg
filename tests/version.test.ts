// The MCP server reports the repository's version; a v<version> tag publishes the image under it.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("drivers report the package version", () => {
  const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(readFileSync("drivers/swg-source/main.ts", "utf8")).toContain(`export const VERSION = "${version}";`);
});
