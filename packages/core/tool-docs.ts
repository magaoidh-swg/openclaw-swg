/**
 * Use case and worked examples for a driver's tools. A driver keeps one
 * ToolDoc per tool; the lines are appended to each tool's description (so every
 * MCP client's agent reads them) and printed in docs/tools/<driver>.md. Each
 * driver's tool-docs test checks every example against its tool's schema.
 */
export interface ToolExample {
  /** What someone asked for, in their words. */
  ask: string;
  /** The arguments to call the tool with. */
  args: Record<string, unknown>;
}

export interface ToolDoc {
  /** When to reach for this tool, and when not to. */
  when: string;
  examples: readonly ToolExample[];
}

export type ToolDocs = Record<string, ToolDoc>;

/** The lines appended to a tool's description. */
export function docLines(docs: ToolDocs, name: string): string[] {
  const doc = docs[name];
  if (!doc) return [];
  return [`Use when: ${doc.when}`, "Examples:", ...doc.examples.map((e) => `- "${e.ask}" → ${JSON.stringify(e.args)}`)];
}

export interface Described {
  name: string;
  label?: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** The reference page (docs/tools/<driver>.md), from the tools as the server serves them. */
export function renderToolDocs(tools: readonly Described[], docs: ToolDocs, title: string, regenerate: string): string {
  const out: string[] = [
    `# Tools: ${title}`,
    "",
    `Generated from the tool definitions (\`${regenerate}\`). This is`,
    "exactly what an agent reads: each tool's description, with its use case and examples, and its parameters.",
    "",
    "| Tool | Use when |",
    "|---|---|",
    ...tools.map((t) => `| [\`${t.name}\`](#${t.name}) | ${docs[t.name]?.when ?? ""} |`),
    "",
  ];
  for (const t of tools) {
    const schema = t.parameters as { required?: string[]; properties?: Record<string, { type?: string; enum?: unknown[]; description?: string }> };
    out.push(`## ${t.name}`, "", `**${t.label ?? t.name}**`, "", "```text", t.description, "```", "");
    const props = Object.entries(schema.properties ?? {});
    if (!props.length) out.push("No parameters.", "");
    else {
      out.push("| Parameter | Type | Required | |", "|---|---|---|---|");
      for (const [key, p] of props) {
        const type = p.enum ? p.enum.map((v) => `\`${String(v)}\``).join(" / ") : (p.type ?? "");
        out.push(`| \`${key}\` | ${type} | ${schema.required?.includes(key) ? "yes" : ""} | ${(p.description ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")} |`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}

type Prop = { type?: string; enum?: unknown[] };

function typeOk(value: unknown, p: Prop): boolean {
  if (p.enum) return p.enum.includes(value);
  switch (p.type) {
    case "string":
      return typeof value === "string";
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number";
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    default:
      return true;
  }
}

/** Every way the documentation and the tools disagree; empty when they agree. Used by each driver's test. */
export function docProblems(tools: readonly Described[], docs: ToolDocs): string[] {
  const problems: string[] = [];
  const names = new Set(tools.map((t) => t.name));
  for (const name of Object.keys(docs)) if (!names.has(name)) problems.push(`${name}: documented but not a tool`);
  for (const t of tools) {
    const doc = docs[t.name];
    if (!doc) {
      problems.push(`${t.name}: no documentation`);
      continue;
    }
    if (doc.when.length < 20) problems.push(`${t.name}: "when" is too short`);
    if (!doc.examples.length) problems.push(`${t.name}: no example`);
    if (!t.description.includes(`Use when: ${doc.when}`) || !t.description.includes("Examples:")) problems.push(`${t.name}: description lacks its use case or examples`);
    const schema = t.parameters as { required?: string[]; properties?: Record<string, Prop> };
    const props = schema.properties ?? {};
    for (const example of doc.examples) {
      for (const key of schema.required ?? []) if (!(key in example.args)) problems.push(`${t.name}: example "${example.ask}" lacks required ${key}`);
      for (const [key, value] of Object.entries(example.args)) {
        if (!(key in props)) problems.push(`${t.name}: example "${example.ask}" has unknown argument ${key}`);
        else if (!typeOk(value, props[key] ?? {})) problems.push(`${t.name}: example "${example.ask}" argument ${key} has the wrong type or value`);
      }
    }
  }
  return problems;
}
