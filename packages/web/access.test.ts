// How the web application is reached, in the pages' words (#386): apps/web/src/lib/access.ts.
import { describe, expect, it } from "vitest";
import { ACCESS_WORDS, accessOf, OWNER_CONTROLS } from "../../apps/web/src/lib/access.ts";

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
