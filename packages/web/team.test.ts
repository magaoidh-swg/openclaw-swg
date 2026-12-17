// The Team page's rules (apps/web/src/lib/team.ts, #328): which agents it shows, each agent's names and
// model, the ruleset's part of each, when each last answered, the Model use page's lines by agent, and
// where the old Modes, Agents and Names addresses open.
import { describe, expect, it } from "vitest";
import { byAgent, byAgentAndModel, lastAnswered, modelOf, nameAnchor, namesOf, roleWord, rulesFor, runsRecommended, teamAddress, teamAgents, teamTitle, turnAgent, type UseLineLike } from "../../apps/web/src/lib/team.ts";
import { SWITCHES } from "../core/ruleset.ts";

const agent = (defined: string | undefined, runs: "here" | "outside" | undefined, more: { revoked?: string } = {}) => ({ id: `a-${defined ?? "hand"}`, name: defined ?? "Holocron", ...(defined ? { defined } : {}), ...(runs ? { runs } : {}), ...more });

describe("the Team page", () => {
  it("shows the agents that run here, Support first, and never the keys, the hidden ones or one made by hand", () => {
    // as /api/agents lists them: the defined ones in the product's order, then one made by hand
    const all = [agent("gamemaster", "here"), agent("support", "here"), agent("staff", "here"), agent("author", "here"), agent("qa", "outside"), agent("developer", "outside"), agent(undefined, undefined)];
    expect(teamAgents(all).map((a) => a.defined)).toEqual(["support", "gamemaster", "staff", "author"]);
    // a Core3 server has the Sandbox alone
    expect(teamAgents([agent("developer", "outside"), agent("staff", "here")]).map((a) => a.defined)).toEqual(["staff"]);
    expect(teamTitle("gamemaster", "Game master")).toBe("Game Master");
    expect(teamTitle("staff")).toBe("Sandbox");
    expect(teamTitle("kiosk", "Kiosk")).toBe("Kiosk");
  });

  it("gives each agent the names bound to it, a words-only Game Master name included", () => {
    const names = [
      { name: "Support", mode: "support" },
      { name: "Holocron", mode: "gamemaster" },
      { name: "Bard", mode: "gamemaster" },
      { name: "Writer", mode: "author" },
    ];
    expect(namesOf(names, "gamemaster").map((n) => n.name)).toEqual(["Bard", "Holocron"]);
    expect(namesOf(names, "staff")).toEqual([]);
    expect(nameAnchor("O'Brien")).toBe("name-o'brien");
  });

  it("reads a turn's agent as the service does: its name's, and a words-only turn whose name is gone is the Game Master's", () => {
    const names = [{ name: "Bard", mode: "gamemaster" }];
    const words = { gamemaster: "narrator" };
    expect(turnAgent({ name: "Bard", mode: "narrator" }, names, words)).toBe("gamemaster");
    expect(turnAgent({ name: "Gone", mode: "narrator" }, names, words)).toBe("gamemaster");
    expect(turnAgent({ name: "Gone", mode: "support" }, names, words)).toBe("support");
    const turns = [
      { name: "Bard", mode: "narrator", state: "done", ended: "2026-12-17T10:00:00.000Z" },
      { name: "Bard", mode: "narrator", state: "failed", ended: "2026-12-17T12:00:00.000Z" },
      { name: "Support", mode: "support", state: "done", ended: "2026-12-17T11:00:00.000Z" },
    ];
    expect(lastAnswered(turns, [...names, { name: "Support", mode: "support" }], words, "gamemaster")).toBe("2026-12-17T10:00:00.000Z");
    expect(lastAnswered(turns, names, words, "staff")).toBeUndefined();
  });

  it("shows the model an agent's turns run on: its own, else the answer job's, so an upgrade changes no model", () => {
    const answer = { provider: "anthropic", model: "claude-haiku-5-5", effort: "low", ready: true, priced: true };
    const own = { role: "gamemaster", own: true, provider: "anthropic", model: "claude-sonnet-5-5", effort: "low", ready: true, priced: true, recommended: { provider: "anthropic", model: "claude-sonnet-5-5", effort: "low" } };
    expect(modelOf("gamemaster", [own], answer)).toBe(own);
    expect(runsRecommended(own)).toBe(true);
    const follows = modelOf("support", [own], answer);
    expect(follows).toMatchObject({ role: "support", own: false, model: "claude-haiku-5-5", priced: true });
    expect(runsRecommended(follows as NonNullable<typeof follows>)).toBe(false);
    // a Studio older than a model for each agent lists none: the job's
    expect(modelOf("gamemaster", undefined, answer)?.model).toBe("claude-haiku-5-5");
    // a Studio that does not answer: nothing is said rather than a guess
    expect(modelOf("gamemaster", undefined, undefined)).toBeUndefined();
  });

  it("shows the ruleset's part of each agent from the switches as they stand, and none for the Writer", () => {
    const view = {
      switches: SWITCHES.map((s) => ({ id: s.id, title: s.title, value: s.values[0]?.value ?? "", values: s.values.map((v) => ({ value: v.value, label: v.label, means: v.means })) })),
    };
    expect(rulesFor("staff", view).map((r) => r.id)).toEqual(["sandbox", "askedGifts", "agentGives", "rehearsals"]);
    expect(rulesFor("staff", view)[0]?.label).toBe(SWITCHES.find((s) => s.id === "sandbox")?.values.find((v) => v.value === "nobody")?.label);
    expect(rulesFor("support", view).map((r) => r.id)).toEqual(["askedGifts", "agentGives", "adminLevel"]);
    expect(rulesFor("author", view)).toEqual([]);
    expect(rulesFor("gamemaster", undefined)).toEqual([]);
  });

  it("adds the runner's model use up by agent, and keeps a name that is gone and the scenarios apart", () => {
    const line = (key: string, calls: number, cost: number | null, priced: UseLineLike["priced"] = "known"): UseLineLike => ({ key, label: key, calls, failures: 0, requests: calls, input: 100 * calls, output: 10 * calls, cache_read: 0, cache_write: 0, seconds: calls, cost, priced, unpriced_calls: priced === "unknown" ? calls : 0 });
    const names = [
      { name: "Holocron", mode: "gamemaster" },
      { name: "Bard", mode: "gamemaster" },
      { name: "Support", mode: "support" },
    ];
    const lines = [line("Holocron", 3, 0.03), line("bard", 1, 0.01), line("Support", 2, null, "unknown"), line("Gone", 1, 0.001), line("scenario: Holocron", 4, 0.04)];
    const by = byAgent(lines, names, (role) => teamTitle(role));
    expect(by.map((l) => [l.key, l.label, l.calls])).toEqual([
      ["gamemaster", "Game Master", 4],
      ["support", "Support", 2],
      ["gone", "Names no longer on this server", 1],
    ]);
    expect(by[0]?.cost).toBe(0.04);
    expect(by[0]?.priced).toBe("known");
    expect(by[1]).toMatchObject({ cost: null, priced: "unknown" });
  });

  it("adds the runner's model use up by agent and model: an agent that ran on two models has a row for each (#363)", () => {
    const line = (name: string, model: string, calls: number, cost: number | null): UseLineLike & { name: string; provider: string; model: string } => ({ key: `${name}|anthropic/${model}`, label: `anthropic ${model}`, name, provider: "anthropic", model, calls, failures: 0, requests: calls, input: 100 * calls, output: 10 * calls, cache_read: 0, cache_write: 0, seconds: calls, cost, priced: cost === null ? "unknown" : "known", unpriced_calls: cost === null ? calls : 0 });
    const names = [
      { name: "Holocron", mode: "gamemaster" },
      { name: "Bard", mode: "gamemaster" },
      { name: "Support", mode: "support" },
    ];
    const lines = [line("Holocron", "claude-sonnet-5-5", 3, 0.3), line("Support", "claude-haiku-5-5", 5, 0.05), line("Bard", "claude-sonnet-5-5", 1, 0.1), line("Holocron", "claude-haiku-5-5", 2, 0.02), line("Gone", "claude-haiku-5-5", 1, 0.01), line("scenario: Holocron", "claude-haiku-5-5", 9, 0.09)];
    const by = byAgentAndModel(lines, names, (role) => teamTitle(role));
    // the agents in the order of their runs, each agent's models together, most runs first
    expect(by.map((l) => [l.agent, l.model, l.calls])).toEqual([
      ["Game Master", "anthropic claude-sonnet-5-5", 4],
      ["Game Master", "anthropic claude-haiku-5-5", 2],
      ["Support", "anthropic claude-haiku-5-5", 5],
      ["Names no longer on this server", "anthropic claude-haiku-5-5", 1],
    ]);
    expect(by[0]?.cost).toBe(0.4);
    expect(new Set(by.map((l) => l.key)).size).toBe(by.length);
  });

  it("opens each old address at its new place", () => {
    expect(teamAddress("modes", "")).toBe("/team");
    expect(teamAddress("modes", "#support")).toBe("/team#support");
    expect(teamAddress("agents", "#gamemaster")).toBe("/team#gamemaster");
    // the Tester's and the Developer's settings are on Connect a coding agent, the reviewer's beside Review feedback
    expect(teamAddress("modes", "#qa")).toBe("/connect#qa");
    expect(teamAddress("agents", "developer")).toBe("/connect#developer");
    expect(teamAddress("modes", "#reviewer")).toBe("/feedback");
    // a name of the Names page lands on its row
    expect(teamAddress("names", "#holocron")).toBe(`/team#${nameAnchor("Holocron")}`);
    expect(teamAddress("names", "")).toBe("/team");
  });

  it("names every role id in the words of the pages, never the id (#330)", () => {
    expect(roleWord("staff")).toBe("Sandbox");
    expect(roleWord("gamemaster")).toBe("Game Master");
    expect(roleWord("narrator")).toBe("Game Master (words only)");
    expect(roleWord("author")).toBe("Writer");
    expect(roleWord("qa")).toBe("Tester key");
    expect(roleWord("developer")).toBe("Developer key");
    expect(roleWord("reviewer")).toBe("Review feedback");
    // a role the pages do not know: the name the server gave it, else the id
    expect(roleWord("builder", "Builder")).toBe("Builder");
    expect(roleWord("builder")).toBe("builder");
  });
});
