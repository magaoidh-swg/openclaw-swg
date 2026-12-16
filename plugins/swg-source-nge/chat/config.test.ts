import { describe, expect, it } from "vitest";
import {
  checkRoute,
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
    expect(checkSendAllowed("swgnge", "agent:swgdev:main", "swgdev")).toBeUndefined();
    expect(checkSendAllowed("swgnge", "agent:other:main", "swgdev")).toMatch(/belongs to agent swgnge/);
  });

  it("two agents: the owner's characters reach the owner's agent, and nobody else ever does", () => {
    const a = resolveNgeAccount(cfg({ allowFrom: ["*"], agentId: "SwgGm", ownerAgentId: " SwgDev ", owners: ["Ownerchar", " ALT ", "*"] }));
    expect([a.agentId, a.ownerAgentId, a.owners, a.problems]).toEqual(["swggm", "swgdev", ["ownerchar", "alt"], []]);
    // an owner's tell, routed by the host to the owner's agent
    expect(checkRoute(a, "Ownerchar", "swgdev")).toBeUndefined();
    expect(checkRoute(a, "alt", "SwgDev")).toBeUndefined();
    // a player's tell goes to the players' agent, and so may an owner's
    expect(checkRoute(a, "Kira", "swggm")).toBeUndefined();
    expect(checkRoute(a, "Ownerchar", "swggm")).toBeUndefined();
    // a binding that sends a player to the owner's agent is not followed
    expect(checkRoute(a, "Kira", "swgdev")).toMatch(/the owner's agent, and Kira is not in channels\.swg-source-nge\.owners: a player's tell never reaches it/);
    expect(checkRoute(a, "", "swgdev")).toMatch(/never reaches it/);
    // nor one that sends anyone to a third agent
    expect(checkRoute(a, "Kira", "other")).toMatch(/routed to agent other, not swggm/);
    expect(checkRoute(a, "Ownerchar", undefined)).toMatch(/routed to agent \(none\), not swggm/);
    // without the players' agent named, only the owner's agent is guarded
    const loose = resolveNgeAccount(cfg({ allowFrom: ["*"], ownerAgentId: "swgdev", owners: ["ownerchar"] }));
    expect(checkRoute(loose, "Kira", "anything")).toBeUndefined();
    expect(checkRoute(loose, "Kira", "swgdev")).toMatch(/never reaches it/);
    // one agent, as before
    const one = resolveNgeAccount(cfg({ allowFrom: ["*"], agentId: "swgnge" }));
    expect([one.ownerAgentId, one.owners]).toEqual([undefined, []]);
    expect(checkRoute(one, "Kira", "swgnge")).toBeUndefined();
    expect(checkRoute(one, "Kira", "swgdev")).toMatch(/not swgnge/);
    expect(checkRoute(resolveNgeAccount(cfg({ allowFrom: ["*"] })), "Kira", "whoever")).toBeUndefined();
  });

  it("says so when the two-agent settings cannot work, and then gives the owner's agent nothing", () => {
    const empty = resolveNgeAccount(cfg({ ownerAgentId: "swgdev" }));
    expect(empty.problems[0]).toMatch(/ownerAgentId is set and owners is empty/);
    expect(checkRoute(empty, "Ownerchar", "swgdev")).toMatch(/never reaches it/);
    const same = resolveNgeAccount(cfg({ agentId: "swgnge", ownerAgentId: "swgnge", owners: ["ownerchar"] }));
    expect(same.problems[0]).toMatch(/name the same agent/);
    expect(checkRoute(same, "Ownerchar", "swgnge")).toMatch(/both ownerAgentId and agentId/);
    expect(checkRoute(same, "Kira", "swgnge")).toMatch(/both ownerAgentId and agentId/);
  });
});
