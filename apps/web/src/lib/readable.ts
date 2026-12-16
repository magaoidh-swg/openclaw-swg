// A tool call's arguments as lines a person reads, instead of JSON. No React here, so it is unit-tested
// (packages/web/readable.test.ts).

export interface ArgLine {
  /** The argument's name in plain words: `with_previous` is "with previous", the second task "tasks 2". */
  label: string;
  /** Its value; undefined for a group whose parts follow, one level deeper. */
  value?: string;
  /** How deep it sits: 0 for an argument, 1 for a part of one. */
  depth: number;
}

const words = (name: string) => name.replace(/_/g, " ");
const scalar = (v: unknown): v is string | number | boolean | null => v === null || ["string", "number", "boolean"].includes(typeof v);
const said = (v: string | number | boolean | null) => (v === true ? "yes" : v === false ? "no" : v === null ? "(nothing)" : String(v));

function lines(label: string, value: unknown, depth: number, out: ArgLine[]): void {
  if (value === undefined) return;
  if (scalar(value)) {
    out.push({ label, value: said(value), depth });
    return;
  }
  if (Array.isArray(value)) {
    if (!value.length) out.push({ label, value: "(none)", depth });
    // a list of plain values reads best on one line
    else if (value.every(scalar)) out.push({ label, value: value.map(said).join(", "), depth });
    else value.forEach((item, i) => lines(`${label} ${i + 1}`, item, depth, out));
    return;
  }
  const parts = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  if (!parts.length) {
    out.push({ label, value: "(nothing)", depth });
    return;
  }
  out.push({ label, depth });
  for (const [k, v] of parts) lines(words(k), v, depth + 1, out);
}

/** The arguments of a call (an object, or its JSON) as lines. Something that is not an object is shown as it is. */
export function argLines(args: unknown): ArgLine[] {
  let value = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args) as unknown;
    } catch {
      return [{ label: "arguments", value: args, depth: 0 }];
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [{ label: "arguments", value: typeof value === "string" ? value : JSON.stringify(value), depth: 0 }];
  const out: ArgLine[] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) lines(words(k), v, 0, out);
  return out.length ? out : [{ label: "arguments", value: "(none)", depth: 0 }];
}

/** One line for a table: the plain values of the top level, the rest counted. */
export function argSummary(args: unknown, max = 120): string {
  const top = argLines(args).filter((l) => l.depth === 0);
  const text = top.map((l) => (l.value === undefined ? `${l.label} …` : `${l.label} ${l.value}`)).join(" · ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
