import { describe, expect, it } from "vitest";
import {
  agentIdFromSessionKey,
  checkSendAllowed,
  clampPollWaitSeconds,
  DEFAULT_POLL_WAIT_SECONDS,
  isCharacterAllowed,
  listSwgAccountIds,
  normalizeAllowFrom,
  resolveSwgAccount,
  resolveTokenStatus,
  SWG_CHANNEL_ID,
} from "./config.ts";

const cfg = (swg: Record<string, unknown> | undefined) => ({ channels: swg ? { [SWG_CHANNEL_ID]: swg } : {} });

describe("resolveSwgAccount", () => {
  it("resolves a full config", () => {
    const account = resolveSwgAccount(
      cfg({
        baseUrl: "https://core3-server:44443/",
        token: " tok ",
        caFile: "/certs/core3.pem",
        allowFrom: ["Han", " CHEWIE ", 42],
        pollWaitSeconds: 10,
      }),
    );
    expect(account).toMatchObject({
      accountId: "default",
      enabled: true,
      configured: true,
      baseUrl: "https://core3-server:44443",
      token: "tok",
      tokenStatus: "available",
      caFile: "/certs/core3.pem",
      insecureSkipVerify: false,
      allowFrom: ["han", "chewie", "42"],
      pollWaitSeconds: 10,
      problems: [],
    });
  });

  it("applies defaults and reports what is missing", () => {
    const account = resolveSwgAccount(cfg({}));
    expect(account.configured).toBe(false);
    expect(account.tokenStatus).toBe("missing");
    expect(account.allowFrom).toEqual([]);
    expect(account.pollWaitSeconds).toBe(DEFAULT_POLL_WAIT_SECONDS);
    expect(account.insecureSkipVerify).toBe(false);
    expect(account.problems).toEqual(["baseUrl is not set", "token is not set"]);
  });

  it("only skips TLS verification when explicitly true", () => {
    expect(resolveSwgAccount(cfg({ insecureSkipVerify: "true" })).insecureSkipVerify).toBe(false);
    expect(resolveSwgAccount(cfg({ insecureSkipVerify: true })).insecureSkipVerify).toBe(true);
  });

  it("never uses an unresolved token", () => {
    const fromEnv = resolveSwgAccount(cfg({ baseUrl: "https://core3-server:44443", token: "${SWG_TOKEN}" }));
    expect(fromEnv.tokenStatus).toBe("unresolved");
    expect(fromEnv.token).toBeUndefined();
    expect(fromEnv.configured).toBe(true);
    const ref = resolveSwgAccount(
      cfg({ baseUrl: "https://core3-server:44443", token: { source: "env", provider: "default", id: "X" } }),
    );
    expect(ref.tokenStatus).toBe("unresolved");
    expect(ref.token).toBeUndefined();
  });

  it("rejects a non-http baseUrl", () => {
    const account = resolveSwgAccount(cfg({ baseUrl: "ftp://core3-server", token: "t" }));
    expect(account.configured).toBe(false);
    expect(account.problems[0]).toMatch(/http/);
  });

  it("honours enabled: false", () => {
    expect(resolveSwgAccount(cfg({ enabled: false })).enabled).toBe(false);
  });

  it("lists the default account only when the section exists", () => {
    expect(listSwgAccountIds(cfg(undefined))).toEqual([]);
    expect(listSwgAccountIds(cfg({}))).toEqual(["default"]);
    expect(listSwgAccountIds(undefined)).toEqual([]);
  });
});

describe("helpers", () => {
  it("clamps the poll wait to the server cap", () => {
    expect(clampPollWaitSeconds(60)).toBe(25);
    expect(clampPollWaitSeconds(-3)).toBe(0);
    expect(clampPollWaitSeconds(7.9)).toBe(7);
    expect(clampPollWaitSeconds("20")).toBe(DEFAULT_POLL_WAIT_SECONDS);
  });

  it("classifies tokens", () => {
    expect(resolveTokenStatus(undefined)).toBe("missing");
    expect(resolveTokenStatus("")).toBe("missing");
    expect(resolveTokenStatus("abc")).toBe("available");
    expect(resolveTokenStatus("${A_B}")).toBe("unresolved");
  });

  it("matches allowFrom case-insensitively, with a wildcard", () => {
    const allow = normalizeAllowFrom(["Han", "", null, "han"]);
    expect(allow).toEqual(["han"]);
    expect(isCharacterAllowed(allow, "HAN")).toBe(true);
    expect(isCharacterAllowed(allow, "Chewie")).toBe(false);
    expect(isCharacterAllowed([], "Han")).toBe(false);
    expect(isCharacterAllowed(["*"], "Anyone")).toBe(true);
  });
});

describe("agent lock", () => {
  it("reads agentId from config, lower-cased, and leaves it unset when absent", () => {
    expect(resolveSwgAccount(cfg({ baseUrl: "https://x:1", token: "t", agentId: " SWGEmu " })).agentId).toBe("swgemu");
    expect(resolveSwgAccount(cfg({ baseUrl: "https://x:1", token: "t" })).agentId).toBeUndefined();
    expect(resolveSwgAccount(cfg({ baseUrl: "https://x:1", token: "t", agentId: "  " })).agentId).toBeUndefined();
  });

  it("finds the agent in a session key", () => {
    expect(agentIdFromSessionKey("agent:swgemu:swg-emu-precu:direct:han")).toBe("swgemu");
    expect(agentIdFromSessionKey("agent:Chillbot:main")).toBe("chillbot");
    expect(agentIdFromSessionKey("swgemu")).toBeUndefined();
    expect(agentIdFromSessionKey("")).toBeUndefined();
  });

  it("allows the owning agent's sessions and sends with no session", () => {
    expect(checkSendAllowed("swgemu", "agent:swgemu:swg-emu-precu:direct:han")).toBeUndefined();
    expect(checkSendAllowed("swgemu", "agent:swgemu:main")).toBeUndefined();
    expect(checkSendAllowed("swgemu", undefined)).toBeUndefined();
    expect(checkSendAllowed("swgemu", null)).toBeUndefined();
    expect(checkSendAllowed("swgemu", "")).toBeUndefined();
  });

  it("refuses sends from another agent's session or an unrecognised one", () => {
    expect(checkSendAllowed("swgemu", "agent:chillbot:discord:channel:1")).toMatch(/agent chillbot/);
    expect(checkSendAllowed("swgemu", "cron:nightly")).toMatch(/unrecognised session/);
  });

  it("does not restrict anything when no agent is configured", () => {
    expect(checkSendAllowed(undefined, "agent:chillbot:main")).toBeUndefined();
  });
});
