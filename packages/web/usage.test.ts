// The Model use page's words about prices are drawn from the price list it shows
// (apps/web/src/lib/usage.ts), never written for one release of the list (issue #303).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { byModelAndEffort, unpricedText } from "../../apps/web/src/lib/usage.ts";

const row = (provider: string, family: string) => ({ provider, family });

describe("what the Model use page says about a model with no price", () => {
  it("names only the providers that bill and have no price in the list", () => {
    // the list as #288 left it: Anthropic and xAI priced, OpenAI not
    expect(unpricedText([row("anthropic", "claude-sonnet-5-5"), row("xai", "grok-4.7")])).toBe("No OpenAI price is in the list yet, so their models' cost shows as unknown. A model with no price in the list shows its cost as unknown.");
    expect(unpricedText([row("anthropic", "claude-haiku-5-5")])).toBe("No OpenAI or xAI price is in the list yet, so their models' cost shows as unknown. A model with no price in the list shows its cost as unknown.");
    expect(unpricedText([])).toBe("No Anthropic, OpenAI or xAI price is in the list yet, so their models' cost shows as unknown. A model with no price in the list shows its cost as unknown.");
    expect(unpricedText([row("anthropic", "a"), row("openai", "b"), row("xai", "c")])).toBe("A model with no price in the list shows its cost as unknown.");
  });

  it("the page says it from the list, not in words of its own", () => {
    const page = readFileSync(new URL("../../apps/web/src/pages/usage.tsx", import.meta.url), "utf8");
    expect(page).toContain("unpricedText(u.prices)");
    expect(page).not.toMatch(/No (OpenAI|xAI|Anthropic)[^"]* price is in the list/);
  });
});

describe("the Model use page's lines by model (#505)", () => {
  const line = { key: "k", label: "anthropic claude-sonnet-5-5", calls: 1, failures: 0, requests: 1, input: 10, output: 2, cache_read: 0, cache_write: 0, seconds: 1, cost: 0.01, priced: "known" as const, unpriced_calls: 0 };

  it("writes the effort beside the model as the Studio's composer does", () => {
    const rows = byModelAndEffort([
      { ...line, key: "a@high", provider: "anthropic", model: "claude-sonnet-5-5", effort: "high" },
      { ...line, key: "a@xhigh", provider: "anthropic", model: "claude-sonnet-5-5", effort: "xhigh" },
      { ...line, key: "a@default", provider: "anthropic", model: "claude-sonnet-5-5", effort: "default" },
    ]);
    expect(rows.map((r) => r.label)).toEqual(["anthropic claude-sonnet-5-5 · High", "anthropic claude-sonnet-5-5 · Extra high", "anthropic claude-sonnet-5-5 · Default"]);
    // a row of this table is a line like a job's or a day's: the page gives a line with a model a column for it
    expect(rows.every((r) => !("model" in r) && !("effort" in r))).toBe(true);
    expect(rows.map((r) => [r.key, r.calls, r.cost])).toEqual([["a@high", 1, 0.01], ["a@xhigh", 1, 0.01], ["a@default", 1, 0.01]]);
  });

  it("keeps the label of a line from a Studio that names no effort", () => {
    expect(byModelAndEffort([line])).toEqual([line]);
  });

  it("the page draws its table from it", () => {
    const page = readFileSync(new URL("../../apps/web/src/pages/usage.tsx", import.meta.url), "utf8");
    expect(page).toContain("rows={byModelAndEffort(u.by_model)}");
  });
});
