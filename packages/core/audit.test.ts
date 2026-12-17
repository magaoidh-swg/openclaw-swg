import { describe, expect, it } from "vitest";
import { accountLabel, COMMANDS_WITHOUT_RESULT, notCovered, parseLogging, parseTeam, teamScript } from "./audit.ts";
import { CURRENT, FIXTURE_TEAM, GOD_MODE } from "./game-log.fixture.ts";
import { readGameLog, teamIndex } from "./game-log.ts";

// The game's own files as the configs repository ships them: every log target commented out.
const SHIPPED_OPTIONS = "[GameServer]\nfoo=1\n\n[SharedLog]\n#logTarget=net:HOSTIP:44467\n\n[SharedNetwork]\nnoDataTimeout=1000000\n";
const SHIPPED_TARGETS = "#####logServerTargets.cfg\n\n[SharedLog]\n#logTarget=file:logs/log.txt{c-profile:c-CustomerService:c-stderr}\n#logTarget=file:logs/customerService.log{c-!CustomerService}\n#logTarget=file:logs/profile.txt{c-!profile}\n";
// The two lines a deployment adds to localOptions.cfg (its custom cfg folder) to turn both logs on: each process writes them
const DIRECT = "\n[SharedLog]\nlogTarget=file:logs/customerService.log{c-!CustomerService}\nlogTarget=file:logs/godMode.log{c-!GodMode}\n";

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

  it("says the game's logs are off as shipped, on by either route with the file each lands in, and not known when a file cannot be read", () => {
    expect(parseLogging(SHIPPED_OPTIONS, SHIPPED_TARGETS)).toEqual({ toLogServer: "off", customerService: "off", godMode: "off" });
    // through the LogServer: a net target from the processes, file targets for the LogServer
    const served = parseLogging(SHIPPED_OPTIONS.replace("#logTarget=net", "logTarget=net"), `${SHIPPED_TARGETS}logTarget=file:logs/customerService.log{c-!CustomerService}\nlogTarget=file:logs/godMode.log{c-!GodMode}\n`);
    expect(served).toEqual({ toLogServer: "on", customerService: "on", godMode: "on", files: { customerService: "logs/customerService.log", godMode: "logs/godMode.log" } });
    // written by each process itself: the file targets in localOptions.cfg, no LogServer needed
    expect(parseLogging(`${SHIPPED_OPTIONS}${DIRECT}`, SHIPPED_TARGETS)).toEqual({ toLogServer: "off", customerService: "on", godMode: "on", files: { customerService: "logs/customerService.log", godMode: "logs/godMode.log" } });
    expect(parseLogging(`${SHIPPED_OPTIONS}${DIRECT}`, undefined).customerService).toBe("on");
    // a file target for the LogServer with no net target from the game's processes reaches nothing
    expect(parseLogging(SHIPPED_OPTIONS, "[SharedLog]\nlogTarget=file:logs/customerService.log{c-!CustomerService}\n").customerService).toBe("off");
    expect(parseLogging(SHIPPED_OPTIONS, undefined).customerService).toBe("off");
    expect(parseLogging(undefined, undefined, "not read")).toEqual({ toLogServer: "unknown", customerService: "unknown", godMode: "unknown", why: "not read" });
  });

  it("lists what is not covered with the logs off: both logs, what a command did, and what the game never records", () => {
    const off = notCovered(parseLogging(SHIPPED_OPTIONS, SHIPPED_TARGETS));
    expect(off.map((n) => [n.source, n.state])).toEqual([
      ["The game's customer service log", "off"],
      ["The game's god mode log", "off"],
      ["What an admin command did, beyond its name, target and arguments", "never"],
      ["Admin accounts with no character on the test list or the staff list", "never"],
      ["Changes made straight in the game's database, by code in the game, or through the game's server console", "never"],
      ["Bazaar sales and bids before now", "never"],
    ]);
    expect(off[2]?.what).toContain("/grantSkill (gives a skill)");
    expect(COMMANDS_WITHOUT_RESULT.map((c) => c.command)).toContain("/grantBadge");
    expect(notCovered(parseLogging(undefined, undefined, "the container is down"))[0]?.what).toBe("not known: the container is down");
  });

  it("shrinks when the logs are on and read: only where the files start, and what the game never records", () => {
    const on = parseLogging(`${SHIPPED_OPTIONS}${DIRECT}`, SHIPPED_TARGETS);
    const team = teamIndex(FIXTURE_TEAM, []);
    const since = "2026-12-16T12:30:00.000Z";
    const text = (t: string) => ({ path: "x", bytes: t.length, read: t.length, text: t });
    const rows = notCovered(on, { customerService: { read: readGameLog([text(CURRENT)], team, since, false) }, godMode: { read: readGameLog([text(GOD_MODE)], team, since, false) } });
    expect(rows.map((n) => [n.source, n.state])).toEqual([
      ["The game's customer service log, before 2026-12-17 12:00Z", "never"],
      ["The game's god mode log, before 2026-12-17 11:59Z", "never"],
      ["What an admin command did, beyond its name, target and arguments", "never"],
      ["Admin accounts with no character on the test list or the staff list that used no admin power in the period", "never"],
      ["Changes made straight in the game's database, by code in the game, or through the game's server console", "never"],
    ]);
    // on, but its file could not be read: said so, with why
    const unread = notCovered(on, { customerService: { why: "the game has not written logs/customerService.log" } });
    expect(unread[0]).toEqual({ source: "The game's customer service log", state: "unknown", what: "on, but not read: the game has not written logs/customerService.log" });
    expect(unread.at(-1)?.source).toBe("Bazaar sales and bids before now");
  });
});
