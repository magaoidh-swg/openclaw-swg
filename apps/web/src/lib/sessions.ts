// The Conversations section's rules, without React (packages/web/sessions.test.ts): how a line of a
// kept conversation is labelled, and how large one is, in words.

/** What the page needs of a line. */
export interface LineLike {
  role: "user" | "assistant";
  kind: "said" | "tool" | "result" | "summary";
}

/** "The player", "The name", "A tool call", "What it answered", "Summary of earlier turns". */
export function lineLabel(l: LineLike): string {
  if (l.kind === "summary") return "Summary of earlier turns";
  if (l.kind === "tool") return "A tool call";
  if (l.kind === "result") return "What it answered";
  return l.role === "user" ? "The player" : "The name";
}

/** "812 bytes", "14 KB", "1.2 MB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
