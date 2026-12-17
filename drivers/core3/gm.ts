// Game master tools (issues #22, #23, #24): read the game, run Lua with real
// results, undo, lasting overrides, read-only SQL by default, tells.
//
// The server side is the magaoidh-swg Core3 fork's GameMaster:eval
// (custom_scripts/screenplays/game_master): it runs a snippet written to
// <evalDir>/<id>.lua in a sandbox and writes <evalDir>/<id>.json. A server
// built before the module took that name knows it only as the older global
// (GM_MODULE_OLDER): the first call that finds GameMaster undefined switches
// to it for the rest of the process.

import { posix } from "node:path";
import { needsApproval, needsPerson } from "../../packages/core/approvals.js";
import type { ExecResult } from "../../packages/docker-engine/docker.js";

export class GmRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmRefusal";
  }
}

/** The fork's Lua module, and the global a server built before the name changed has instead. */
export const GM_MODULE = "GameMaster";
export const GM_MODULE_OLDER = "DungeonMaster";

/** True when the console said the module has no such function: the server does not have that module. */
export function moduleUndefined(lines: readonly string[], module: string): boolean {
  return lines.some((l) => l.includes(`Failed to runLuaFunction ${module}:eval: not defined`));
}

export const EVAL_MODES = ["read", "change", "dangerous", "destructive"] as const;
export type EvalMode = (typeof EVAL_MODES)[number];

export const READ_MAX_LINES = 400;
export const EVAL_RESULT_MAX = 8000;
export const OVERRIDE_PATH = /^(managers\/(?:[a-z_]+\/)?[a-z_]+\.lua|config\/config-gm\.lua)$/;

// ── read ──────────────────────────────────────────────────────────────────

/** Files that hold secrets (database password, REST token, TLS key) are never read. */
const SECRET = [/(^|\/)config-local\.lua$/, /(^|\/)rest(\/|$)/, /\.(key|pem|crt)$/i, /(^|\/)\.env$/];

/**
 * Maps a read path to an absolute path in the server container.
 * `scripts/...`, `doc/...` (the Lua API reference) and `conf/...` are under
 * coreDir; `docs/...` is the fork's documentation (docsDir). Refuses `..`,
 * absolute paths, other roots, and secret files.
 */
export function resolveReadPath(path: unknown, coreDir: string, docsDir: string): string {
  if (typeof path !== "string" || !path.trim()) {
    throw new GmRefusal("usage: path under scripts/, doc/, conf/ or docs/, e.g. scripts/screenplays/gcw/city_control_landing.lua");
  }
  const p = path.trim().replace(/^\.\/+/, "");
  if (p.startsWith("/") || p.split("/").includes("..")) throw new GmRefusal(`path must be relative, without "..": ${p}`);
  if (SECRET.some((re) => re.test(p))) throw new GmRefusal(`${p} holds secrets and is not readable`);
  const root = p.split("/")[0];
  if (root === "docs") return posix.join(docsDir, p.slice("docs".length));
  if (root === "scripts" || root === "doc" || root === "conf") return posix.join(coreDir, p);
  throw new GmRefusal(`path must start with scripts/, doc/, conf/ or docs/: ${p}`);
}

/** Numbered lines from..from+max, and how many remain. */
export function numberLines(text: string, from: number, max: number): string {
  const lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const start = Math.max(1, Math.floor(from));
  const end = Math.min(lines.length, start + Math.max(1, Math.floor(max)) - 1);
  const out: string[] = [];
  for (let i = start; i <= end; i++) out.push(`${i}\t${lines[i - 1]}`);
  if (end < lines.length) out.push(`… ${lines.length - end} more line(s); read again with from_line=${end + 1}`);
  if (!out.length) out.push(`(the file has ${lines.length} line(s))`);
  return out.join("\n");
}

// ── sql ───────────────────────────────────────────────────────────────────

/** One read-only statement: SELECT, SHOW, DESCRIBE, EXPLAIN or WITH ... SELECT, no second statement. */
export function isReadOnlySql(query: string): boolean {
  const q = query.trim().replace(/;\s*$/, "");
  if (!q || q.includes(";")) return false;
  if (!/^(select|show|describe|desc|explain|with)\b/i.test(q)) return false;
  return !/\b(insert|update|delete|replace|drop|alter|create|truncate|grant|revoke|rename|load|call|set|lock|unlock|into\s+outfile)\b/i.test(
    q.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''"),
  );
}

// ── eval ──────────────────────────────────────────────────────────────────

export function evalId(now: number, random: number): string {
  return `e${now.toString(36)}${Math.floor(random * 1e6).toString(36)}`;
}

/** Characters for protect=..., letters only (character first names). */
export function protectArg(names: readonly string[]): string | undefined {
  const clean = names.map((n) => n.trim()).filter((n) => /^[A-Za-z][A-Za-z'-]*$/.test(n));
  return clean.length ? `protect=${clean.join(",")}` : undefined;
}

export function evalConsoleLine(
  id: string,
  mode: EvalMode,
  opts: { protect?: string; allowProtected?: boolean; instructionBudget?: number; spawnBudget?: number; itemBudget?: number },
  module: string = GM_MODULE,
): string {
  const args = [id];
  if (mode === "read") args.push("mode=read");
  if (mode === "dangerous" || mode === "destructive") args.push("dangerous=1");
  if (mode === "destructive") args.push("destructive=1");
  if (opts.protect) args.push(opts.protect);
  if (opts.allowProtected) args.push("allow_protected=1");
  if (opts.instructionBudget) args.push(`instruction_budget=${Math.floor(opts.instructionBudget)}`);
  if (opts.spawnBudget) args.push(`spawn_budget=${Math.floor(opts.spawnBudget)}`);
  if (opts.itemBudget) args.push(`item_budget=${Math.floor(opts.itemBudget)}`);
  return `runLuaFunction ${module}:eval:${args.join(":")}`;
}

export function parseEvalMode(mode: unknown): EvalMode {
  if (mode === undefined || mode === null || mode === "") return "change";
  if (typeof mode === "string" && (EVAL_MODES as readonly string[]).includes(mode)) return mode as EvalMode;
  throw new GmRefusal(`mode must be one of ${EVAL_MODES.join(", ")}`);
}

/** A Lua string literal for any text. */
export function luaString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\0/g, "\\0")}"`;
}

// ── journal ───────────────────────────────────────────────────────────────────

export interface JournalEntry {
  t: string;
  /** `act`: a typed tool's call of the game master module (staff.ts), with Lua the service wrote. */
  kind: "eval" | "undo" | "sql" | "override" | "tell" | "act";
  id?: string;
  mode?: string;
  code?: string;
  undo?: string;
  undoes?: string;
  ok?: boolean;
  detail?: string;
  reason?: string;
}

export function parseJournal(text: string): JournalEntry[] {
  const out: JournalEntry[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as JournalEntry);
    } catch {
      // a torn line is skipped
    }
  }
  return out;
}

/** The newest successful change with an undo that has not been undone, or the one with `id`. */
export function undoTarget(entries: JournalEntry[], id?: string): JournalEntry | undefined {
  const undone = new Set(entries.filter((e) => e.kind === "undo" && e.ok && e.undoes).map((e) => e.undoes));
  const candidates = entries.filter((e) => e.kind === "eval" && e.ok && e.undo && e.id && !undone.has(e.id));
  if (id) return candidates.find((e) => e.id === id);
  return candidates[candidates.length - 1];
}

// ── operations ────────────────────────────────────────────────────────────────

export interface GmDeps {
  coreDir: string;
  docsDir: string;
  evalDir: string;
  agentScriptsDir: () => string;
  protectedCharacters: readonly string[];
  luaCheck: string;
  luaInterpreter: string;
  now: () => number;
  iso: () => string;
  random: () => number;
  /** docker exec in the server container; throws on a non-zero exit unless allowFail. */
  exec: (cmd: string[], opts?: { input?: string; allowFail?: boolean; signal?: AbortSignal }) => Promise<ExecResult>;
  /** One console line; resolves when `done` matches a log line or the wait ends. */
  consoleLine: (line: string, done: (l: string) => boolean, signal?: AbortSignal) => Promise<string[]>;
  /** A full backup; resolves to a summary, throws when incomplete. */
  backup: (label: string, signal?: AbortSignal) => Promise<string>;
  /** The database query runner (as root). */
  sql: (query: string, signal?: AbortSignal) => Promise<string>;
}

export interface EvalParams {
  code?: unknown;
  mode?: unknown;
  undo?: unknown;
  allow_protected?: unknown;
  instruction_budget?: unknown;
  spawn_budget?: unknown;
  item_budget?: unknown;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
}

export function createGm(d: GmDeps) {
  // The module's name on this server, learned at the first call that finds GameMaster missing.
  let gmModule = GM_MODULE;
  const journalPath = () => `${d.agentScriptsDir()}/journal/journal.jsonl`;

  async function journal(entry: Omit<JournalEntry, "t">, signal?: AbortSignal): Promise<void> {
    const line = `${JSON.stringify({ t: d.iso(), ...entry })}\n`;
    await d.exec(["sh", "-c", 'mkdir -p "$(dirname "$1")" && cat >> "$1"', "sh", journalPath()], { input: line, signal });
  }

  async function readJournal(signal?: AbortSignal): Promise<JournalEntry[]> {
    const r = await d.exec(["cat", journalPath()], { allowFail: true, signal });
    return r.code === 0 ? parseJournal(r.stdout) : [];
  }

  /** The snippet, or a function that writes it for the module's name on this server. */
  async function runEval(
    code: string | ((module: string) => string),
    mode: EvalMode,
    opts: { allowProtected?: boolean; instructionBudget?: number; spawnBudget?: number; itemBudget?: number },
    signal?: AbortSignal,
  ): Promise<{ id: string; json: string; ok: boolean }> {
    const id = evalId(d.now(), d.random());
    const src = `${d.evalDir}/${id}.lua`;
    const out = `${d.evalDir}/${id}.json`;
    const write = (module: string) =>
      d.exec(["sh", "-c", 'mkdir -p "$1" && chmod 1777 "$1" && cat > "$2" && chmod 644 "$2"', "sh", d.evalDir, src], {
        input: typeof code === "string" ? code : code(module),
        signal,
      });
    const call = (module: string) =>
      d.consoleLine(
        evalConsoleLine(id, mode, { ...opts, protect: protectArg(d.protectedCharacters) }, module),
        (l) => l.includes(`"id":"${id}"`) || /Failed to runLuaFunction|Exception in runLuaFunction/.test(l),
        signal,
      );
    await write(gmModule);
    const lines = await call(gmModule);
    if (gmModule === GM_MODULE && moduleUndefined(lines, GM_MODULE)) {
      // A server not yet restarted on a build with the new name: the older global, once, and from now on.
      gmModule = GM_MODULE_OLDER;
      if (typeof code !== "string") await write(gmModule);
      await call(gmModule);
    }
    const r = await d.exec(["cat", out], { allowFail: true, signal });
    await d.exec(["rm", "-f", src, out], { allowFail: true, signal });
    if (r.code !== 0) {
      throw new GmRefusal(
        `no result for eval ${id}: the server did not write ${out}. Is ${gmModule}:eval loaded (magaoidh-swg Core3 fork)? Check logs.`,
      );
    }
    let ok = false;
    try {
      ok = (JSON.parse(r.stdout) as { ok?: boolean }).ok === true;
    } catch {
      // reported as text below
    }
    return { id, json: r.stdout, ok };
  }

  function pretty(json: string): string {
    let text: string;
    try {
      text = JSON.stringify(JSON.parse(json), null, 1);
    } catch {
      text = json;
    }
    return text.length > EVAL_RESULT_MAX ? `${text.slice(0, EVAL_RESULT_MAX)}\n… (cut at ${EVAL_RESULT_MAX} characters)` : text;
  }

  return {
    async read(path: unknown, fromLine: unknown, maxLines: unknown, signal?: AbortSignal): Promise<string> {
      const abs = resolveReadPath(path, d.coreDir, d.docsDir);
      const kind = await d.exec(["sh", "-c", 'if [ -d "$1" ]; then echo dir; elif [ -f "$1" ]; then echo file; else echo none; fi', "sh", abs], {
        signal,
      });
      const what = kind.stdout.trim();
      if (what === "none") throw new GmRefusal(`${String(path)} does not exist`);
      if (what === "dir") {
        const ls = await d.exec(["ls", "-1p", abs], { signal });
        const names = ls.stdout.split("\n").filter(Boolean);
        return [`${String(path)}/ (${names.length} entries)`, ...names.slice(0, 500), names.length > 500 ? `… ${names.length - 500} more` : ""]
          .filter(Boolean)
          .join("\n");
      }
      const r = await d.exec(["cat", abs], { signal });
      return numberLines(r.stdout, num(fromLine) ?? 1, Math.min(num(maxLines) ?? READ_MAX_LINES, READ_MAX_LINES));
    },

    async eval(p: EvalParams, signal?: AbortSignal): Promise<string> {
      const code = typeof p.code === "string" ? p.code : "";
      if (!code.trim()) throw new GmRefusal("code is required: a Lua snippet; its return values come back as JSON");
      const mode = parseEvalMode(p.mode);
      const undo = typeof p.undo === "string" && p.undo.trim() ? p.undo : undefined;
      if (mode === "change" && !undo) {
        throw new GmRefusal(
          "mode=change needs `undo`: a Lua snippet that reverses this change (undo runs it). For a lookup use mode=read.",
        );
      }
      // A person decides, on the Approvals page: the call is parked here, before anything is sent.
      if (mode === "dangerous" || mode === "destructive") needsPerson(`a ${mode} eval: ${mode === "destructive" ? "it may delete rows from the game's object database" : "it can use os and io on the game server"}`);
      if (p.allow_protected === true) needsPerson(`an eval that may change a protected character (${d.protectedCharacters.join(", ") || "none configured"})`);
      let backupNote = "";
      if (mode === "dangerous" || mode === "destructive") {
        backupNote = `backup first: ${(await d.backup(`pre-eval-${mode}`, signal)).split("\n")[0]}\n`;
      }
      const opts = {
        allowProtected: p.allow_protected === true,
        instructionBudget: num(p.instruction_budget),
        spawnBudget: num(p.spawn_budget),
        itemBudget: num(p.item_budget),
      };
      const result = await runEval(code, mode, opts, signal);
      if (mode !== "read") {
        await journal({ kind: "eval", id: result.id, mode, code, undo, ok: result.ok }, signal);
      }
      return `${backupNote}eval ${result.id} (${mode})${mode !== "read" ? ", journalled" : ""}:\n${pretty(result.json)}`;
    },

    async undo(id: unknown, signal?: AbortSignal): Promise<string> {
      const entries = await readJournal(signal);
      const target = undoTarget(entries, typeof id === "string" && id ? id : undefined);
      if (!target || !target.undo || !target.id) return "nothing to undo: no journalled change with an undo that has not been undone";
      const result = await runEval(target.undo, "change", {}, signal);
      await journal({ kind: "undo", id: result.id, undoes: target.id, code: target.undo, ok: result.ok }, signal);
      return `undo of ${target.id} (eval ${result.id}):\n${pretty(result.json)}`;
    },

    async history(limit: unknown, signal?: AbortSignal): Promise<string> {
      const entries = await readJournal(signal);
      const n = Math.min(num(limit) ?? 20, 200);
      const recent = entries.slice(-n);
      if (!recent.length) return "the journal is empty";
      return recent
        .map((e) => `${e.t} ${e.kind}${e.id ? ` ${e.id}` : ""}${e.mode ? ` ${e.mode}` : ""}${e.undoes ? ` undoes ${e.undoes}` : ""} ok=${e.ok ?? "?"}${e.detail ? ` ${e.detail}` : ""}${e.code ? `\n  ${e.code.split("\n")[0].slice(0, 160)}` : ""}`)
        .join("\n");
    },

    async override(action: unknown, path: unknown, content: unknown, signal?: AbortSignal): Promise<string> {
      const dir = d.agentScriptsDir();
      if (action === "list") {
        const r = await d.exec(["sh", "-c", 'cd "$1" 2>/dev/null && find managers config -type f 2>/dev/null | sort', "sh", dir], {
          allowFail: true,
          signal,
        });
        return r.stdout.trim() || "no overrides";
      }
      if (typeof path !== "string" || !OVERRIDE_PATH.test(path)) {
        throw new GmRefusal("path must be managers/<manager file>.lua (e.g. managers/loot_manager.lua) or config/config-gm.lua");
      }
      const abs = `${dir}/${path}`;
      if (action === "cat") {
        const r = await d.exec(["cat", abs], { allowFail: true, signal });
        return r.code === 0 ? numberLines(r.stdout, 1, READ_MAX_LINES) : `${path}: no such override`;
      }
      if (action !== "put" && action !== "rm") throw new GmRefusal("action must be list, cat, put or rm");
      needsApproval(`override ${action} ${path}: it changes how the server plays from its next restart`);
      if (action === "rm") {
        await d.exec(["rm", "-f", abs], { signal });
        await journal({ kind: "override", detail: `rm ${path}`, ok: true }, signal);
        return `removed ${path}; applies at the next restart`;
      }
      if (typeof content !== "string" || !content.trim()) throw new GmRefusal("put needs content: the whole file");
      const tmp = `${d.evalDir}/override-${d.now()}.lua`;
      await d.exec(["sh", "-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", tmp], { input: content, signal });
      const chk = await d.exec([d.luaCheck, "-p", tmp], { allowFail: true, signal });
      if (chk.code !== 0) {
        await d.exec(["rm", "-f", tmp], { allowFail: true, signal });
        throw new GmRefusal(`${path}: syntax error, NOT installed:\n${(chk.stderr || chk.stdout).trim()}`);
      }
      if (path.startsWith("config/")) {
        // config-local.lua drops whole when any line fails: run it on an empty Core3 table first.
        const run = await d.exec([d.luaInterpreter, "-e", "Core3 = {}", tmp], { allowFail: true, signal });
        if (run.code !== 0) {
          await d.exec(["rm", "-f", tmp], { allowFail: true, signal });
          throw new GmRefusal(
            `${path}: fails on an empty Core3 table, NOT installed (create every table you index, e.g. Core3.X = Core3.X or {}):\n${(run.stderr || run.stdout).trim()}`,
          );
        }
      }
      await d.exec(["sh", "-c", 'mkdir -p "$(dirname "$2")" && mv "$1" "$2" && chmod 644 "$2"', "sh", tmp, abs], { signal });
      await journal({ kind: "override", detail: `put ${path} (${content.length} bytes)`, code: content, ok: true }, signal);
      return `installed ${path} (${content.length} bytes, syntax OK); applies at the next restart`;
    },

    async tell(name: unknown, text: unknown, signal?: AbortSignal): Promise<string> {
      if (typeof name !== "string" || !/^[A-Za-z][A-Za-z'-]*$/.test(name.trim())) throw new GmRefusal("name: a character's first name");
      if (typeof text !== "string" || !text.trim()) throw new GmRefusal("text is required");
      const code = (module: string) => `return ${module}:_tell({name = ${luaString(name.trim())}, text = ${luaString(text.trim())}})`;
      const result = await runEval(code, "change", {}, signal);
      await journal({ kind: "tell", id: result.id, detail: `to ${name.trim()}`, ok: result.ok }, signal);
      return pretty(result.json);
    },

    /**
     * A typed call of the game master module (staff.ts): `code` is Lua the service writes, never a
     * model, and returns the module's own result table. A change is journalled with `what`; a read
     * is not. `result` is that table, or the eval's own error when the snippet did not run.
     */
    async act(
      what: string,
      code: (module: string) => string,
      opts: { read?: boolean; allowProtected?: boolean; spawnBudget?: number; itemBudget?: number },
      signal?: AbortSignal,
    ): Promise<{ id: string; result: Record<string, unknown> }> {
      const mode: EvalMode = opts.read ? "read" : "change";
      const r = await runEval(code, mode, { allowProtected: opts.allowProtected, spawnBudget: opts.spawnBudget, itemBudget: opts.itemBudget }, signal);
      let result: Record<string, unknown> = { ok: false, error: "unreadable_result" };
      try {
        const parsed = JSON.parse(r.json) as { ok?: boolean; results?: unknown[] };
        const first = Array.isArray(parsed.results) ? parsed.results[0] : undefined;
        result = parsed.ok === false || typeof first !== "object" || first === null ? (parsed as Record<string, unknown>) : (first as Record<string, unknown>);
      } catch {
        // reported as unreadable
      }
      if (mode !== "read") await journal({ kind: "act", id: r.id, detail: what, ok: r.ok && result.ok !== false }, signal);
      return { id: r.id, result };
    },

    /** Does this file exist under the server's scripts? `rel` is relative to scripts/, checked by the caller. */
    async scriptExists(rel: string, signal?: AbortSignal): Promise<boolean> {
      const r = await d.exec(["test", "-f", posix.join(d.coreDir, "scripts", rel)], { allowFail: true, signal });
      return r.code === 0;
    },

    /** Does a mobile template of this name exist (`CreatureTemplates:addCreatureTemplate(<x>, "<name>")` under scripts/mobile)? */
    async mobileExists(name: string, signal?: AbortSignal): Promise<boolean> {
      if (!/^[a-z0-9_]{1,80}$/.test(name)) return false;
      const r = await d.exec(["grep", "-rqE", `addCreatureTemplate\\([A-Za-z0-9_]+, *"${name}"\\)`, posix.join(d.coreDir, "scripts", "mobile")], { allowFail: true, signal });
      return r.code === 0;
    },

    async sql(query: unknown, write: unknown, signal?: AbortSignal): Promise<string> {
      const q = typeof query === "string" ? query.trim() : "";
      if (!q) throw new GmRefusal("usage: one SQL query");
      if (isReadOnlySql(q)) return d.sql(q, signal);
      if (write !== true) {
        throw new GmRefusal(
          "read-only by default: one SELECT, SHOW, DESCRIBE, EXPLAIN or WITH statement. A write needs write=true, and waits for a person on the Approvals page; a backup is taken before it runs.",
        );
      }
      needsPerson("a write to the game's database (accounts, characters, the galaxy)");
      const backupLine = (await d.backup("pre-sql-write", signal)).split("\n")[0];
      const out = await d.sql(q, signal);
      await journal({ kind: "sql", code: q, ok: !/exited \d+/.test(out), detail: backupLine }, signal);
      return `backup first: ${backupLine}\n${out}`;
    },
  };
}

export type Gm = ReturnType<typeof createGm>;
