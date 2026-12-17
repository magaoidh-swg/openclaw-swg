import { describe, expect, it } from "vitest";
import { archivable, bars, chainOf, conflicts, inYear, lengthOf, listWords, type RoadmapArc } from "./roadmap.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2027-01-10T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const at = (d: string) => Date.parse(`${d}T00:00:00.000Z`);

const arc = (id: string, o: Partial<RoadmapArc> = {}): RoadmapArc => ({
  id,
  title: id.replace(/-/g, " "),
  summary: "S",
  state: "approved",
  schedule: {},
  phases: [{ days: 7 }, { days: 14 }],
  planets: [],
  outcomes: {},
  ...o,
});

describe("the roadmap", () => {
  it("knows an arc's length from its phases, and where it stops being known", () => {
    expect(lengthOf([{ days: 7 }, { days: 14, atLeastDays: 5 }])).toEqual({ days: 21, least: 12 });
    expect(lengthOf([{ days: 7 }, { atLeastDays: 3 }, { days: 4 }])).toEqual({ days: 10, least: 10, openAfter: 1 });
  });

  it("draws what ran, what runs, what is scheduled, what follows, drafts, missed and unplanned arcs", () => {
    const winter = arc("smugglers-winter", { state: "ended", outcomes: { "driven-out": "Driven out" }, run: { state: "ended", started: iso(at("2026-12-01")), ended: iso(at("2027-01-05")), phase: 1, phaseStarted: iso(at("2026-12-20")), outcome: "driven-out" } });
    const reprisal = arc("the-reprisal", { state: "active", run: { state: "running", started: iso(at("2027-01-08")), phase: 0, phaseStarted: iso(at("2027-01-08")) }, place: { state: "started", status: "started by its schedule" } });
    const spring = arc("spring-market", { schedule: { notBefore: iso(at("2027-04-01")), startBy: iso(at("2027-04-30")) }, place: { state: "armed", status: "not before 2027-04-01 00:00 UTC" } });
    const reckoning = arc("the-reckoning", { schedule: { follows: [{ arc: ["the-reprisal"], afterDays: 3 }] }, place: { state: "armed", status: "waits for The Reprisal" } });
    const night = arc("night-market", { state: "draft", schedule: { notBefore: iso(at("2027-06-01")) } });
    const port = arc("smugglers-port", { place: { state: "missed", status: "Winter ended with Driven out" }, schedule: { follows: [{ arc: ["smugglers-winter"], outcomes: ["entrenched"] }] } });
    const loose = arc("loose-end", { phases: [{ days: 2 }, { atLeastDays: 1 }] });
    const all = bars([reckoning, winter, reprisal, spring, night, port, loose], NOW);
    const by = Object.fromEntries(all.map((b) => [b.id, b]));
    expect(by["smugglers-winter"]).toMatchObject({ kind: "ran", from: at("2026-12-01"), to: at("2027-01-05"), outcome: "Driven out", status: "ended: Driven out" });
    // running: from its start; its current phase ends 7 days after it began, then 14 more
    expect(by["the-reprisal"]).toMatchObject({ kind: "running", from: at("2027-01-08"), to: at("2027-01-29"), estimatedFrom: NOW, status: "running, phase 1 of 2" });
    expect(by["spring-market"]).toMatchObject({ kind: "scheduled", from: at("2027-04-01"), to: at("2027-04-22"), window: { from: at("2027-04-01"), to: at("2027-04-30") } });
    // a follower, placed after the arc it follows ends, plus its days after, and marked as estimated
    expect(by["the-reckoning"]).toMatchObject({ kind: "estimated", from: at("2027-02-01"), to: at("2027-02-22"), follows: [{ titles: ["the reprisal"], afterDays: 3 }] });
    expect(by["night-market"]).toMatchObject({ kind: "draft", from: at("2027-06-01"), status: "draft, not approved" });
    expect(by["smugglers-port"]).toMatchObject({ kind: "missed", status: "missed: Winter ended with Driven out", follows: [{ outcomes: ["entrenched"] }] });
    expect(by["loose-end"]).toMatchObject({ kind: "unplanned", from: NOW, openEnded: "open-ended from phase 2" });
    expect(by["loose-end"]?.to).toBeUndefined();
  });

  it("an end by date and most days cut an estimate short", () => {
    const short = arc("short", { schedule: { notBefore: iso(at("2027-03-01")), maxDays: 10 }, place: { state: "armed", status: "" } });
    const ending = arc("ending", { schedule: { notBefore: iso(at("2027-03-01")), endBy: iso(at("2027-03-05")) }, place: { state: "armed", status: "" } });
    const [a, b] = bars([short, ending], NOW);
    expect(a?.to).toBe(at("2027-03-11"));
    expect(b?.to).toBe(at("2027-03-05"));
  });

  it("knows which year a bar is in", () => {
    expect(inYear({ from: at("2026-12-20"), to: at("2027-01-05") }, 2027)).toBe(true);
    expect(inYear({ from: at("2026-12-20"), to: at("2027-01-05") }, 2026)).toBe(true);
    expect(inYear({ from: at("2026-12-20"), to: at("2026-12-25") }, 2027)).toBe(false);
    expect(inYear({ from: at("2027-03-01") }, 2027)).toBe(true);
    expect(inYear({}, 2027)).toBe(false);
  });

  it("warns of what will not go as planned, never refuses it", () => {
    const a1 = arc("raids", { planets: ["tatooine"], schedule: { notBefore: iso(at("2027-04-01")) }, place: { state: "armed", status: "" } });
    const a2 = arc("market", { planets: ["tatooine"], schedule: { notBefore: iso(at("2027-04-10")) }, place: { state: "armed", status: "" } });
    const a3 = arc("dark", { schedule: { notBefore: iso(at("2027-04-12")) }, place: { state: "armed", status: "" } });
    const hurry = arc("hurry", { schedule: { follows: [{ arc: ["raids"] }], startBy: iso(at("2027-04-05")) }, place: { state: "armed", status: "" } });
    const orphan = arc("orphan", { schedule: { follows: [{ arc: ["a-draft"] }] }, place: { state: "armed", status: "" } });
    const draft = arc("a-draft", { state: "draft" });
    const tight = arc("tight", { phases: [{ days: 10, atLeastDays: 8 }], schedule: { notBefore: iso(at("2027-08-01")), endBy: iso(at("2027-08-05")) }, place: { state: "armed", status: "" } });
    const arcs = [a1, a2, a3, hurry, orphan, draft, tight];
    const said = conflicts(bars(arcs, NOW), arcs, 2, NOW);
    expect(said).toContain("raids, market and dark overlap from 2027-04-12; this server runs 2 at once: one of them will wait.");
    expect(said).toContain("hurry must start by 2027-04-05, but raids cannot end before 2027-04-22: it would be missed.");
    expect(said).toContain("orphan follows a draft, which is a draft: it can never start.");
    expect(said).toContain("tight ends by 2027-08-05, before its phases' least days can be over (8 days from 2027-08-01).");
    expect(said).toContain("raids and market overlap and both place world changes on tatooine.");
    expect(conflicts(bars([a1], NOW), [a1], 2, NOW)).toEqual([]);
  });

  it("offers a whole chain to arm, and the ended and missed arcs of a year to archive", () => {
    const first = arc("first");
    const second = arc("second", { schedule: { follows: [{ arc: ["first"] }] } });
    const third = arc("third", { schedule: { follows: [{ arc: ["second"], outcomes: ["won"] }] } });
    const other = arc("other");
    expect(chainOf("first", [first, second, third, other])).toEqual(["second", "third"]);
    const done = arc("done", { state: "ended", run: { state: "ended", started: iso(at("2027-02-01")), ended: iso(at("2027-02-20")), phase: 0, phaseStarted: iso(at("2027-02-01")) } });
    const gone = arc("gone", { state: "archived", run: { state: "ended", started: iso(at("2027-03-01")), ended: iso(at("2027-03-20")), phase: 0, phaseStarted: iso(at("2027-03-01")) } });
    const arcs = [done, gone, first];
    expect(archivable(bars(arcs, NOW), arcs, 2027)).toEqual(["done"]);
    expect(archivable(bars(arcs, NOW), arcs, 2026)).toEqual([]);
    expect(listWords(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("what agents are told (#191, slice 6)", () => {
  it("announces an armed arc seven days before, with its summary, and lists the next ninety days", async () => {
    const { comingLines, roadmapLines } = await import("./roadmap.ts");
    const soon = arc("soon", { summary: "Raiders gather.", schedule: { notBefore: iso(NOW + 5 * DAY) }, place: { state: "armed", status: "" } });
    const far = arc("far", { schedule: { notBefore: iso(NOW + 30 * DAY) }, place: { state: "armed", status: "" } });
    const unarmed = arc("unarmed", { schedule: { notBefore: iso(NOW + 2 * DAY) } });
    const all = [soon, far, unarmed];
    expect(comingLines(all, NOW)).toEqual([`coming: soon, from ${iso(NOW + 5 * DAY).slice(0, 10)}: Raiders gather.  (soon)`]);
    const lines = roadmapLines(bars(all, NOW), all, NOW);
    expect(lines.map((l) => l.split(":")[0])).toEqual([`planned ${iso(NOW + 5 * DAY).slice(0, 10)} to ${iso(NOW + 26 * DAY).slice(0, 10)}`, `planned ${iso(NOW + 30 * DAY).slice(0, 10)} to ${iso(NOW + 51 * DAY).slice(0, 10)}`]);
    expect(roadmapLines(bars(all, NOW), all, NOW, 10)).toHaveLength(1);
  });
});
