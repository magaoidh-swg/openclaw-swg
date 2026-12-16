// The rules behind the Agents and Model use pages (apps/web/src/lib/agents.ts): the line for an MCP
// client's configuration, and tokens and cost as a person reads them.
import { describe, expect, it } from "vitest";
import { agentState, clientConfig, connectsWith, costWords, dollars, tokenCount } from "../../apps/web/src/lib/agents.ts";

describe("the Agents page's words", () => {
  it("writes the entry for an MCP client's configuration from this server's address and the token", () => {
    const config = JSON.parse(clientConfig("https://gm.example.net/", "swgm_made-up-token")) as { mcpServers: Record<string, { type: string; url: string; headers: Record<string, string> }> };
    expect(config.mcpServers["swg-gamemaster"]).toEqual({ type: "http", url: "https://gm.example.net/mcp", headers: { Authorization: "Bearer swgm_made-up-token" } });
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
