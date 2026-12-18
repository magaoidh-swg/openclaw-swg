// bun run scenarios: the scenarios of issue #140, with a real model. Not part of bun run test: they spend money.
// Bundles drivers/swg-source/scenarios/cli.ts (TypeScript) into a file of its own and runs it with the arguments given.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "gm-scenarios-"));
const out = join(dir, "scenarios.mjs");
try {
  await build({
    entryPoints: ["drivers/swg-source/scenarios/cli.ts"],
    outfile: out,
    format: "esm",
    platform: "node",
    target: "node22",
    bundle: true,
    banner: { js: `import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);` },
  });
  const run = spawnSync(process.execPath, [out, ...process.argv.slice(2)], { stdio: "inherit" });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
