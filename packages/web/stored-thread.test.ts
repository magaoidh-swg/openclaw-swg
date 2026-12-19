// A stored conversation as the chat's thread shows it (apps/web/src/lib/stored-thread.ts): what the panel and the
// Writers' room read back when a conversation is opened again (#481).
import { describe, expect, it } from "vitest";
import { toThread, type StoredMessage } from "../../apps/web/src/lib/stored-thread.ts";

const at = "2027-01-08T18:00:00Z";

describe("a stored conversation, opened again", () => {
  it("shows the person's words as they were, also an ask that came with a form", () => {
    const stored: StoredMessage[] = [
      { n: 4, role: "user", text: "A theme about a spice shortage.", parts: [], created: at },
      { n: 6, role: "user", text: "Shorten the summary.", parts: [{ type: "form" }], created: at },
    ];
    expect(toThread(stored)).toEqual([
      { role: "user", id: "4", content: "A theme about a spice shortage." },
      { role: "user", id: "6", content: "Shorten the summary." },
    ]);
  });

  it("shows each tool call of an answer with its own result, then the Writer's words", () => {
    const stored: StoredMessage[] = [
      {
        n: 5,
        role: "assistant",
        text: "I set the title.",
        parts: [
          { type: "tool-call", id: "a", name: "lore", args: { action: "search", q: "spice" } },
          { type: "tool-result", id: "a", result: "2 entries" },
          { type: "tool-call", id: "b", name: "set_fields", args: { title: "x".repeat(200) } },
          { type: "tool-result", id: "b", result: "The title is too long.", isError: true },
        ],
        created: at,
      },
    ];
    expect(toThread(stored)).toEqual([
      {
        role: "assistant",
        id: "5",
        content: [
          { type: "tool-call", toolCallId: "a", toolName: "lore", args: { action: "search", q: "spice" }, argsText: '{"action":"search","q":"spice"}', result: "2 entries", isError: false },
          { type: "tool-call", toolCallId: "b", toolName: "set_fields", args: { title: "x".repeat(200) }, argsText: JSON.stringify({ title: "x".repeat(200) }), result: "The title is too long.", isError: true },
          { type: "text", text: "I set the title." },
        ],
      },
    ]);
  });

  it("shows a call that was never answered with no result, and leaves out a part it cannot name", () => {
    const stored: StoredMessage[] = [
      {
        n: 9,
        role: "assistant",
        text: "",
        parts: [{ type: "tool-call", id: "a", name: "status" }, { type: "tool-call", name: "nameless" }, { type: "tool-call", id: "c" }, { type: "form" }],
        created: at,
      },
    ];
    expect(toThread(stored)).toEqual([
      { role: "assistant", id: "9", content: [{ type: "tool-call", toolCallId: "a", toolName: "status", args: {}, argsText: "{}", result: "", isError: false }, { type: "text", text: "" }] },
    ]);
  });
});
