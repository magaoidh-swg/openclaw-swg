// The cache of who holds each war region (#499): one read a region in WAR_READ_MS however many conditions ask, only the
// regions a condition asked about, a failed read tried again sooner, an old answer not known, and the bridge's answer
// read as the protocol words it.
import { describe, expect, it } from "vitest";
import { bridgeWarReader, createWarFacts, WAR_READ_MS, WAR_REGIONS_MAX, WAR_RETRY_MS, WAR_STALE_MS, WAR_WANT_MS, warUntilProblems } from "./warfacts.ts";
import type { RegionScore } from "./warscore.ts";

function setup(scores: Record<string, RegionScore | undefined>) {
  let now = Date.parse("2027-01-02T10:00:00Z");
  const asked: string[] = [];
  const war = createWarFacts({
    now: () => now,
    read: async (region) => {
      asked.push(region);
      return scores[region];
    },
  });
  return { war, asked, scores, move: (ms: number) => void (now += ms) };
}

describe("who holds a war region, cached", () => {
  it("reads each region once however many conditions ask, and only regions that were asked about", async () => {
    const { war, asked } = setup({ gcw_region_tatooine_9: { region: "gcw_region_tatooine_9", imperial: 62, points: 1834 } });
    // nothing asked yet: nothing read
    expect((await war.facts()).war).toBeTypeOf("function");
    expect(asked).toEqual([]);
    // fifty phases ask the same region: not known yet, one read at the next refresh
    const f = await war.facts();
    for (let i = 0; i < 50; i++) expect(f.war?.("gcw_region_tatooine_9")).toBeUndefined();
    await war.facts();
    expect(asked).toEqual(["gcw_region_tatooine_9"]);
    for (let i = 0; i < 50; i++) expect(war.war("gcw_region_tatooine_9")).toMatchObject({ imperial: 62, points: 1834 });
    await war.facts();
    await war.facts();
    expect(asked).toHaveLength(1);
  });

  it("past WAR_REGIONS_MAX wanted regions, every one is read in turn, each at most once in its interval", async () => {
    const names = Array.from({ length: WAR_REGIONS_MAX + 1 }, (_, i) => `gcw_region_naboo_${i + 1}`);
    // the game answers none of them: each is due again after WAR_RETRY_MS, so more are due each minute than one refresh reads
    const s = setup({});
    for (const r of names) s.war.war(r);
    expect(await s.war.refresh()).toBe(WAR_REGIONS_MAX);
    expect(new Set(s.asked).size).toBe(WAR_REGIONS_MAX);
    const last = names.at(-1) ?? "";
    expect(s.asked).not.toContain(last);
    // a minute on, the one never read goes first; nothing is read twice in the same minute
    s.move(WAR_RETRY_MS);
    for (const r of names) s.war.war(r);
    const before = s.asked.length;
    await s.war.refresh();
    const second = s.asked.slice(before);
    expect(second[0]).toBe(last);
    expect(new Set(second).size).toBe(second.length);
    expect(new Set(s.asked)).toEqual(new Set(names));
    // the next minute reads first the one the last minute left out
    const left = names.find((r) => !second.includes(r));
    s.move(WAR_RETRY_MS);
    for (const r of names) s.war.war(r);
    const at = s.asked.length;
    await s.war.refresh();
    expect(s.asked[at]).toBe(left);

    // with answers, each region keeps its own interval: read once, and again only after WAR_READ_MS
    const ok = setup(Object.fromEntries(names.map((r) => [r, { region: r, imperial: 60, points: 100 }])));
    for (const r of names) ok.war.war(r);
    await ok.war.refresh();
    ok.move(WAR_RETRY_MS);
    for (const r of names) ok.war.war(r);
    await ok.war.refresh();
    expect([...ok.asked].sort()).toEqual([...names].sort());
    ok.move(WAR_RETRY_MS);
    await ok.war.refresh();
    expect(ok.asked).toHaveLength(names.length);
    ok.move(WAR_READ_MS);
    for (const r of names) ok.war.war(r);
    await ok.war.refresh();
    expect(ok.asked).toHaveLength(names.length + WAR_REGIONS_MAX);
  });

  it("reads again after WAR_READ_MS, tries a failed read after WAR_RETRY_MS, and an old answer is not known", async () => {
    const s = setup({ gcw_region_tatooine_9: { region: "gcw_region_tatooine_9", imperial: 62, points: 1834 } });
    s.war.war("gcw_region_tatooine_9");
    await s.war.refresh();
    s.move(WAR_READ_MS - 1);
    await s.war.refresh();
    expect(s.asked).toHaveLength(1);
    s.move(1);
    // the game stops answering
    s.scores.gcw_region_tatooine_9 = undefined;
    await s.war.refresh();
    expect(s.asked).toHaveLength(2);
    // the last answer stands until it is old
    expect(s.war.war("gcw_region_tatooine_9")?.imperial).toBe(62);
    s.move(WAR_RETRY_MS);
    await s.war.refresh();
    expect(s.asked).toHaveLength(3);
    s.move(WAR_STALE_MS);
    expect(s.war.war("gcw_region_tatooine_9")).toBeUndefined();
  });

  it("forgets a region no condition asked about for WAR_WANT_MS", async () => {
    const s = setup({ gcw_region_naboo_1: { region: "gcw_region_naboo_1", imperial: 50, points: 12 } });
    s.war.war("gcw_region_naboo_1");
    await s.war.refresh();
    s.move(WAR_WANT_MS + 1);
    await s.war.refresh();
    expect(s.asked).toHaveLength(1);
  });

  it("keeps a region with no score as read, which a condition takes for not known", async () => {
    const s = setup({ gcw_region_tatooine_1: { region: "gcw_region_tatooine_1", points: 0 } });
    s.war.war("gcw_region_tatooine_1");
    await s.war.refresh();
    expect(s.war.war("gcw_region_tatooine_1")).toEqual({ points: 0, read: "2027-01-02T10:00:00.000Z" });
  });
});

describe("points granted and not counted yet (bridge 10 gcwPending)", () => {
  it("keeps them beside the score as the game reports it: the share a condition decides on is the game's", async () => {
    const s = setup({ gcw_region_tatooine_9: { region: "gcw_region_tatooine_9", imperial: 48, points: 900, pending: { imperial: 200 } } });
    s.war.war("gcw_region_tatooine_9");
    await s.war.facts();
    expect(s.war.war("gcw_region_tatooine_9")).toEqual({ imperial: 48, points: 900, read: "2027-01-02T10:00:00.000Z", pending: { imperial: 200 } });
    // the next read after the game counted them has none
    s.scores.gcw_region_tatooine_9 = { region: "gcw_region_tatooine_9", imperial: 58, points: 1100 };
    s.move(WAR_READ_MS);
    await s.war.facts();
    expect(s.war.war("gcw_region_tatooine_9")?.pending).toBeUndefined();
  });
});

describe("the bridge's reader", () => {
  it("reads the protocol's answer for one region, and nothing else", async () => {
    const replies: Record<string, { ok: boolean; text: string }> = {
      gcw_region_tatooine_9: { ok: true, text: "region=gcw_region_tatooine_9 imperial=62 points=1834" },
      gcw_region_tatooine_1: { ok: true, text: "region=gcw_region_tatooine_1 imperial=unknown points=0" },
      gcw_region_nowhere_1: { ok: false, text: "region: not a war score category (gcw_region_<planet>_<n>)" },
      gcw_region_odd_1: { ok: true, text: "imperial is winning" },
    };
    const sent: Array<Record<string, string>> = [];
    const read = bridgeWarReader({ needAnswer: async () => undefined, bridge: async (_verb, params) => (sent.push(params), replies[params.region ?? ""] ?? { ok: false, text: "" }) });
    expect(await read("gcw_region_tatooine_9")).toEqual({ region: "gcw_region_tatooine_9", imperial: 62, points: 1834 });
    expect(await read("gcw_region_tatooine_1")).toEqual({ region: "gcw_region_tatooine_1", points: 0 });
    expect(await read("gcw_region_nowhere_1")).toBeUndefined();
    expect(await read("gcw_region_odd_1")).toBeUndefined();
    expect(sent[0]).toEqual({ action: "gcw_status", region: "gcw_region_tatooine_9" });
    // bridge 10: a grant not counted yet is read beside the score, and the score stays the game's
    replies.gcw_region_tatooine_5 = { ok: true, text: "region=gcw_region_tatooine_5 imperial=40 points=100 pending=gcw_region_tatooine_5:imperial:50" };
    expect(await read("gcw_region_tatooine_5")).toEqual({ region: "gcw_region_tatooine_5", imperial: 40, points: 100, pending: { imperial: 50 } });
    // an older bridge: nothing is sent
    const old = bridgeWarReader({
      needAnswer: async () => {
        throw new Error("world action=gcw_status needs bridge 9");
      },
      bridge: async () => {
        throw new Error("sent");
      },
    });
    expect(await old("gcw_region_tatooine_9")).toBeUndefined();
  });

  it("a region the game's table does not list is refused on save; an unreadable table takes it as written", () => {
    expect(warUntilProblems("gcw_region_tatooine_99", 'phase 1 "The push"', ["gcw_region_tatooine_9"])).toEqual([`phase 1 "The push" ends on who holds gcw_region_tatooine_99, and the game's war score table has no such region: pick one it lists (the region picker, or world action=gcw_status planet=<planet>)`]);
    expect(warUntilProblems("gcw_region_tatooine_9", "x", ["gcw_region_tatooine_9"])).toEqual([]);
    expect(warUntilProblems("gcw_region_tatooine_99", "x", undefined)).toEqual([]);
  });
});
