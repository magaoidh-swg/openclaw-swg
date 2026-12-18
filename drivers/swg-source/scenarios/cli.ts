/** `bun run scenarios`: scripts/scenarios.mjs bundles this file and runs it from the repository's root. */
import { readFileSync } from "node:fs";
import { main } from "./run.js";

const root = process.cwd();
const version = (JSON.parse(readFileSync(`${root}/package.json`, "utf8")) as { version: string }).version;
process.exitCode = await main(process.argv.slice(2), root, version);
