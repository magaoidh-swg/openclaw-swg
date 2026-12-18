// The clock's one write for a server event (when-clock.ts, issue #495): what is over for good is ended, once,
// with a line in the activity and in the entry's history; on both stores.
import { afterAll, describe, expect, it } from "vitest";
import { checkContent } from "./content.ts";
import { openStore, type Store } from "./store.ts";
import { CLOCK, endOver } from "./when-clock.ts";

const T0 = Date.parse("2026-12-20T18:00:00.000Z");
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

function behaves(name: string, open: () => Promise<Store>) {
  describe(name, () => {
    let store: Store | undefined;
    const get = async () => (store ??= await open());
    afterAll(async () => store?.close());
    const id = (what: string) => `${what}-${run}`;

    /** An approved entry with a window of five minutes from T0, unless told otherwise. */
    async function approved(what: string, o: { kind?: string; starts?: number | null; ends?: number | null; data?: Record<string, unknown> } = {}) {
      const s = await get();
      const starts = o.starts === null ? undefined : iso(o.starts ?? T0);
      const ends = o.ends === null ? undefined : iso(o.ends ?? T0 + 5 * MIN);
      const input = checkContent({ kind: o.kind ?? "event", title: `The ${what}`, summary: "S", text: "X", ...(starts ? { starts } : {}), ...(ends ? { ends } : {}), ...(o.data ? { data: o.data } : {}) }, id(what));
      await s.saveContent({ ...input, author: "human" }, "operator", iso(T0 - DAY));
      await s.setContentState(id(what), "approved", "operator", iso(T0 - DAY));
      return id(what);
    }
    const stateOf = async (what: string) => (await (await get()).getContent(id(what)))?.state;

    it("ends an event whose time cannot come again, with nobody touching it, and says so once", async () => {
      const s = await get();
      const fete = await approved("fete");
      // before, during, and in the last second of its window: nothing is written
      for (const at of [T0 - MIN, T0, T0 + 5 * MIN - 1]) expect(await endOver(s, at)).toEqual([]);
      expect(await stateOf("fete")).toBe("approved");

      const moves = await endOver(s, T0 + 5 * MIN);
      const text = `the server event "The fete" (${fete}) is ended: its time ended 2026-12-20 18:05 UTC, and it does not repeat`;
      expect(moves).toEqual([{ id: fete, kind: "event", title: "The fete", what: "ended", text }]);
      expect(await s.getContent(fete)).toMatchObject({ state: "ended", updated: iso(T0 + 5 * MIN), version: 1 });
      expect((await s.contentHistory(fete)).map((h) => `${h.who}: ${h.what}`)).toEqual([`${CLOCK}: approved -> ended`, "operator: draft -> approved", "operator: created"]);
      // the line in the activity: by the application itself, under the tool that reads the lore
      const lines = (await s.calls({ tool: "lore", role: "service" })).filter((c) => c.result === text);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ ts: iso(T0 + 5 * MIN), client: CLOCK, isError: false, args: JSON.stringify({ id: fete, state: "ended" }) });

      // the next minute, and a year on: it is not ended twice
      expect(await endOver(s, T0 + 6 * MIN)).toEqual([]);
      expect(await endOver(s, T0 + 400 * DAY)).toEqual([]);
      expect((await s.calls({ tool: "lore", role: "service" })).filter((c) => c.result === text)).toHaveLength(1);
    });

    it("ends what was over while the service was down, at the first tick, and one switched on by a person as well", async () => {
      const s = await get();
      const old = await approved("old", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      const live = await approved("live", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      await s.setContentState(live, "active", "operator", iso(T0 - DAY));
      const moved = (await endOver(s, T0 + 7 * MIN)).map((m) => m.id).sort();
      expect(moved).toEqual([live, old].sort());
      expect(await stateOf("old")).toBe("ended");
      expect(await stateOf("live")).toBe("ended");
      expect((await s.contentHistory(live))[0]).toMatchObject({ who: CLOCK, what: "active -> ended" });
    });

    it("leaves what is not over: one that comes back every year, one with no end, one in its time, and one it cannot read", async () => {
      const s = await get();
      await approved("yearly", { data: { schedule: { repeat: "yearly" } } });
      await approved("open", { ends: null });
      await approved("long", { ends: T0 + 900 * DAY });
      // a schedule kept from before an event's data was read: unknown, so never ended by the clock
      await approved("odd");
      const odd = (await s.getContent(id("odd")))!;
      await s.saveContent({ id: odd.id, kind: "event", title: odd.title, summary: odd.summary, text: odd.text, data: JSON.stringify({ schedule: { hold: { playersBelow: 3 } } }), author: "human", starts: odd.starts, ends: odd.ends }, "operator", iso(T0 - DAY));
      expect(await stateOf("odd")).toBe("approved");

      for (const at of [T0 + 8 * MIN, T0 + 200 * DAY, T0 + 800 * DAY]) expect((await endOver(s, at)).map((m) => m.id)).toEqual([]);
      for (const what of ["yearly", "open", "long", "odd"]) expect(await stateOf(what), what).toBe("approved");
    });

    it("touches no other kind and no entry outside the lore", async () => {
      const s = await get();
      // a theme and an arc with dates long past are not the event clock's
      await approved("theme", { kind: "theme", starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      const draft = await approved("draft", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      await s.setContentState(draft, "draft", "operator", iso(T0 - DAY));
      const gone = await approved("gone", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      await s.setContentState(gone, "archived", "operator", iso(T0 - DAY));
      expect(await endOver(s, T0 + 9 * MIN)).toEqual([]);
      expect(await stateOf("theme")).toBe("approved");
      expect(await stateOf("draft")).toBe("draft");
      expect(await stateOf("gone")).toBe("archived");
    });

    it("an ended event given new dates and switched on again is ended again when those are over", async () => {
      const s = await get();
      const again = await approved("again", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      expect((await endOver(s, T0 + 10 * MIN)).map((m) => m.id)).toEqual([again]);
      // new dates are a save, which keeps the state it had: ended, so still told to nobody
      const c = (await s.getContent(again))!;
      await s.saveContent({ id: again, kind: "event", title: c.title, summary: c.summary, text: c.text, data: c.data, author: "human", starts: iso(T0 + DAY), ends: iso(T0 + 2 * DAY) }, "operator", iso(T0 + 11 * MIN));
      expect(await stateOf("again")).toBe("ended");
      await s.setContentState(again, "active", "operator", iso(T0 + 12 * MIN));
      expect(await endOver(s, T0 + DAY + MIN)).toEqual([]);
      expect((await endOver(s, T0 + 2 * DAY)).map((m) => m.id)).toEqual([again]);
      expect(await stateOf("again")).toBe("ended");
    });

    it("two clocks in the same minute end it once", async () => {
      const s = await get();
      const twice = await approved("twice", { starts: T0 - 30 * DAY, ends: T0 - 29 * DAY });
      const both = await Promise.all([endOver(s, T0 + 3 * DAY), endOver(s, T0 + 3 * DAY)]);
      expect(both.flat().map((m) => m.id)).toEqual([twice]);
      expect((await s.contentHistory(twice)).filter((h) => h.who === CLOCK)).toHaveLength(1);
      expect((await s.calls({ tool: "lore", role: "service" })).filter((c) => c.result.includes(`(${twice})`))).toHaveLength(1);
    });
  });
}

behaves("the event clock on SQLite", () => openStore({}));

const url = process.env.TEST_DATABASE_URL;
if (url) {
  // A schema of its own: the clock ends every event in the store that is over, whoever wrote it.
  behaves("the event clock on PostgreSQL", async () => {
    const { default: pg } = await import("pg");
    const schema = `whenclock_${run.replace(/[^a-z0-9]/g, "")}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create schema if not exists ${schema}`);
    await admin.end();
    const there = new URL(url);
    there.searchParams.set("options", `-c search_path=${schema}`);
    return openStore({ databaseUrl: there.toString() });
  });
} else describe.skip("the event clock on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
