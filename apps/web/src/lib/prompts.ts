// The Agents page's rules, without React: a line diff of two texts, and how a job's prompt stands
// (built-in or a version, and whether the built-in text changed under the live version). No imports,
// so it is tested as it is (packages/web/prompts.test.ts).

export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
}

/** Most lines a diff compares; a longer text is compared as a whole ("changed"). */
const DIFF_LINES_MAX = 2000;

/** The lines of `after` against `before`: what stayed, what was added, what was taken out (a longest common subsequence). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length > DIFF_LINES_MAX || b.length > DIFF_LINES_MAX) return [...a.map((text) => ({ kind: "del" as const, text })), ...b.map((text) => ({ kind: "add" as const, text }))];
  // lengths of the common tails
  const n = a.length;
  const m = b.length;
  const tail: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = tail[i] as number[];
      row[j] = a[i] === b[j] ? (tail[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(tail[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] ?? "" });
      i++;
      j++;
    } else if ((tail[i + 1]?.[j] ?? 0) >= (tail[i]?.[j + 1] ?? 0)) out.push({ kind: "del", text: a[i++] ?? "" });
    else out.push({ kind: "add", text: b[j++] ?? "" });
  }
  while (i < n) out.push({ kind: "del", text: a[i++] ?? "" });
  while (j < m) out.push({ kind: "add", text: b[j++] ?? "" });
  return out;
}

/** A diff to read: the changed lines with `context` lines around each, and the long same stretches folded into a count. */
export function foldDiff(d: readonly DiffLine[], context = 2): Array<DiffLine | { kind: "skip"; count: number }> {
  const near = d.map((_, i) => d.slice(Math.max(0, i - context), i + context + 1).some((l) => l.kind !== "same"));
  const out: Array<DiffLine | { kind: "skip"; count: number }> = [];
  for (const [i, l] of d.entries()) {
    if (near[i]) out.push(l);
    else {
      const last = out.at(-1);
      if (last?.kind === "skip") last.count += 1;
      else out.push({ kind: "skip", count: 1 });
    }
  }
  return out;
}

/** How many lines a diff adds and takes out: "3 lines added, 1 taken out", or "the same". */
export function diffWords(d: readonly DiffLine[]): string {
  const add = d.filter((l) => l.kind === "add").length;
  const del = d.filter((l) => l.kind === "del").length;
  if (!add && !del) return "the same";
  const lines = (k: number) => `${k} line${k === 1 ? "" : "s"}`;
  return [add ? `${lines(add)} added` : "", del ? `${lines(del)} taken out` : ""].filter(Boolean).join(", ");
}

/** Most versions kept for one slot, as the service holds them (`PROMPT_VERSIONS_MAX`). */
export const PROMPT_VERSIONS_READ = 200;

/** Whether a version is the live one, as a list's select reads it. */
export const versionLiveWords = (live: boolean): string => (live ? "live" : "not live");

/** Whether a version was written from the built-in text this release ships. */
export const versionFromWords = (older: boolean): string => (older ? "an older built-in text" : "this release's built-in text");

/** What a versions list's text filter looks in. */
export const versionFindText = (v: { version: number; by: string; why?: string; text: string }): string => `${v.version} ${v.by} ${v.why ?? ""} ${v.text}`;

/** What a prompt's latest-runs list looks in. */
export const runFindText = (r: { prompt: string; at: string }): string => `${r.prompt} ${r.at}`;

export interface VersionLike {
  version: number;
  text: string;
  baseHash: string;
}

/** How a job's prompt stands, from its built-in text and hash, its versions and its live pointer. */
export function promptStanding(builtIn: { text: string; hash: string }, versions: readonly VersionLike[], live: { version: number } | undefined) {
  const current = live ? versions.find((v) => v.version === live.version) : undefined;
  return {
    /** The text runs use now. */
    text: current?.text ?? builtIn.text,
    /** "version 3", or "the built-in one". */
    words: current ? `version ${current.version}` : "the built-in one",
    /** The live version was made from a built-in text that a release has since changed. */
    builtInChanged: current !== undefined && current.baseHash !== builtIn.hash,
    current,
  };
}
