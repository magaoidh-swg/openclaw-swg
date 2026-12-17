// The Model use page's words about prices, from the price list it is given: nothing here is
// written for one release of the list (issue #303).

/** Providers that bill by the token. A model on your own machine costs nothing per token; an OpenAI-compatible server's price is not known. */
export const BILLED: Readonly<Record<string, string>> = { anthropic: "Anthropic", openai: "OpenAI", xai: "xAI" };

/** "A or B", "A, B or C". */
const either = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);

/**
 * What the page says about a model with no price: which provider that bills has no price in the list at all,
 * when one has none, and that any model the list does not name shows its cost as unknown.
 */
export function unpricedText(prices: ReadonlyArray<{ provider: string }>): string {
  const priced = new Set(prices.map((p) => p.provider));
  const none = Object.entries(BILLED)
    .filter(([id]) => !priced.has(id))
    .map(([, name]) => name);
  const any = "A model with no price in the list shows its cost as unknown.";
  return none.length ? `No ${either(none)} price is in the list yet, so their models' cost shows as unknown. ${any}` : any;
}
