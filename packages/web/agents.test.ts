// The rules behind the Agents and Model use pages (apps/web/src/lib/agents.ts): the line for an MCP
// client's configuration, and tokens and cost as a person reads them.
import { describe, expect, it } from "vitest";
import { agentState, clientConfig, connectsWith, offMeans, costWords, dollars, harnessConfigs, KEY_KINDS, keyKindOf, type AgentLike, keyUnderRules, splitAgents, tokenCount } from "../../apps/web/src/lib/agents.ts";

describe("the Agents page's words", () => {
  it("writes the entry for an MCP client's configuration from this server's address and the token", () => {
    const config = JSON.parse(clientConfig("https://gm.example.net/", "swgm_made-up-token")) as { mcpServers: Record<string, { type: string; url: string; headers: Record<string, string> }> };
    expect(config.mcpServers["swg-gamemaster"]).toEqual({ type: "http", url: "https://gm.example.net/mcp", headers: { Authorization: "Bearer swgm_made-up-token" } });
  });
});

describe("Connect a coding agent (#332)", () => {
  const agent = (defined: string, runs: "here" | "outside") => ({ name: defined, role: defined, defined, runs, keyed: false });

  it("takes the Tester and the Developer off the agents players talk to, in the order of the page", () => {
    const all: AgentLike[] = [agent("developer", "outside"), agent("gamemaster", "here"), agent("qa", "outside"), agent("support", "here"), { name: "Holocron", role: "qa", keyed: true }];
    const { coding, others } = splitAgents(all);
    expect(coding.map((a) => a.defined)).toEqual(["qa", "developer"]);
    expect(others.map((a) => a.name)).toEqual(["gamemaster", "support", "Holocron"]);
    expect(coding.map((a) => keyKindOf(a)?.label)).toEqual(["Tester key", "Developer key"]);
    expect(keyKindOf(agent("support", "here"))).toBeUndefined();
  });

  it("says what each key may do in one sentence, and warns before a Developer key", () => {
    expect(KEY_KINDS.map((k) => [k.label, k.may])).toEqual([
      ["Tester key", "Reads everything, and changes the test characters only."],
      ["Developer key", "Everything, code in the game, the database and the console included."],
    ]);
    expect("warning" in KEY_KINDS[0]).toBe(false);
    expect(KEY_KINDS[1].warning).toContain("never to anything a player's message can reach");
  });

  it("gives the configuration for a harness with this server's address and the key", () => {
    const configs = harnessConfigs("https://gm.example.net/", "swgm_made-up-token");
    expect(configs.map((c) => c.label)).toEqual(["Claude Code, from a terminal", "A project's .mcp.json", "Any other MCP client"]);
    expect(configs[0]?.text).toBe('claude mcp add --transport http swg-gamemaster https://gm.example.net/mcp --header "Authorization: Bearer swgm_made-up-token"');
    expect(configs[1]?.text).toBe(clientConfig("https://gm.example.net/", "swgm_made-up-token"));
    expect(configs[2]?.text).toBe("https://gm.example.net/mcp\nAuthorization: Bearer swgm_made-up-token");
  });

  it("says what the ruleset makes of a Developer key, and nothing of a Tester key", () => {
    const [tester, developer] = KEY_KINDS;
    expect(keyUnderRules(developer, "test", "official")).toMatch(/^Under the Official ruleset a Developer key changes the test characters only: .* waits for a person on the Approvals page\.$/);
    expect(keyUnderRules(developer, "test", "custom")).toMatch(/^Under this server's ruleset a Developer key changes the test characters only/);
    expect(keyUnderRules(developer, "on", "personal")).toBe("Under this server's ruleset a Developer key may do everything its approval policy below lets through.");
    expect(keyUnderRules(developer, undefined, undefined)).toBeUndefined();
    expect(keyUnderRules(tester, "test", "official")).toBeUndefined();
  });
});

describe("the Model use page's words", () => {
  it("writes a number of tokens as a person says it", () => {
    expect([0, 950, 1234, 12_345, 999_999, 4_560_000].map(tokenCount)).toEqual(["0", "950", "1.23 thousand", "12.3 thousand", "1.00 million", "4.56 million"]);
    expect(tokenCount(Number.NaN)).toBe("0");
  });

  it("writes dollars with more places only for the smallest amounts", () => {
    expect([0, 12.4, 0.14, 0.0031].map(dollars)).toEqual(["$0", "$12.40", "$0.14", "$0.0031"]);
  });

  it("never shows a guess as a cost", () => {
    const line = { calls: 4, unpriced_calls: 0, cost: 6.1 as number | null };
    expect(costWords({ ...line, priced: "known" })).toBe("about $6.10");
    expect(costWords({ ...line, priced: "part", unpriced_calls: 1 })).toBe("about $6.10, and 1 call(s) with no known price");
    expect(costWords({ ...line, priced: "unknown", cost: null, unpriced_calls: 4 })).toBe("unknown");
    // a known price with no cost worked out is still not a zero
    expect(costWords({ ...line, priced: "known", cost: null })).toBe("unknown");
    expect(costWords({ ...line, priced: "free", cost: 0 })).toBe("nothing (your own machine)");
    expect(costWords({ ...line, calls: 0, priced: "known", cost: null })).toBe("");
  });
});

describe("what switching an agent off does, as its switch's confirm says it (#425)", () => {
  it("says every request is refused, with the configuration's key too, and what the Writer's off stops", () => {
    expect(offMeans({ defined: "support" })).toBe("Every request of it is refused until a person switches it on again.");
    expect(offMeans({ defined: "gamemaster" }, "SWG_MCP_TOKEN_GAMEMASTER")).toBe("Every request of it is refused until a person switches it on again, with the key SWG_MCP_TOKEN_GAMEMASTER too.");
    expect(offMeans({ defined: "author" })).toBe("Every request of it is refused until a person switches it on again. The Writers' room chat cannot read the game or save drafts while it is off.");
  });
});

describe("how the Agents page says an agent connects", () => {
  const fixed = [
    { role: "developer", variable: "SWG_MCP_TOKEN" },
    { role: "author", variable: "SWG_MCP_TOKEN_AUTHOR" },
  ];
  it("names the key made here and the configuration's key of its mode", () => {
    expect(connectsWith({ name: "Developer", role: "developer", defined: "developer", keyed: true, runs: "outside" }, fixed)).toBe("A program connects as it with a connection key made here, or with the key SWG_MCP_TOKEN of the server's configuration.");
    expect(connectsWith({ name: "Support", role: "support", defined: "support", keyed: false, runs: "outside" }, fixed)).toBe("No program connects as it yet. Connect a program to give it a key.");
    expect(connectsWith({ name: "Support", role: "support", defined: "support", keyed: true, runs: "outside" }, fixed)).toBe("A program connects as it with a connection key made here.");
    // an agent made by hand is not its mode's: the configuration's key is not its
    expect(connectsWith({ name: "Holocron", role: "developer", keyed: true }, fixed)).toBe("A program connects as it with a connection key made here.");
  });

  it("says that an agent inside needs nothing, and that a withdrawn one is refused", () => {
    expect(connectsWith({ name: "Studio author", role: "author", defined: "author", keyed: false, runs: "here" }, fixed)).toContain("nothing to set up");
    expect(connectsWith({ name: "Studio author", role: "author", defined: "author", keyed: false, runs: "here" }, [])).toContain("cannot connect");
    expect(connectsWith({ name: "Old", role: "qa", keyed: true, revoked: "2026-12-16T12:00:00.000Z" }, fixed)).toMatch(/^Withdrawn/);
  });

  it("puts an agent in one of three states", () => {
    expect(agentState({ name: "a", role: "qa", keyed: false })).toBe("on");
    expect(agentState({ name: "a", role: "qa", keyed: false, off: "2026-12-16T12:00:00.000Z" })).toBe("off");
    expect(agentState({ name: "a", role: "qa", keyed: true, off: "2026-12-16T12:00:00.000Z", revoked: "2026-12-16T13:00:00.000Z" })).toBe("withdrawn");
  });
});
