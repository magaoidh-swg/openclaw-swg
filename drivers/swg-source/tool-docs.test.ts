import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docProblems, renderToolDocs } from "../../packages/core/tool-docs.ts";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { TOOL_DOCS } from "./tool-docs.ts";
import { createTools, requireOwnerForStop, resolveSettings } from "./tools.ts";

const tools = createTools(resolveSettings({}), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 }));
const PAGE = "docs/tools/swg-source.md";

describe("tool documentation", () => {
  it("every tool has a use case and examples that fit its schema, and nothing else is documented", () => {
    expect(docProblems(tools, TOOL_DOCS)).toEqual([]);
  });

  it(`${PAGE} is what the tools say`, () => {
    const page = renderToolDocs(tools, TOOL_DOCS, "SWG Source driver", "UPDATE_DOCS=1 npx vitest run drivers/swg-source/tool-docs.test.ts");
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
    const restart = tools.find((t) => t.name === "nge_restart");
    const result = await restart?.execute("t", { action: "restart" });
    expect(result?.content[0]?.text).toMatch(/^error: restart stops the whole galaxy/);
  });
});
