// What the Writer said last in an ask from a form's box (components/describe-box.tsx, #478). One answer of the
// Writer is one message of many parts: words, its thinking, tool calls, words again. A model often writes a
// sentence before it calls a tool ("Pick a spot outside town.") and its summary after the last one. Only what
// comes after the newest tool call is said to the person about the form as it now is; the sentence before a call
// is the Writer talking to itself and is left out. Pieces of text are kept apart as paragraphs, never joined
// end to end. The box draws the result as Markdown, as the Writers' room chat draws a reply.
// Tested in packages/web/writer-said.test.ts.

/** A part of a message, as far as this rule reads it. */
export interface SaidPart {
  type: string;
  text?: string;
}

/** The Writer's closing words of a message: its text after the newest tool call, a paragraph for each piece. */
export function lastWords(parts: readonly SaidPart[]): string {
  let from = 0;
  parts.forEach((part, at) => {
    if (part.type === "tool-call") from = at + 1;
  });
  return parts
    .slice(from)
    .map((part) => (part.type === "text" ? (part.text ?? "").trim() : ""))
    .filter(Boolean)
    .join("\n\n");
}
