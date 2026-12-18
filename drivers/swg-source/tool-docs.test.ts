import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docProblems, renderToolDocs } from "../../packages/core/tool-docs.ts";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { TOOL_DOCS } from "./tool-docs.ts";
import { NeedsApproval } from "../../packages/core/approvals.ts";
import { createTools, resolveSettings } from "./tools.ts";
import { checkContent } from "../../packages/core/content.ts";
import { CHRONICLE_PLANETS } from "./bridge.ts";

const tools = createTools(resolveSettings({}), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 }));
const PAGE = "docs/tools/swg-source.md";

describe("tool documentation", () => {
  it("every tool has a use case and examples that fit its schema, and nothing else is documented", () => {
    expect(docProblems(tools, TOOL_DOCS)).toEqual([]);
  });

  it("an example of a lore entry writes its details only in fields the tool describes: a field nothing reads is checked by nothing", () => {
    // `data` takes what it is given, so the schema check above passes a made-up field: an example once wrote a
    // character's creature as `creature` where the check of names reads `mobile` (#487)
    const draft = tools.find((t) => t.name === "draft");
    const described = Object.keys((draft?.parameters as { properties: { data: { properties: Record<string, unknown> } } }).properties.data.properties);
    expect(described).toContain("mobile");
    for (const example of TOOL_DOCS.draft?.examples ?? []) {
      const data = (example.args as { data?: Record<string, unknown> }).data ?? {};
      expect(Object.keys(data).filter((field) => !described.includes(field)), example.ask).toEqual([]);
    }
  });

  it("every example of a lore entry is one the save's own check takes: no field its kind does not have (#494)", () => {
    // the test above holds an example to the fields the tool describes for any kind; the save holds it to its own kind's
    const examples = TOOL_DOCS.draft?.examples ?? [];
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      const args = example.args as Record<string, unknown>;
      expect(args.kind, example.ask).toBeTypeOf("string");
      expect(() => checkContent({ ...args, scope: args.planets }, "an-example", CHRONICLE_PLANETS), example.ask).not.toThrow();
    }
    // and the same example with a field of another name is refused by that name
    const cast = examples.find((example) => (example.args as { kind?: string }).kind === "cast")?.args as { data: Record<string, unknown> } & Record<string, unknown>;
    const { mobile, ...rest } = cast.data;
    expect(() => checkContent({ ...cast, scope: cast.planets, data: { ...rest, creature: mobile } }, "an-example", CHRONICLE_PLANETS)).toThrow(/data\.creature is not a field of a cast entry\. The data of a cast entry has mobile, mood and knows/);
  });

  it(`${PAGE} is what the tools say`, () => {
    const page = renderToolDocs(tools, TOOL_DOCS, "SWG Source driver", "UPDATE_DOCS=1 bun run test drivers/swg-source/tool-docs.test.ts");
    if (process.env.UPDATE_DOCS) {
      mkdirSync("docs/tools", { recursive: true });
      writeFileSync(PAGE, page);
    }
    expect(existsSync(PAGE) ? readFileSync(PAGE, "utf8").replace(/\r\n/g, "\n") : "").toBe(page);
  });
});

describe("restart", () => {
  it("stop and restart wait for a person, whatever the arguments say; no tool takes anyone's yes", async () => {
    const restart = tools.find((t) => t.name === "restart");
    // the tool does not answer: it says the call needs a person, and runTool parks it
    await expect(async () => restart?.execute("t", { action: "restart" })).rejects.toBeInstanceOf(NeedsApproval);
    await expect(async () => restart?.execute("t", { action: "stop", confirmed_by_owner: true })).rejects.toThrow(/stop stops the whole galaxy/);
    for (const t of tools) expect(JSON.stringify(t.parameters) + t.description, t.name).not.toMatch(/confirmed_by_owner|allow_protected/);
  });
});
