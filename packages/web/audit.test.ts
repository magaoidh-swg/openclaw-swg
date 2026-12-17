// The Audit page's words (apps/web/src/lib/audit.ts).
import { describe, expect, it } from "vitest";
import { AUDIT_DAYS, fileRead, housekeepingLine, LOG_LINES_TO_ADD as PAGE_LINES, logKind, recordState } from "../../apps/web/src/lib/audit.ts";
import { AUDIT_DAYS_MAX, LOG_LINES_TO_ADD, parseLogging } from "../core/audit.ts";
import type { GameLogKind } from "../core/game-log.ts";

describe("the Audit page", () => {
  it("words each record's state, and offers no more days than the service reads", () => {
    expect(recordState("on")).toEqual({ label: "on", tone: "good" });
    expect(recordState("off")).toEqual({ label: "off", tone: "bad" });
    expect(recordState("never")).toEqual({ label: "never recorded", tone: "bad" });
    expect(recordState("unknown").label).toBe("not known");
    expect(Math.max(...AUDIT_DAYS)).toBeLessThanOrEqual(AUDIT_DAYS_MAX);
  });

  it("names every kind of line of the game's own log, and says how much of a file was read", () => {
    const kinds: GameLogKind[] = ["command", "in god mode", "refused", "console", "god mode", "trade", "credits", "script", "other"];
    expect(kinds.map(logKind)).toEqual(["admin command", "command in god mode", "refused", "console command", "god mode", "trade", "credits", "written by a script", "other"]);
    expect(fileRead({ path: "logs/godMode.log", bytes: 2048, read: 2048 })).toBe("logs/godMode.log, all 2 KB");
    expect(fileRead({ path: "logs/customerService.log", bytes: 9 * 1024 * 1024, read: 4 * 1024 * 1024 })).toBe("logs/customerService.log, the newest 4 MB of 9 MB");
  });

  it("counts the client's housekeeping in one line, by character and command (#389)", () => {
    expect(housekeepingLine(undefined, false)).toBe("");
    expect(housekeepingLine({ count: 0, by: [] }, false)).toBe("");
    const h: Parameters<typeof housekeepingLine>[0] = { count: 12, by: [{ who: "kira", count: 11, commands: { getAttributesBatch: 11 } }, { who: "zed", count: 1, commands: { requestDraftSlots: 1 } }] };
    expect(housekeepingLine(h, false).startsWith("12 client housekeeping commands not shown: kira 11 (getAttributesBatch 11); zed 1 (requestDraftSlots 1). The game client sends these by itself")).toBe(true);
    expect(housekeepingLine(h, true)).toMatch(/^12 client housekeeping commands shown below:/);
  });

  it("shows the lines that turn the logs on, the same the service reads as on", () => {
    expect(PAGE_LINES).toEqual(LOG_LINES_TO_ADD);
    const on = parseLogging(`[SharedLog]\n#logTarget=net:HOSTIP:44467\n\n${LOG_LINES_TO_ADD.join("\n")}\n`, "[SharedLog]\n");
    expect([on.customerService, on.godMode]).toEqual(["on", "on"]);
  });
});
