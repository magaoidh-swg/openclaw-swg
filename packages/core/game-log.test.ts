import { describe, expect, it } from "vitest";
import { CHRONICLES, CURRENT, FIXTURE_TEAM, GOD_MINUTE, GOD_MODE, ROTATED, SECRETS } from "./game-log.fixture.ts";
import { CLIENT_HOUSEKEEPING, cleanText, fileFor, LOG_FILES_SH, loggedStation, logTargets, parseLogChunk, parseLogFiles, passesChannel, readGameLog, safeLogPath, teamAction, teamIndex } from "./game-log.ts";

const SINCE = "2026-12-16T12:30:00.000Z";
const team = teamIndex(FIXTURE_TEAM, []);
const chunk = (path: string, text: string) => ({ path, bytes: Buffer.byteLength(text), read: Buffer.byteLength(text), text });

describe("the game's own logs (#333)", () => {
  it("finds the file a channel is written to, with the game's filters", () => {
    // the shipped log.txt drops the customer service channel, and keeps every other, god mode's too, as the game would
    const shipped = ["file:logs/log.txt{c-profile:c-CustomerService:c-stderr}", "file:logs/customerService.log{c-!CustomerService}", "file:logs/godMode.log{c-!GodMode}"];
    expect(fileFor(shipped, "CustomerService")).toBe("logs/customerService.log");
    expect(fileFor(shipped, "GodMode")).toBe("logs/log.txt");
    expect(fileFor(shipped.slice(1), "GodMode")).toBe("logs/godMode.log");
    expect(passesChannel("c-*:c+ServerStartup", "CustomerService")).toBe(false);
    expect(passesChannel("c-*:c+CustomerService:c+GodMode", "GodMode")).toBe(true);
    expect(passesChannel("", "GodMode")).toBe(true);
    expect(fileFor(["net:127.0.0.1:44467", "file:logs/all.txt"], "GodMode")).toBe("logs/all.txt");
    expect(logTargets(["logTarget=file:a.log{c-!GodMode}", "logTarget3 = file:b.log", "noDataTimeout=1"])).toEqual(["file:a.log{c-!GodMode}", "file:b.log"]);
    expect(safeLogPath("logs/customerService.log")).toBe(true);
    expect(safeLogPath("/swg-main/exe/linux/logs/godMode.log")).toBe(true);
    expect(safeLogPath("../../etc/shadow")).toBe(false);
    expect(safeLogPath("logs/a;rm -rf")).toBe(false);
  });

  it("lists a log with the game's rollover and a rotated file, newest first, and nothing else", () => {
    expect(LOG_FILES_SH).toContain('"$1"-[0-9]');
    const out = ["F 1200 1766000000 /g/logs/cs.log", "F 2000000000 1765000000 /g/logs/cs.log.1", "F 300 1766000000 /g/logs/cs.log-2", "F 9 1766000000 /g/logs/cs.logger", "F 9 1766000000 /etc/passwd", "END", ""].join("\n");
    expect(parseLogFiles(out, "/g/logs/cs.log").map((f) => f.path)).toEqual(["/g/logs/cs.log-2", "/g/logs/cs.log", "/g/logs/cs.log.1"]);
    expect(() => parseLogFiles("F 1 1 /g/logs/cs.log\n", "/g/logs/cs.log")).toThrow(/cut short/);
  });

  it("reads lines in the game's format: a cut first line, a half-written last line, and lines of other channels", () => {
    const whole = parseLogChunk(CURRENT, true);
    expect(whole.torn).toBe(true);
    expect(whole.lines).toHaveLength(10);
    expect(whole.lines[0]).toEqual({ ts: "2026-12-17T12:00:00Z", channel: "CustomerService", text: expect.stringContaining("has executed command grantSkill >102:combat_brawler_novice") });
    // read from the middle of a file: its first line is cut, and left out
    const tail = parseLogChunk(CURRENT.slice(20), false);
    expect(tail.lines).toHaveLength(9);
    expect(parseLogChunk("20261217120000:CentralServer:1:ServerClock:tick\nnot a line of the game\n", true)).toEqual({ lines: [], torn: false, unreadable: 1 });
  });

  it("prints a negative station id of the database as the game does, unsigned", () => {
    expect(loggedStation("-2061234001")).toBe("2233733295");
    expect(loggedStation("5002")).toBe("5002");
  });

  it("says what the team did, never an account's name or id, or an address, and leaves out a player's trade", () => {
    const r = readGameLog([chunk("logs/customerService.log", CURRENT), chunk("logs/customerService.log.1", ROTATED), chunk("logs/godMode.log", GOD_MODE)], team, SINCE, false);
    const words = r.actions.map((a) => `${a.who} ${a.kind}: ${a.what}${a.on ? ` on ${a.on}` : ""}${a.outside ? " (outside)" : ""}`);
    expect(words).toEqual([
      "kira god mode: god mode off",
      "tobin refused: /grantSkill: its god level is too low on tobin",
      "mara command: /setExperience combat_general 1000 on mara (outside)",
      "kira console: object createAt item_x",
      "kira other: Skill: kira has acquired skill combat_brawler_novice",
      "zed credits: bank transfer from named account betaTest to zed, amount 100, total 100",
      "tobin trade: tobin received A fine rifle (object/weapon/ranged/rifle/rifle_e11.iff) from zed",
      "kira script: loot: CSR: (Kira)(101) has created (item_stimpack_a [x2])",
      "kira command: /grantSkill combat_brawler_novice on tobin",
      "kira god mode: god mode on",
      "kira command: /setFaction rebel on zed",
    ]);
    // the rotated file's line from before the period is not shown; the half-written line is not either
    expect(words.join("\n")).not.toMatch(/badge_old|half writ/);
    expect(r.torn).toBe(true);
    expect(r.team).toBe(11);
    expect(r.lines).toBe(14);
    const all = JSON.stringify(r);
    for (const s of SECRETS) expect(all).not.toContain(s);
  });

  it("says where the log starts when the files begin inside the period, and how far a bounded read reached", () => {
    const late = readGameLog([chunk("logs/godMode.log", GOD_MODE)], team, SINCE, false);
    expect(late.starts).toBe("2026-12-17T11:59:00Z");
    expect(late.reached).toBeUndefined();
    const bounded = readGameLog([{ path: "logs/godMode.log", bytes: 9_000_000, read: Buffer.byteLength(GOD_MODE), text: GOD_MODE }], team, SINCE, true);
    expect(bounded.reached).toBe("2026-12-17T12:11:00Z");
    expect(bounded.starts).toBeUndefined();
  });

  it("matches by first name when the game's database was not read", () => {
    const byName = teamIndex([], ["kira"]);
    const a = teamAction({ ts: "2026-12-17T12:00:00Z", channel: "CustomerService", text: "Avatar:Player Kira Sol(101) StationId(2233733295 isGod) has executed command grantBadge >0:badge_x" }, byName);
    expect(a).toEqual({ ts: "2026-12-17T12:00:00Z", who: "kira", kind: "command", what: "/grantBadge badge_x" });
    expect(teamAction({ ts: "2026-12-17T12:00:00Z", channel: "GodMode", text: "[a : Vex Orrin : 201 : 10.0.0.1] /setGodMode on success." }, byName)).toBeUndefined();
    expect(cleanText("connect from 10.1.2.3 for stationId 2233733295", team)).toBe("connect from (address) for");
  });

  it("shows no station id in the Chronicles' lines of a character on neither list, nor in any form the game prints one (#416)", () => {
    const r = readGameLog([chunk("logs/customerService.log", `${CURRENT}\n${CHRONICLES}`)], team, SINCE, false);
    const chronicles = r.actions.filter((a) => a.what.startsWith("chronicles_")).map((a) => `${a.who} ${a.kind}${a.outside ? " (on neither list)" : ""}: ${a.what}`);
    expect(chronicles).toEqual([
      "object 301 script (on neither list): chronicles_quest: player=mara Shared Chronicles Holocron quest=(9101,301,Mara Quell,A test of nerve) Quest Abandoned after 120 seconds",
      "object 301 script (on neither list): chronicles_progression: player=mara Shared Chronicles Holocron quest=(9101,301,Mara Quell,A test of nerve) questWeight=3",
    ]);
    const all = JSON.stringify(r);
    for (const s of SECRETS) expect(all).not.toContain(s);
    // every form the game's source prints a station id in, for an account that is nobody's the report knows
    const nobody = teamIndex([], []);
    const forms: Array<[string, string]> = [
      ["chronicles_reward: player=(301,Mara Quell,1987650001) granted", "chronicles_reward: player=mara granted"],
      ["Structure (9001) cleared for player (mara) station_id (1987650001) state (2)", "Structure (9001) cleared for player (mara) state (2)"],
      ["Player:deleted character 301 for stationId 1987650001", "Player:deleted character 301 for"],
      ["CharacterTransfer: Received TransferAccountRequestCentralDatabase from station ID 1987650001 to station ID 1987650002", "CharacterTransfer: Received TransferAccountRequestCentralDatabase from to"],
      ["Refusing character creation for account 1987650001 because one was already in progress.", "Refusing character creation for account (account) because one was already in progress."],
      ["Received character data for SUID 1987650001 for character object 301", "Received character data for SUID (account) for character object 301"],
      ["CharacterTransfer: Received ***SUCCESS*** TransferReplyMoveValidation for [1987650001, swg, Mara Quell (301)] to [1987650002, swg, Mara Quell]", "CharacterTransfer: Received ***SUCCESS*** TransferReplyMoveValidation for [(account), swg, Mara Quell (301)] to [(account), swg, Mara Quell]"],
      ["|1987650001|1987650002|", "|(account)|(account)|"],
    ];
    for (const [line, shown] of forms) expect(cleanText(line, nobody)).toBe(shown);
  });

  it("counts a god's client housekeeping apart, shows an admin command written twice once, and hides nothing typed (#389)", () => {
    const r = readGameLog([chunk("logs/customerService.log", GOD_MINUTE)], team, SINCE, false);
    const words = r.actions.map((a) => `${a.who} ${a.kind}: ${a.what}${a.on ? `, target ${a.on}` : ""}`);
    expect(words).toEqual([
      // what she typed or clicked that is not the client's own request is shown, as a command in god mode
      "kira in god mode: /openContainer, target object 9004",
      "kira in god mode: /spatialChatInternal 0 0 0 0 0 hello there",
      // run twice in one second: shown twice, each once, from the command queue's line
      "kira command: /createStaticItem item_stimpack_a, target tobin",
      "kira command: /createStaticItem item_stimpack_a, target tobin",
    ]);
    // the client's own requests: counted by character and command, their lines kept apart, newest first
    expect(r.housekeeping.count).toBe(4);
    expect(r.housekeeping.by).toEqual([{ who: "kira", count: 4, commands: { getAttributesBatch: 2, GETATTRIBUTES: 1, requestDraftSlotsBatch: 1 } }]);
    expect(r.housekeeping.actions.map((a) => a.what)).toEqual(["/requestDraftSlotsBatch 1234 5678", "/GETATTRIBUTES 4", "/getAttributesBatch 9003 0", "/getAttributesBatch 9001 0 9002 3"]);
    expect(r.housekeeping.actions.every((a) => a.housekeeping && a.kind === "in god mode")).toBe(true);
    expect(r.team).toBe(4);
    // a player's line is nobody's business here, housekeeping or not
    expect(JSON.stringify(r)).not.toContain("Vex");
    // an admin command is never housekeeping, whatever its name: only the god-mode form of a listed command is
    expect(CLIENT_HOUSEKEEPING).toContain("getAttributesBatch");
    const queued = readGameLog([chunk("logs/customerService.log", "20261217130000:SwgGameServer:4242:CustomerService:Avatar:Player Kira Sol(101) StationId(2233733295 isGod) has executed command getAttributesBatch >0:9001 0\n")], team, SINCE, false);
    expect(queued.actions.map((a) => a.kind)).toEqual(["command"]);
    expect(queued.housekeeping.count).toBe(0);
    for (const secret of SECRETS) expect(JSON.stringify(r)).not.toContain(secret);
  });
});
