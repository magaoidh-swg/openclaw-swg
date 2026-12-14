import { describe, expect, it } from "vitest";
import {
  checkSendAllowed,
  isCharacterAllowed,
  normalizeNgeTarget,
  resolveNgeAccount,
  tellEventId,
} from "./config.ts";

const cfg = (channel: unknown, plugin: unknown = { serverContainer: "nge" }) => ({
  channels: { "swg-source-nge": channel },
  plugins: { entries: { "swg-source-nge": { config: plugin } } },
});

describe("channel config", () => {
  it("reads its section and the plugin's dm config", () => {
    const a = resolveNgeAccount(cfg({ allowFrom: ["Kira", " TOBIN ", 7], pollIntervalMs: 100, agentId: "SwgNge" }, { serverContainer: "nge", agentChatName: "Oracle" }));
    expect(a.configured).toBe(true);
    expect(a.allowFrom).toEqual(["kira", "tobin", "7"]);
    expect(a.pollIntervalMs).toBe(500);
    expect(a.agentId).toBe("swgnge");
    expect(a.settings.agentChatName).toBe("Oracle");
    expect(a.settings.inboxFile).toBe("exe/linux/logs/agent-inbox.jsonl");
  });

  it("is not configured without a server container", () => {
    const a = resolveNgeAccount(cfg({}, {}));
    expect(a.configured).toBe(false);
    expect(a.problems[0]).toMatch(/serverContainer is not set/);
  });

  it("allowFrom, targets, event ids, the agent lock", () => {
    expect(isCharacterAllowed(["kira"], "Kira")).toBe(true);
    expect(isCharacterAllowed(["kira"], "tobin")).toBe(false);
    expect(isCharacterAllowed(["*"], "tobin")).toBe(true);
    expect(isCharacterAllowed([], "kira")).toBe(false);
    expect(normalizeNgeTarget("swg-source-nge:Kira")).toBe("Kira");
    expect(normalizeNgeTarget("kira tobin")).toBeUndefined();
    const t = { ts: "2026-12-14T21:00:00Z", from: "Kira", to: "Holocron", text: "hi" };
    expect(tellEventId(t)).toBe(tellEventId({ ...t, from: "kira" }));
    expect(tellEventId(t)).not.toBe(tellEventId({ ...t, text: "hi!" }));
    expect(checkSendAllowed("swgnge", "agent:swgnge:main")).toBeUndefined();
    expect(checkSendAllowed("swgnge", undefined)).toBeUndefined();
    expect(checkSendAllowed("swgnge", "agent:other:main")).toMatch(/belongs to agent swgnge/);
  });
});
