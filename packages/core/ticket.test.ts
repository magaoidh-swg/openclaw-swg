// The rules of a support ticket: which moves are allowed from which state, and the three that
// matter most: no plan before something was verified, nothing done before the plan is approved,
// not closed as fixed before the player was asked. The whole path against the made-up game is in
// drivers/swg-source/story.test.ts.
import { describe, expect, it } from "vitest";
import { callLine, checkCalls, CLOSED_AS, entryData, move, nextStep, PLAN_CALLS_MAX, planKept, planOf, stateText, TICKET_STATES, ticketLine, TicketProblem, ticketText, type Ticket, type TicketEntry, type TicketMove } from "./ticket.ts";

const GRANT = { tool: "nge_grant", args: { player: "kira", kind: "static_item", name: "item_quest_datapad" } };
const WARP = { tool: "nge_player", args: { player: "kira", action: "warp", scene: "tatooine", x: 3500, z: -4800 } };

const ticket = (more: Partial<Ticket> = {}): Ticket => ({ id: 7, opened: "2026-12-16T12:00:00.000Z", updated: "2026-12-16T12:00:00.000Z", player: "kira", words: "I lost my quest datapad", state: "raised", role: "support", client: "openclaw", verified: "no", step: 0, mark: 0, ...more });
/** The ticket after a move, as the service writes it. */
const after = (t: Ticket, m: TicketMove, more: Partial<Ticket> = {}): Ticket => {
  const { plan, approval, asked, fixed, ...change } = move(t, m);
  const next: Ticket = { ...t, ...change, ...more };
  for (const [key, value] of Object.entries({ plan, approval, asked, fixed })) {
    if (value === null) delete (next as unknown as Record<string, unknown>)[key];
    else if (value !== undefined && !(key in more)) (next as unknown as Record<string, unknown>)[key] = value;
  }
  return next;
};
const refused = (t: Ticket, m: TicketMove) => {
  try {
    move(t, m);
  } catch (e) {
    expect(e).toBeInstanceOf(TicketProblem);
    return (e as Error).message;
  }
  return "allowed";
};

describe("a ticket's states", () => {
  it("are raised, verified, planned, approved or refused, done, confirmed, closed; closed as one of four", () => {
    expect([...TICKET_STATES]).toEqual(["raised", "verified", "planned", "approved", "refused", "done", "confirmed", "closed"]);
    expect([...CLOSED_AS]).toEqual(["fixed", "not_a_fault", "cannot_fix", "no_answer"]);
    expect(stateText(ticket({ state: "closed", closedAs: "not_a_fault" }))).toBe("closed as not a fault");
    expect(stateText(ticket({ state: "planned" }))).toBe("planned");
  });

  it("the whole path, in order", () => {
    let t = ticket();
    t = after(t, { what: "verify", unverified: false });
    expect([t.state, t.verified]).toEqual(["verified", "yes"]);
    t = after(t, { what: "plan", calls: 2 }, { plan: JSON.stringify([GRANT, WARP]), approval: 12 });
    expect([t.state, t.step]).toEqual(["planned", 0]);
    t = after(t, { what: "approve" });
    expect(t.state).toBe("approved");
    expect(move(t, { what: "act" })).toEqual({});
    t = after(t, { what: "ran" });
    expect([t.state, t.step]).toEqual(["approved", 1]);
    t = after(t, { what: "ran" });
    expect([t.state, t.step]).toEqual(["done", 2]);
    t = after(t, { what: "ask", at: "2026-12-16T13:00:00.000Z" });
    expect([t.state, t.asked]).toEqual(["done", "2026-12-16T13:00:00.000Z"]);
    t = after(t, { what: "confirm", fixed: true });
    expect([t.state, t.fixed]).toEqual(["confirmed", true]);
    t = after(t, { what: "close", as: "fixed" });
    expect(stateText(t)).toBe("closed as fixed");
  });

  it("nothing more is done on a closed ticket", () => {
    const closed = ticket({ state: "closed", closedAs: "fixed", verified: "yes", asked: "x", fixed: true });
    const moves: TicketMove[] = [{ what: "verify", unverified: false }, { what: "plan", calls: 1 }, { what: "approve" }, { what: "refuse" }, { what: "expire" }, { what: "act" }, { what: "ran" }, { what: "ask", at: "x" }, { what: "confirm", fixed: true }, { what: "close", as: "cannot_fix" }];
    for (const m of moves) expect(refused(closed, m), m.what).toMatch(/^ticket 7 is closed as fixed: nothing more is done on it/);
  });
});

describe("a plan cannot be made before something was verified", () => {
  it("is refused on a ticket that was only raised", () => {
    expect(refused(ticket(), { what: "plan", calls: 1 })).toMatch(/^ticket 7 is raised: nothing was verified yet\. Read the player's state first and record what you found \(action=verify\), or say that it could not be verified and why/);
  });

  it("is allowed after a verification, and after the ticket says explicitly that it could not be verified", () => {
    const verified = after(ticket(), { what: "verify", unverified: false });
    expect(move(verified, { what: "plan", calls: 1 })).toMatchObject({ state: "planned", step: 0 });
    const unverified = after(ticket(), { what: "verify", unverified: true });
    expect([unverified.state, unverified.verified]).toEqual(["verified", "unverified"]);
    expect(move(unverified, { what: "plan", calls: 1 })).toMatchObject({ state: "planned" });
  });

  it("needs a call, and is not written twice while one waits", () => {
    const verified = ticket({ state: "verified", verified: "yes" });
    expect(refused(verified, { what: "plan", calls: 0 })).toBe("a plan needs at least one call");
    expect(refused(ticket({ state: "planned", verified: "yes", approval: 12 }), { what: "plan", calls: 1 })).toMatch(/a plan already waits for a person \(approval 12\)/);
    // a refused plan, a plan that is being carried out, a fix the player says did not work: a new plan can be written
    for (const t of [ticket({ state: "refused", verified: "yes" }), ticket({ state: "approved", verified: "yes" }), ticket({ state: "done", verified: "yes" }), ticket({ state: "confirmed", verified: "yes", asked: "x", fixed: false })]) {
      expect(move(t, { what: "plan", calls: 1 }), t.state).toMatchObject({ state: "planned", step: 0, asked: null, fixed: null });
    }
    expect(refused(ticket({ state: "confirmed", verified: "yes", asked: "x", fixed: true }), { what: "plan", calls: 1 })).toMatch(/the player says it is fixed/);
  });
});

describe("nothing can be done before the plan is approved", () => {
  const plan = JSON.stringify([GRANT]);

  it("act is refused while the plan waits, after it was refused, and with no plan at all", () => {
    expect(refused(ticket({ state: "planned", verified: "yes", plan, approval: 12 }), { what: "act" })).toMatch(/^ticket 7 is planned: its plan waits for a person \(approval 12\), and nothing is done before it is approved/);
    expect(refused(ticket({ state: "refused", verified: "yes", plan, approval: 12 }), { what: "act" })).toMatch(/its plan was refused, so nothing of it is done/);
    expect(refused(ticket(), { what: "act" })).toMatch(/^ticket 7 is raised: it has no approved plan/);
    expect(refused(ticket({ state: "verified", verified: "yes" }), { what: "act" })).toMatch(/it has no approved plan/);
    expect(refused(ticket({ state: "verified", verified: "yes" }), { what: "ran" })).toMatch(/it has no approved plan/);
  });

  it("only a waiting plan is approved, refused or expires", () => {
    const waiting = ticket({ state: "planned", verified: "yes", plan, approval: 12 });
    expect(move(waiting, { what: "approve" })).toEqual({ state: "approved" });
    expect(move(waiting, { what: "refuse" })).toEqual({ state: "refused" });
    // nobody decided in time: the ticket is back where a plan can be written
    expect(move(waiting, { what: "expire" })).toEqual({ state: "verified", plan: null, approval: null });
    for (const m of [{ what: "approve" }, { what: "refuse" }, { what: "expire" }] as TicketMove[]) expect(refused(ticket({ state: "verified", verified: "yes" }), m)).toMatch(/no plan of it waits for a decision/);
  });

  it("the plan's calls run in order, and no more than the plan has", () => {
    const t = ticket({ state: "approved", verified: "yes", plan, approval: 12 });
    expect(move(t, { what: "ran" })).toEqual({ step: 1, state: "done" });
    expect(refused({ ...t, state: "done", step: 1 }, { what: "act" })).toMatch(/every call of its plan has run\. Nothing else is done without a new plan/);
    expect(refused({ ...t, step: 1 }, { what: "act" })).toMatch(/every call of its plan has run/);
  });

  it("a verification is not recorded over a plan that waits or runs; after the fix it leaves the ticket done", () => {
    expect(refused(ticket({ state: "planned", verified: "yes", approval: 12 }), { what: "verify", unverified: false })).toMatch(/its plan waits for a person/);
    expect(refused(ticket({ state: "approved", verified: "yes" }), { what: "verify", unverified: false })).toMatch(/its approved plan is being carried out/);
    expect(move(ticket({ state: "done", verified: "yes" }), { what: "verify", unverified: false })).toEqual({});
    expect(move(ticket({ state: "refused", verified: "yes" }), { what: "verify", unverified: false })).toEqual({ state: "verified", verified: "yes" });
  });
});

describe("a ticket cannot be closed as fixed before the player was asked", () => {
  const done = ticket({ state: "done", verified: "yes", plan: JSON.stringify([GRANT]), approval: 12, step: 1 });

  it("fixed needs the question and the player's yes", () => {
    expect(refused(done, { what: "close", as: "fixed" })).toMatch(/^ticket 7 is done: it cannot be closed as fixed before the player was asked whether it is/);
    const asked = { ...done, asked: "2026-12-16T13:00:00.000Z" };
    expect(refused(asked, { what: "close", as: "fixed" })).toMatch(/the player was asked and has not answered\. Record their answer \(action=confirm\), or close it with closed_as=no_answer/);
    expect(refused({ ...asked, state: "confirmed", fixed: false }, { what: "close", as: "fixed" })).toMatch(/the player said it is not fixed, so it cannot be closed as fixed/);
    expect(move({ ...asked, state: "confirmed", fixed: true }, { what: "close", as: "fixed" })).toEqual({ state: "closed", closedAs: "fixed" });
    // a ticket on which nothing was ever done is not "fixed" either
    expect(refused(ticket(), { what: "close", as: "fixed" })).toMatch(/before the player was asked/);
  });

  it("every other ending is open from any state", () => {
    for (const state of TICKET_STATES.filter((s) => s !== "closed")) {
      for (const as of ["not_a_fault", "cannot_fix", "no_answer"] as const) expect(move(ticket({ state }), { what: "close", as })).toEqual({ state: "closed", closedAs: as });
    }
  });

  it("the player is asked after the plan's calls have run, and answers after being asked", () => {
    expect(refused(ticket({ state: "approved", verified: "yes" }), { what: "ask", at: "x" })).toMatch(/its plan has calls that have not run yet/);
    expect(refused(ticket({ state: "verified", verified: "yes" }), { what: "ask", at: "x" })).toMatch(/the player is asked whether it is fixed after a plan's calls have run/);
    expect(refused(done, { what: "confirm", fixed: true })).toMatch(/the player was not asked whether it is fixed\. Ask first/);
    const asked = { ...done, asked: "x" };
    expect(move(asked, { what: "confirm", fixed: false })).toEqual({ state: "confirmed", fixed: false });
    // "no" opens the way back: verify again, or a new plan
    expect(move({ ...asked, state: "confirmed", fixed: false }, { what: "verify", unverified: false })).toEqual({ state: "verified", verified: "yes" });
    expect(refused({ ...asked, state: "confirmed", fixed: true }, { what: "verify", unverified: false })).toMatch(/the player says it is fixed\. Close it/);
    // asking again clears an earlier answer
    expect(move({ ...asked, fixed: false }, { what: "ask", at: "y" })).toEqual({ asked: "y", fixed: null });
  });
});

describe("a plan's calls as data", () => {
  it("are a list of tool names with arguments", () => {
    expect(checkCalls([GRANT, { tool: "nge_quest" }])).toEqual([GRANT, { tool: "nge_quest", args: {} }]);
    for (const bad of [undefined, [], "nge_grant", Array.from({ length: PLAN_CALLS_MAX + 1 }, () => GRANT)]) expect(() => checkCalls(bad)).toThrow(/^calls: the exact tool calls of the fix, in order, 1 to 8/);
    expect(() => checkCalls([{ args: {} }])).toThrow(/^call 1 names no tool/);
    expect(() => checkCalls([GRANT, { tool: "nge_grant", args: [1] }])).toThrow("call 2 (nge_grant): args must be an object of the tool's arguments");
    expect(() => checkCalls([GRANT, null])).toThrow(/^call 2 names no tool/);
  });

  it("read as one line each", () => {
    expect(callLine(GRANT)).toBe("nge_grant player=kira kind=static_item name=item_quest_datapad");
    expect(callLine(WARP)).toBe("nge_player player=kira action=warp scene=tatooine x=3500 z=-4800");
    expect(callLine({ tool: "nge_tell", args: { to: "kira", text: "It is back." } })).toBe('nge_tell to=kira text="It is back."');
    expect(planOf(ticket({ plan: JSON.stringify([GRANT]) }))).toEqual([GRANT]);
    expect(planOf(ticket())).toEqual([]);
    expect(planOf(ticket({ plan: "{not json" }))).toEqual([]);
  });

  it("an approval is a plan's when its tool is the ticket tool and its arguments are a ticket and calls", () => {
    expect(planKept("nge_ticket", JSON.stringify({ ticket: 7, calls: [GRANT] }))).toEqual({ ticket: 7, calls: [GRANT] });
    // one call that happens to have such arguments is not a plan, and neither is a ticket call without them
    expect(planKept("nge_grant", JSON.stringify({ ticket: 7, calls: [GRANT] }))).toBeUndefined();
    expect(planKept("nge_ticket", JSON.stringify({ action: "close", ticket: 7 }))).toBeUndefined();
    expect(planKept("nge_ticket", JSON.stringify({ ticket: "7", calls: [] }))).toBeUndefined();
    expect(planKept("nge_ticket", "{not json")).toBeUndefined();
    expect(planKept("nge_ticket", "null")).toBeUndefined();
  });
});

describe("a ticket as an agent reads it", () => {
  it("says what comes next in every state", () => {
    expect(nextStep(ticket())).toMatch(/^Next: verify by reading/);
    expect(nextStep(ticket({ state: "verified" }))).toMatch(/write the plan: nge_ticket action=plan ticket=7/);
    expect(nextStep(ticket({ state: "planned", approval: 12 }))).toMatch(/^Next: wait\. A person decides the plan \(approval 12\)/);
    expect(nextStep(ticket({ state: "approved", plan: JSON.stringify([GRANT, WARP]), step: 1 }))).toBe("Next: nge_ticket action=act ticket=7 runs call 2 of 2, exactly as planned.");
    expect(nextStep(ticket({ state: "refused" }))).toMatch(/tell the player it was not approved/);
    expect(nextStep(ticket({ state: "done" }))).toMatch(/then ask the player: nge_ticket action=ask ticket=7/);
    expect(nextStep(ticket({ state: "done", asked: "x" }))).toMatch(/Their answer is their next tell to you: nge_ticket action=confirm ticket=7/);
    expect(nextStep(ticket({ state: "confirmed", fixed: true }))).toMatch(/close it: nge_ticket action=close ticket=7 closed_as=fixed/);
    expect(nextStep(ticket({ state: "confirmed", fixed: false }))).toMatch(/the player says it is not fixed/);
    expect(nextStep(ticket({ state: "closed", closedAs: "fixed" }))).toBe("It is closed: nothing more is done on it.");
  });

  it("is a complete record: their words, what was read, the plan, who approved, what ran, their answer, the summary", () => {
    const at = (m: number) => `2026-12-16T12:${String(m).padStart(2, "0")}:00.000Z`;
    const entry = (n: number, kind: string, who: string, text: string, data?: unknown): TicketEntry => ({ n, ticket: 7, ts: at(n), kind, who, text, ...(data !== undefined ? { data: JSON.stringify(data) } : {}) });
    const entries = [
      entry(1, "raised", "support", "I lost my quest datapad"),
      entry(2, "verified", "support", "The quest is active; the inventory holds no datapad.", { calls: [{ ts: at(1), tool: "nge_inventory", args: '{"player":"kira"}', ok: true, result: "12 items\nno datapad" }] }),
      entry(3, "plan", "support", "Give the datapad back, once.", { calls: [GRANT], approval: 12 }),
      entry(4, "approved", "operator", "approval 12", { approval: 12 }),
      entry(5, "call", "support", callLine(GRANT), { step: 1, of: 1, ok: true, result: "accepted: static_item x1 to kira" }),
      entry(6, "asked", "support", "Is it fixed?"),
      entry(7, "confirmed", "support", "yes, thanks", { fixed: true }),
      entry(8, "note", "operator", "Seen."),
      entry(9, "closed", "support", "The datapad was lost and given back once.", { as: "fixed" }),
    ];
    const text = ticketText(ticket({ state: "closed", closedAs: "fixed" }), entries);
    expect(text.split("\n")).toEqual([
      "ticket 7 (closed as fixed) for kira, opened 2026-12-16T12:00:00.000Z by support/openclaw",
      'They said: "I lost my quest datapad"',
      "Timeline:",
      `  ${at(1)} raised by support`,
      `  ${at(2)} verified by support: The quest is active; the inventory holds no datapad.`,
      '      read: nge_inventory {"player":"kira"} ok: 12 items',
      `  ${at(3)} plan by support: Give the datapad back, once.`,
      "      1. nge_grant player=kira kind=static_item name=item_quest_datapad",
      `  ${at(4)} approved by operator: approval 12`,
      `  ${at(5)} call 1 of 1 ran: nge_grant player=kira kind=static_item name=item_quest_datapad`,
      "      answered: accepted: static_item x1 to kira",
      `  ${at(6)} the player was asked by support: "Is it fixed?"`,
      `  ${at(7)} the player says it is fixed: "yes, thanks"`,
      `  ${at(8)} note by operator: Seen.`,
      `  ${at(9)} closed as fixed by support: The datapad was lost and given back once.`,
      "It is closed: nothing more is done on it.",
    ]);
    expect(ticketText(ticket(), [entry(2, "unverified", "support", "No log of a trade is kept.", { calls: [] })])).toContain("NOT verified by support: No log of a trade is kept.");
    expect(ticketLine(ticket({ state: "done", asked: "x" }))).toBe('7 done (the player was asked), kira, opened 2026-12-16T12:00:00.000Z: "I lost my quest datapad"');
    expect(entryData({ data: "[1]" })).toEqual({});
    expect(entryData({})).toEqual({});
  });
});
