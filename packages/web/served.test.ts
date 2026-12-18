// The lists the service pages (issue #455): Activity, the Game log, Turns, Tells and each gift of Given. Each route
// takes `offset` with `limit`, the text filter, a sort and the list's selects, checks every one of them, and answers
// one page with its counts. The pages offer exactly the sorts and selects listed in apps/web/src/lib/served.ts: this
// file holds that list to the routes, so a page never offers what the service cannot do over the whole record.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type McpOptions } from "../core/mcp.ts";
import { openStore, PAGE_LIMIT_MAX, PAGE_TEXT_MAX, type Store } from "../core/store.ts";
import { createWeb } from "./api.ts";
import { SERVED } from "../../apps/web/src/lib/served.ts";
import { PAGE_SIZES } from "../../apps/web/src/lib/table.ts";

const OPTIONS: McpOptions = { name: "test", version: "0.0.0", instructions: "", tools: [] };
const NOW = "2026-12-18T12:00:00.000Z";

const closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

interface Page {
  rows: Array<Record<string, unknown>>;
  offset: number;
  matched: number;
  total: number;
}

async function start(): Promise<{ store: Store; get: (path: string) => Promise<{ status: number; body: unknown }>; page: (path: string) => Promise<Page> }> {
  const store = await openStore({});
  const web = createWeb({ store: async () => store, info: async () => ({}), turns: {}, now: () => Date.parse(NOW) });
  const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: "t".repeat(32), web });
  closers.push(() => new Promise((r) => http.close(r)));
  closers.push(() => store.close());
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const get = async (path: string) => {
    const r = await fetch(`${base}/api/${path}`);
    return { status: r.status, body: (await r.json()) as unknown };
  };
  const page = async (path: string) => {
    const r = await get(path);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as Page;
  };
  return { store, get, page };
}

const refusal = (r: { status: number; body: unknown }): string => {
  expect(r.status).toBe(400);
  return (r.body as { error: string }).error;
};

describe("the lists the service pages (#455)", () => {
  it("each route takes every sort and select its page offers, both directions, and names its sorts when asked for another", async () => {
    const { get, page } = await start();
    for (const list of Object.values(SERVED)) {
      for (const sort of list.sorts) {
        for (const dir of ["", "-"]) expect(await page(`${list.route}?offset=0&sort=${dir}${sort}`), `${list.route} ${dir}${sort}`).toMatchObject({ rows: [], offset: 0, matched: 0, total: 0 });
      }
      // the sentence lists the route's own sorts: the page's list and the service's are the same list
      expect(refusal(await get(`${list.route}?offset=0&sort=nothing`)), list.route).toBe(`sort: one of ${list.sorts.join(", ")}, with - before it for the other direction, such as -${list.sorts[0]}`);
      // a select the page offers is a value the route checks
      for (const filter of list.filters) expect(refusal(await get(`${list.route}?offset=0&${filter}=NOT%20A%20VALUE`)), `${list.route} ${filter}`).toMatch(new RegExp(`^${filter}: `));
      // the page sizes a person can choose are sizes the route gives
      for (const size of PAGE_SIZES) expect((await get(`${list.route}?offset=0&limit=${size}`)).status).toBe(200);
    }
  });

  it("checks offset, limit, the text and the row asked for, each with a sentence", async () => {
    const { get } = await start();
    for (const offset of ["-1", "abc", "1.5", "", "1e3"]) expect(refusal(await get(`calls?offset=${offset}`)), offset).toBe("offset: how many rows to skip, a whole number from 0, such as 50");
    for (const limit of ["0", "x", String(PAGE_LIMIT_MAX + 1), "-5"]) expect(refusal(await get(`events?offset=0&limit=${limit}`)), limit).toBe(`limit: rows a page, 1 to ${PAGE_LIMIT_MAX}, such as 25`);
    expect(refusal(await get(`tells?offset=0&q=${"a".repeat(PAGE_TEXT_MAX + 1)}`))).toBe(`q: the words to look for, up to ${PAGE_TEXT_MAX} characters, such as kira`);
    expect(refusal(await get("tells?offset=0&q=a%00b"))).toMatch(/^q: /);
    expect(refusal(await get("turns?offset=0&at=twelve"))).toBe("at: the number of the row whose page to give, such as 12");
    expect(refusal(await get("gifts?state=dropped"))).toBe("state: one of promised, given");
    expect(refusal(await get("calls?offset=0&result=maybe"))).toBe("result: one of ok, failed");
  });

  it("refuses what the page's own address asks for when it is not a value, where a request with no offset leaves it out", async () => {
    const { store, get } = await start();
    await store.recordCall({ ts: NOW, role: "support", client: "c", tool: "status", args: "{}", result: "ok", isError: false, ms: 1, player: "kira" });
    // every call, under a chip that says "Only story …", would be taken for that story's calls
    expect(refusal(await get("calls?offset=0&story=Not%20An%20Id"))).toBe("story: not a value this list can have");
    expect(refusal(await get("calls?offset=0&player=kira%20vantor"))).toBe("player: not a value this list can have");
    expect(refusal(await get("events?offset=0&scene=A%20Scene"))).toBe("scene: not a value this list can have");
    expect(refusal(await get("turns?offset=0&state=sleeping"))).toMatch(/^state: one of queued, running, /);
    expect(refusal(await get("tells?offset=0&decision=maybe"))).toBe("decision: one of routed, refused");
    expect(refusal(await get("gifts?days=400"))).toBe("days: not a value this list can have");
    // as it always was without offset
    expect((await get("calls?story=Not%20An%20Id")).body).toHaveLength(1);
    // and a value is taken: a character in any case, the turns nobody kept a promise in
    expect((await get("calls?offset=0&player=Kira")).body).toMatchObject({ matched: 1, total: 1 });
    expect((await get("turns?offset=0&state=unkept")).status).toBe(200);
    expect((await get("gifts?days=90")).status).toBe(200);
  });

  it("answers a server whose driver runs no turns in the shape that was asked for", async () => {
    const store = await openStore({});
    const web = createWeb({ store: async () => store, info: async () => ({}), now: () => Date.parse(NOW) });
    const http = await serveHttp(OPTIONS, { port: 0, host: "127.0.0.1", token: "t".repeat(32), web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const get = async (path: string) => (await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/api/${path}`)).json();
    expect(await get("turns")).toEqual({ actions: false, turns: [] });
    expect(await get("turns?offset=0&limit=25")).toEqual({ actions: false, rows: [], offset: 0, matched: 0, total: 0 });
    expect(await get("turns?choices=1")).toEqual({ kind: [] });
  });

  it("answers as before to a request with no offset: the newest rows, by limit", async () => {
    const { store, get } = await start();
    for (let i = 0; i < 4; i++) await store.recordCall({ ts: NOW, role: "support", client: "c", tool: i ? "status" : "grant", args: "{}", result: "ok", isError: false, ms: 1, player: "kira" });
    await store.addEvents([{ ts: NOW, type: "login", player: "kira", raw: "{}" }]);
    const calls = (await get("calls?limit=3")).body as Array<{ tool: string }>;
    expect(calls.map((c) => c.tool)).toEqual(["status", "status", "status"]);
    expect(((await get("calls?tool=grant")).body as unknown[]).length).toBe(1);
    expect(((await get("events?type=login")).body as unknown[]).length).toBe(1);
    expect((await get("tells")).body).toEqual([]);
    expect((await get("turns")).body).toEqual({ actions: false, turns: [] });
  });

  it("gives the activity log a page at a time, to its last row, with the selects counted over all of it", async () => {
    const { store, page, get } = await start();
    for (let i = 0; i < 60; i++) await store.recordCall({ ts: NOW, role: i % 2 ? "support" : "operator", client: "c", tool: i % 6 === 0 ? "grant" : "status", args: JSON.stringify({ to: i === 59 ? "Tobin Farwalker" : "kira" }), result: "ok", isError: i === 0, ms: i, player: i < 30 ? "kira" : "tobin" });
    const first = await page("calls?offset=0&limit=25");
    expect(first).toMatchObject({ offset: 0, matched: 60, total: 60 });
    expect(first.rows).toHaveLength(25);
    const seen = [...first.rows, ...(await page("calls?offset=25&limit=25")).rows, ...(await page("calls?offset=50&limit=25")).rows].map((c) => c.n);
    expect(new Set(seen).size).toBe(60);
    // the oldest call of all is the last row of the last page: the record is read to its end
    expect((await page("calls?offset=50&limit=25")).rows.at(-1)).toMatchObject({ isError: true, ms: 0 });
    // past the end: the last page, and where it starts
    expect(await page("calls?offset=5000&limit=25")).toMatchObject({ offset: 50, matched: 60 });
    // a select and the text look at the whole record, not at a page of it
    expect(await page("calls?offset=0&limit=25&tool=grant")).toMatchObject({ matched: 10, total: 60 });
    expect(await page("calls?offset=0&limit=25&result=failed")).toMatchObject({ matched: 1, total: 60 });
    expect(await page("calls?offset=0&limit=25&who=operator&q=FARWALKER")).toMatchObject({ matched: 0, total: 60 });
    expect(await page("calls?offset=0&limit=25&who=support&q=FARWALKER")).toMatchObject({ matched: 1, total: 60 });
    expect((await page("calls?offset=0&limit=25&sort=took")).rows.map((c) => c.ms).slice(0, 3)).toEqual([0, 1, 2]);
    // what the address asks for beside the table (a character from a link) is the scope: the total is its total
    expect(await page("calls?offset=0&limit=25&player=Tobin&tool=grant")).toMatchObject({ matched: 5, total: 30 });
    expect((await get("calls?choices=1&player=tobin")).body).toEqual({
      who: [
        { value: "operator", count: 15 },
        { value: "support", count: 15 },
      ],
      tool: [
        { value: "status", count: 25 },
        { value: "grant", count: 5 },
      ],
      result: [{ value: "ok", count: 30 }],
    });
  });

  it("gives the page a turn is on, and marks a rehearsal however old the turn", async () => {
    const { store, page, get } = await start();
    const turns: number[] = [];
    for (let i = 0; i < 30; i++) turns.push((await store.queueTurn({ kind: "tell", name: "Support", mode: "support", player: `asker${i}`, lane: `support:asker${i}`, tell: i, text: "help" }, NOW)).turn.n);
    await store.recordCall({ ts: NOW, role: "support", client: "c", tool: "story", args: '{"action":"rehearsal","id":"a-draft"}', result: "ok", isError: false, ms: 1, turn: turns[0] as number });
    // 600 calls of the same tool since: the newest 500 of them no longer reach back to that turn
    for (let i = 0; i < 600; i++) await store.recordCall({ ts: NOW, role: "support", client: "c", tool: "story", args: '{"action":"status"}', result: "ok", isError: false, ms: 1 });
    const found = (await page(`turns?offset=0&limit=25&at=${turns[0]}`)) as Page & { actions: boolean };
    expect(found).toMatchObject({ actions: false, offset: 25, matched: 30, total: 30 });
    expect(found.rows.at(-1)).toMatchObject({ n: turns[0], rehearsal: true });
    expect(found.rows.filter((t) => t.rehearsal)).toHaveLength(1);
    expect(await page("turns?offset=0&limit=25&kind=scene")).toMatchObject({ matched: 0, total: 30 });
    expect(await page("turns?offset=0&limit=25&player=asker7")).toMatchObject({ matched: 1, total: 1 });
    expect((await get("turns?choices=1")).body).toEqual({ kind: [{ value: "tell", count: 30 }] });
  });

  it("gives each gift of the days asked for, a page at a time, beside the totals", async () => {
    const { store, page, get } = await start();
    const gift = (i: number, ts: string) => store.addGift({ ts, role: "service", client: "", player: i % 2 ? "kira" : "tobin", kind: "credits", amount: 100 + i, value: 100 + i, source: i % 3 ? "tool" : "quest", state: i % 5 ? "given" : "promised", text: "" });
    for (let i = 0; i < 40; i++) await gift(i, "2026-12-18T09:00:00.000Z");
    await gift(99, "2026-12-01T09:00:00.000Z");
    // today only, the last week, the last month
    expect(await page("gifts?days=1&limit=25")).toMatchObject({ offset: 0, matched: 40, total: 40 });
    expect(await page("gifts?days=30&offset=25&limit=25")).toMatchObject({ offset: 25, matched: 41, total: 41 });
    expect((await page("gifts?days=30&offset=25&limit=25")).rows.at(-1)).toMatchObject({ amount: 199 });
    expect((await page("gifts?days=7&sort=-worth&limit=25")).rows.slice(0, 2).map((g) => g.value)).toEqual([139, 138]);
    expect(await page("gifts?days=7&source=quest&state=promised")).toMatchObject({ matched: 3, total: 40 });
    expect(await page("gifts?days=7&q=kira")).toMatchObject({ matched: 20, total: 40 });
    expect((await get("gifts?days=7&choices=1")).body).toEqual({
      source: [
        { value: "tool", count: 26 },
        { value: "quest", count: 14 },
      ],
      state: [
        { value: "given", count: 32 },
        { value: "promised", count: 8 },
      ],
    });
    // the totals are the Given page's own answer, with no more gifts in it than asked for
    const given = (await get("given?days=7&limit=1")).body as { totals: { count: number }; gifts: unknown[] };
    expect(given.totals.count).toBe(40);
    expect(given.gifts).toHaveLength(1);
  });

  it("gives what was decided and what ran without asking a page at a time, each with its plan, and the waiting list as before (#465)", async () => {
    const { store, page, get } = await start();
    const ask = { role: "support", client: "", reason: "over the reward table", expires: "2099-01-01T00:00:00.000Z" };
    for (let i = 0; i < 30; i++) await store.addApproval({ ...ask, tool: i % 3 ? "grant" : "world", args: JSON.stringify({ player: i === 4 ? "tobin" : "kira" }) }, NOW, { state: i % 10 === 9 ? "failed" : "done", by: "operator", result: "ok" });
    for (let i = 0; i < 28; i++) await store.addApproval({ ...ask, role: "storyteller", tool: "world", args: "{}" }, NOW, { state: "done", by: "storyteller", result: "ok", how: "autonomy" });
    const waiting = await store.addApproval({ ...ask, tool: "grant", args: "{}" }, NOW);
    const decided = (await page("approvals?state=decided&offset=25&limit=25")) as Page & { actions: boolean };
    expect(decided).toMatchObject({ actions: false, offset: 25, matched: 30, total: 30 });
    expect(decided.rows.at(-1)).toMatchObject({ id: 1, state: "done" });
    expect(await page("approvals?state=decided&offset=0&ended=failed")).toMatchObject({ matched: 3, total: 30 });
    expect(await page("approvals?state=decided&offset=0&tool=world&q=kira")).toMatchObject({ matched: 10, total: 30 });
    expect(await page("approvals?state=decided&offset=0&q=tobin")).toMatchObject({ matched: 1, total: 30 });
    expect(await page("approvals?state=unasked&offset=0&limit=100&sort=when")).toMatchObject({ matched: 28, total: 28 });
    expect(await page("approvals?state=unasked&offset=0&who=support")).toMatchObject({ matched: 0, total: 28 });
    expect((await get("approvals?state=unasked&choices=1")).body).toEqual({ who: [{ value: "storyteller", count: 28 }], tool: [{ value: "world", count: 28 }], ended: [{ value: "done", count: 28 }] });
    expect(refusal(await get("approvals?state=sometimes&offset=0"))).toMatch(/^state: one of waiting, decided, unasked, /);
    // without offset: the answer the page's "Waiting for you" and the count beside the menu read
    const list = (await get("approvals?state=waiting")).body as { actions: boolean; approvals: Array<{ id: number }>; waits: unknown[]; runs: unknown[] };
    expect(list.approvals.map((a) => a.id)).toEqual([waiting.id]);
    expect(list).toMatchObject({ actions: false, waits: [], runs: [] });
    expect(((await get("approvals?state=decided")).body as { approvals: unknown[] }).approvals).toHaveLength(30);
  });

  it("gives an arc's ledger a page at a time: a row for each character in each phase, with its payout (#489)", async () => {
    const { store, page, get } = await start();
    const line = { ts: NOW, arc: "the-long-dark", what: "count", text: "" };
    // 40 characters in phase 1 (each counted twice), 5 in phase 2, and one line of another arc
    for (let i = 0; i < 40; i++) for (const amount of [1, 2]) await store.addParticipation({ ...line, player: `p${String(i).padStart(2, "0")}`, phase: 0, amount, text: i === 7 && amount === 2 ? "Held the bridge at Anchorhead" : "" });
    for (let i = 0; i < 5; i++) await store.addParticipation({ ...line, player: `p${String(i).padStart(2, "0")}`, phase: 1, what: "credit", amount: 0 });
    await store.addParticipation({ ...line, arc: "another-arc", player: "p00", phase: 0, amount: 9 });
    // payouts of phase 1: one owed, one paid, one cut, one over the budget
    for (const [i, result] of [[0, undefined], [1, "granted 500 credits"], [2, "granted 300 credits, cut to the reward table"], [3, "NOT paid: the arc's budget is spent"]] as const) {
      await store.addPayout({ player: `p0${i}`, arc: "the-long-dark", phase: 0, rewards: "[]" }, NOW);
      if (result) await store.markPayoutPaid((await store.payouts({ player: `p0${i}`, arc: "the-long-dark" }))[0]!.n, result, NOW);
    }
    const arc = "arc=the-long-dark";
    const first = await page(`ledger?${arc}&offset=0&limit=25`);
    expect(first).toMatchObject({ offset: 0, matched: 45, total: 45 });
    expect(first.rows).toHaveLength(25);
    // the newest first: phase 2's lines were written last
    expect(first.rows[0]).toMatchObject({ phase: 1, player: "p04", amount: 0, entries: 1, paid: "none" });
    const all = [...first.rows, ...(await page(`ledger?${arc}&offset=25&limit=25`)).rows];
    expect(new Set(all.map((r) => r.n)).size).toBe(45);
    expect(all.find((r) => r.player === "p07" && r.phase === 0)).toMatchObject({ amount: 3, entries: 2, notes: ["Held the bridge at Anchorhead"] });
    // the selects and the text look at the whole ledger; a phase is counted from 1, as a person counts it
    expect(await page(`ledger?${arc}&offset=0&phase=2`)).toMatchObject({ matched: 5, total: 45 });
    expect(await page(`ledger?${arc}&offset=0&paid=owed`)).toMatchObject({ matched: 1, total: 45 });
    expect(await page(`ledger?${arc}&offset=0&paid=cut`)).toMatchObject({ matched: 1 });
    expect(await page(`ledger?${arc}&offset=0&paid=over`)).toMatchObject({ matched: 1 });
    expect(await page(`ledger?${arc}&offset=0&q=anchorhead`)).toMatchObject({ matched: 1, rows: [{ player: "p07" }] });
    expect(await page(`ledger?${arc}&offset=0&q=P39`)).toMatchObject({ matched: 1 });
    expect((await page(`ledger?${arc}&offset=0&sort=-counted`)).rows[0]).toMatchObject({ amount: 3 });
    // rows that sort alike keep the newest first: the same character's later phase before its earlier one
    expect((await page(`ledger?${arc}&offset=0&sort=character`)).rows.slice(0, 3).map((r) => [r.player, r.phase])).toEqual([["p00", 1], ["p00", 0], ["p01", 1]]);
    // within a character, as a character's page would ask
    expect(await page("ledger?offset=0&player=P00")).toMatchObject({ matched: 3, total: 3 });
    expect((await get(`ledger?${arc}&choices=1`)).body).toEqual({
      phase: [
        { value: "1", count: 40 },
        { value: "2", count: 5 },
      ],
      paid: [
        { value: "none", count: 41 },
        { value: "cut", count: 1 },
        { value: "over", count: 1 },
        { value: "owed", count: 1 },
        { value: "paid", count: 1 },
      ],
    });
    expect(refusal(await get("ledger?offset=0&arc=Not%20An%20Arc"))).toBe("arc: not a value this list can have");
    expect(refusal(await get(`ledger?${arc}&offset=0&phase=0`))).toBe("phase: not a value this list can have");
    expect(refusal(await get(`ledger?${arc}&offset=0&paid=maybe`))).toBe("paid: one of none, owed, paid, cut, over, problem");
  });

  it("gives the Stories page up to 500 stories, and the tools the 50 they always got", async () => {
    const { store, get } = await start();
    for (let i = 0; i < 60; i++) await store.openStory({ id: `tale-${String(i).padStart(3, "0")}`, player: `p${i}`, title: `Tale ${i}`, brief: "b" }, NOW);
    expect((await get("stories")).body).toHaveLength(50);
    expect((await get("stories?limit=500")).body).toHaveLength(60);
    expect(await store.listStories({})).toHaveLength(50);
  });
});
