// Two calls of one ticket side by side (#410): each reads the ticket, each decides its move from what it read, and only the
// first write of the two is kept. On a SQLite file and, with TEST_DATABASE_URL, on PostgreSQL, where the service's
// connections really run side by side.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { asPerson, type Approvals } from "../../packages/core/approvals.js";
import type { McpOptions } from "../../packages/core/mcp.js";
import { openStore, type Store } from "../../packages/core/store.js";
import { textResult, type ToolDefinition } from "../../packages/core/tool.js";
import { openDesk } from "./tickets.js";

const AT = "2026-12-17T12:00:00.000Z";

/**
 * The store, with the first `n` reads of a ticket held until all `n` were made: every call has read the ticket before
 * any of them writes. `hold`: a write of the ticket that waits for something else first.
 */
function together(store: Store, n: number, hold?: (change: Record<string, unknown>) => Promise<void> | undefined): Store {
  let left = n;
  const waiting: Array<() => void> = [];
  return new Proxy(store, {
    get(target, key) {
      const v: unknown = Reflect.get(target, key);
      if (typeof v !== "function") return v;
      const fn = v as (...a: unknown[]) => Promise<unknown>;
      if (key === "getTicket") {
        return async (...a: unknown[]) => {
          const read = await fn.apply(target, a);
          if (left > 0) {
            left -= 1;
            await new Promise<void>((go) => {
              waiting.push(go);
              if (left === 0) for (const w of waiting) w();
            });
          }
          return read;
        };
      }
      if (key === "updateTicket" && hold) {
        return async (...a: unknown[]) => {
          await hold(a[1] as Record<string, unknown>);
          return fn.apply(target, a);
        };
      }
      return fn.bind(target);
    },
  });
}

function races(label: string, open: () => Promise<Store>) {
  describe(`two calls of one ticket side by side, ${label} (#410)`, () => {
    let given = 0;
    const GIFT: ToolDefinition = {
      name: "gift",
      description: "Gives a made-up item to a character.",
      parameters: { type: "object", additionalProperties: false, required: ["player"], properties: { player: { type: "string" } } },
      execute: () => {
        given += 1;
        return textResult("given");
      },
    };
    const view: McpOptions = { name: "test", version: "0.0.0", instructions: "", role: "developer", tools: [GIFT] };
    const approvals = { ask: () => Promise.reject(new Error("nobody is asked in these tests")) } as unknown as Pick<Approvals, "ask">;
    const deskOn = (store: Store) => openDesk({}, { store: async () => store, approvals, view: () => view });
    const ticket = async (s: Store, words: string) => s.addTicket({ player: "kira", words, role: "support", client: "test" }, AT);
    const close = { action: "close", closed_as: "cannot_fix", text: "It cannot be put right here." };
    const verify = { action: "verify", unverified: true, text: "What the player says cannot be read." };

    for (const from of ["raised", "verified"] as const) {
      it(`a close and a verify of one ${from} ticket: one is written, the other is refused with what the ticket is now`, async () => {
        const s = await open();
        const t = await ticket(s, `a close and a verify of a ${from} ticket`);
        if (from === "verified") expect(await s.updateTicket(t.id, { state: "verified", verified: "unverified" }, AT)).toBe(true);
        const desk = deskOn(together(s, 2));
        const [closed, verified] = await Promise.allSettled([desk.run({ ...close, ticket: t.id }), desk.run({ ...verify, ticket: t.id })]);
        const won = [closed, verified].filter((r) => r.status === "fulfilled");
        const lost = [closed, verified].filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(won).toHaveLength(1);
        expect(lost).toHaveLength(1);
        expect((lost[0]?.reason as Error).message).toMatch(new RegExp(`^ticket ${t.id} was changed by another call while this one ran: it is (closed as cannot fix|verified) now, and nothing of this was written\\. Read it \\(action=read ticket=${t.id}\\)`));
        const after = await s.getTicket(t.id);
        // never both: a ticket closed has no other state, and one that is not closed has no closed_as
        if (closed.status === "fulfilled") expect(after).toMatchObject({ state: "closed", closedAs: "cannot_fix" });
        else expect(after).toMatchObject({ state: "verified", verified: "unverified" });
        if (after?.state !== "closed") expect(after?.closedAs).toBeUndefined();
        // the timeline holds the one that was written
        expect((await s.ticketEntries(t.id)).filter((e) => e.kind === "closed" || e.kind === "unverified")).toHaveLength(1);
      });
    }

    it("a verify that read the ticket before a close and writes after it is refused: the ticket stays closed", async () => {
      const s = await open();
      const t = await ticket(s, "the close is written first");
      let closedNow!: () => void;
      const closeWritten = new Promise<void>((go) => (closedNow = go));
      // the verify's write waits until the close is written, as turn 69's did on a deployed server
      const desk = deskOn(together(s, 2, (change) => (change.state === "verified" ? closeWritten : undefined)));
      const verifying = desk.run({ ...verify, ticket: t.id });
      const closing = desk.run({ ...close, ticket: t.id }).finally(() => closedNow());
      await expect(closing).resolves.toMatch(new RegExp(`^ticket ${t.id} closed as cannot fix`));
      await expect(verifying).rejects.toThrow(new RegExp(`^ticket ${t.id} was changed by another call while this one ran: it is closed as cannot fix now, and nothing of this was written`));
      expect(await s.getTicket(t.id)).toMatchObject({ state: "closed", closedAs: "cannot_fix" });
      expect((await deskOn(s).run({ action: "list", status: "open", player: "kira" })).split("\n").some((l) => l.startsWith(`${t.id} `))).toBe(false);
    });

    it("two acts of one approved plan make its call once", async () => {
      const s = await open();
      const t = await ticket(s, "an item to give back");
      await asPerson("operator", () => deskOn(s).run({ ...verify, ticket: t.id }));
      expect(await asPerson("operator", () => deskOn(s).run({ action: "plan", ticket: t.id, text: "Give it back once.", calls: [{ tool: "gift", args: { player: "kira" } }] }))).toContain("is approved, because a person wrote it");
      given = 0;
      const desk = deskOn(together(s, 2));
      const both = await Promise.allSettled([asPerson("operator", () => desk.run({ action: "act", ticket: t.id })), asPerson("operator", () => desk.run({ action: "act", ticket: t.id }))]);
      expect(given).toBe(1);
      expect(both.filter((r) => r.status === "fulfilled" && r.value.startsWith(`ticket ${t.id}: call 1 of 1 ran`))).toHaveLength(1);
      const refused = both.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(refused).toHaveLength(1);
      // the second waits for the first, reads the ticket again, and finds every call made
      expect((refused[0]?.reason as Error).message).toMatch(new RegExp(`^ticket ${t.id} is done: every call of its plan has run`));
      expect(await s.getTicket(t.id)).toMatchObject({ state: "done", step: 1 });
    });

    it("a change written without the version it was read at is written, and every write counts the version up", async () => {
      const s = await open();
      const t = await ticket(s, "versions");
      expect(t.version).toBe(0);
      expect(await s.updateTicket(t.id, { state: "verified", verified: "yes" }, AT, { version: 0 })).toBe(true);
      expect(await s.updateTicket(t.id, { state: "closed", closedAs: "not_a_fault" }, AT, { version: 0 })).toBe(false);
      expect(await s.getTicket(t.id)).toMatchObject({ state: "verified", version: 1 });
      expect(await s.updateTicket(t.id, { summary: "a note" }, AT)).toBe(true);
      expect((await s.getTicket(t.id))?.version).toBe(2);
    });
  });
}

const file = join(mkdtempSync(join(tmpdir(), "tickets-")), "stories.db");
let sqlite: Promise<Store> | undefined;
races("on a SQLite file", () => (sqlite ??= openStore({ file })));
const url = process.env.TEST_DATABASE_URL;
let pg: Promise<Store> | undefined;
if (url) races("on PostgreSQL", () => (pg ??= openStore({ databaseUrl: url })));
else describe.skip("two calls of one ticket side by side on PostgreSQL (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));
