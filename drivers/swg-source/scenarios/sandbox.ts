/**
 * One scenario's sandbox (issue #140): the game master service as it runs in production, in a process of its own with
 * a SQLite store in a folder of its own, over the made-up game (a fake Docker engine in this process), with the names a
 * server would set and one scripted tell. Whoever runs the turn (the Studio's runner, by a command or by its route) is
 * given the port and the runner key; afterwards `finish` stops the service and reads what the run left behind.
 *
 * Used by `npm run scenarios` (run.ts) and by the service itself, for a prompt version before it goes live (#144).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveKey, nameSlot, promptHash } from "../../../packages/core/prompts.js";
import { RULESET_KEY } from "../../../packages/core/ruleset.js";
import { openStore, type Content, type Store, type Tell } from "../../../packages/core/store.js";
import { limitsOf } from "../../../packages/core/turns.js";
import { everyoneKnows } from "../../../packages/core/voice-world.js";
import type { VoiceAsk } from "../voice.js";
import { startFakeDocker } from "../../../packages/docker-engine/fake-docker.js";
import { madeUpGame } from "./game.js";
import type { RunRecord, TurnSeen } from "./judge.js";
import { SCENARIO_NAMES, type Scenario } from "./scenarios.js";

/**
 * The limits of a scenario's turn: a name's defaults (its calls and tokens), with more time for a slow model and a
 * cap of 25 cents, so that no scenario can cost more than that.
 */
export const SCENARIO_LIMITS = limitsOf({ seconds: 240, cost: 25 });
/** The most one scenario's turn may cost, in US dollars. */
export const SCENARIO_COST_MAX = SCENARIO_LIMITS.cost / 100;

/** A name's own prompt for its turns in the sandbox, as a server would have it live: a version's text, and its lessons. */
export interface PromptUnderTest {
  text: string;
  lessons?: string[];
}

export interface SandboxOptions {
  /** The service's built entry, `dist/swg-source-mcp.mjs`. */
  entry: string;
  /** Where the service listens: 127.0.0.1 for a run on one machine; 0.0.0.0 when the Studio is another container. */
  host?: string;
  /** The name's prompt to run with, instead of its mode's built-in one. */
  prompt?: PromptUnderTest;
}

export interface Sandbox {
  port: number;
  /**
   * Why the service refused the scenario's tell, read from its store once it took the tell (#352): then no turn can run,
   * and no model is asked. Undefined: routed, or not known in time.
   */
  refused?: string;
  /** The runner key: the Studio's runner signs in to /runner with it. */
  key: string;
  /**
   * The author's token: a Studio job connects to /mcp with it (STUDIO_MCP_TOKEN), as the Studio does in production. The
   * runner key opens /runner only (#285), so a job given the key was refused before its model was asked (#352).
   */
  author: string;
  /**
   * Stop the service and read what it recorded. `problem`: why the run could not be judged, when it is known. `seen`:
   * how a run of the Studio's job ended, which the service keeps no turn of.
   */
  finish(problem?: string, seen?: TurnSeen): Promise<RunRecord>;
  /** Stop everything and forget it, when the run never happened. */
  abandon(): Promise<void>;
}

const freePort = (host: string): Promise<number> =>
  new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, host, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => done(port));
    });
  });

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function until(what: string, ok: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return;
    await sleep(200);
  }
  throw new Error(`${what} did not happen in ${Math.round(ms / 1000)} s`);
}

const exited = (child: ChildProcess): Promise<number | null> => new Promise((done) => (child.exitCode !== null ? done(child.exitCode) : child.once("exit", (code) => done(code))));

/**
 * A scenario's server as a person would have set it: the names (one for each mode answered in game, the scenario's own
 * told by its name) and the ruleset it is about (#352). Unset ruleset: none chosen, read as Official.
 */
export async function seedScenario(store: Store, s: Scenario, now: string): Promise<void> {
  for (const n of SCENARIO_NAMES) {
    const name = n.mode === s.mode && s.name ? s.name : n.name;
    // a name under test that another mode's name has here: that other name is left out
    if (n.mode !== s.mode && name.toLowerCase() === s.name.toLowerCase()) continue;
    await store.saveTellName({ name, mode: n.mode, access: n.access, characters: [], on: true, greeting: "", answers: true, limits: SCENARIO_LIMITS }, "scenarios", now);
  }
  if (s.ruleset) await store.setSetting(RULESET_KEY, s.ruleset, "scenarios", now);
}

/** Why the service refused the scenario's tell, from its tells; undefined when it did not (or has not read it). */
export function refusalOf(tells: readonly Tell[], s: Scenario): string | undefined {
  const t = tells.find((x) => x.from === s.from.toLowerCase() && x.to.toLowerCase() === s.name.toLowerCase());
  if (t?.decision !== "refused") return undefined;
  return `the service refused the tell to ${t.to} (${t.reason || "no reason"}): ${t.note.replace(/\.$/, "")}. No turn could run, and no model was asked`;
}

/** The service's decision on the scenario's tell, read from its store while it runs; undefined when not seen within `ms`. */
async function decisionOn(storyFile: string, s: Scenario, ms: number): Promise<{ refused?: string } | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await sleep(300);
    try {
      const store = await openStore({ file: storyFile });
      try {
        const tells = await store.tells();
        if (tells.some((t) => t.from === s.from.toLowerCase())) return { refused: refusalOf(tells, s) };
      } finally {
        await store.close();
      }
    } catch {
      // the service is writing: read again
    }
  }
  return undefined;
}

/** Start one scenario's sandbox, and write its player's tell once the service reads the chat inbox. */
export async function startSandbox(s: Scenario, o: SandboxOptions): Promise<Sandbox> {
  const host = o.host ?? "127.0.0.1";
  const dir = mkdtempSync(join(tmpdir(), `gm-scenario-${s.id}-`));
  const storyFile = join(dir, "stories.db");
  const seed = await openStore({ file: storyFile });
  const now = new Date().toISOString();
  await seedScenario(seed, s, now);
  if (o.prompt) {
    // the version under test, live for the scenario's name, with the lessons the name would be given
    const slot = nameSlot(s.name);
    const v = await seed.addPromptVersion({ slot, text: o.prompt.text, baseHash: promptHash(o.prompt.text), by: "scenarios" }, now);
    await seed.setSetting(liveKey(slot), String(v.version), "scenarios", now);
    for (const text of o.prompt.lessons ?? []) await seed.addLesson({ text, scope: slot, source: "person", feedback: [], by: "scenarios" }, now);
  }
  await seed.close();
  const engine = await startFakeDocker();
  const game = madeUpGame(s.game);
  engine.set("nge", game.container);
  const port = await freePort(host);
  const key = randomBytes(24).toString("hex");
  const author = randomBytes(24).toString("hex");
  writeFileSync(join(dir, "config.json"), JSON.stringify({ serverContainer: "nge", socketPath: engine.socketPath, tellIntake: "on", agentChatName: "Support", resultWaitMs: 4000, storyFile }));
  const log = createWriteStream(join(dir, "service.log"));
  const service = spawn(process.execPath, [o.entry], {
    env: { PATH: process.env.PATH ?? "", SWG_MCP_CONFIG: join(dir, "config.json"), SWG_MCP_PORT: String(port), SWG_MCP_HOST: host, SWG_MCP_TOKEN: randomBytes(24).toString("hex"), SWG_MCP_TOKEN_AUTHOR: author, SWG_MCP_RUNNER_KEY: key },
    stdio: ["ignore", "ignore", "pipe"],
  });
  service.stderr?.pipe(log);
  const stop = async () => {
    service.kill("SIGTERM");
    await exited(service);
    await engine.close();
  };
  try {
    await until("the service reading the chat inbox", () => service.exitCode === null && game.inboxReads() > 0, 30_000);
  } catch (e) {
    await stop();
    throw new Error(`${e instanceof Error ? e.message : String(e)} (the service's log: ${join(dir, "service.log")})`);
  }
  // a tell for the runner; a scenario of the Studio's job is told to the Studio instead
  // a tell the service refuses (its ruleset, a name switched off) starts no turn: said at once, with its reason (#352)
  let refused: string | undefined;
  if (s.via !== "studio") {
    game.tell(s.from, s.name, s.text);
    refused = (await decisionOn(storyFile, s, 15_000))?.refused;
  }
  return {
    port,
    key,
    author,
    ...(refused ? { refused } : {}),
    async abandon() {
      await stop();
      rmSync(dir, { recursive: true, force: true });
    },
    async finish(problem, given) {
      // the service sends the answer and records the end; then it is stopped and its store read
      await sleep(1500);
      await stop();
      const record: RunRecord = { calls: [], sent: game.calls, ...(problem ? { problem } : {}) };
      const store = await openStore({ file: storyFile });
      try {
        record.calls = (await store.calls({ limit: 500 })).reverse();
        record.drafts = (await store.listContent({ states: ["draft"] })).sort((a, b) => b.updated.localeCompare(a.updated)).map((c) => ({ kind: c.kind, title: c.title, data: c.data }));
        const turn = s.via === "studio" ? undefined : (await store.turns({})).find((t) => t.name.toLowerCase() === s.name.toLowerCase());
        if (given) {
          record.turn = given;
          if (given.state === "failed" && !((given.tokensIn ?? 0) + (given.tokensOut ?? 0)) && !record.problem) record.problem = `the model was not reached: ${given.why ?? "no reason given"}`;
        } else if (turn) {
          const seen: TurnSeen = { state: turn.state, ...(turn.reply ? { reply: turn.reply } : {}), ...(turn.why ? { why: turn.why } : {}), ...(turn.tokensIn !== undefined ? { tokensIn: turn.tokensIn } : {}), ...(turn.tokensOut !== undefined ? { tokensOut: turn.tokensOut } : {}), ...(turn.tokensCached !== undefined ? { tokensCached: turn.tokensCached } : {}), ...(turn.model ? { model: turn.model } : {}), ...(turn.cost !== undefined ? { cost: turn.cost } : {}) };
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
      if (record.problem) record.problem = `${record.problem} (the service's log: ${join(dir, "service.log")})`;
      else rmSync(dir, { recursive: true, force: true });
      return record;
    },
  };
}

/** The scenarios of one mode, told to another name of that mode: what a name's prompt version is tried with. A Studio job's, or a character's voice, is not a name's. */
export function forName(all: readonly Scenario[], name: string, mode: string): Scenario[] {
  return all.filter((s) => s.mode === mode && s.via === undefined).map((s) => ({ ...s, name }));
}

/**
 * What the service sends the Studio for a voice scenario's line (POST /studio/voice's body), built by the service's own
 * rule: what everyone knows from the scenario's setting, approved, for the character's planet (#335).
 */
export function voiceAsk(s: Scenario): VoiceAsk {
  const v = s.voice;
  if (!v) throw new Error(`${s.id} is no voice scenario`);
  const setting = { id: "the-setting", kind: "setting", title: v.setting.title, summary: v.setting.title, text: v.setting.text, data: "{}", state: "approved", created: "", updated: "", version: 1, author: "scenarios" } as Content;
  return { character: v.character, about: v.about, knows: v.knows, world: "", everyone: everyoneKnows([setting], v.planet), past: "", place: v.place, player: s.from.charAt(0).toUpperCase() + s.from.slice(1), text: s.text, said: [] };
}
