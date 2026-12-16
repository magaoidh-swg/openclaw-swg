import { describe, expect, it } from "vitest";
import {
  backupLabel,
  backupStamp,
  bridgeLine,
  completeLines,
  encodeQuery,
  formatCatalogRows,
  formatPlaceRows,
  byNameFirst,
  parseBridgeReply,
  parseEventLine,
  parseInboxLine,
  parseTailOutput,
  QUERY_MAX_BYTES,
  REQUEST_ID,
  requestId,
  splitTell,
  undoTarget,
  type JournalEntry,
} from "./bridge.ts";
import { Refusal } from "./parse.ts";

describe("bridge requests", () => {
  it("request ids fit the contract", () => {
    for (const r of [0, 0.5, 0.999999]) expect(requestId(Date.parse("2026-12-14T21:00:00Z"), r)).toMatch(REQUEST_ID);
  });

  it("percent-encodes keys and values, one line, %20 for spaces", () => {
    expect(encodeQuery({ id: "a1", text: "two words\nand & = %", skip: undefined, count: 3 })).toBe(
      "id=a1&text=two%20words%0Aand%20%26%20%3D%20%25&count=3",
    );
  });

  it("builds the console line and refuses an oversized query", () => {
    expect(bridgeLine("ping", "id=a1")).toBe("game any runScript gm.gm_bridge ping id=a1");
    expect(() => bridgeLine("tell", `id=a1&text=${"x".repeat(QUERY_MAX_BYTES)}`)).toThrow(/2000-byte/);
  });
});

describe("parseBridgeReply", () => {
  it("reads OK and ERROR lines, ignoring console noise", () => {
    expect(parseBridgeReply("connecting...\nOK a1 pong\n", "a1")).toEqual({ ok: true, id: "a1", text: "pong" });
    expect(parseBridgeReply("ERROR a1 no such player", "a1")).toEqual({ ok: false, id: "a1", text: "no such player" });
    expect(parseBridgeReply("OK a1", "a1")).toEqual({ ok: true, id: "a1", text: "" });
  });

  it("refuses a reply for another request id", () => {
    expect(() => parseBridgeReply("OK zz9 accepted", "a1")).toThrow(/answered request zz9, not a1/);
  });

  it("refuses output with no reply line", () => {
    expect(() => parseBridgeReply("", "a1")).toThrow(/no bridge reply/);
    expect(() => parseBridgeReply("unknown script gm.gm_bridge", "a1")).toThrow(Refusal);
  });
});

describe("events", () => {
  it("parses result, login and logout lines; numbers become id strings", () => {
    const r = parseEventLine(
      '{"ts":"2026-12-14T21:00:00Z","type":"result","id":"g7","ok":true,"player":"kira","detail":"granted","objects":["123",456,"x"]}',
    );
    expect(r).toMatchObject({ type: "result", id: "g7", ok: true, player: "kira", objects: ["123", "456"] });
    expect(parseEventLine('{"ts":"t","type":"login","player":"kira","oid":54009044,"scene":"tatooine"}')).toMatchObject({ oid: "54009044", scene: "tatooine" });
    expect(parseEventLine("{torn")).toBeUndefined();
    expect(parseEventLine('{"no":"type"}')).toBeUndefined();
  });

  it("inbox lines are tells only", () => {
    expect(parseInboxLine('{"ts":"t","type":"tell","from":" kira ","to":"Holocron","text":"hi"}')).toEqual({ ts: "t", from: "kira", to: "Holocron", text: "hi" });
    expect(parseInboxLine('{"type":"login","from":"kira","text":"x"}')).toBeUndefined();
  });
});

describe("tail output", () => {
  it("reads the header and keeps only complete lines", () => {
    expect(parseTailOutput("MISSING\n")).toEqual({ missing: true });
    const h = parseTailOutput("SIZE 20 77\nab\ncd");
    expect(h).toEqual({ missing: false, size: 20, inode: "77", body: "ab\ncd" });
    expect(completeLines("ab\ncé\nhalf")).toEqual({ lines: ["ab", "cé"], bytes: 7 });
    expect(completeLines("half")).toEqual({ lines: [], bytes: 0 });
  });
});

describe("tells", () => {
  it("splits at 512 characters on whitespace", () => {
    const parts = splitTell(`${"word ".repeat(200)}end`);
    expect(parts.length).toBe(2);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(512);
    expect(parts.join(" ")).toBe(`${"word ".repeat(200)}end`);
    expect(splitTell("x".repeat(600)).map((p) => p.length)).toEqual([512, 88]);
  });
});

describe("journal", () => {
  const e = (x: Partial<JournalEntry>): JournalEntry => ({ t: "t", id: "?", tool: "grant", detail: "", undoable: true, ...x });
  it("undoes the newest undoable entry not undone and not failed", () => {
    const j = [
      e({ id: "a", objects: ["1"] }),
      e({ id: "b", tool: "spawn", objects: ["2"] }),
      e({ id: "c", tool: "undo", undoable: false, undoes: "b" }),
      e({ id: "d", ok: false }),
      e({ id: "f", tool: "player", undoable: false }),
    ];
    expect(undoTarget(j)?.id).toBe("a");
    expect(undoTarget(j, "b")).toBeUndefined();
    expect(undoTarget(j, "a")?.id).toBe("a");
  });
});

describe("places and name matches", () => {
  it("reads the planets' region tables, with their Windows line endings, biggest first", () => {
    const grep = [
      '/x/region/region_corellia.tab:regionName\tgeometry\tminX_or_centerX\r',
      '/x/region/region_corellia.tab:s\t"e(rectangle=0,circle=1)[rectangle]"\tf\tf\r',
      "/x/region/region_corellia.tab:coronet_deliver_3\tcircle\t-120.4\t-4610.9\t5\t\tnormal\r",
      "/x/region/region_corellia.tab:coronet_nobuild_1\tcircle\t-178\t-4504\t1000\t\tnormal\r",
      "/x/region/region_corellia.tab:@corellia_region_names:coronet_hills\trectangle\t0\t0\t10\t10\r",
      "",
    ].join("\n");
    expect(formatPlaceRows(grep)).toEqual(["coronet_nobuild_1  | planet corellia, x -178, z -4504, radius 1000 m", "coronet_deliver_3  | planet corellia, x -120, z -4611, radius 5 m"]);
    expect(formatPlaceRows("")).toEqual([]);
  });

  it("puts the rows whose name is asked for before the rows that only mention it", () => {
    const rows = [{ name: "afarathu_cult_brute" }, { name: "thug_leader" }, { name: "street_thug" }, { name: "thug" }, { name: "gang_thug_boss" }];
    expect(byNameFirst(rows, "thug").map((r) => r.name)).toEqual(["thug", "thug_leader", "street_thug", "gang_thug_boss", "afarathu_cult_brute"]);
    expect(byNameFirst([{ name: "womp_rat" }, { name: "a" }], "womp rat").map((r) => r.name)).toEqual(["womp_rat", "a"]);
  });
});

describe("catalog and backup helpers", () => {
  it("skips the two header rows of a .tab file", () => {
    const rows = formatCatalogRows("1:name\tdesc\n2:s\ts\n7:weapon_rifle_x\tA rifle\tweapon\textra\tmore\n");
    expect(rows).toEqual([{ name: "weapon_rifle_x", text: "A rifle | weapon | extra" }]);
  });

  it("labels and stamps", () => {
    expect(backupLabel(undefined)).toBe("manual");
    expect(backupLabel("pre-event")).toBe("pre-event");
    expect(() => backupLabel("a b")).toThrow(Refusal);
    expect(backupStamp(Date.parse("2026-12-14T21:05:09Z"))).toBe("20261214-210509");
  });
});
