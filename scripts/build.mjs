import { build } from "esbuild";
import { existsSync, readdirSync } from "node:fs";

// The MCP server of each driver: one self-contained file, dependencies bundled.
// The banner gives bundled CommonJS dependencies a require().
for (const id of readdirSync("drivers")) {
  const entry = `drivers/${id}/main.ts`;
  if (!existsSync(entry)) continue;
  await build({
    entryPoints: [entry],
    outfile: `dist/${id}-mcp.mjs`,
    format: "esm",
    platform: "node",
    target: "node22",
    bundle: true,
    banner: { js: `import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);` },
  });
  console.log(`built ${entry} -> dist/${id}-mcp.mjs`);
}
