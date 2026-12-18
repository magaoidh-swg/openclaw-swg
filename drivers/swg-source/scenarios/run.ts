/**
 * Run the scenarios (issue #140) from a command: for each, its sandbox (sandbox.ts: the service as it runs in
 * production over the made-up game) and the Studio's runner with a real model (`apps/studio`,
 * `python -m studio.scenario_turns`). Then the activity log is judged (`judge.ts`) and a report is written.
 *
 * It spends money and needs a key: it is never part of `bun run test`. `bun run scenarios -- --help` says how to run it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { changes, costBefore, dollars, judge, renderReport, totals, type RunRecord, type ScenarioReport, type ScenarioResult, type TurnSeen } from "./judge.js";
import { SCENARIO_LIMITS, startSandbox, voiceAsk, type SandboxOptions } from "./sandbox.js";
import { pick, SCENARIOS, type Scenario } from "./scenarios.js";

export interface RunOptions {
  /** The repository's root: `dist/swg-source-mcp.mjs` and `apps/studio` are found from it. */
  root: string;
  ids?: string[];
  /** Where the report is written. */
  out: string;
  /** An earlier report (JSON) to compare with. */
  before?: string;
  label?: string;
  /** Also the optional scenarios (the Studio's story job: a stronger model, more tokens). */
  optional?: boolean;
  version: string;
  /** The environment the Studio's runner gets its model from: STUDIO_MODEL_PROVIDER, STUDIO_MODEL_ID, STUDIO_MODEL_API_KEY. */
  modelEnv: Record<string, string>;
  log: (line: string) => void;
}

const exited = (child: ChildProcess): Promise<number | null> => new Promise((done) => (child.exitCode !== null ? done(child.exitCode) : child.once("exit", (code) => done(code))));

/** Run one turn with the Studio's runner, as a command, against a sandbox; why it went wrong, when it did. */
async function studioTurn(o: RunOptions, port: number, key: string): Promise<string | undefined> {
  const lines: string[] = [];
  const errors: string[] = [];
  const runner = spawn("uv", ["run", "--quiet", "--directory", join(o.root, "apps/studio"), "python", "-m", "studio.scenario_turns", "--core", `http://127.0.0.1:${port}`, "--turns", "1", "--seconds", String(SCENARIO_LIMITS.seconds + 60)], {
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...o.modelEnv, STUDIO_MCP_TOKEN: key, STUDIO_SERVER_NAME: "the made-up server" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  runner.stdout?.on("data", (b: Buffer) => lines.push(...b.toString("utf8").split("\n").filter(Boolean)));
  runner.stderr?.on("data", (b: Buffer) => errors.push(b.toString("utf8")));
  const code = await exited(runner);
  if (code !== 0) return `the Studio's runner stopped with ${code}: ${errors.join("").trim().split("\n").slice(-3).join(" ").slice(0, 400)}`;
  return lines.map((l) => JSON.parse(l) as { problem?: string }).find((l) => l.problem)?.problem;
}

/** Run the Studio's own authoring agent once on the scenario's text, with its job's model; how it ended, or why not. */
async function studioJob(o: RunOptions, s: Scenario, port: number, key: string, author: string): Promise<{ seen?: TurnSeen; problem?: string }> {
  const lines: string[] = [];
  const errors: string[] = [];
  const job = spawn("uv", ["run", "--quiet", "--directory", join(o.root, "apps/studio"), "python", "-m", "studio.story_once", "--core", `http://127.0.0.1:${port}`, "--job", s.job ?? "story", s.text], {
    // the author's token for /mcp, the runner key for /runner (the job's live prompt and lessons), as in production
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...o.modelEnv, STUDIO_MCP_TOKEN: author, STUDIO_RUNNER_KEY: key, STUDIO_SERVER_NAME: "the made-up server" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  job.stdout?.on("data", (b: Buffer) => lines.push(...b.toString("utf8").split("\n").filter(Boolean)));
  job.stderr?.on("data", (b: Buffer) => errors.push(b.toString("utf8")));
  const code = await exited(job);
  const last = lines.at(-1);
  if (code !== 0 || !last) return { problem: `the Studio's job stopped with ${code}: ${errors.join("").trim().split("\n").slice(-3).join(" ").slice(0, 400)}` };
  const out = JSON.parse(last) as TurnSeen & { tools?: string[] };
  const seen: TurnSeen = { state: out.state, ...(out.reply ? { reply: out.reply } : {}), ...(out.why ? { why: out.why } : {}), ...(out.tokensIn !== undefined ? { tokensIn: out.tokensIn } : {}), ...(out.tokensOut !== undefined ? { tokensOut: out.tokensOut } : {}), ...(out.tokensCached !== undefined ? { tokensCached: out.tokensCached } : {}), ...(out.model ? { model: out.model } : {}), ...(out.cost !== undefined ? { cost: out.cost } : {}) };
  return { seen };
}

/** One line of a character's voice (#335): what the service would send, given to the Studio's voice job once. No sandbox: the line holds no token. */
async function voiceLine(o: RunOptions, s: Scenario): Promise<RunRecord> {
  const lines: string[] = [];
  const errors: string[] = [];
  const job = spawn("uv", ["run", "--quiet", "--directory", join(o.root, "apps/studio"), "python", "-m", "studio.voice_once"], {
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...o.modelEnv },
    stdio: ["pipe", "pipe", "pipe"],
  });
  job.stdout?.on("data", (b: Buffer) => lines.push(...b.toString("utf8").split("\n").filter(Boolean)));
  job.stderr?.on("data", (b: Buffer) => errors.push(b.toString("utf8")));
  job.stdin?.end(JSON.stringify(voiceAsk(s)));
  const code = await exited(job);
  const last = lines.at(-1);
  if (code !== 0 || !last) return { calls: [], sent: [], problem: `the Studio's voice stopped with ${code}: ${errors.join("").trim().split("\n").slice(-3).join(" ").slice(0, 400)}` };
  const out = JSON.parse(last) as TurnSeen;
  return { calls: [], sent: [], turn: out, ...(out.why ? { problem: out.why } : {}) };
}

/** One scenario: its own sandbox, one turn by the real model (the runner's, or the Studio's job's); or one line of a character's voice. */
export async function runScenario(s: Scenario, o: RunOptions, sandbox: Omit<SandboxOptions, "entry"> = {}): Promise<RunRecord> {
  if (s.via === "voice") return voiceLine(o, s).catch((e: unknown) => ({ calls: [], sent: [], problem: e instanceof Error ? e.message : String(e) }));
  let box;
  try {
    box = await startSandbox(s, { entry: join(o.root, "dist/swg-source-mcp.mjs"), ...sandbox });
  } catch (e) {
    return { calls: [], sent: [], problem: e instanceof Error ? e.message : String(e) };
  }
  const fail = (e: unknown) => (e instanceof Error ? e.message : String(e));
  if (s.via === "studio") {
    const { seen, problem } = await studioJob(o, s, box.port, box.key, box.author).catch((e: unknown) => ({ seen: undefined, problem: fail(e) }));
    return box.finish(problem, seen);
  }
  // a refused tell starts no turn: nothing to wait for, and no model to ask
  if (box.refused) return box.finish(box.refused);
  const problem = await studioTurn(o, box.port, box.key).catch(fail);
  return box.finish(problem);
}

/**
 * The newest kept report that ran the scenarios every run has (not only an optional one), to compare with:
 * docs/history/scenarios/*.json, by when each ran.
 */
export function newestKept(root: string): string | undefined {
  const dir = join(root, "docs/history/scenarios");
  if (!existsSync(dir)) return undefined;
  const always = new Set(pick(undefined).map((s) => s.id));
  const kept = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      try {
        const report = JSON.parse(readFileSync(join(dir, f), "utf8")) as ScenarioReport;
        return report.results.some((r) => always.has(r.id)) ? [{ file: join(dir, f), at: report.at }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  return kept.at(-1)?.file;
}

/** The report of results, with the model that answered: one, "several", or "none". */
export function reportOf(results: ScenarioResult[], version: string, label?: string): ScenarioReport {
  const models = [...new Set(results.map((r) => r.turn?.model).filter(Boolean))];
  return { at: new Date().toISOString(), version, model: models.length === 1 ? (models[0] ?? "") : models.length ? "several" : "none", ...(label ? { label } : {}), results };
}

export async function runAll(o: RunOptions): Promise<{ report: ScenarioReport; markdown: string; files: string[] }> {
  const chosen = pick(o.ids, SCENARIOS, o.optional);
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
  const report = reportOf(results, o.version, o.label);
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

const HELP = `bun run scenarios -- [options]

Runs the scenarios of drivers/swg-source/scenarios/scenarios.ts against the made-up game, each with one turn of
a real model, and writes a report. It spends money. Build first (bun run build); the Studio needs uv.

The model is the Studio's "answer" job, from the environment, as the Studio reads it:
  STUDIO_MODEL_PROVIDER   anthropic (the default), openai or xai
  STUDIO_MODEL_ID         empty: the job's recommended model (Claude Haiku 5.5 at low effort)
  STUDIO_MODEL_API_KEY    the key; read it at run time, never write it to a file

Options:
  --only <id,id>     only these scenarios (${SCENARIOS.map((s) => s.id).join(", ")})
  --out <folder>     where the report goes (default: scenario-reports)
  --before <file>    a report (JSON) to compare with (default: the newest in docs/history/scenarios/)
  --label <words>    what the run is for, such as "release 0.40.0"
  --story            also the optional ones: a whole story from one description, by the Studio's story job
                     (Claude Sonnet 5.5 at low effort unless STUDIO_MODEL_ID names one model for every job)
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
    for (const s of SCENARIOS) console.log(`${s.id} (${s.mode}${s.optional ? ", only with --story" : ""}): ${s.title}`);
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
    console.error("Build first: bun run build. Nothing was run.");
    return 2;
  }
  const ids = arg("--only")?.split(",").map((s) => s.trim()).filter(Boolean);
  const { report, files } = await runAll({ root, ...(ids ? { ids } : {}), out: resolve(arg("--out") ?? "scenario-reports"), ...(before ? { before } : {}), ...(arg("--label") ? { label: arg("--label") as string } : {}), ...(argv.includes("--story") ? { optional: true } : {}), version, modelEnv, log: (l) => console.log(l) });
  console.log(`The report: ${files.join(", ")}`);
  return report.results.every((r) => r.passed) ? 0 : 1;
}
