// What the Agents and Model use pages say, as rules without React: the line for an MCP client's
// configuration, a token count and an estimated cost as a person reads them.

/** The entry for an MCP client's configuration: this server's address and the agent's token. */
export function clientConfig(origin: string, token: string): string {
  return JSON.stringify({ mcpServers: { "swg-gamemaster": { type: "http", url: `${origin.replace(/\/+$/, "")}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
}

/** A number of tokens: 950, 12.3 thousand, 4.56 million. */
export function tokenCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${(n / 1000).toFixed(n < 10_000 ? 2 : 1)} thousand`;
  return `${(n / 1_000_000).toFixed(2)} million`;
}

/** Dollars, the smallest amounts with more places: $12.40, $0.14, $0.0031. */
export function dollars(n: number): string {
  if (n === 0) return "$0";
  return n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`;
}

/** How a line's cost is known: every call priced, part of them, none, or a model on the owner's machine. */
export type Priced = "known" | "part" | "unknown" | "free";

/** The estimated cost of a line of the Model use page, in words that never show a guess as a fact. */
export function costWords(line: { cost: number | null; priced: Priced; calls: number; unpriced_calls: number }): string {
  if (!line.calls) return "";
  if (line.priced === "free") return "nothing (your own machine)";
  if (line.priced === "unknown" || line.cost === null) return "unknown";
  if (line.priced === "part") return `about ${dollars(line.cost)}, and ${line.unpriced_calls} call(s) with no known price`;
  return `about ${dollars(line.cost)}`;
}
