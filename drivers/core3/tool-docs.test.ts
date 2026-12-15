import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideTool } from "../../packages/core/guides.ts";
import { docProblems, renderToolDocs } from "../../packages/core/tool-docs.ts";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import { GUIDES } from "./guides.generated.ts";
import { TOOL_DOCS } from "./tool-docs.ts";
import { createTools, resolveSettings, withDocs } from "./tools.ts";

// The tools as the MCP server serves them: the driver's, plus the guide tool.
const tools = [...createTools(resolveSettings({}), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 })), withDocs(guideTool("precu_guide", GUIDES))];
const PAGE = "docs/tools/core3.md";

describe("tool documentation", () => {
  it("every tool has a use case and examples that fit its schema, and nothing else is documented", () => {
    expect(docProblems(tools, TOOL_DOCS)).toEqual([]);
  });

  it(`${PAGE} is what the tools say`, () => {
    const page = renderToolDocs(tools, TOOL_DOCS, "Core3 driver", "UPDATE_DOCS=1 npx vitest run drivers/core3/tool-docs.test.ts");
    if (process.env.UPDATE_DOCS) {
      mkdirSync("docs/tools", { recursive: true });
      writeFileSync(PAGE, page);
    }
    expect(existsSync(PAGE) ? readFileSync(PAGE, "utf8").replace(/\r\n/g, "\n") : "").toBe(page);
  });

  it("serves the game's own guides", () => {
    expect(GUIDES.map((g) => g.name)).toContain("game-master");
  });
});

describe("precu_restart", () => {
  it("stop and restart are refused without the owner's confirmation, before anything reaches Docker", async () => {
    const restart = tools.find((t) => t.name === "precu_restart");
    for (const action of ["stop", "restart"]) {
      const result = await restart?.execute("t", { action });
      expect(result?.content[0]?.text).toMatch(new RegExp(`^error: ${action} stops the whole galaxy`));
    }
  });
});
