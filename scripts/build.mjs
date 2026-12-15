// Transpile each plugin's entry files to dist/.
//
// OpenClaw (verified on 2026.7.1) loads
// TypeScript entries directly only for source checkouts and link-installs;
// `openclaw plugins install <tarball>` requires compiled runtime output next
// to the TS entry (./dist/index.js is the first candidate it probes). So
// packages ship both: index.ts as the readable source of truth, dist/index.js
// as what actually runs.
//
// Channel plugins also ship secret-contract-api.ts, the lightweight artifact
// OpenClaw reads for SecretRef planning; built OpenClaw prefers its dist/ copy.
import { build } from "esbuild";
import { existsSync, readdirSync } from "node:fs";

const ENTRIES = ["index", "secret-contract-api"];

for (const id of readdirSync("plugins")) {
  for (const name of ENTRIES) {
    const entry = `plugins/${id}/${name}.ts`;
    if (!existsSync(entry)) continue;
    // bundle:true so multi-file plugins (and any real deps) collapse into one
    // self-contained file; node: builtins stay external via platform.
    // The openclaw SDK stays external too: it exists only inside the gateway,
    // which resolves it for loaded plugins (type-only imports erase anyway).
    await build({
      entryPoints: [entry],
      outfile: `plugins/${id}/dist/${name}.js`,
      format: "esm",
      platform: "node",
      target: "es2022",
      bundle: true,
      external: ["openclaw", "openclaw/*"],
    });
    console.log(`built ${entry} -> plugins/${id}/dist/${name}.js`);
  }
}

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
