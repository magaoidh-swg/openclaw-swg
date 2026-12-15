// Every driver's MCP server reports the repository's version; a v<version> tag publishes the image under it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("drivers report the package version", () => {
  const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  const drivers = readdirSync("drivers").filter((d) => existsSync(`drivers/${d}/main.ts`));
  expect(drivers.sort()).toEqual(["core3", "swg-source"]);
  for (const d of drivers) expect(readFileSync(`drivers/${d}/main.ts`, "utf8"), d).toContain(`export const VERSION = "${version}";`);
});
