// Each role is a strict subset of the server's tools, never holds a tool that changes a
// character or the server, and gets its own instructions and prompt.
import { describe, expect, it } from "vitest";
import { createDockerClient } from "../../packages/docker-engine/docker.ts";
import type { McpOptions } from "../../packages/core/mcp.ts";
import { guidePrompts, guideResources } from "./guides.ts";
import { instructions } from "./instructions.ts";
import { roleNamed, roleOptions, ROLES } from "./roles.ts";
import { createTools, resolveSettings } from "./tools.ts";

const settings = resolveSettings({ serverContainer: "nge" });
const base: McpOptions = {
  name: "swg-gamemaster (swg-source)",
  version: "0.0.0",
  instructions: instructions(settings),
  tools: createTools(settings, createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 })),
  resources: guideResources(),
  prompts: guidePrompts(),
};

/** Tools no role may hold: they give things, change characters, run code, or stop the server. */
const GAME_MASTER_ONLY = ["nge_grant", "nge_player", "nge_quest", "nge_faction", "nge_badge", "nge_collection", "nge_objvar", "nge_lots", "nge_spawn", "nge_undo", "nge_eval", "nge_qatool", "nge_sql", "nge_console", "nge_backup", "nge_restart", "nge_broadcast", "nge_tell", "nge_activity"];

describe("roles", () => {
  it("are director, author, stage, storyteller and companion", () => {
    expect(ROLES.map((r) => r.name)).toEqual(["director", "author", "stage", "storyteller", "companion"]);
  });

  for (const role of ROLES) {
    it(`${role.name}: a subset of the tools, none of them a game master's`, () => {
      const view = roleOptions(base, role);
      const names = view.tools.map((t) => t.name);
      expect(names.sort()).toEqual([...role.tools].sort());
      expect(names.filter((n) => GAME_MASTER_ONLY.includes(n))).toEqual([]);
      expect(view.tools.length).toBeLessThan(base.tools.length);
      expect(view.instructions.startsWith(`You are connected in the ${role.name} role`)).toBe(true);
      expect(view.instructions).toContain(instructions(settings));
      expect(view.prompts).toEqual([expect.objectContaining({ name: "system_prompt", text: role.prompt })]);
      expect(view.resources?.find((r) => r.uri === "swg://prompts/system")?.text).toBe(role.prompt);
      expect(view.resources?.length).toBe(base.resources?.length);
    });
  }

  it("only the stage role directs actors, and only the director writes quests", () => {
    const holders = (tool: string) => ROLES.filter((r) => r.tools.includes(tool)).map((r) => r.name);
    expect(holders("nge_actor")).toEqual(["stage"]);
    expect(holders("nge_scene")).toEqual(["stage"]);
    expect(holders("nge_chronicle")).toEqual(["director"]);
    expect(holders("nge_story")).toEqual(["director", "author", "stage", "storyteller", "companion"]);
    expect(holders("nge_canon")).toEqual(["director", "author", "stage", "storyteller", "companion"]);
    expect(holders("nge_draft")).toEqual(["author"]);
    expect(holders("nge_narrate")).not.toContain("author");
  });

  it("refuses a role that names a tool the server does not have", () => {
    const role = roleNamed("stage");
    expect(role).toBeDefined();
    expect(() => roleOptions(base, { ...(role as NonNullable<typeof role>), tools: ["nge_nope"] })).toThrow(/does not have: nge_nope/);
  });
});
