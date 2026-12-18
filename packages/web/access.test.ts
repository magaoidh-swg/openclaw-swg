// How the web application is reached, in the pages' words (#386): apps/web/src/lib/access.ts.
import { describe, expect, it } from "vitest";
import { ACCESS_WORDS, accessOf, OWNER_CONTROLS, reachWords } from "../../apps/web/src/lib/access.ts";

describe("who can reach this web application, in words", () => {
  it("names each state's variable, and what each lets this page do", () => {
    expect(OWNER_CONTROLS).toHaveLength(8);
    expect(ACCESS_WORDS.password.change).toContain("SWG_MCP_WEB_PASSWORD");
    expect(ACCESS_WORDS.private.change).toContain("SWG_MCP_WEB=private");
    expect(ACCESS_WORDS.private.change).toContain("No page can set it");
    expect(ACCESS_WORDS.open.change).toContain("SWG_MCP_WEB=open");
    // the private state says what it lets whoever reaches the page do, and when it must not be set
    for (const c of OWNER_CONTROLS) expect(ACCESS_WORDS.private.means).toContain(c);
    expect(ACCESS_WORDS.private.means).toMatch(/another web site .* is refused/);
    expect(ACCESS_WORDS.private.means).toMatch(/If anyone else can reach this address, this is not true: set a password instead/);
    expect(ACCESS_WORDS.open.means).toMatch(/never does what could open the server/);
  });

  it("reads the state a view reports, and an older service's open or auth", () => {
    expect(accessOf({ access: "private", open: false })).toBe("private");
    expect(accessOf({ access: "password" })).toBe("password");
    expect(accessOf({ open: true })).toBe("open");
    expect(accessOf({ auth: false })).toBe("open");
    expect(accessOf({ auth: true })).toBe("password");
    expect(accessOf({ access: "sideways" })).toBeUndefined();
    expect(accessOf(undefined)).toBeUndefined();
  });
});

describe("who may reach it: the address list (#419)", () => {
  it("under private with no list, says plainly that whoever can connect is the owner, and recommends the list", () => {
    const w = reachWords("private", { allow: null, from: "172.18.0.1" });
    expect(w.warning).toMatch(/every machine and container that can connect to this web application's port is treated as the owner/);
    expect(w.warning).toContain("SWG_MCP_WEB_ALLOW");
    expect(w.seen).toBe("This application saw this page's request come from 172.18.0.1.");
    expect(w.list).toBeUndefined();
  });
  it("with a list, names it and what it does not cover", () => {
    const w = reachWords("private", { allow: ["192.0.2.0/24", "100.64.0.0/10"], from: "192.0.2.7" });
    expect(w.warning).toBeUndefined();
    expect(w.list).toContain("192.0.2.0/24, 100.64.0.0/10");
    expect(w.list).toMatch(/\/mcp\) is not covered/);
  });
  it("behind a password or open with no list, warns of nothing", () => {
    expect(reachWords("password", { allow: null }).warning).toBeUndefined();
    expect(reachWords("open", { allow: null }).warning).toBeUndefined();
    expect(reachWords("private", undefined)).toEqual({});
  });
});

describe("the address seen through a proxy that is not named (#419)", () => {
  it("says it is a proxy's address, not the page's, and what to set", () => {
    const w = reachWords("private", { allow: null, from: "172.19.0.5", unnamedProxy: true });
    expect(w.seen).toMatch(/come through 172\.19\.0\.5, which passed it on and is not named in SWG_MCP_WEB_PROXIES: that is a proxy's address, not yours/);
    expect(w.seen).not.toMatch(/come from 172/);
  });
});
