// The Roadmap page's rules (apps/web/src/lib/roadmap.ts), held to the service's kinds of bar.
import { describe, expect, it } from "vitest";
import { at, datesProblem, fieldToIso, isoToField, KIND_WORDS, placeOn, spanWords } from "../../apps/web/src/lib/roadmap.ts";
import type { BarKind } from "../core/roadmap.ts";

const d = (s: string) => Date.parse(`${s}T00:00:00.000Z`);

describe("the Roadmap page", () => {
  it("says what every kind of bar the service makes means", () => {
    const kinds: BarKind[] = ["ran", "running", "scheduled", "estimated", "draft", "missed", "unplanned"];
    expect(Object.keys(KIND_WORDS).sort()).toEqual([...kinds].sort());
  });

  it("places a bar on the year, clamped, open ends to the year's end, the estimated part marked", () => {
    expect(at(d("2027-01-01"), 2027)).toBe(0);
    expect(at(d("2028-01-01"), 2027)).toBe(100);
    expect(at(d("2026-06-01"), 2027)).toBe(0);
    const p = placeOn({ kind: "running", from: d("2027-01-01"), to: d("2027-07-02"), estimatedFrom: d("2027-04-02") }, 2027);
    expect(p?.left).toBe(0);
    expect(Math.round(p?.width ?? 0)).toBe(50);
    expect(Math.round(p?.estimatedAt ?? 0)).toBe(25);
    expect(placeOn({ kind: "unplanned", from: d("2027-10-01") }, 2027)).toMatchObject({ open: true, width: 100 - at(d("2027-10-01"), 2027) });
    expect(placeOn({ kind: "unplanned" }, 2027)).toBeUndefined();
  });

  it("says a span in words, and reads the dates a person types", () => {
    expect(spanWords({ kind: "scheduled", from: d("2027-04-12"), to: d("2027-05-03") })).toBe("12 Apr 2027 – 3 May 2027");
    expect(spanWords({ kind: "unplanned", from: d("2027-04-12") })).toBe("from 12 Apr 2027, open-ended");
    expect(spanWords({ kind: "unplanned" })).toBe("no date");
    expect(fieldToIso("2027-03-01")).toBe("2027-03-01T00:00:00.000Z");
    expect(fieldToIso("")).toBeUndefined();
    expect(isoToField("2027-03-01T00:00:00.000Z")).toBe("2027-03-01");
    expect(datesProblem("2027-03-01", "2027-03-10", "2027-04-01")).toBeUndefined();
    expect(datesProblem("2027-03-10", "2027-03-01", "")).toBe("Start by comes before not before.");
    expect(datesProblem("", "2027-03-10", "2027-03-05")).toBe("End by comes before start by.");
    expect(datesProblem("nope", "", "")).toBe("Not before is not a date.");
  });
});
