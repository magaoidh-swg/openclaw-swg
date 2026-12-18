// The Tickets pages' rules (apps/web/src/lib/tickets.ts): the states in plain words, the list
// grouped by state, and where each call of a plan stands. And the data API of the tickets.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp } from "../core/mcp.ts";
import { openStore } from "../core/store.ts";
import { CLOSED_AS as CLOSED, move, TICKET_STATES as STATES, TicketProblem } from "../core/ticket.ts";
import { byState, callStandings, callText, CLOSED_AS, lastEntry, reportsOf, saidBy, stateLabel, TICKET_STATES, type ClosedAs, type TicketState } from "../../apps/web/src/lib/tickets.ts";
import { createWeb } from "./api.ts";

const GRANT = { tool: "grant", args: { player: "kira", kind: "static_item", name: "item_quest_datapad" } };
const WARP = { tool: "player", args: { player: "kira", action: "warp", x: 3500, z: -4800 } };
interface Row {
  id: number;
  state: TicketState;
  closedAs?: ClosedAs;
  step: number;
}
const ticket = (more: Partial<Row>): Row => ({ id: 1, state: "raised", step: 0, ...more });

describe("the Tickets page", () => {
  it("knows every state and every ending the service has, each in plain words", () => {
    expect(TICKET_STATES.map((s) => s.state).sort()).toEqual([...STATES].sort());
    expect(CLOSED_AS.map((c) => c.value)).toEqual([...CLOSED]);
    for (const s of TICKET_STATES) expect(s.about.length, s.state).toBeGreaterThan(20);
    expect(stateLabel(ticket({ state: "planned" }))).toBe("waiting for you");
    expect(stateLabel(ticket({ state: "closed", closedAs: "not_a_fault" }))).toBe("closed as not a fault");
    expect(stateLabel(ticket({ state: "closed" }))).toBe("closed");
  });

  it("lists tickets by state, what waits for a person first, and leaves out a state with none", () => {
    const groups = byState([ticket({ id: 1, state: "closed", closedAs: "fixed" }), ticket({ id: 2, state: "verified" }), ticket({ id: 3, state: "planned" }), ticket({ id: 4, state: "verified" })]);
    expect(groups.map((g) => [g.label, g.tickets.map((t) => t.id)])).toEqual([["Waiting for you", [3]], ["Verified", [2, 4]], ["Closed", [1]]]);
    expect(byState([])).toEqual([]);
  });

  it("says where each call of the plan stands", () => {
    const calls = [GRANT, WARP];
    const plan = { kind: "plan", data: {} };
    expect(callStandings(ticket({ state: "planned" }), calls, [plan])).toEqual(["waits for approval", "waits for approval"]);
    expect(callStandings(ticket({ state: "approved" }), calls, [plan])).toEqual(["next", "not made yet"]);
    expect(callStandings(ticket({ state: "approved" }), calls, [plan, { kind: "call", data: { step: 1, ok: false } }])).toEqual(["failed, not made", "not made yet"]);
    expect(callStandings(ticket({ state: "approved", step: 1 }), calls, [plan, { kind: "call", data: { step: 1, ok: false } }, { kind: "call", data: { step: 1, ok: true } }])).toEqual(["ran", "next"]);
    expect(callStandings(ticket({ state: "done", step: 2 }), calls, [plan])).toEqual(["ran", "ran"]);
    expect(callStandings(ticket({ state: "refused" }), calls, [plan])).toEqual(["will not be made", "will not be made"]);
    // a failed try of an earlier plan says nothing about the plan that stands
    expect(callStandings(ticket({ state: "approved" }), calls, [plan, { kind: "call", data: { step: 1, ok: false } }, plan])).toEqual(["next", "not made yet"]);
    expect(callStandings(ticket({ state: "closed", step: 1 }), calls, [plan])).toEqual(["ran", "will not be made"]);
    expect(callText(GRANT)).toBe("grant · player kira · kind static_item · name item_quest_datapad");
    expect(lastEntry([{ kind: "plan", n: 1 }, { kind: "approved", n: 2 }, { kind: "plan", n: 3 }], "plan")).toEqual({ kind: "plan", n: 3 });
    expect(lastEntry([{ kind: "plan" }], "closed")).toBeUndefined();
  });

  it("shows the chat the game attached to a player's /report, and whose lines are the reported player's (#210)", () => {
    const lines = ["Mon Dec 16 21:59:40 2026 [tell] SWG.galaxy.bob -> SWG.galaxy.kira: go away", "Mon Dec 16 21:59:58 2026 [spatial] SWG.galaxy.kira: stop it"];
    const reports = reportsOf([
      { kind: "raised", ts: "t0", text: "Reported Bob.", data: {} },
      { kind: "report", ts: "t1", text: "kira reported Bob on tatooine, with 2 chat line(s) the game attached.", data: { reported: "Bob", scene: "tatooine", lines, linesLeftOut: 3 } },
    ]);
    expect(reports).toEqual([{ ts: "t1", text: "kira reported Bob on tatooine, with 2 chat line(s) the game attached.", reported: "Bob", scene: "tatooine", lines, linesLeftOut: 3 }]);
    expect(lines.map((l) => saidBy(l, "Bob"))).toEqual([true, false]);
    expect(saidBy("no time [system]: nothing", "Bob")).toBe(false);
    expect(reportsOf([{ kind: "report", ts: "t", text: "x", data: null }])).toEqual([{ ts: "t", text: "x", reported: "?", lines: [], linesLeftOut: 0 }]);
  });
});

describe("tickets in the data API", () => {
  const closers: Array<() => Promise<unknown> | unknown> = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });
  const AT = "2026-12-16T12:00:00.000Z";

  async function start(actions = true) {
    const store = await openStore({});
    // kira's ticket: verified with a read, a plan that waits; tobin's: closed
    await store.recordCall({ ts: AT, role: "support", client: "openclaw", tool: "inventory", args: '{"player":"kira"}', result: "no datapad", isError: false, ms: 3, player: "kira" });
    const read = (await store.calls({ limit: 1 }))[0];
    const t = await store.addTicket({ player: "kira", words: "I lost my quest datapad when I died.", role: "support", client: "openclaw" }, AT);
    await store.tagCalls([read?.n ?? 0], t.id);
    await store.addTicketEntry(t.id, { kind: "raised", who: "support", text: t.words }, AT);
    await store.addTicketEntry(t.id, { kind: "verified", who: "support", text: "The quest is active; the inventory holds no datapad.", data: JSON.stringify({ calls: [{ n: read?.n, ts: AT, tool: "inventory", args: '{"player":"kira"}', ok: true, result: "no datapad" }] }) }, AT);
    const a = await store.addApproval({ role: "support", client: "openclaw", tool: "ticket", args: JSON.stringify({ ticket: t.id, calls: [GRANT] }), reason: `the plan of support ticket ${t.id} for kira: Give the datapad back, once.`, expires: "2026-12-17T12:00:00.000Z" }, AT);
    await store.addTicketEntry(t.id, { kind: "plan", who: "support", text: "Give the datapad back, once.", data: JSON.stringify({ calls: [GRANT], approval: a.id }) }, AT);
    await store.updateTicket(t.id, { state: "planned", verified: "yes", plan: JSON.stringify([GRANT]), approval: a.id }, AT);
    await store.addApproval({ role: "developer", client: "", tool: "grant", args: '{"player":"kira","kind":"credits","count":50000}', reason: "above the cap", expires: "2026-12-17T12:00:00.000Z" }, AT);
    const other = await store.addTicket({ player: "tobin", words: "My quest will not start.", role: "support", client: "openclaw" }, AT);
    await store.updateTicket(other.id, { state: "closed", closedAs: "not_a_fault", summary: "It needs level 10." }, AT);
    const said: string[] = [];
    const web = createWeb({
      store: async () => store,
      info: async () => ({}),
      now: () => Date.parse("2026-12-16T13:00:00.000Z"),
      approvals: actions ? { approve: async (id) => (await store.getApproval(id))!, refuse: async (id) => (await store.getApproval(id))! } : undefined,
      // the desk's part, as main.ts wires it: the same rules as an agent's
      tickets: actions
        ? {
            note: async (id, text) => {
              const held = await store.getTicket(id);
              if (!held) throw new TicketProblem(`no ticket ${id}`);
              if (typeof text !== "string" || !text.trim()) throw new TicketProblem("text: the note, 1 to 2000 characters");
              said.push(text);
              await store.addTicketEntry(id, { kind: "note", who: "operator", text }, AT);
              return held;
            },
            close: async (id, as, summary) => {
              const held = await store.getTicket(id);
              if (!held) throw new TicketProblem(`no ticket ${id}`);
              const change = move({ ...held, mark: 0 }, { what: "close", as: as as "fixed" });
              await store.updateTicket(id, { ...change, summary: String(summary) }, AT);
              return (await store.getTicket(id))!;
            },
          }
        : undefined,
    });
    const http = await serveHttp({ name: "test", version: "0.0.0", instructions: "", tools: [] }, { port: 0, host: "127.0.0.1", token: "t".repeat(32), web });
    closers.push(() => new Promise((r) => http.close(r)));
    closers.push(() => store.close());
    const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const get = async (path: string) => fetch(`${base}/api/${path}`);
    const post = async (path: string, body: unknown = {}) => fetch(`${base}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { store, get, post, said, id: t.id, other: other.id, approval: a.id };
  }
  type Json = Record<string, unknown>;

  it("lists tickets by state, and shows one with what was verified, the plan, its approval and its calls", async () => {
    const { get, id, other, approval } = await start();
    const open = (await (await get("tickets")).json()) as { actions: boolean; tickets: Json[] };
    expect(open.actions).toBe(true);
    expect(open.tickets).toMatchObject([{ id, player: "kira", state: "planned", approval, words: "I lost my quest datapad when I died." }]);
    expect(((await (await get("tickets?state=closed")).json()) as { tickets: Json[] }).tickets).toMatchObject([{ id: other, state: "closed", closedAs: "not_a_fault", summary: "It needs level 10." }]);
    expect(((await (await get("tickets?state=all")).json()) as { tickets: Json[] }).tickets.map((t) => t.id)).toEqual([other, id]);
    expect(((await (await get("tickets?state=planned")).json()) as { tickets: Json[] }).tickets.map((t) => t.id)).toEqual([id]);
    expect(((await (await get("tickets?state=all&player=Tobin")).json()) as { tickets: Json[] }).tickets.map((t) => t.id)).toEqual([other]);
    expect((await get("tickets?state=sometimes")).status).toBe(400);

    const one = (await (await get(`tickets/${id}`)).json()) as { actions: boolean; decide: boolean; ticket: Json; plan: unknown; entries: Array<{ kind: string; data: Json }>; approval: Json; calls: Json[] };
    expect(one).toMatchObject({ actions: true, decide: true, ticket: { id, state: "planned" }, plan: [GRANT], approval: { id: approval, state: "waiting", ticket: id } });
    // each entry's data is read for the page: no JSON to parse there
    expect(one.entries.map((e) => [e.kind, Object.keys(e.data)])).toEqual([["raised", []], ["verified", ["calls"]], ["plan", ["calls", "approval"]]]);
    expect(one.calls).toMatchObject([{ tool: "inventory", ticket: id, player: "kira" }]);
    expect((await get("tickets/4242")).status).toBe(404);
    expect((await get("tickets/abc")).status).toBe(404);
  });

  it("shows a plan on the Approvals page with its ticket, what was verified and each call", async () => {
    const { get, id, approval } = await start();
    const waiting = ((await (await get("approvals?state=waiting")).json()) as { approvals: Array<Json & { plan?: { ticket: Json; verified: Array<Json & { data: { calls: Json[] } }>; text: string; calls: unknown[] } }> }).approvals;
    const plan = waiting.find((a) => a.id === approval);
    expect(plan).toMatchObject({ ticket: id, tool: "ticket", state: "waiting" });
    expect(plan?.plan).toMatchObject({ ticket: { id, player: "kira", words: "I lost my quest datapad when I died.", state: "planned" }, text: "Give the datapad back, once.", calls: [GRANT] });
    expect(plan?.plan?.verified.map((e) => [e.kind, e.text, e.data.calls.map((c) => c.tool)])).toEqual([["verified", "The quest is active; the inventory holds no datapad.", ["inventory"]]]);
    // an approval of one call has no plan
    const single = waiting.find((a) => a.tool === "grant");
    expect(single).toBeDefined();
    expect(single && "plan" in single).toBe(false);
  });

  it("lets a person add a note and close a ticket, under the same rules as an agent", async () => {
    const { get, post, said, id, store } = await start();
    expect((await post(`tickets/${id}/note`, { text: "She sold it herself." })).status).toBe(200);
    expect(said).toEqual(["She sold it herself."]);
    expect((await store.ticketEntries(id)).at(-1)).toMatchObject({ kind: "note", who: "operator", text: "She sold it herself." });
    const empty = await post(`tickets/${id}/note`, { text: " " });
    expect([empty.status, ((await empty.json()) as { error: string }).error]).toEqual([400, "text: the note, 1 to 2000 characters"]);
    expect((await post("tickets/4242/note", { text: "x" })).status).toBe(404);
    // not closed as fixed before the player was asked: the page shows why
    const fixed = await post(`tickets/${id}/close`, { as: "fixed", summary: "Given back." });
    expect(fixed.status).toBe(400);
    expect(((await fixed.json()) as { error: string }).error).toMatch(/cannot be closed as fixed before the player was asked/);
    const closed = await post(`tickets/${id}/close`, { as: "not_a_fault", summary: "She sold the datapad herself. Nothing was changed." });
    expect(closed.status).toBe(200);
    expect(await closed.json()).toMatchObject({ id, state: "closed", closedAs: "not_a_fault", summary: "She sold the datapad herself. Nothing was changed." });
    expect(((await (await get("tickets")).json()) as { tickets: Json[] }).tickets).toEqual([]);
    expect((await post(`tickets/${id}/reopen`)).status).toBe(405);
  });

  it("with the operator's actions off it shows the tickets and changes none", async () => {
    const { get, post, id } = await start(false);
    expect(((await (await get("tickets")).json()) as { actions: boolean }).actions).toBe(false);
    expect((await (await get(`tickets/${id}`)).json()) as Json).toMatchObject({ actions: false, decide: false });
    expect((await post(`tickets/${id}/note`, { text: "x" })).status).toBe(403);
    expect((await post(`tickets/${id}/close`, { as: "cannot_fix", summary: "x" })).status).toBe(403);
  });
});
