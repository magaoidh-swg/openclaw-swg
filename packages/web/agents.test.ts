// The rules behind the Agents and Model use pages (apps/web/src/lib/agents.ts): the line for an MCP
// client's configuration, and tokens and cost as a person reads them.
import { describe, expect, it } from "vitest";
import { clientConfig, costWords, dollars, tokenCount } from "../../apps/web/src/lib/agents.ts";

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
