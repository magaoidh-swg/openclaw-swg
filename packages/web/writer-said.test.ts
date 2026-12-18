// The Writer's closing words under "Describe what you want" (apps/web/src/lib/writer-said.ts, #478): what is
// shown of a message whose parts are words, tool calls and words again.
import { describe, expect, it } from "vitest";
import { lastWords } from "../../apps/web/src/lib/writer-said.ts";

const text = (words: string) => ({ type: "text", text: words });
const call = (toolName: string) => ({ type: "tool-call", toolName });

describe("the Writer's closing words", () => {
  it("are what it wrote after its newest tool call: a sentence before a call is not part of them", () => {
    const parts = [text("Pick a spot outside town."), call("catalog"), call("set_story"), text('I filled in the form with the title "Rats in the Vaporators".')];
    expect(lastWords(parts)).toBe('I filled in the form with the title "Rats in the Vaporators".');
  });

  it("keeps pieces of text apart as paragraphs, with their own line breaks", () => {
    const parts = [call("set_fields"), { type: "reasoning", text: "thinking" }, text("I set three fields:\n\n- **Title**\n- **Summary**"), text(" The place was refused. ")];
    expect(lastWords(parts)).toBe("I set three fields:\n\n- **Title**\n- **Summary**\n\nThe place was refused.");
  });

  it("is everything when no tool was called, and nothing when the message ends on a call", () => {
    expect(lastWords([text("I could not look that up."), text("Ask again later.")])).toBe("I could not look that up.\n\nAsk again later.");
    expect(lastWords([text("Check a standable point outside town."), call("set_story")])).toBe("");
    expect(lastWords([])).toBe("");
  });
});
