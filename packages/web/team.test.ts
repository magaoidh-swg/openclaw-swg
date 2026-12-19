// The Agents page's rules (apps/web/src/lib/team.ts, #328, #425): which agents it shows, which tab an
// address opens, each agent's names and model, the ruleset's part of each, when each last answered,
// which limit is a refusal, and the Model use page's lines by agent.
import { describe, expect, it } from "vitest";
import { AGENTS_PAGE, agentAddress, byAgent, EXTERNAL_PAGE, groupOf, byAgentAndModel, lastAnswered, limitMarks, modelOf, nameAnchor, namesOf, roleWord, rulesFor, runsRecommended, tabOf, teamAgents, teamTitle, turnAgent, type UseLineLike } from "../../apps/web/src/lib/team.ts";
import { MODES as CORE3_MODES } from "../../drivers/core3/roles.ts";
import { MODES as SWG_SOURCE_MODES } from "../../drivers/swg-source/roles.ts";
import { SWITCHES } from "../core/ruleset.ts";

const agent = (defined: string | undefined, runs: "here" | "outside" | undefined, more: { revoked?: string; inGame?: boolean } = {}) => ({ id: `a-${defined ?? "hand"}`, name: defined ?? "Holocron", ...(defined ? { defined } : {}), ...(runs ? { runs } : {}), ...more });

describe("the Agents page", () => {
  it("shows the agents that run here, Support first, and never the keys, the hidden ones or one made by hand", () => {
    // as /api/agents lists them: the defined ones in the product's order, then one made by hand
    const inGame = { inGame: true };
    const all = [agent("gamemaster", "here", inGame), agent("support", "here", inGame), agent("staff", "here", inGame), agent("author", "here"), agent("qa", "outside"), agent("developer", "outside"), agent(undefined, undefined)];
    expect(teamAgents(all).map((a) => a.defined)).toEqual(["support", "gamemaster", "staff", "author"]);
    // two pages (#510): the agents players reach in game, and the ones that work outside it
    expect(teamAgents(all, "in-game").map((a) => a.defined)).toEqual(["support", "gamemaster", "staff"]);
    expect(teamAgents(all, "external").map((a) => a.defined)).toEqual(["author"]);
    // the service's word decides where it says one: an agent it says is in game is on the In-game agents page
    expect(teamAgents([agent("kiosk", "here", { inGame: true }), agent("scribe", "here")], "in-game").map((a) => a.defined)).toEqual(["kiosk"]);
    // a Core3 server's Game Master has the id staff, which was the Sandbox's
    expect(teamAgents([agent("developer", "outside"), agent("staff", "here", inGame)], "in-game").map((a) => a.defined)).toEqual(["staff"]);
    expect(teamTitle("gamemaster", "Game master")).toBe("Game Master");
    expect(teamTitle("staff")).toBe("Game Master");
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
    // following the job on the very model that is recommended: nothing to recommend (#425); on another, there is
    expect(runsRecommended({ ...own, own: false })).toBe(true);
    expect(runsRecommended({ ...own, own: false, model: "claude-haiku-5-5" })).toBe(false);
    expect(runsRecommended({ ...own, effort: "high" })).toBe(false);
    // a Studio older than a model for each agent lists none: the job's
    expect(modelOf("gamemaster", undefined, answer)?.model).toBe("claude-haiku-5-5");
    // a Studio that does not answer: nothing is said rather than a guess
    expect(modelOf("gamemaster", undefined, undefined)).toBeUndefined();
  });

  it("shows the ruleset's part of each agent from the switches as they stand, the Game Master's by who a request touches, and none for the Writer", () => {
    const view = {
      switches: SWITCHES.map((s) => ({ id: s.id, title: s.title, value: s.values[0]?.value ?? "", values: s.values.map((v) => ({ value: v.value, label: v.label, means: v.means })) })),
    };
    expect(rulesFor("gamemaster", view).map((r) => r.id)).toEqual(["forSelf", "forOthers", "forWorld", "askedGifts", "agentGives", "adminLevel", "rehearsals"]);
    expect(rulesFor("staff", view).map((r) => r.id)).toEqual(["forSelf", "forOthers", "askedGifts", "agentGives"]);
    expect(rulesFor("staff", view)[0]?.label).toBe(SWITCHES.find((s) => s.id === "forSelf")?.values.find((v) => v.value === "nobody")?.label);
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

  it("keeps no old address and no grouping of its own (#510): the service says which page an agent is on", () => {
    expect([AGENTS_PAGE, EXTERNAL_PAGE]).toEqual(["/agents", "/agents/external"]);
    // an agent the service does not say is in game is external, whatever its role
    expect([groupOf({}), groupOf({ inGame: true }), groupOf({ inGame: false })]).toEqual(["external", "in-game", "external"]);
    expect(teamAgents([agent("gamemaster", "here"), agent("author", "here")], "in-game")).toEqual([]);
    // a link to a mode's settings goes where they are now, never through an old address
    expect([agentAddress("support", true), agentAddress("author", false), agentAddress("qa", false), agentAddress("developer", undefined), agentAddress("reviewer", false)]).toEqual(["/agents#support", "/agents/external#author", "/connect#qa", "/connect#developer", "/feedback"]);
    // the modes the service says are in game: the runner answers a name bound to them, on both drivers
    expect(SWG_SOURCE_MODES.filter((m) => m.inside).map((m) => m.name)).toEqual(["support", "gamemaster", "narrator"]);
    expect(CORE3_MODES.filter((m) => m.inside).map((m) => m.name)).toEqual(["staff"]);
  });

  it("opens the tab an address names: an agent, or the agent of a name; else the first (#425)", () => {
    const roles = ["support", "gamemaster", "staff", "author"];
    const names = [
      { name: "Holocron", mode: "gamemaster" },
      { name: "O'Brien", mode: "support" },
      { name: "Old", mode: "narrator" },
    ];
    expect(tabOf("", roles, names)).toBe("support");
    expect(tabOf("#gamemaster", roles, names)).toBe("gamemaster");
    expect(tabOf("author", roles, names)).toBe("author");
    // a name's row and its prompt open the tab of the agent the name is bound to, whatever the case
    expect(tabOf("#name-holocron", roles, names)).toBe("gamemaster");
    expect(tabOf("#name-Holocron", roles, names)).toBe("gamemaster");
    expect(tabOf("#prompt-holocron", roles, names)).toBe("gamemaster");
    expect(tabOf(`#${encodeURIComponent(nameAnchor("O'Brien"))}`, roles, names)).toBe("support");
    // nothing here by that name, a name of an agent with no tab, a hash that cannot be decoded: the first tab
    expect(tabOf("#nobody", roles, names)).toBe("support");
    expect(tabOf("#name-gone", roles, names)).toBe("support");
    expect(tabOf("#name-old", roles, names)).toBe("support");
    expect(tabOf("#%", roles, names)).toBe("support");
    // a Core3 server has its Game Master (staff) alone; a server with no agent has no tab
    expect(tabOf("#support", ["staff"], [])).toBe("staff");
    expect(tabOf("#support", [], names)).toBeUndefined();
  });

  it("marks a limit with a cross or a tick as the service says, and guesses nothing from its words (#425, #468)", () => {
    expect(limitMarks([{ kind: "refusal", text: "Never credits." }, { kind: "bound", text: "A player is moved, healed or revived." }])).toEqual([
      { text: "Never credits.", key: "Never credits.", mark: "no" },
      { text: "A player is moved, healed or revived.", key: "A player is moved, healed or revived.", mark: "yes" },
    ]);
    // the words decide nothing: a bound that holds a "never" is a tick, a refusal with none is a cross
    expect(limitMarks([{ kind: "bound", text: "It reads the game's data, never more." }, { kind: "refusal", text: "It starts a story for nobody." }]).map((l) => l.mark)).toEqual(["yes", "no"]);
    // a service from before it sends the sentences alone: listed, without a mark
    expect(limitMarks(["Never credits."])).toEqual([{ text: "Never credits.", key: "Never credits." }]);
    // every agent's limits as the drivers write them and the service sends them: each has a mark, each agent a cross and a tick, and no line twice
    for (const modes of [SWG_SOURCE_MODES, CORE3_MODES]) {
      for (const role of ["support", "gamemaster", "staff", "author"]) {
        const mode = modes.find((m) => m.name === role);
        if (!mode) continue;
        const marks = limitMarks(mode.limits.map((l) => ({ kind: l.kind, text: l.text })));
        expect(marks.every((l) => l.mark === "yes" || l.mark === "no"), role).toBe(true);
        expect(new Set(marks.map((l) => l.mark)).size, role).toBe(2);
        expect(new Set(marks.map((l) => l.key)).size, role).toBe(marks.length);
      }
    }
  });

  it("names every role id in the words of the pages, never the id (#330)", () => {
    expect(roleWord("staff")).toBe("Game Master");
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
