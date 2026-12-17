import { describe, expect, it } from "vitest";
import { agentOfKey, readSession, sessionIdOf, sessionOfKey, sessionOfPrefix, sessionParts, turnsIn } from "./sessions.ts";

const LATEST = "session/support.kira/scopes/agent/support/snapshots/snapshot_latest.json";

/** A snapshot as Strands' SnapshotSessionManager writes it (snapshot_session_manager.py, _serialize_snapshot). */
export const SNAPSHOT = JSON.stringify({
  scope: "agent",
  schema_version: "1.0",
  created_at: "2026-12-17T01:00:00+00:00",
  data: {
    system_prompt: [{ text: "THE SERVICE'S RULES ... a secret of the prompt" }],
    messages: [
      { role: "user", content: [{ text: "I lost the datapad for the Legacy quest." }] },
      { role: "assistant", content: [{ text: "[Summarized: 4 messages, ~900 tokens]\nkira lost a datapad; a ticket was opened." }] },
      { role: "assistant", content: [{ reasoningContent: { reasoningText: { text: "thinking that is never shown" } } }, { toolUse: { toolUseId: "t1", name: "ticket", input: { action: "read", ticket: 7 } } }] },
      { role: "user", content: [{ toolResult: { toolUseId: "t1", status: "success", content: [{ text: "ticket 7: open" }] } }] },
      { role: "assistant", content: [{ text: "Your ticket waits for a person." }] },
      { role: "user", content: [{ text: "Thanks." }] },
    ],
    state: {},
  },
  app_data: {},
});

describe("a kept conversation", () => {
  it("is the lane's session, and the service takes only its own keys", () => {
    expect(sessionIdOf("Support", " Kira ")).toBe("support.kira");
    expect(sessionParts("support.kira")).toEqual({ name: "support", player: "kira" });
    expect(sessionParts("support")).toBeUndefined();
    expect(sessionOfKey(LATEST)).toBe("support.kira");
    expect(agentOfKey(LATEST)).toBe("support");
    for (const bad of ["context/support.kira/x", "session/support.kira", "session/../etc/passwd", "session/support.kira/../../x", "session/Support Kira/x", "session/support.kira/a b"]) expect(sessionOfKey(bad)).toBeUndefined();
    expect(sessionOfPrefix("session/support.kira/")).toBe("support.kira");
    expect(sessionOfPrefix("session/support.kira/scopes/agent/support/snapshots/immutable_history/")).toBe("support.kira");
    expect(sessionOfPrefix("session/")).toBeUndefined();
    expect(sessionOfPrefix("")).toBeUndefined();
  });

  it("reads as lines a person reads: what was said, the calls, the summary; never the prompt or the thinking", () => {
    const read = readSession(SNAPSHOT);
    expect(read?.created).toBe("2026-12-17T01:00:00+00:00");
    expect(read?.lines).toEqual([
      { role: "user", kind: "said", text: "I lost the datapad for the Legacy quest." },
      { role: "assistant", kind: "summary", text: "[Summarized: 4 messages, ~900 tokens]\nkira lost a datapad; a ticket was opened." },
      { role: "assistant", kind: "tool", text: 'ticket {"action":"read","ticket":7}' },
      { role: "user", kind: "result", text: "ticket 7: open" },
      { role: "assistant", kind: "said", text: "Your ticket waits for a person." },
      { role: "user", kind: "said", text: "Thanks." },
    ]);
    expect(JSON.stringify(read)).not.toContain("secret of the prompt");
    expect(JSON.stringify(read)).not.toContain("thinking");
    expect(turnsIn(read?.lines ?? [])).toBe(2);
    // a summary the provider wrote server-side is a block of its own
    const server = JSON.stringify({ data: { messages: [{ role: "assistant", content: [{ summary: { text: "Earlier: a datapad.", provider: "anthropic", signature: "sig" } }] }] } });
    expect(readSession(server)?.lines).toEqual([{ role: "assistant", kind: "summary", text: "Earlier: a datapad." }]);
    expect(readSession("not json")).toBeUndefined();
    expect(readSession(JSON.stringify({ data: {} }))).toBeUndefined();
  });
});
