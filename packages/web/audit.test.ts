// The Audit page's words (apps/web/src/lib/audit.ts).
import { describe, expect, it } from "vitest";
import { AUDIT_DAYS, recordState } from "../../apps/web/src/lib/audit.ts";
import { AUDIT_DAYS_MAX } from "../core/audit.ts";

describe("the Audit page", () => {
  it("words each record's state, and offers no more days than the service reads", () => {
    expect(recordState("on")).toEqual({ label: "on", tone: "good" });
    expect(recordState("off")).toEqual({ label: "off", tone: "bad" });
    expect(recordState("never")).toEqual({ label: "never recorded", tone: "bad" });
    expect(recordState("unknown").label).toBe("not known");
    expect(Math.max(...AUDIT_DAYS)).toBeLessThanOrEqual(AUDIT_DAYS_MAX);
  });
});
