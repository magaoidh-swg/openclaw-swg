import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { TOOL_DOCS, renderToolDocs } from "./tool-docs.ts";
import { createTools, requireOwnerForStop, resolveSettings } from "./tools.ts";

const tools = createTools(resolveSettings({}), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 }));
const PAGE = "docs/tools/swg-source.md";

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

describe("tool documentation", () => {
  it("every tool has a use case and at least one example, and nothing else is documented", () => {
    expect(Object.keys(TOOL_DOCS).sort()).toEqual(tools.map((t) => t.name).sort());
    for (const t of tools) {
      const doc = TOOL_DOCS[t.name];
      expect(doc?.when.length, t.name).toBeGreaterThan(20);
      expect(doc?.examples.length, t.name).toBeGreaterThan(0);
      expect(t.description, t.name).toContain(`Use when: ${doc?.when}`);
      expect(t.description, t.name).toContain("Examples:");
    }
  });

  it("every example fits its tool's schema", () => {
    for (const t of tools) {
      const schema = t.parameters as { required?: string[]; properties?: Record<string, Prop> };
      const props = schema.properties ?? {};
      for (const example of TOOL_DOCS[t.name]?.examples ?? []) {
        const where = `${t.name}: ${example.ask}`;
        for (const key of schema.required ?? []) expect(example.args, where).toHaveProperty(key);
        for (const [key, value] of Object.entries(example.args)) {
          expect(Object.keys(props), where).toContain(key);
          expect(typeOk(value, props[key] ?? {}), `${where} (${key})`).toBe(true);
        }
      }
    }
  });

  it(`${PAGE} is what the tools say`, () => {
    const page = renderToolDocs(tools);
    if (process.env.UPDATE_DOCS) {
      mkdirSync("docs/tools", { recursive: true });
      writeFileSync(PAGE, page);
    }
    expect(existsSync(PAGE) ? readFileSync(PAGE, "utf8").replace(/\r\n/g, "\n") : "").toBe(page);
  });
});

describe("nge_restart", () => {
  it("stop and restart need the owner's confirmation; start does not", async () => {
    expect(() => requireOwnerForStop("restart", undefined)).toThrow(/confirmed_by_owner=true/);
    expect(() => requireOwnerForStop("stop", false)).toThrow(/confirmed_by_owner=true/);
    expect(() => requireOwnerForStop("stop", "true")).toThrow(/confirmed_by_owner=true/);
    expect(() => requireOwnerForStop("restart", true)).not.toThrow();
    expect(() => requireOwnerForStop("start", undefined)).not.toThrow();
    // through the tool: refused before anything reaches Docker
    const restart = tools.find((t) => t.name === "nge_restart");
    const result = await restart?.execute("t", { action: "restart" });
    expect(result?.content[0]?.text).toMatch(/^error: restart stops the whole galaxy/);
  });
});
