// What a page says of a character's line the game would not say (#446). No imports: tested from packages/web.

/** The Game log's words for the line kept with an `unanswered` event. Undefined when the event carries none. */
export function wouldHaveSaid(line: unknown): string | undefined {
  return typeof line === "string" && line.trim() ? `would have said: "${line.trim()}"` : undefined;
}

/** The World page's note under such a line in a character's conversation. */
export function unsaidNote(why: string): string {
  const said = why.trim().replace(/\.$/, "");
  return `Not said: ${said}. Kept here, and not said later.`;
}
