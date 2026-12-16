import { describe, expect, it } from "vitest";
import { firstName, reasonQuestion, reportEntryText, reportKey, reportOf, reportPairKey, reportWords, REPORT_LINE_MAX } from "./report.ts";

const line = (o: Record<string, unknown>) => JSON.stringify({ ts: "2026-12-16T21:00:00Z", type: "report", player: "Reporter", oid: "123", scene: "tatooine", reported: "Bob", reported_oid: "456", reason: "", lines: [], lines_total: 0, lines_left_out: 0, ...o });

describe("a player's /report as the game writes it (#210)", () => {
  it("reads the event: the reporter as a ticket names a player, whom they reported, the reason and the chat", () => {
    const r = reportOf(line({ reason: "  he would not stop ", lines: ["Mon Dec 16 21:59:40 2026 [tell] SWG.g.bob -> SWG.g.reporter: hi", "", 7], lines_total: 9, lines_left_out: 2 }));
    expect(r).toEqual({
      at: "2026-12-16T21:00:00Z",
      reporter: "reporter",
      reporterOid: "123",
      scene: "tatooine",
      reported: "Bob",
      reportedOid: "456",
      reason: "he would not stop",
      lines: ["Mon Dec 16 21:59:40 2026 [tell] SWG.g.bob -> SWG.g.reporter: hi"],
      linesTotal: 9,
      linesLeftOut: 2,
    });
    expect(reportWords(r!)).toBe("Reported Bob: he would not stop");
    expect(reportWords({ reported: "Bob", reason: "" })).toBe("Reported Bob. No reason was typed with the report.");
    expect(reportEntryText(r!)).toBe("reporter reported Bob on tatooine, with 1 chat line(s) the game attached; 2 more were left out by the game.");
    expect(reportKey(r!)).toBe("report:2026-12-16T21:00:00Z:123:bob");
    expect(reportPairKey(r!)).toBe("report-open:reporter:bob");
  });

  it("refuses what it cannot act on, and keeps what it reads short", () => {
    expect(reportOf("not json")).toBeUndefined();
    expect(reportOf(line({ type: "answer" }))).toBeUndefined();
    expect(reportOf(line({ player: "" }))).toBeUndefined();
    expect(reportOf(line({ reported: "<script>" }))).toBeUndefined();
    const long = reportOf(line({ reason: "x".repeat(900), lines: ["y".repeat(900)], reported_oid: "not a number", scene: "../etc" }));
    expect(long?.reason).toHaveLength(300);
    expect(long?.lines[0]).toHaveLength(REPORT_LINE_MAX);
    expect(long?.reportedOid).toBe("0");
    expect(long?.scene).toBeUndefined();
    // a full name is matched by its first part
    expect(firstName("Kira Vos")).toBe("kira");
    expect(firstName(12)).toBeUndefined();
  });

  it("asks a question short enough for a tell", () => {
    expect(reasonQuestion("Bob").length).toBeLessThan(512);
    expect(reasonQuestion("Bob")).toBe("You reported Bob. What happened? A person reads your report with the chat the game attached.");
  });
});
