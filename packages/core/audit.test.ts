import { describe, expect, it } from "vitest";
import { accountLabel, notCovered, parseLogging, parseTeam, teamScript, UNLOGGED_COMMANDS } from "./audit.ts";

// The game's own files as the configs repository ships them: every log target commented out.
const SHIPPED_OPTIONS = "[GameServer]\nfoo=1\n\n[SharedLog]\n#logTarget=net:HOSTIP:44467\n\n[SharedNetwork]\nnoDataTimeout=1000000\n";
const SHIPPED_TARGETS = "#####logServerTargets.cfg\n\n[SharedLog]\n#logTarget=file:logs/log.txt{c-profile:c-CustomerService:c-stderr}\n#logTarget=file:logs/customerService.log{c-!CustomerService}\n#logTarget=file:logs/profile.txt{c-!profile}\n";

describe("the audit report's rules", () => {
  it("reads the team by first names only, read only, and lets nothing else into the query", () => {
    const script = teamScript(["Kira", "tobin", "o'neil", "x'); drop table players; --", "kira"]);
    expect(script).toContain("set transaction read only;");
    expect(script).toContain("lower(p2.uc_character_name) in ('kira', 'tobin')");
    expect(script).not.toMatch(/drop|o'neil/);
    expect(script).toMatch(/from market_auctions a where a\.owner_id in/);
    // a station id may be negative (#354): no number stands for "nobody", only null does
    expect(teamScript([])).toContain("select null from dual");
    expect(teamScript([])).not.toContain("select -1");
  });

  it("reads the answer's rows, and never quotes the answer when it is cut short", () => {
    const read = parseTeam("T|101|5001|kira\nT|102|5001|tobin\nL|101|A rifle|5000|100|1\nE|\n");
    expect(read).toEqual({ characters: [{ oid: "101", station: "5001", name: "kira" }, { oid: "102", station: "5001", name: "tobin" }], listings: [{ seller: "101", item: "A rifle", buyNow: 5000, minBid: 100, active: 1 }] });
    expect(() => parseTeam("T|101|5001|kira\n")).toThrow(/cut short \(1 character\(s\), 0 listing\(s\) read, no end line\)/);
    expect(() => parseTeam("T|101|5001|kira\n")).not.toThrow(/5001/);
    expect(accountLabel("abcdef0123")).toBe("account abcdef");
    // a live server's station ids are negative (#354)
    expect(parseTeam("T|101|-2061234001|kira\nE|\n").characters).toEqual([{ oid: "101", station: "-2061234001", name: "kira" }]);
    expect(() => parseTeam("T|101|-20x|kira\nE|\n")).toThrow(/1 of 1 character row\(s\) .*could not be read/);
    expect(() => parseTeam("T|101|-20x|kira\nE|\n")).not.toThrow(/-20x|kira/);
  });

  it("says the game's logs are off as shipped, on when both lines are live, and not known when a file cannot be read", () => {
    expect(parseLogging(SHIPPED_OPTIONS, SHIPPED_TARGETS)).toEqual({ toLogServer: "off", customerService: "off", godMode: "off" });
    const live = parseLogging(SHIPPED_OPTIONS.replace("#logTarget=net", "logTarget=net"), `${SHIPPED_TARGETS}logTarget=file:logs/customerService.log{c-!CustomerService}\nlogTarget=file:logs/godMode.log{c-!GodMode}\n`);
    expect(live).toEqual({ toLogServer: "on", customerService: "on", godMode: "on" });
    // a file target with no net target from the game's processes reaches nothing
    expect(parseLogging(SHIPPED_OPTIONS, "logTarget=file:logs/customerService.log{c-!CustomerService}\n").customerService).toBe("off");
    expect(parseLogging(undefined, undefined, "not read")).toEqual({ toLogServer: "unknown", customerService: "unknown", godMode: "unknown", why: "not read" });
  });

  it("lists what is not covered: the logs that are off, the commands that log nothing, and what the game never records", () => {
    const off = notCovered(parseLogging(SHIPPED_OPTIONS, SHIPPED_TARGETS));
    expect(off.map((n) => [n.source, n.state])).toEqual([
      ["The game's customer service log", "off"],
      ["The game's god mode log", "off"],
      ["Admin commands that log nothing even when the customer service log is on", "never"],
      ["Admin accounts with no character on the test list or the staff list", "never"],
      ["Changes made straight in the game's database, or by code in the game", "never"],
      ["Bazaar sales and bids before now", "never"],
    ]);
    expect(off[2]?.what).toContain("/grantSkill");
    expect(UNLOGGED_COMMANDS.map((c) => c.command)).toContain("/grantBadge");
    expect(notCovered(parseLogging(undefined, undefined, "the container is down"))[0]?.what).toBe("not known: the container is down");
  });
});
