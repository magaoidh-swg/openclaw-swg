#!/usr/bin/env node
// Set the server's version in every file that carries it. Run from the repository root:
//   node scripts/bump-version.mjs 0.24.0
//
// Each file is changed at its own version line only. Replacing the old version string everywhere
// is wrong: a lock file also holds other packages' ranges, and "^20.19.0" contains "0.19.0".
// The OpenClaw plugins have their own versions (plugins/<id>/package.json and openclaw.plugin.json).
import { readFileSync, writeFileSync } from "node:fs";

const next = process.argv[2] ?? "";
if (!/^\d+\.\d+\.\d+$/.test(next)) {
  console.error("usage: node scripts/bump-version.mjs <major.minor.patch>");
  process.exit(2);
}
const now = JSON.parse(readFileSync("package.json", "utf8")).version;
if (now === next) {
  console.error(`already at ${next}`);
  process.exit(2);
}

/** [file, the exact text that carries the version now, the same text with the new one] */
const places = [
  ["package.json", `"version": "${now}"`, `"version": "${next}"`],
  ["package-lock.json", `"name": "swg-gamemaster",\n  "version": "${now}"`, `"name": "swg-gamemaster",\n  "version": "${next}"`],
  ["package-lock.json", `"name": "swg-gamemaster",\n      "version": "${now}"`, `"name": "swg-gamemaster",\n      "version": "${next}"`],
  ["drivers/swg-source/main.ts", `export const VERSION = "${now}";`, `export const VERSION = "${next}";`],
  ["drivers/core3/main.ts", `export const VERSION = "${now}";`, `export const VERSION = "${next}";`],
  ["apps/web/package.json", `"version": "${now}"`, `"version": "${next}"`],
  ["apps/studio/pyproject.toml", `version = "${now}"`, `version = "${next}"`],
  ["apps/studio/src/studio/app.py", `"${now}"`, `"${next}"`],
  ["apps/studio/uv.lock", `name = "swg-gamemaster-studio"\nversion = "${now}"`, `name = "swg-gamemaster-studio"\nversion = "${next}"`],
];

for (const [file, from, to] of places) {
  const text = readFileSync(file, "utf8");
  const crlf = text.includes("\r\n");
  const body = crlf ? text.replace(/\r\n/g, "\n") : text;
  const found = body.split(from).length - 1;
  if (found !== 1) {
    console.error(`${file}: expected its version line once, found it ${found} time(s): ${JSON.stringify(from)}`);
    process.exit(1);
  }
  const out = body.replace(from, to);
  writeFileSync(file, crlf ? out.replace(/\n/g, "\r\n") : out);
  console.log(`${file}: ${now} -> ${next}`);
}
console.log("Now add the release to docs/history/CHANGELOG.md.");
