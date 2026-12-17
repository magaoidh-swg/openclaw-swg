// The Model use page's words about prices are drawn from the price list it shows
// (apps/web/src/lib/usage.ts), never written for one release of the list (issue #303).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unpricedText } from "../../apps/web/src/lib/usage.ts";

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
