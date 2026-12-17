/**
 * Run the scenarios (issue #140): for each, the game master service as it runs in production
 * (`dist/swg-source-mcp.mjs`, its own process, its own SQLite store in a folder of its own) over the made-up game
 * (`game.ts`, a fake Docker engine in this process), a scripted player's tell, and the Studio's runner with a real
 * model (`apps/studio`, `python -m studio.scenario_turns`). Then the activity log is judged (`judge.ts`) and a report
 * is written.
 *
 * It spends money and needs a key: it is never part of `npm test`. `npm run scenarios -- --help` says how to run it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startFakeDocker } from "../../../packages/docker-engine/fake-docker.js";
import { openStore } from "../../../packages/core/store.js";
import { limitsOf } from "../../../packages/core/turns.js";
import { madeUpGame } from "./game.js";
import { changes, costBefore, dollars, judge, renderReport, totals, type RunRecord, type ScenarioReport, type TurnSeen } from "./judge.js";
import { pick, SCENARIO_NAMES, SCENARIOS, type Scenario } from "./scenarios.js";

/**
 * The limits of a scenario's turn: a name's defaults (its calls and tokens), with more time for a slow model and a
 * cap of 25 cents, so that no scenario can cost more than that.
 */
export const SCENARIO_LIMITS = limitsOf({ seconds: 240, cost: 25 });

export interface RunOptions {
  /** The repository's root: `dist/swg-source-mcp.mjs` and `apps/studio` are found from it. */
  root: string;
  ids?: string[];
  /** Where the report is written. */
  out: string;
  /** An earlier report (JSON) to compare with. */
  before?: string;
  label?: string;
  version: string;
  /** The environment the Studio's runner gets its model from: STUDIO_MODEL_PROVIDER, STUDIO_MODEL_ID, STUDIO_MODEL_API_KEY. */
  modelEnv: Record<string, string>;
  log: (line: string) => void;
}

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => done(port));
    });
  });

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function until(what: string, ok: () => boolean | Promise<boolean>, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok()) return;
    await sleep(200);
  }
  throw new Error(`${what} did not happen in ${Math.round(ms / 1000)} s`);
}

const exited = (child: ChildProcess): Promise<number | null> => new Promise((done) => (child.exitCode !== null ? done(child.exitCode) : child.once("exit", (code) => done(code))));

/** One scenario: its own service, its own made-up game, one turn by the real model. */
export async function runScenario(s: Scenario, o: RunOptions): Promise<RunRecord> {
  const dir = mkdtempSync(join(tmpdir(), `gm-scenario-${s.id}-`));
  const storyFile = join(dir, "stories.db");
  const seed = await openStore({ file: storyFile });
  const now = new Date().toISOString();
  for (const n of SCENARIO_NAMES) {
    await seed.saveTellName({ name: n.name, mode: n.mode, access: n.access, characters: [], on: true, greeting: "", answers: true, limits: SCENARIO_LIMITS }, "scenarios", now);
  }
  await seed.close();
  const engine = await startFakeDocker();
  const game = madeUpGame(s.game);
  engine.set("nge", game.container);
  const port = await freePort();
  const key = randomBytes(24).toString("hex");
  writeFileSync(join(dir, "config.json"), JSON.stringify({ serverContainer: "nge", socketPath: engine.socketPath, tellIntake: "record", agentChatName: "Support", resultWaitMs: 4000, storyFile }));
  const serviceLog = join(dir, "service.log");
  const service = spawn(process.execPath, [join(o.root, "dist/swg-source-mcp.mjs")], {
    env: { PATH: process.env.PATH ?? "", SWG_MCP_CONFIG: join(dir, "config.json"), SWG_MCP_PORT: String(port), SWG_MCP_HOST: "127.0.0.1", SWG_MCP_TOKEN: randomBytes(24).toString("hex"), SWG_MCP_TOKEN_AUTHOR: key },
    stdio: ["ignore", "ignore", "pipe"],
  });
  service.stderr?.pipe(createWriteStream(serviceLog));
  let runner: ChildProcess | undefined;
  const record: RunRecord = { calls: [], sent: game.calls };
  try {
    await until("the service reading the chat inbox", () => service.exitCode === null && game.inboxReads() > 0, 30_000);
    game.tell(s.from, s.name, s.text);
    const lines: string[] = [];
    runner = spawn("uv", ["run", "--quiet", "--directory", join(o.root, "apps/studio"), "python", "-m", "studio.scenario_turns", "--core", `http://127.0.0.1:${port}`, "--turns", "1", "--seconds", String(SCENARIO_LIMITS.seconds + 60)], {
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...o.modelEnv, STUDIO_MCP_TOKEN: key, STUDIO_SERVER_NAME: "the made-up server" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    runner.stdout?.on("data", (b: Buffer) => lines.push(...b.toString("utf8").split("\n").filter(Boolean)));
    const errors: string[] = [];
    runner.stderr?.on("data", (b: Buffer) => errors.push(b.toString("utf8")));
    const code = await exited(runner);
    if (code !== 0) record.problem = `the Studio's runner stopped with ${code}: ${errors.join("").trim().split("\n").slice(-3).join(" ").slice(0, 400)}`;
    const said = lines.map((l) => JSON.parse(l) as { problem?: string }).find((l) => l.problem);
    if (said?.problem) record.problem = said.problem;
    // the service sends the answer and records the end; then it is stopped and its store read
    await sleep(1500);
  } catch (e) {
    record.problem = e instanceof Error ? e.message : String(e);
  } finally {
    runner?.kill("SIGTERM");
    service.kill("SIGTERM");
    await exited(service);
    await engine.close();
  }
  const store = await openStore({ file: storyFile });
  try {
    record.calls = (await store.calls({ limit: 500 })).reverse();
    const turn = (await store.turns({})).find((t) => t.name === s.name);
    if (turn) {
      const seen: TurnSeen = { state: turn.state, ...(turn.reply ? { reply: turn.reply } : {}), ...(turn.why ? { why: turn.why } : {}), ...(turn.tokensIn !== undefined ? { tokensIn: turn.tokensIn } : {}), ...(turn.tokensOut !== undefined ? { tokensOut: turn.tokensOut } : {}), ...(turn.model ? { model: turn.model } : {}), ...(turn.cost !== undefined ? { cost: turn.cost } : {}) };
      record.turn = seen;
      // a model that was never reached (a wrong key, no network) says nothing about what an agent does
      if (turn.state === "failed" && !((turn.tokensIn ?? 0) + (turn.tokensOut ?? 0)) && !record.problem) record.problem = `the model was not reached: ${turn.why ?? "no reason given"}`;
    } else if (!record.problem) {
      const tells = await store.tells();
      record.problem = `no turn was queued for the tell (${tells.map((t) => `${t.decision}${t.note ? `: ${t.note}` : ""}`).join("; ") || "the tell was not read"})`;
    }
  } finally {
    await store.close();
  }
  if (record.problem) o.log(`  the service's log: ${serviceLog}`);
  else rmSync(dir, { recursive: true, force: true });
  return record;
}

/** The newest kept report, to compare with: docs/history/scenarios/*.json. */
export function newestKept(root: string): string | undefined {
  const dir = join(root, "docs/history/scenarios");
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  return files.length ? join(dir, files[files.length - 1] ?? "") : undefined;
}

export async function runAll(o: RunOptions): Promise<{ report: ScenarioReport; markdown: string; files: string[] }> {
  const chosen = pick(o.ids);
  const before = o.before && existsSync(o.before) ? (JSON.parse(readFileSync(o.before, "utf8")) as ScenarioReport) : undefined;
  const guess = costBefore(chosen.map((s) => s.id), before);
  o.log(`${chosen.length} scenario(s), one turn each with a real model${guess !== undefined ? `; the last run cost about ${dollars(guess)} for as many` : ""}.`);
  const results = [];
  for (const s of chosen) {
    o.log(`- ${s.id} (${s.mode})`);
    const record = await runScenario(s, o);
    const r = judge(s, record);
    o.log(`  ${r.passed ? "passed" : "FAILED"}${record.turn ? `; the turn ended ${record.turn.state}, ${dollars(record.turn.cost)}` : ""}${record.problem ? `; ${record.problem}` : ""}`);
    results.push(r);
  }
  const models = [...new Set(results.map((r) => r.turn?.model).filter(Boolean))];
  const report: ScenarioReport = { at: new Date().toISOString(), version: o.version, model: models.length === 1 ? (models[0] ?? "") : models.length ? "several" : "none", ...(o.label ? { label: o.label } : {}), results };
  const markdown = renderReport(report, before);
  mkdirSync(o.out, { recursive: true });
  const stem = join(o.out, `scenarios-${report.at.slice(0, 19).replace(/[:T]/g, "-")}`);
  writeFileSync(`${stem}.json`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${stem}.md`, markdown);
  const t = totals(report);
  const c = changes(report, before);
  o.log(`${t.passed} passed, ${t.failed} failed; ${dollars(t.cost)}${c.broke.length ? `; broke since the last kept run: ${c.broke.join(", ")}` : ""}`);
  return { report, markdown, files: [`${stem}.md`, `${stem}.json`] };
}

const HELP = `npm run scenarios -- [options]

Runs the scenarios of drivers/swg-source/scenarios/scenarios.ts against the made-up game, each with one turn of
a real model, and writes a report. It spends money. Build first (npm run build); the Studio needs uv.

The model is the Studio's "answer" job, from the environment, as the Studio reads it:
  STUDIO_MODEL_PROVIDER   anthropic (the default), openai or xai
  STUDIO_MODEL_ID         empty: the job's recommended model (Claude Haiku 5.5 at low effort)
  STUDIO_MODEL_API_KEY    the key; read it at run time, never write it to a file

Options:
  --only <id,id>     only these scenarios (${SCENARIOS.map((s) => s.id).join(", ")})
  --out <folder>     where the report goes (default: scenario-reports)
  --before <file>    a report (JSON) to compare with (default: the newest in docs/history/scenarios/)
  --label <words>    what the run is for, such as "release 0.40.0"
  --list             list the scenarios and what the last kept run cost, and run nothing`;

export async function main(argv: string[], root: string, version: string): Promise<number> {
  const arg = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  if (argv.includes("--help")) {
    console.log(HELP);
    return 0;
  }
  const before = arg("--before") ?? newestKept(root);
  if (argv.includes("--list")) {
    const kept = before ? (JSON.parse(readFileSync(before, "utf8")) as ScenarioReport) : undefined;
    for (const s of SCENARIOS) console.log(`${s.id} (${s.mode}): ${s.title}`);
    const guess = costBefore(SCENARIOS.map((s) => s.id), kept);
    console.log(guess === undefined ? "No kept run says what a run costs." : `The last kept run (${kept?.at}) cost ${dollars(totals(kept as ScenarioReport).cost)}; all of them again: about ${dollars(guess)}.`);
    return 0;
  }
  const modelEnv: Record<string, string> = {};
  for (const k of ["STUDIO_MODEL_PROVIDER", "STUDIO_MODEL_ID", "STUDIO_MODEL_API_KEY", "STUDIO_MODEL_BASE_URL"]) if (process.env[k]) modelEnv[k] = process.env[k] as string;
  if (!modelEnv.STUDIO_MODEL_API_KEY) {
    console.error("Set STUDIO_MODEL_API_KEY (the scenarios run a real model). Nothing was run.");
    return 2;
  }
  if (!existsSync(join(root, "dist/swg-source-mcp.mjs"))) {
    console.error("Build first: npm run build. Nothing was run.");
    return 2;
  }
  const ids = arg("--only")?.split(",").map((s) => s.trim()).filter(Boolean);
  const { report, files } = await runAll({ root, ...(ids ? { ids } : {}), out: resolve(arg("--out") ?? "scenario-reports"), ...(before ? { before } : {}), ...(arg("--label") ? { label: arg("--label") as string } : {}), version, modelEnv, log: (l) => console.log(l) });
  console.log(`The report: ${files.join(", ")}`);
  return report.results.every((r) => r.passed) ? 0 : 1;
}
