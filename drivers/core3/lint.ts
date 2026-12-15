/**
 * Pre-install check for the agent's Lua modules (precu_script put and sync).
 *
 * A token scan, not a Lua parser: comments and strings are dropped, then calls
 * are found. With a Lua API reference (the JSON a Core3 build can generate, see
 * config luaApiDir) it warns about calls to names that are not server globals
 * and about argument counts no signature accepts. With or without it, calls
 * that destroy database rows are refused unless the script opts in with the
 * line `-- precu: allow-destructive`.
 */

export const ALLOW_DESTRUCTIVE = "-- precu: allow-destructive";
/** Global names that are deletes in themselves (destroyBuilding, deleteX...). */
const EXPLICIT_DELETE = /^(destroy|delete)[A-Z]/;
/** `swg-dm:` is the marker in scripts written before the per-era split; still accepted. */
const ALLOW_LINE = /^[ \t]*--[ \t]*(?:precu|swg-dm):[ \t]*allow-destructive[ \t]*\r?$/m;

/** Method names refused even without a reference. */
export const DESTRUCTIVE_METHODS = ["destroyObjectFromDatabase", "destroyBuilding"] as const;

/** Lua base functions a script may call bare. The libraries (string, table, ...) are called as T.f, never bare. */
export const LUA_BUILTINS = [
  "print", "pairs", "ipairs", "tostring", "tonumber", "type", "pcall", "xpcall", "error", "assert",
  "select", "next", "rawget", "rawset", "rawequal", "rawlen", "setmetatable", "getmetatable", "unpack",
  "require", "load", "loadstring", "dofile", "collectgarbage",
  "string", "table", "math", "os", "io", "coroutine", "debug", "utf8",
] as const;

const KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto", "if", "in",
  "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while",
]);

// ── reference ────────────────────────────────────────────────────────────────

export interface RefFunction {
  /** Argument counts some signature accepts. */
  counts: number[];
  /** True when the generator could not settle the counts; no count check then. */
  uncertain: boolean;
  destroys: boolean;
}

export interface LuaApiReference {
  globals: Map<string, RefFunction>;
  /** Wrapper constructors: LuaCreatureObject and its short form CreatureObject. */
  constructors: Set<string>;
  /** Class methods the reference marks destroys_database_rows. */
  destructiveMethods: Set<string>;
}

interface JsonSignature {
  count?: unknown;
}
interface JsonFunction {
  lua_name?: unknown;
  signature?: { signatures?: JsonSignature[]; arguments_uncertain?: unknown };
  safety?: { destroys_database_rows?: unknown };
}

function addFunction(into: Map<string, RefFunction>, f: JsonFunction): void {
  if (typeof f?.lua_name !== "string" || !f.lua_name) return;
  const sigs = Array.isArray(f.signature?.signatures) ? f.signature.signatures : [];
  const counts = sigs.map((s) => s?.count).filter((c): c is number => typeof c === "number");
  const uncertain = f.signature?.arguments_uncertain !== false || counts.length === 0 || counts.length < sigs.length;
  const destroys = f.safety?.destroys_database_rows === true;
  const prev = into.get(f.lua_name);
  if (!prev) {
    into.set(f.lua_name, { counts, uncertain, destroys });
    return;
  }
  // The same name registered twice (several Lua states): accept either.
  prev.counts = [...new Set([...prev.counts, ...counts])];
  prev.uncertain ||= uncertain;
  prev.destroys ||= destroys;
}

/**
 * Builds the reference from the parsed files: globals.json (an array),
 * index.json (for the class names) and any classes/<Class>.json.
 */
export function buildReference(globals: unknown, index?: unknown, classes: unknown[] = []): LuaApiReference {
  if (!Array.isArray(globals)) throw new Error("globals.json is not an array");
  const ref: LuaApiReference = { globals: new Map(), constructors: new Set(), destructiveMethods: new Set() };
  for (const g of globals as JsonFunction[]) addFunction(ref.globals, g);
  const addClass = (name: unknown) => {
    if (typeof name !== "string" || !name) return;
    ref.constructors.add(name);
    if (name.startsWith("Lua") && name.length > 3) ref.constructors.add(name.slice(3));
  };
  const idx = index as { classes?: Array<{ name?: unknown }> } | undefined;
  for (const c of Array.isArray(idx?.classes) ? idx.classes : []) addClass(c?.name);
  for (const c of classes as Array<{ lua_name?: unknown; methods?: JsonFunction[] }>) {
    addClass(c?.lua_name);
    for (const m of Array.isArray(c?.methods) ? c.methods : []) {
      if (typeof m?.lua_name === "string" && m.safety?.destroys_database_rows === true) {
        ref.destructiveMethods.add(m.lua_name);
      }
    }
  }
  return ref;
}

// ── tokens ───────────────────────────────────────────────────────────────────

export type TokenKind = "name" | "number" | "string" | "op";
export interface Token {
  kind: TokenKind;
  value: string;
  line: number;
}

/** `[[`, `[=[`, ... at i: the level (number of =), or -1. */
function longBracket(src: string, i: number): number {
  if (src[i] !== "[") return -1;
  let j = i + 1;
  while (src[j] === "=") j++;
  return src[j] === "[" ? j - i - 1 : -1;
}

const OPS3 = ["..."];
const OPS2 = ["..", "==", "~=", "<=", ">=", "::", "//", "<<", ">>"];

/** Lua source to tokens, without comments. Strings become one "string" token (value is not kept). */
export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  let i = 0;
  const n = src.length;
  const skipLong = (level: number, from: number): number => {
    const close = `]${"=".repeat(level)}]`;
    const end = src.indexOf(close, from);
    const stop = end < 0 ? n : end + close.length;
    for (let k = from; k < stop; k++) if (src[k] === "\n") line++;
    return stop;
  };
  while (i < n) {
    const c = src[i] as string;
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r" || c === "\f" || c === "\v") {
      i++;
      continue;
    }
    if (c === "-" && src[i + 1] === "-") {
      const level = longBracket(src, i + 2);
      if (level >= 0) {
        i = skipLong(level, i + 2 + level + 2);
      } else {
        while (i < n && src[i] !== "\n") i++;
      }
      continue;
    }
    if (c === "[") {
      const level = longBracket(src, i);
      if (level >= 0) {
        const at = line;
        i = skipLong(level, i + level + 2);
        out.push({ kind: "string", value: "", line: at });
        continue;
      }
    }
    if (c === '"' || c === "'") {
      const at = line;
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === "\\") {
          i++;
          // \z skips following whitespace, and a backslash-newline continues the string.
        }
        if (src[i] === "\n") line++;
        i++;
      }
      i++;
      out.push({ kind: "string", value: "", line: at });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j] as string)) j++;
      out.push({ kind: "name", value: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < n) {
        const d = src[j] as string;
        if (/[0-9A-Za-z_.]/.test(d)) j++;
        else if ((d === "+" || d === "-") && /[eEpP]/.test(src[j - 1] as string)) j++;
        else break;
      }
      out.push({ kind: "number", value: src.slice(i, j), line });
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    const op = OPS3.includes(three) ? three : OPS2.includes(two) ? two : c;
    out.push({ kind: "op", value: op, line });
    i += op.length;
  }
  return out;
}

// ── calls ────────────────────────────────────────────────────────────────────

export interface Call {
  name: string;
  line: number;
  /** "global" for name(...), "method" for x:name(...) or x.name(...). */
  kind: "global" | "method";
  /** Top-level arguments written in the call. */
  args: number;
  /** The last argument is a call or `...`, so Lua may pass more (args - 1 or more). */
  open: boolean;
}

const OPEN = new Set(["(", "{", "["]);
const CLOSE = new Set([")", "}", "]"]);

/** Counts the arguments of the call whose "(" is at tokens[open]. */
function countArgs(tokens: Token[], open: number): { args: number; open: boolean } {
  let depth = 0;
  let args = 0;
  let sawToken = false;
  let argStart = open + 1;
  let lastArg: [number, number] = [open + 1, open + 1];
  let i = open + 1;
  for (; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.kind === "op" && OPEN.has(t.value)) depth++;
    else if (t.kind === "op" && CLOSE.has(t.value)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && t.kind === "op" && t.value === ",") {
      args++;
      argStart = i + 1;
      continue;
    }
    sawToken = true;
    lastArg = [argStart, i + 1];
  }
  if (!sawToken) return { args: 0, open: false };
  args++;
  const [s, e] = lastArg;
  const last = tokens.slice(s, e);
  const only = last.length === 1 ? last[0] : undefined;
  const isVararg = only?.kind === "op" && only.value === "...";
  // A call as the last argument: ends with ")" whose "(" follows a name, ")" , "]" or a string.
  let isCall = false;
  const end = last[last.length - 1];
  if (end?.kind === "op" && end.value === ")") {
    let d = 0;
    for (let k = last.length - 1; k >= 0; k--) {
      const t = last[k] as Token;
      if (t.kind === "op" && CLOSE.has(t.value)) d++;
      else if (t.kind === "op" && OPEN.has(t.value)) {
        d--;
        if (d === 0) {
          const before = last[k - 1];
          isCall =
            before !== undefined &&
            (before.kind === "name" || before.kind === "string" || (before.kind === "op" && (before.value === ")" || before.value === "]")));
          break;
        }
      }
    }
  }
  return { args, open: isVararg || isCall };
}

/** Every call in the token stream, and the names the script itself defines. */
export function scan(tokens: Token[]): { calls: Call[]; defined: Set<string> } {
  const calls: Call[] = [];
  const defined = new Set<string>();
  const at = (k: number) => tokens[k];
  const is = (k: number, value: string) => {
    const t = tokens[k];
    return t !== undefined && t.kind === "op" && t.value === value;
  };
  const word = (k: number, value: string) => {
    const t = tokens[k];
    return t !== undefined && t.kind === "name" && t.value === value;
  };
  const isName = (k: number) => {
    const t = tokens[k];
    return t !== undefined && t.kind === "name" && !KEYWORDS.has(t.value);
  };
  /** Names in a parameter list starting after "(" at k. */
  const params = (k: number) => {
    for (let j = k + 1; j < tokens.length && !is(j, ")"); j++) if (isName(j)) defined.add((at(j) as Token).value);
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.kind !== "name") continue;

    if (t.value === "function") {
      // function Name[.a][:b](params)  |  function(params)
      let j = i + 1;
      if (isName(j)) {
        defined.add((at(j) as Token).value);
        j++;
        while ((is(j, ".") || is(j, ":")) && isName(j + 1)) j += 2;
      }
      if (is(j, "(")) params(j);
      i = j - 1; // the name chain is a definition, not a call
      continue;
    }
    if (t.value === "local") {
      if (word(i + 1, "function") && isName(i + 2)) {
        defined.add((at(i + 2) as Token).value);
        continue;
      }
      // local a, b <attrib> = ...
      for (let j = i + 1; isName(j); j++) {
        defined.add((at(j) as Token).value);
        if (is(j + 1, "<") && isName(j + 2) && is(j + 3, ">")) j += 3;
        if (!is(j + 1, ",")) break;
        j++;
      }
      continue;
    }
    if (t.value === "for") {
      for (let j = i + 1; isName(j); j++) {
        defined.add((at(j) as Token).value);
        if (!is(j + 1, ",")) break;
        j++;
      }
      continue;
    }
    if (KEYWORDS.has(t.value)) continue;

    const prev = at(i - 1);
    const member = prev !== undefined && prev.kind === "op" && (prev.value === "." || prev.value === ":");
    // Name = ... at statement level (not ==, not a field of something).
    if (!member && is(i + 1, "=")) defined.add(t.value);

    const next = at(i + 1);
    if (next === undefined) continue;
    let call: { args: number; open: boolean } | undefined;
    if (next.kind === "op" && next.value === "(") call = countArgs(tokens, i + 1);
    else if (next.kind === "string" || (next.kind === "op" && next.value === "{")) call = { args: 1, open: false };
    if (!call) continue;
    calls.push({ name: t.value, line: t.line, kind: member ? "method" : "global", ...call });
  }
  return { calls, defined };
}

// ── the check ────────────────────────────────────────────────────────────────

export interface LintFinding {
  line: number;
  message: string;
}

export interface LintResult {
  warnings: LintFinding[];
  /** Destructive calls. They block the install unless allowDestructive. */
  destructive: LintFinding[];
  allowDestructive: boolean;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function countsText(counts: number[]): string {
  const sorted = [...counts].sort((a, b) => a - b);
  if (sorted.length === 1) return plural(sorted[0] as number, "argument");
  return `${sorted.slice(0, -1).join(", ")} or ${sorted[sorted.length - 1]} arguments`;
}

/**
 * Checks one Lua module. Without a reference only the destructive scan runs
 * (the two built-in method names).
 */
export function lintLua(source: string, ref?: LuaApiReference): LintResult {
  const { calls, defined } = scan(tokenize(source));
  const builtins = new Set<string>(LUA_BUILTINS);
  const destructiveMethods = new Set<string>([...DESTRUCTIVE_METHODS, ...(ref?.destructiveMethods ?? [])]);
  const warnings: LintFinding[] = [];
  const destructive: LintFinding[] = [];
  const unknown = new Map<string, number[]>();

  for (const c of calls) {
    if (c.kind === "method") {
      if (destructiveMethods.has(c.name)) destructive.push({ line: c.line, message: `:${c.name}()` });
      continue;
    }
    if (defined.has(c.name) || builtins.has(c.name)) continue;
    const g = ref?.globals.get(c.name);
    // A global named as a delete is refused; one the reference flags only because
    // it cleans up after a failure (giveItem deletes the new item if the
    // transfer fails) is a warning.
    if (g?.destroys) {
      if (EXPLICIT_DELETE.test(c.name)) destructive.push({ line: c.line, message: `${c.name}()` });
      else warnings.push({ line: c.line, message: `${c.name}() can delete database rows (the reference says so; usually only to clean up a failed call)` });
    }
    if (!ref) continue;
    if (!g) {
      if (ref.constructors.has(c.name)) continue;
      const lines = unknown.get(c.name) ?? [];
      lines.push(c.line);
      unknown.set(c.name, lines);
      continue;
    }
    if (g.uncertain || g.counts.length === 0) continue;
    const ok = c.open ? g.counts.some((n) => n >= c.args - 1) : g.counts.includes(c.args);
    if (!ok) {
      const passes = c.open ? `at least ${plural(c.args - 1, "argument")}` : plural(c.args, "argument");
      warnings.push({ line: c.line, message: `${c.name}() takes ${countsText(g.counts)}; this call passes ${passes}` });
    }
  }
  for (const [name, lines] of unknown) {
    warnings.push({
      line: lines[0] as number,
      message: `${name}() is not a server global; fine if another screenplay defines it${lines.length > 1 ? ` (lines ${lines.join(", ")})` : ""}`,
    });
  }
  warnings.sort((a, b) => a.line - b.line);
  return { warnings, destructive, allowDestructive: ALLOW_LINE.test(source) };
}

/** Warning lines for the tool output, one per finding. */
export function formatWarnings(name: string, result: LintResult): string[] {
  return result.warnings.map((w) => `${name}:${w.line}: warning: ${w.message}`);
}

/** The refusal text when destructive calls are not allowed, or null. */
export function destructiveRefusal(name: string, result: LintResult): string | null {
  if (result.allowDestructive || result.destructive.length === 0) return null;
  const list = result.destructive.map((d) => `line ${d.line} ${d.message}`).join(", ");
  return `${name}: destroys database rows (${list}), NOT installed. If that is intended, add the line "${ALLOW_DESTRUCTIVE}" to the script and put it again.`;
}
