// The store behind stories and the activity log: the same behaviour on SQLite (a file, and
// memory) and on PostgreSQL. The PostgreSQL run needs TEST_DATABASE_URL; CI provides one.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { describeUrl, MIGRATION_IDS, numbered, openStore, SCHEMA_VERSION, sharedStore, storyId, type Store } from "./store.ts";

const BRIEF = "For: kira, smuggler 34. Here: Mos Eisley. Premise: a farmer is being bled by raiders.";
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

function behaves(name: string, open: () => Promise<Store>, reopen?: () => Promise<Store>) {
  describe(name, () => {
    const stores: Store[] = [];
    const get = async () => {
      const s = await open();
      stores.push(s);
      return s;
    };
    afterAll(async () => {
      for (const s of stores) await s.close().catch(() => undefined);
    });
    // ids and players are unique to this run, so a shared database can be reused
    const id = `the-well-${run}`;
    const player = `kira${run}`;

    it("keeps a story, its notes and its state", async () => {
      const s = await get();
      const made = await s.openStory({ id, player, title: "The Well", brief: BRIEF }, "2026-12-16T12:00:00.000Z");
      expect(made).toMatchObject({ id, player, status: "open", brief: BRIEF });
      await s.addNote(id, "note", "She spared the raider.", "2026-12-16T12:05:00.000Z");
      await s.addNote(id, "scene", "cast 3 x tusken_raider", "2026-12-16T12:06:00.000Z");
      expect(await s.notes(id, 10)).toEqual([
        { ts: "2026-12-16T12:05:00.000Z", kind: "note", text: "She spared the raider." },
        { ts: "2026-12-16T12:06:00.000Z", kind: "scene", text: "cast 3 x tusken_raider" },
      ]);
      expect(await s.notes(id, 1)).toHaveLength(1);
      expect(await s.countOpen(player)).toBe(1);
      const listed = (await s.listStories({ player, status: "open" }))[0];
      expect(listed).toMatchObject({ id, notes: 2, lastNote: "2026-12-16T12:06:00.000Z", updated: "2026-12-16T12:06:00.000Z" });
      await s.setBrief(id, "A new plan.", "2026-12-16T12:07:00.000Z");
      expect((await s.getStory(id))?.brief).toBe("A new plan.");
      await s.closeStory(id, "2026-12-16T12:08:00.000Z");
      expect(await s.countOpen(player)).toBe(0);
      expect(await s.listStories({ player, status: "open" })).toEqual([]);
      expect((await s.listStories({ player }))[0]).toMatchObject({ status: "closed", result: "done", archived: false });
      expect(await s.getStory(`missing-${run}`)).toBeUndefined();
    });

    it("keeps how a story ended, and leaves archived stories out of lists unless asked", async () => {
      const s = await get();
      const other = `ended-${run}`;
      await s.openStory({ id: other, player, title: "Ended", brief: BRIEF }, "2026-12-16T12:10:00.000Z");
      expect(await s.getStory(other)).toMatchObject({ status: "open", archived: false });
      expect((await s.getStory(other))?.result).toBeUndefined();
      await s.closeStory(other, "2026-12-16T12:11:00.000Z", "failed");
      expect(await s.getStory(other)).toMatchObject({ status: "closed", result: "failed" });
      await s.archiveStory(other, true, "2026-12-16T12:12:00.000Z");
      expect((await s.listStories({ player })).map((x) => x.id)).not.toContain(other);
      expect((await s.listStories({ player, archived: "with" })).map((x) => x.id)).toContain(other);
      expect((await s.listStories({ player, archived: "only" })).map((x) => x.id)).toEqual([other]);
      await s.archiveStory(other, false, "2026-12-16T12:13:00.000Z");
      expect((await s.listStories({ player, status: "closed" })).map((x) => x.id)).toContain(other);
    });

    it("refuses a second story with the same id", async () => {
      const s = await get();
      await expect(s.openStory({ id, player, title: "Again", brief: BRIEF }, "2026-12-16T13:00:00.000Z")).rejects.toThrow();
    });

    it("records tool calls and finds them again", async () => {
      const s = await get();
      const base = { role: "stage", client: "test", ms: 12.4, story: id, player };
      await s.recordCall({ ...base, ts: "2026-12-16T12:00:01.000Z", tool: `nge_actor_${run}`, args: '{"do":"say"}', result: "said", isError: false });
      await s.recordCall({ ...base, ts: "2026-12-16T12:00:02.000Z", tool: `nge_grant_${run}`, args: "{}", result: "error: unknown tool", isError: true, role: "companion", story: undefined });
      await s.recordCall({ ...base, ts: "2026-12-16T12:00:03.000Z", tool: `nge_actor_${run}`, args: "{}", result: "x".repeat(9000), isError: false });
      const mine = await s.calls({ player });
      expect(mine.map((c) => c.ts)).toEqual(["2026-12-16T12:00:03.000Z", "2026-12-16T12:00:02.000Z", "2026-12-16T12:00:01.000Z"]);
      expect(mine[0]?.result.length).toBe(4001);
      expect(mine[2]).toEqual({ ts: "2026-12-16T12:00:01.000Z", role: "stage", client: "test", tool: `nge_actor_${run}`, args: '{"do":"say"}', result: "said", isError: false, ms: 12, story: id, player });
      expect((await s.calls({ player, errorsOnly: true })).map((c) => c.role)).toEqual(["companion"]);
      expect(await s.calls({ tool: `nge_actor_${run}`, story: id, limit: 1 })).toHaveLength(1);
      expect(await s.calls({ player, since: "2026-12-16T12:00:02.500Z" })).toHaveLength(1);
      expect(await s.calls({ player, role: "stage" })).toHaveLength(2);
    });

    if (reopen) {
      it("still has it all after being opened again", async () => {
        const s = await reopen();
        stores.push(s);
        expect((await s.getStory(id))?.status).toBe("closed");
        expect(await s.notes(id, 10)).toHaveLength(2);
        expect(await s.calls({ player })).toHaveLength(3);
      });
    }
  });
}

const file = join(mkdtempSync(join(tmpdir(), "swg-store-")), "state", "stories.db");
behaves("store on a SQLite file", () => openStore({ file }), () => openStore({ file }));

let memory: Promise<Store> | undefined;
behaves("store in memory", () => (memory ??= openStore({})));

const url = process.env.TEST_DATABASE_URL;
if (url) {
  describe("migrations on PostgreSQL", () => {
    it("are applied once when several processes start on an empty database together", async () => {
      const { default: pg } = await import("pg");
      const schema = `race_${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
      const admin = new pg.Client({ connectionString: url });
      await admin.connect();
      await admin.query(`create schema ${schema}`);
      try {
        const there = new URL(url);
        there.searchParams.set("options", `-c search_path=${schema}`);
        const stores = await Promise.all(Array.from({ length: 6 }, () => openStore({ databaseUrl: there.toString() })));
        const applied = await admin.query(`select id from ${schema}.schema_migration order by id`);
        expect(applied.rows.map((r: { id: number }) => Number(r.id))).toEqual([...MIGRATION_IDS].sort((x, y) => x - y));
        await Promise.all(stores.map((s) => s.close()));
      } finally {
        await admin.query(`drop schema ${schema} cascade`);
        await admin.end();
      }
    });
  });
}
if (url) behaves("store on PostgreSQL", () => openStore({ databaseUrl: url }), () => openStore({ databaseUrl: url }));
else describe.skip("store on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));

describe("store helpers", () => {
  it("turns ? placeholders into PostgreSQL's", () => {
    expect(numbered("insert into t (a, b) values (?, ?) where c = ?")).toBe("insert into t (a, b) values ($1, $2) where c = $3");
  });

  it("describes a database without its password", () => {
    expect(describeUrl("postgres://gm:secret@db.internal:5432/gamemaster")).toBe("db.internal:5432/gamemaster");
    expect(describeUrl("not a url")).toBe("postgres");
  });

  it("makes ids from titles", () => {
    expect(storyId("The Well at Dusk!", 0)).toBe("the-well-at-dusk-0000");
    expect(storyId("???", 0.5)).toMatch(/^story-[a-z0-9]{4}$/);
  });

  it("shares one store per file, and one memory store per owner", async () => {
    const f = join(mkdtempSync(join(tmpdir(), "swg-store-")), "s.db");
    const a = {};
    const b = {};
    expect(await sharedStore({ file: f }, a)).toBe(await sharedStore({ file: f }, b));
    expect(await sharedStore({}, a)).toBe(await sharedStore({}, a));
    expect(await sharedStore({}, a)).not.toBe(await sharedStore({}, b));
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
  });

  it("opens a file made by the first schema and brings it up to date", async () => {
    const f = join(mkdtempSync(join(tmpdir(), "swg-store-")), "old.db");
    const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
    const old = new sqlite.DatabaseSync(f);
    old.exec("create table story (id text primary key, player text not null, title text not null, status text not null, brief text not null, created text not null, updated text not null)");
    old.exec("create table story_note (n integer primary key autoincrement, story text not null references story (id), ts text not null, kind text not null, text text not null)");
    old.exec("insert into story values ('old-0000', 'kira', 'Old', 'open', 'b', 't', 't')");
    old.close();
    const s = await openStore({ file: f });
    expect((await s.getStory("old-0000"))?.title).toBe("Old");
    await s.recordCall({ ts: "t", role: "gm", client: "", tool: "nge_status", args: "{}", result: "ok", isError: false, ms: 1 });
    expect(await s.calls({})).toHaveLength(1);
    await s.close();
  });
});

describe("moving a store", () => {
  it("copies stories, notes and calls, and leaves stories that are already there", async () => {
    const from = await openStore({});
    const to = await openStore({});
    await from.openStory({ id: "a-0000", player: "kira", title: "A", brief: "plan a" }, "t1");
    await from.addNote("a-0000", "note", "one", "t2");
    await from.closeStory("a-0000", "t3");
    await from.openStory({ id: "b-0000", player: "kira", title: "B", brief: "plan b" }, "t4");
    await from.recordCall({ ts: "t5", role: "gm", client: "c", tool: "nge_status", args: "{}", result: "ok", isError: false, ms: 3 });
    await to.openStory({ id: "b-0000", player: "kira", title: "B here", brief: "kept" }, "t0");
    expect(await to.importAll(await from.exportAll())).toEqual({ stories: 1, notes: 1, calls: 1, skipped: 1 });
    expect(await to.getStory("a-0000")).toMatchObject({ status: "closed", created: "t1", updated: "t3" });
    expect(await to.notes("a-0000", 5)).toEqual([{ ts: "t2", kind: "note", text: "one" }]);
    expect((await to.getStory("b-0000"))?.title).toBe("B here");
    expect((await to.calls({}))[0]).toMatchObject({ tool: "nge_status", ms: 3 });
  });
});

describe("events, positions and summaries", () => {
  const cases: Array<[string, () => Promise<Store>]> = [["memory", () => openStore({})]];
  if (url) cases.push(["PostgreSQL", () => openStore({ databaseUrl: url })]);
  for (const [name, open] of cases) {
    it(`${name}: stores events in order, filters them, and keeps values by key`, async () => {
      const s = await open();
      const scene = `gate-${run}`;
      const player = `tobin${run}`;
      await s.addEvents([
        { ts: "2026-12-16T12:00:01.000Z", type: "scene", player, scene, actor: "501", kind: "near", raw: '{"kind":"near"}' },
        { ts: "2026-12-16T12:00:02.000Z", type: "scene", player, scene, actor: "501", kind: "heard", raw: '{"kind":"heard"}' },
        { ts: "2026-12-16T12:00:03.000Z", type: "login", player, raw: "{}" },
      ]);
      const mine = await s.events({ player, ascending: true });
      expect(mine.map((e) => e.kind ?? e.type)).toEqual(["near", "heard", "login"]);
      expect((mine[1]?.n ?? 0) > (mine[0]?.n ?? 0)).toBe(true);
      expect((await s.events({ scene, afterN: mine[0]?.n, ascending: true })).map((e) => e.kind)).toEqual(["heard"]);
      expect((await s.events({ player }))[0]?.type).toBe("login");
      expect(await s.events({ type: "scene", scene, since: "2026-12-16T12:00:01.500Z" })).toHaveLength(1);
      expect(await s.kvGet(`k-${run}`)).toBeUndefined();
      await s.kvSet(`k-${run}`, "1");
      await s.kvSet(`k-${run}`, "2");
      expect(await s.kvGet(`k-${run}`)).toBe("2");
      await s.openStory({ id: `sum-${run}`, player, title: "S", brief: "b" }, "2026-12-16T12:10:00.000Z");
      await s.recordCall({ ts: "2026-12-16T12:11:00.000Z", role: "gm", client: "", tool: "nge_situation", args: "{}", result: "ok", isError: false, ms: 9, player });
      const me = (await s.characters()).find((c) => c.player === player);
      expect(me).toEqual({ player, stories: 1, openStories: 1, calls: 1, events: 3, lastSeen: "2026-12-16T12:11:00.000Z" });
      const heads = await s.heads();
      expect(heads.call).toBeGreaterThan(0);
      expect(heads.event).toBeGreaterThanOrEqual(mine[2]?.n ?? 0);
      const counts = await s.counts("2026-12-16T00:00:00.000Z");
      expect(counts.openStories).toBeGreaterThanOrEqual(1);
      expect(counts.events).toBeGreaterThanOrEqual(3);
      await s.close();
    });
  }
});
