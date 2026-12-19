// The Rules page's rules for "Agents' tools" (#427): apps/web/src/lib/agent-tools.ts, against what the service
// answers for the swg-source driver's own agents (packages/core/agent-tools-now.ts). No browser, no game.
import { describe, expect, it } from "vitest";
import { agentOfAnchor, agentToolsId, agentToolsLink, changedLine, groupChange, groupedTools, keptLine, matches, toolChange, toolsCount, type AgentToolsView } from "../../apps/web/src/lib/agent-tools.ts";
import { narrowed, webAgentTools } from "../core/agent-tools-now.ts";
import { planTools } from "../core/agent-tools.ts";
import { BOOK } from "../../drivers/swg-source/roles.ts";

const TOOLS = [...new Set(narrowed(BOOK).flatMap((r) => r.tools as readonly string[]))].map((name) => ({ name, label: name === "grant" ? "Give" : undefined, description: `What ${name} does.` })).map((t) => ({ name: t.name, description: t.description, ...(t.label ? { label: t.label } : {}) }));
const SAVED = { "agent.tools.off.support": { value: '["grant","logs"]', by: "operator", updated: "2026-12-18T10:00:00.000Z" } };
/** What the page is sent: the service's view, with what the data API adds. */
const view = (ruleset: "custom" | "relaxed" = "custom"): AgentToolsView => ({ actions: true, open: false, access: "password", ...webAgentTools(BOOK, SAVED, { ruleset }, TOOLS) });
const agent = (v: AgentToolsView, mode: string) => v.agents.find((a) => a.mode === mode)!;

describe("the Rules page's rules for an agent's tools", () => {
  it("counts an agent's tools as the service does", () => {
    expect(toolsCount(16, 2)).toBe("14 of 16 tools");
    expect(toolsCount(16, 0)).toBe("16 tools");
    expect(toolsCount(1, 0)).toBe("1 tool");
    expect(toolsCount(1, 1)).toBe("0 of 1 tool");
    const support = agent(view(), "support");
    expect(toolsCount(support.total, support.off)).toBe("18 of 20 tools");
  });

  it("draws each agent's tools under the headings the service sends, in its order, with how many of each are on", () => {
    const v = view();
    const support = groupedTools(v, agent(v, "support"));
    expect(support.map((g) => [g.title, g.on, g.total])).toEqual([
      ["Reads", 12, 13],
      ["Messages to players", 1, 1],
      ["Gifts", 0, 1],
      ["Changes to a character", 2, 2],
      ["Stories and quests", 1, 1],
      ["Tickets and notes", 2, 2],
    ]);
    // every tool of the agent is under exactly one heading
    expect(support.flatMap((g) => g.tools.map((t) => t.name)).sort()).toEqual(agent(v, "support").tools.map((t) => t.name).sort());
    // a long agent and a short one: the Game Master has headings the Writer has not
    expect(groupedTools(v, agent(v, "gamemaster")).map((g) => g.id)).toEqual(["reads", "messages", "gifts", "characters", "world", "stories", "tickets"]);
    expect(groupedTools(v, agent(v, "author")).map((g) => g.id)).toEqual(["reads", "writing"]);
    // a heading the service did not send: its tools stand under the last one, and none is lost
    const odd = { ...agent(v, "author"), tools: [...agent(v, "author").tools, { name: "new_thing", about: "New.", group: "unheard", on: true }] };
    expect(groupedTools(v, odd).at(-1)?.tools.map((t) => t.name)).toContain("new_thing");
  });

  it("filters by a tool's name, its label and its line, and leaves a heading with no match out", () => {
    const v = view();
    expect(matches({ name: "grant", label: "Give", about: "What grant does." }, "  GIV ")).toBe(true);
    expect(matches({ name: "grant", about: "What grant does." }, "does")).toBe(true);
    expect(matches({ name: "grant", about: "What grant does." }, "tell")).toBe(false);
    expect(matches({ name: "grant", about: "" }, "")).toBe(true);
    const found = groupedTools(v, agent(v, "support"), "give");
    expect(found.map((g) => [g.id, g.tools.map((t) => t.name), g.on, g.total])).toEqual([["gifts", ["grant"], 0, 1]]);
    expect(groupedTools(v, agent(v, "support"), "no such tool")).toEqual([]);
  });

  it("all and none of a heading ask for what the service will save: nothing that is as asked already, and never a tool that must stay", () => {
    const v = view();
    const support = agent(v, "support");
    const of = (id: string) => groupedTools(v, support).find((g) => g.id === id)?.tools ?? [];
    expect(groupChange(of("reads"), true)).toEqual({ on: ["logs"] });
    expect(groupChange(of("gifts"), true)).toEqual({ on: ["grant"] });
    expect(groupChange(of("gifts"), false)).toBeUndefined();
    expect(groupChange(of("characters"), true)).toBeUndefined();
    // Support's ticket and its own words stay: "None" leaves them, and with only them on there is nothing to do
    expect(groupChange(of("tickets"), false)).toEqual({ off: ["notes"] });
    expect(groupChange(of("messages"), false)).toBeUndefined();
    expect(toolChange({ name: "grant" }, true)).toEqual({ on: ["grant"] });
    expect(toolChange({ name: "grant" }, false)).toEqual({ off: ["grant"] });
    // each is a change the service accepts for the role
    const role = narrowed(BOOK).find((r) => r.name === "support")!;
    for (const id of ["reads", "gifts", "characters", "stories", "tickets", "messages"]) {
      for (const on of [true, false]) {
        const change = groupChange(of(id), on);
        if (change) expect(() => planTools(role, ["grant", "logs"], change), `${id} ${on}`).not.toThrow();
      }
    }
  });

  it("says who changed an agent's tools, and what a profile other than Custom does with the choice", () => {
    const when = (iso: string) => iso.slice(0, 10);
    expect(changedLine(agent(view(), "support"), when)).toBe("Changed by operator on 2026-12-18.");
    expect(changedLine(agent(view(), "gamemaster"), when)).toBeUndefined();
    expect(keptLine(view())).toBeUndefined();
    expect(keptLine(view("relaxed"))).toBe("Relaxed gives every agent all the tools of its role: 2 tools that were switched off under Custom are on again. The choice is kept, and holds again when Custom is chosen.");
    expect(keptLine({ held: false, kept: 1, profile: "Official" })).toBe("Official gives every agent all the tools of its role: 1 tool that was switched off under Custom is on again. The choice is kept, and holds again when Custom is chosen.");
    expect(keptLine({ held: false, kept: 0, profile: "Official" })).toBeUndefined();
  });

  it("an agent's row has an address the Agents page links to", () => {
    expect(agentToolsId("support")).toBe("agent-tools-support");
    expect(agentToolsLink("support")).toBe("/rules#agent-tools-support");
    expect(agentOfAnchor("agent-tools-support")).toBe("support");
    for (const other of [undefined, "", "test-list", "agent-tools", "agent-tools-"]) expect(agentOfAnchor(other)).toBeUndefined();
  });
});
