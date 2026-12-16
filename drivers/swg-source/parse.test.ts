import { describe, expect, it } from "vitest";
import {
  formatGrepLines as grepLines,
  CHAT_NOISE,
  cleanSqlOutput,
  consoleLine,
  formatGrepLines,
  formatOnline,
  lastReadiness,
  parseAvatars,
  parseEnumerate,
  readOnlyQuery,
  Refusal,
  replayOnline,
  replayWorldOnline,
  mergeOnline,
  rootedPath,
  sqlScript,
} from "./parse.ts";

// Lines as stationchat writes them on swgnge (2026-12-14).
const CHAT = [
  "2026-12-14 06:55:34,824 INFO  [default] Registrar listening @127.0.0.1:5000",
  "2026-12-14 06:55:39,409 INFO  [default] LOGINAVATAR request received SYSTEM@SOE+SWG+swg",
  "2026-12-14 08:00:00,000 INFO  [default] LOGINAVATAR request received tobin@SOE+SWG+swg",
  "2026-12-14 16:09:04,947 INFO  [default] LOGOUTAVATAR request received - avatar id:3",
  "2026-12-14 16:12:25,612 INFO  [default] LOGINAVATAR request received kira@SOE+SWG+swg",
  "2026-12-14 16:18:04,734 INFO  [default] LOGOUTAVATAR request received - avatar id:4",
  "2026-12-14 16:18:06,743 INFO  [default] LOGINAVATAR request received kira@SOE+SWG+swg",
  "2026-12-14 16:20:00,000 INFO  [default] LOGINAVATAR request received vex@SOE+SWG+swg",
].join("\n");

const AVATARS = parseAvatars("1|SYSTEM\n4|kira\n2|vex\n3|tobin\n");

describe("who the game says is in the world", () => {
  const ev = (type: string, player: string, ts: string) => JSON.stringify({ ts, type, player, oid: "1", scene: "tatooine" });
  const lines = [
    ev("login", "Oldtimer", "2026-12-16T03:00:00Z"),
    ev("login", "Kira", "2026-12-16T06:08:20Z"),
    ev("login", "Tobin", "2026-12-16T06:09:00Z"),
    ev("logout", "Tobin", "2026-12-16T06:30:00Z"),
    ev("login", "Kira", "2026-12-16T07:12:58Z"),
    '{"ts":"2026-12-16T07:13:00Z","type":"result","id":"x","ok":true}',
    "{torn",
  ].join("\n");
  const started = Date.parse("2026-12-16T03:34:24Z");

  it("replays logins and logouts since the game started", () => {
    expect(replayWorldOnline(lines, started)).toEqual([{ name: "Kira", since: "2026-12-16T07:12:58Z" }]);
    expect(replayWorldOnline("", started)).toEqual([]);
  });

  it("adds to the chat server's list whoever is only in the world, and says so", () => {
    const chat = { online: [{ name: "dele", since: "2026-12-16 06:00:00" }], chatStarted: "2026-12-16 03:34:26" };
    const merged = mergeOnline(chat, [{ name: "Dele", since: "2026-12-16T06:00:10Z" }, { name: "Kira", since: "2026-12-16T07:12:58Z" }]);
    expect(merged.online.map((a) => [a.name, a.worldOnly === true])).toEqual([["dele", false], ["Kira", true]]);
    expect(formatOnline(merged)).toBe(
      "2 online (chat log since 2026-12-16 03:34:26)\n  dele  since 2026-12-16 06:00:00\n  Kira  since 2026-12-16T07:12:58Z  (in the world; the chat server shows them logged out)",
    );
    expect(formatOnline(mergeOnline({ online: [], chatStarted: undefined }, []))).toBe("nobody online");
  });
});

describe("replayOnline", () => {
  it("follows logins and logouts by avatar id, skipping SYSTEM", () => {
    const r = replayOnline(CHAT, AVATARS);
    expect(r.online.map((a) => a.name)).toEqual(["kira", "vex"]);
    expect(r.online[0]?.since).toBe("2026-12-14 16:18:06");
    expect(r.chatStarted).toBe("2026-12-14 06:55:34");
  });

  it("a stationchat restart logs everyone out", () => {
    const r = replayOnline(`${CHAT}\n2026-12-14 17:00:00,000 INFO  [default] Registrar listening @127.0.0.1:5000`, AVATARS);
    expect(r.online).toEqual([]);
    expect(formatOnline(r)).toBe("nobody online (chat log since 2026-12-14 17:00:00)");
  });

  it("a logout for an unknown avatar id changes nothing", () => {
    const r = replayOnline(`${CHAT}\n2026-12-14 17:00:00,000 INFO  [default] LOGOUTAVATAR request received - avatar id:99`, AVATARS);
    expect(r.online).toHaveLength(2);
  });

  it("formats the list", () => {
    expect(formatOnline(replayOnline(CHAT, AVATARS))).toBe(
      "2 online (chat log since 2026-12-14 06:55:34)\n  kira  since 2026-12-14 16:18:06\n  vex  since 2026-12-14 16:20:00",
    );
  });
});

describe("lastReadiness", () => {
  const ready = "Cluster swg is ready for players";
  it("takes the last readiness line", () => {
    expect(lastReadiness(["Cluster swg is not ready for players.", "Cluster swg is ready for players."], ready).state).toBe("ready");
    expect(
      lastReadiness(["Cluster swg is ready for players.", "x", "Cluster swg is not ready for players."], ready).state,
    ).toBe("not ready");
    expect(lastReadiness(["nothing"], ready).state).toBe("unknown");
  });
});

describe("consoleLine", () => {
  it("allows the read-only commands, normalising spaces", () => {
    expect(consoleLine(" game   enumerate ")).toBe("game enumerate");
    expect(consoleLine("hasPlanetServer tatooine")).toBe("hasPlanetServer tatooine");
    expect(consoleLine("runState")).toBe("runState");
  });

  it("refuses anything that changes the galaxy", () => {
    for (const bad of ["game shutdown 60 300 bye", "game any runScript x y z", "game kill 3", "game any systemMessage hi", "hasPlanetServer a;b", ""]) {
      expect(() => consoleLine(bad), bad).toThrow(Refusal);
    }
  });
});

describe("parseEnumerate", () => {
  it("reads pid, ospid, address, scene rows", () => {
    const rows = parseEnumerate("3, 202, 192.168.224.3, database\n43, 266, 192.168.224.3, rori\njunk\n");
    expect(rows).toEqual([
      { pid: "3", ospid: "202", address: "192.168.224.3", scene: "database" },
      { pid: "43", ospid: "266", address: "192.168.224.3", scene: "rori" },
    ]);
  });
});

describe("readOnlyQuery", () => {
  it("joins lines and drops the trailing semicolon", () => {
    expect(readOnlyQuery("select *\n from clock;\n")).toBe("select *  from clock");
    expect(readOnlyQuery("WITH a as (select 1 x from dual) select x from a")).toMatch(/^WITH/);
  });

  it("refuses writes, second statements and sqlplus commands", () => {
    for (const bad of [
      "delete from players",
      "update objects set x=1",
      "select 1 from dual; drop table players",
      "@/tmp/x.sql",
      "select * from players for update",
      "with function f return number is pragma autonomous_transaction; begin return 1; end; select f from dual",
      "",
    ]) {
      expect(() => readOnlyQuery(bad), bad).toThrow(Refusal);
    }
  });

  it("a sqlplus command on a later line ends up inside the one SQL line, never on its own", () => {
    const q = readOnlyQuery("select 1 from dual\nhost rm -rf /");
    expect(q).not.toMatch(/\n/);
    expect(sqlScript(q).split("\n").some((l) => l.startsWith("host"))).toBe(false);
  });

  it("wraps the query in a read-only transaction", () => {
    const script = sqlScript("select 1 from dual");
    expect(script.indexOf("set transaction read only;")).toBeLessThan(script.indexOf("select 1 from dual;"));
    expect(script).toContain("whenever sqlerror exit 1");
    expect(script.trim().endsWith("exit")).toBe(true);
  });
});

describe("cleanSqlOutput", () => {
  it("drops the read-only wrapper's feedback and extra blank lines", () => {
    expect(cleanSqlOutput("Transaction set.\n\n\nX\n-\n1\n\n1 row selected.\n\n\nRollback complete.\n")).toBe("X\n-\n1\n\n1 row selected.");
  });
});

describe("CHAT_NOISE", () => {
  it("matches the startup room exceptions and the room-list poll, not logins", () => {
    expect(CHAT_NOISE.test("2026-12-14 19:12:13,319 INFO  [default] GETROOMSUMMARIES request received - start node: SOE+SWG")).toBe(true);
    expect(CHAT_NOISE.test("ROOM_ALREADYEXISTS SWG.swg.Tatooine")).toBe(true);
    expect(CHAT_NOISE.test("LOGINAVATAR request received kira@SOE+SWG+swg")).toBe(false);
  });
});

describe("rootedPath", () => {
  const roots = ["dsrc", "exe", "serverdata"];
  it("accepts paths under a root", () => {
    expect(rootedPath("exe/linux/localOptions.cfg", roots, "path")).toBe("exe/linux/localOptions.cfg");
    expect(rootedPath("./dsrc//sku.0/", roots, "path")).toBe("dsrc/sku.0");
  });

  it("refuses escapes and other folders", () => {
    for (const bad of ["../etc/passwd", "/etc/passwd", "dsrc/../../etc", "chat/var/stationapi/stationchat.db", "src", "dsrc\nx", ""]) {
      expect(() => rootedPath(bad, roots, "path"), bad).toThrow(Refusal);
    }
  });
});

describe("formatGrepLines", () => {
  it("makes paths relative to the checkout", () => {
    expect(formatGrepLines("/swg-main/exe/linux/a.cfg:12:  xpMultiplier=10\n", "/swg-main")).toEqual(["exe/linux/a.cfg:12: xpMultiplier=10"]);
  });
});

describe("CRLF sources", () => {
  it("grep lines from files with Windows line endings are kept", () => {
    const out = grepLines("/swg-main/dsrc/a.java:12:    requestCompleteQuest(questNum, player);\r\n/swg-main/dsrc/b.tab:3:legacy_head_start\tx\r\n", "/swg-main");
    expect(out).toEqual(["dsrc/a.java:12: requestCompleteQuest(questNum, player);", "dsrc/b.tab:3: legacy_head_start\tx"]);
  });
});
