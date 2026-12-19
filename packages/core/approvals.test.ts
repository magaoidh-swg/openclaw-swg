// Approvals: what the store keeps of a call that waits for a person (on SQLite and on PostgreSQL),
// who a risky call stops for, and the way from parked to done, refused or expired. No game here:
// drivers/swg-source/approvals.test.ts plays it against the made-up game.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, onTestFinished } from "vitest";
import { APPROVALS_WAITING_MAX, ApprovalProblem, approvalText, asPerson, asService, callerNow, createApprovals, NeedsApproval, needsApproval, needsPerson, type Approvals } from "./approvals.ts";
import { runTool, type McpOptions } from "./mcp.ts";
import { openStore, type Approval, type ApprovalTx, type Store } from "./store.ts";
import { textResult, type ToolDefinition } from "./tool.ts";

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const T0 = Date.parse("2026-12-16T12:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

function kept(name: string, open: () => Promise<Store>, reopen?: () => Promise<Store>) {
  describe(`approvals in the ${name}`, () => {
    const stores: Store[] = [];
    const get = async (again = false) => {
      const s = await (again && reopen ? reopen() : open());
      stores.push(s);
      return s;
    };
    afterAll(async () => {
      for (const s of stores) await s.close().catch(() => undefined);
    });
    // a role of this run's own, so a database that is reused does not mix runs
    const role = `gm${run}`;
    const ask = (s: Store, args: string, expires = at(24 * 60)) => s.addApproval({ role, client: "test-client", tool: "grant", args, reason: "5000000 credits is above the cap", expires }, at(0));

    it("keeps a waiting call with a number, who asked, and its arguments as they were sent", async () => {
      const s = await get();
      const args = JSON.stringify({ player: "kira", kind: "credits", count: 5_000_000, note: "x".repeat(6000) });
      const a = await ask(s, args);
      expect(a).toMatchObject({ role, client: "test-client", tool: "grant", args, reason: "5000000 credits is above the cap", state: "waiting", created: at(0), expires: at(24 * 60) });
      expect(Number.isInteger(a.id) && a.id > 0).toBe(true);
      expect(a.decidedBy).toBeUndefined();
      const b = await ask(s, "{}");
      expect(b.id).toBeGreaterThan(a.id);
      expect(await s.getApproval(a.id)).toEqual(a);
      expect(await s.getApproval(999_999_999)).toBeUndefined();
      expect(await s.getApproval(1.5)).toBeUndefined();
      expect((await s.approvals({ role })).map((x) => x.id)).toEqual([b.id, a.id]);
      expect((await s.approvals({ role, states: ["done", "refused"] })).length).toBe(0);
      expect((await s.heads()).approval).not.toBe("");
    });

    it("lists what ran without asking (migration 23) apart from what a person decided, since a time", async () => {
      const s = await get();
      const base = { role: `${role}u`, client: "c", tool: "world", args: '{"action":"place"}', reason: "r", expires: at(0) };
      await s.addApproval(base, at(-60 * 24), { state: "done", by: "the gamemaster mode's autonomy", result: "ok", how: "autonomy" });
      await s.addApproval(base, at(1), { state: "failed", by: "the gamemaster mode's autonomy", result: "no", how: "autonomy" });
      await s.addApproval(base, at(2), { state: "done", by: "operator", result: "ok" });
      await s.addApproval(base, at(3));
      expect((await s.approvals({ role: base.role, unasked: true })).map((a) => `${a.created} ${a.state} ${a.how}`)).toEqual([`${at(1)} failed autonomy`, `${at(-60 * 24)} done autonomy`]);
      expect((await s.approvals({ role: base.role, unasked: true, since: at(0) })).map((a) => a.created)).toEqual([at(1)]);
      expect((await s.approvals({ role: base.role, unasked: false })).map((a) => `${a.created} ${a.how ?? "-"}`)).toEqual([`${at(3)} -`, `${at(2)} -`]);
    });

    it("a waiting approval the rules no longer ask for is closed by the service with why, once, and never after a decision", async () => {
      const s = await get();
      const a = await ask(s, '{"n":"closed"}');
      expect(await s.closeApproval(a.id, "the service", "the rules in force changed", at(3))).toBe(true);
      expect(await s.getApproval(a.id)).toMatchObject({ state: "expired", decidedBy: "the service", decidedAt: at(3), result: "the rules in force changed", updated: at(3) });
      expect(await s.closeApproval(a.id, "the service", "again", at(4))).toBe(false);
      expect(await s.decideApproval(a.id, "approved", "operator", at(5))).toBe(false);
      const b = await ask(s, '{"n":"decided"}');
      await s.decideApproval(b.id, "approved", "operator", at(5));
      expect(await s.closeApproval(b.id, "the service", "too late", at(6))).toBe(false);
      expect((await s.getApproval(b.id))?.state).toBe("approved");
    });

    it("is decided once: the second decision changes nothing", async () => {
      const s = await get();
      const a = await ask(s, '{"n":1}');
      expect(await s.decideApproval(a.id, "approved", "operator", at(5))).toBe(true);
      expect(await s.decideApproval(a.id, "refused", "someone else", at(6))).toBe(false);
      expect(await s.decideApproval(a.id, "approved", "someone else", at(6))).toBe(false);
      expect(await s.getApproval(a.id)).toMatchObject({ state: "approved", decidedBy: "operator", decidedAt: at(5) });
      await s.finishApproval(a.id, "done", "grant accepted", at(7));
      expect(await s.getApproval(a.id)).toMatchObject({ state: "done", result: "grant accepted", decidedBy: "operator", updated: at(7) });
      // an end is written once
      await s.finishApproval(a.id, "failed", "later", at(8));
      expect((await s.getApproval(a.id))?.state).toBe("done");

      const b = await ask(s, '{"n":2}');
      expect(await s.decideApproval(b.id, "refused", "operator", at(9), "not for a stranger")).toBe(true);
      expect(await s.getApproval(b.id)).toMatchObject({ state: "refused", result: "not for a stranger" });
      // a refused call cannot be finished as if it had run
      await s.finishApproval(b.id, "done", "ran anyway", at(10));
      expect(await s.getApproval(b.id)).toMatchObject({ state: "refused", result: "not for a stranger" });
    });

    it("expires what waited too long, marks an interrupted run failed, and records a person's own call", async () => {
      const s = await get();
      const short = await ask(s, '{"n":3}', at(60));
      const long = await ask(s, '{"n":4}', at(48 * 60));
      await s.expireApprovals(at(59));
      expect((await s.getApproval(short.id))?.state).toBe("waiting");
      expect(await s.expireApprovals(at(60))).toBeGreaterThanOrEqual(1);
      expect((await s.getApproval(short.id))?.state).toBe("expired");
      expect((await s.getApproval(long.id))?.state).toBe("waiting");
      expect(await s.decideApproval(short.id, "approved", "operator", at(61))).toBe(false);

      await s.decideApproval(long.id, "approved", "operator", at(62));
      expect(await s.failInterruptedApprovals(at(63), "the service stopped")).toBeGreaterThanOrEqual(1);
      expect(await s.getApproval(long.id)).toMatchObject({ state: "failed", result: "the service stopped" });

      const own = await s.addApproval({ role: "operator", client: "web", tool: "stop", args: "{}", reason: "the stop switch", expires: at(0) }, at(0), { state: "done", by: "operator", result: "stopped" });
      expect(own).toMatchObject({ state: "done", decidedBy: "operator", decidedAt: at(0), result: "stopped" });
    });

    if (reopen) {
      it("is still waiting after the store is opened again", async () => {
        const s = await get();
        const a = await ask(s, '{"n":5}');
        const again = await get(true);
        expect(await again.getApproval(a.id)).toEqual(a);
        expect((await again.approvals({ role, states: ["waiting"] })).some((x) => x.id === a.id)).toBe(true);
      });
    }
  });
}

const file = join(mkdtempSync(join(tmpdir(), "approvals-")), "stories.db");
kept("SQLite file", () => openStore({ file }), () => openStore({ file }));
const url = process.env.TEST_DATABASE_URL;
if (url) kept("PostgreSQL database", () => openStore({ databaseUrl: url }), () => openStore({ databaseUrl: url }));
else describe.skip("approvals in the PostgreSQL database (set TEST_DATABASE_URL)", () => it("is skipped", () => undefined));

describe("who a risky action stops for", () => {
  it("stops when nobody is known to be behind the call, and for an agent", () => {
    expect(() => needsApproval("a large grant")).toThrow(NeedsApproval);
    expect(() => needsApproval("a large grant")).toThrow(/needs a person's approval: a large grant/);
  });

  it("goes on for a person, and for the service doing what was approved before", async () => {
    expect(asPerson("operator", () => needsApproval("x"))).toBeUndefined();
    expect(asService(() => needsApproval("x"))).toBeUndefined();
    // the caller is still known after an await, and the service is nobody's caller
    await asPerson("operator", async () => {
      await new Promise((r) => setTimeout(r, 1));
      needsApproval("later");
      expect(callerNow()).toMatchObject({ person: "operator", passed: ["later"] });
      expect(asService(() => callerNow())).toBeUndefined();
    });
    expect(callerNow()).toBeUndefined();
  });
});

describe("from parked to done, refused or expired", () => {
  // a tool with one risky action, and a count of how often the "game" was reached
  async function setup(policy: "none" | "risky" | "all" = "risky") {
    const store = await openStore({});
    let now = T0;
    const reached: Array<Record<string, unknown>> = [];
    const seen: Array<Record<string, unknown>> = [];
    const give: ToolDefinition = {
      name: "give",
      description: "Gives credits.",
      parameters: { type: "object", properties: {} },
      execute: (_id, p) => {
        if (Number(p.count) > 100) needsApproval(`${String(p.count)} credits is above the cap of 100`);
        if (p.count === 13) return textResult("error: unlucky");
        reached.push(p);
        return textResult(`gave ${String(p.count)}`);
      },
    };
    const look: ToolDefinition = { name: "look", description: "Reads.", parameters: { type: "object", properties: {} }, execute: () => textResult("looked") };
    let approvals: Approvals | undefined;
    const options: McpOptions = {
      name: "test",
      version: "0.0.0",
      instructions: "",
      tools: [give, look],
      onCall: (c) => seen.push(c),
      approvals: {
        policy: () => policy,
        changes: (tool) => tool === "give",
        park: (call, reason) => (approvals as Approvals).park(call, reason),
        ranByPerson: (call, person, reasons, result) => (approvals as Approvals).ranByPerson(call, person, reasons, result),
      },
    };
    approvals = createApprovals({
      store: async () => store,
      policy: () => policy,
      hours: () => 24,
      now: () => now,
      run: (a, by) => runTool(options, a.tool, JSON.parse(a.args) as Record<string, unknown>, { id: `approval-${a.id}`, client: a.client, role: a.role, person: by, approval: a.id }),
    });
    const agent = (name: string, args: Record<string, unknown>) => runTool(options, name, args, { id: "1", client: "an-agent" });
    const id = (text: string) => Number(/waiting for approval (\d+)/.exec(text)?.[1]);
    return { store, approvals, options, agent, id, reached, seen, advance: (ms: number) => (now += ms) };
  }

  it("parks an agent's risky call: nothing runs, and the agent is told its number and what to do", async () => {
    const { store, agent, id, reached, seen } = await setup();
    expect((await agent("give", { count: 50 })).text).toBe("gave 50");
    const parked = await agent("give", { count: 5000, player: "kira" });
    expect(parked.isError).toBe(false);
    expect(parked.text).toMatch(/^waiting for approval \d+: a person has to approve this in the web application \(Approvals\)/);
    expect(parked.text).toContain("Why: 5000 credits is above the cap of 100.");
    expect(parked.text).toContain("Tell the player that a person is being asked");
    expect(parked.text).toContain(`approval action=read id=${id(parked.text)}`);
    expect(reached).toEqual([{ count: 50 }]);
    expect(await store.getApproval(id(parked.text))).toMatchObject({ state: "waiting", role: "gm", client: "an-agent", tool: "give", args: '{"count":5000,"player":"kira"}', expires: at(24 * 60) });
    // the ask is in the activity log like any call
    expect(seen[1]).toMatchObject({ tool: "give", role: "gm", isError: false });
    expect(String(seen[1]?.result)).toContain("waiting for approval");
    // an argument that claims a yes changes nothing
    expect((await agent("give", { count: 5000, confirmed_by_owner: true })).text).toContain("waiting for approval");
    expect(reached).toHaveLength(1);
  });

  it("asking for the same call again is the same approval, and there is a limit to how many wait", async () => {
    const { store, agent, id } = await setup();
    const first = id((await agent("give", { count: 5000 })).text);
    expect(id((await agent("give", { count: 5000 })).text)).toBe(first);
    expect(id((await agent("give", { count: 5001 })).text)).not.toBe(first);
    for (let n = 2; n < APPROVALS_WAITING_MAX; n++) await agent("give", { count: 6000 + n });
    expect(await store.approvals({ states: ["waiting"], limit: 500 })).toHaveLength(APPROVALS_WAITING_MAX);
    const full = await agent("give", { count: 9999 });
    expect(full.isError).toBe(true);
    expect(full.text).toMatch(/^error: this needs a person's approval .* 50 approvals of yours are waiting already/);
  });

  it("approving runs it once, with the parked arguments, as the role that asked, and says who approved", async () => {
    const { store, approvals, agent, id, reached, seen } = await setup();
    const n = id((await agent("give", { count: 5000, player: "kira" })).text);
    const done = await approvals.approve(n, "operator");
    expect(done).toMatchObject({ id: n, state: "done", decidedBy: "operator", result: "gave 5000" });
    expect(reached).toEqual([{ count: 5000, player: "kira" }]);
    expect(seen.at(-1)).toMatchObject({ tool: "give", args: { count: 5000, player: "kira" }, role: "gm", client: "an-agent", person: "operator", approval: n, result: "gave 5000" });
    // not twice: not by a second click, not by refusing afterwards
    await expect(approvals.approve(n, "operator")).rejects.toThrow(ApprovalProblem);
    await expect(approvals.approve(n, "operator")).rejects.toThrow(/is done, not waiting/);
    await expect(approvals.refuse(n, "operator")).rejects.toThrow(/is done, not waiting/);
    expect(reached).toHaveLength(1);
    expect((await store.approvals({ states: ["waiting"] })).length).toBe(0);
    expect(approvalText(done)).toContain(`approval ${n}: done.`);
    expect(approvalText(done)).toContain("Approved by operator");
    await expect(approvals.approve(424242, "operator")).rejects.toThrow(/no approval 424242/);
  });

  it("an approved call that the tool refuses is failed, with what it answered", async () => {
    const { approvals, store, agent, id } = await setup("all");
    // under the policy `all`, a call that changes something is parked before the tool sees it
    const parked = await agent("give", { count: 13 });
    expect(parked.text).toContain("Why: it changes something, and a person approves every change this role makes.");
    expect((await agent("look", {})).text).toBe("looked");
    const failed = await approvals.approve(id(parked.text), "operator");
    expect(failed).toMatchObject({ state: "failed", result: "error: unlucky" });
    expect((await store.getApproval(failed.id))?.state).toBe("failed");
  });

  it("refusing never runs it, and an expired approval cannot be approved", async () => {
    const { approvals, agent, id, reached, advance } = await setup();
    const n = id((await agent("give", { count: 5000 })).text);
    const refused = await approvals.refuse(n, "operator", "  a stranger asked for it  ");
    expect(refused).toMatchObject({ state: "refused", decidedBy: "operator", result: "a stranger asked for it" });
    await expect(approvals.approve(n, "operator")).rejects.toThrow(/is refused, not waiting/);
    expect(approvalText(refused)).toContain("It was not done and will not be.");

    const late = id((await agent("give", { count: 7000 })).text);
    advance(24 * 60 * 60 * 1000 - 1);
    expect((await approvals.get(late))?.state).toBe("waiting");
    advance(1);
    expect((await approvals.get(late))?.state).toBe("expired");
    await expect(approvals.approve(late, "operator")).rejects.toThrow(/is expired, not waiting/);
    expect(reached).toEqual([]);
    // asked again after it expired, it is a new approval
    expect(id((await agent("give", { count: 7000 })).text)).toBeGreaterThan(late);
  });

  it("a person's own call runs at once and is kept as approved by them", async () => {
    const { store, options, reached, seen } = await setup();
    const out = await runTool(options, "give", { count: 5000 }, { id: "web-1", client: "web", role: "operator", person: "operator" });
    expect(out.text).toBe("gave 5000");
    expect(reached).toEqual([{ count: 5000 }]);
    const [own] = await store.approvals({});
    expect(own).toMatchObject({ role: "operator", client: "web", tool: "give", args: '{"count":5000}', reason: "5000 credits is above the cap of 100", state: "done", decidedBy: "operator", result: "gave 5000" });
    expect(seen.at(-1)).toMatchObject({ role: "operator", person: "operator" });
    // a call of theirs that was not risky is not an approval
    await runTool(options, "give", { count: 5 }, { id: "web-2", client: "web", role: "operator", person: "operator" });
    expect(await store.approvals({})).toHaveLength(1);
    expect(seen.at(-1)?.person).toBeUndefined();
  });

  it("with the policy `none` nothing waits, and without anywhere to keep approvals a risky call is refused", async () => {
    const { agent, reached, options, store } = await setup("none");
    expect((await agent("give", { count: 5000 })).text).toBe("gave 5000");
    expect(reached).toHaveLength(1);
    expect(await store.approvals({})).toEqual([]);
    const bare = await runTool({ ...options, approvals: undefined }, "give", { count: 5000 }, { id: "1", client: "c" });
    expect(bare.text).toBe("error: this needs a person's approval: 5000 credits is above the cap of 100, and this server keeps no approvals");
    expect(reached).toHaveLength(1);
  });

  it("a run that was cut off by a restart is failed and not run again", async () => {
    const { approvals, store, agent, id, reached } = await setup();
    const n = id((await agent("give", { count: 5000 })).text);
    await store.decideApproval(n, "approved", "operator", at(1));
    expect(await approvals.recover()).toBe(1);
    const a = (await store.getApproval(n)) as Approval;
    expect(a.state).toBe("failed");
    expect(a.result).toContain("the service stopped while this call ran");
    await expect(approvals.approve(n, "operator")).rejects.toThrow(/is failed, not waiting/);
    expect(reached).toEqual([]);
  });
});

const backends: Array<[string, () => Promise<Store>]> = [["SQLite", () => openStore({})]];
if (url) backends.push(["PostgreSQL", () => openStore({ databaseUrl: url })]);

describe.each(backends)("a waiting approval when the rules that asked for it change (%s)", (_name, openIt) => {
  let n = 0;
  // a tool whose call needs a person under the Official ruleset's cap, and not under Testing's. A person's approval runs
  // the parked call the way the service does: through runTool, with the person and the approval behind it
  async function setup(wrap?: (store: Store) => Store) {
    const real = await openIt();
    onTestFinished(() => real.close());
    const store = wrap ? wrap(real) : real;
    const role = `pay${run}${++n}`;
    const rules = { ruleset: "Official", cap: 100 as number | undefined };
    const reached: Array<Record<string, unknown>> = [];
    /** Runs inside the pay tool, after it was decided that it runs and before it pays: what a person does meanwhile. */
    let during: (() => Promise<void>) | undefined;
    let clock = T0;
    const pay: ToolDefinition = {
      name: "pay",
      description: "Pays credits.",
      parameters: { type: "object", properties: {} },
      execute: async (_id, p) => {
        if (rules.cap !== undefined && Number(p.count) > rules.cap) needsPerson(`${String(p.count)} credits is above the cap of ${rules.cap} of this server's ruleset (${rules.ruleset})`);
        const now = during;
        during = undefined;
        await now?.();
        reached.push(p);
        return textResult(`paid ${String(p.count)}`);
      },
    };
    let approvals: Approvals | undefined;
    const options: McpOptions = {
      name: "test",
      version: "0.0.0",
      instructions: "",
      tools: [pay],
      approvals: {
        policy: () => "risky",
        changes: (tool) => tool === "pay",
        park: (call, reason, claimed) => (approvals as Approvals).park(call, reason, claimed),
        ranByPerson: (call, person, reasons, result) => (approvals as Approvals).ranByPerson(call, person, reasons, result),
        claim: (call) => (approvals as Approvals).claim(call),
        withCall: (call, run) => (approvals as Approvals).withCall(call, run),
        settle: (call, claim, result) => (approvals as Approvals).settle(call, claim, result),
        refuseWaiting: (call, why) => (approvals as Approvals).refuseWaiting(call, why),
      },
    };
    approvals = createApprovals({
      store: async () => store,
      policy: () => "risky",
      hours: () => 24,
      now: () => clock,
      run: async (a, by) => {
        const r = await runTool(options, a.tool, JSON.parse(a.args) as Record<string, unknown>, { id: `approval-${a.id}`, client: a.client, role: a.role, person: by, approval: a.id });
        return { text: r.text, isError: r.isError };
      },
    });
    const agent = (args: Record<string, unknown>) => runTool(options, "pay", args, { id: "1", client: "an-agent", role });
    const id = (text: string) => Number(/waiting for approval (\d+)/.exec(text)?.[1]);
    const waiting = async () => (await real.approvals({ role, states: ["waiting"] })).map((a) => a.id);
    return { store: real, role, rules, reached, agent, id, approvals, waiting, setDuring: (fn: () => Promise<void>) => void (during = fn), advance: (ms: number) => void (clock += ms) };
  }

  /** The store, with `before` run once just before the first conditional close of an approval inside a call's lock. */
  const beforeClose = (before: () => Promise<void>) => (store: Store): Store => {
    let once: (() => Promise<void>) | undefined = before;
    return new Proxy(store, {
      get(target, prop, receiver) {
        if (prop !== "approvalsOfCall") return Reflect.get(target, prop, receiver);
        return <T>(key: string, work: (tx: ApprovalTx) => Promise<T>) =>
          target.approvalsOfCall(key, (tx) =>
            work({
              ...tx,
              close: async (...a: Parameters<ApprovalTx["close"]>) => {
                const now = once;
                once = undefined;
                await now?.();
                return tx.close(...a);
              },
            }),
          );
      },
    });
  };

  it("a call the rules in force now allow runs, and the approval the old rules asked for is closed with why, never run", async () => {
    const { store, rules, reached, agent, id, waiting, setDuring, advance } = await setup();
    const parked = await agent({ player: "kira", count: 500 });
    const old = id(parked.text);
    expect(parked.text).toContain("Why: 500 credits is above the cap of 100 of this server's ruleset (Official).");
    // the ruleset is now Testing: no cap. The same call is decided under today's rules: it runs, not "waiting for approval"
    rules.ruleset = "Testing";
    rules.cap = undefined;
    advance(500);
    setDuring(async () => advance(1000));
    const again = await agent({ player: "kira", count: 500 });
    expect(again.text).toBe("paid 500");
    expect(reached).toEqual([{ player: "kira", count: 500 }]);
    const closed = await store.getApproval(old);
    expect(closed).toMatchObject({ state: "expired", decidedBy: "the service" });
    expect(closed?.decidedAt).toBe(new Date(T0 + 500).toISOString());
    expect(approvalText(closed as Approval)).toContain(
      `Closed by the service at ${new Date(T0 + 500).toISOString()}, before anybody decided: the retry finished at ${new Date(T0 + 1500).toISOString()} without waiting for approval. It answered: paid 500.`,
    );
    expect(await waiting()).toEqual([]);
  });

  it("a call that still needs a person is shown with today's reason: a new approval, and the old one closed, pointing at it", async () => {
    const { store, rules, agent, id, waiting } = await setup();
    const old = id((await agent({ player: "kira", count: 500 })).text);
    // the same call again under the same rules is the same approval
    expect(id((await agent({ player: "kira", count: 500 })).text)).toBe(old);
    expect(await store.getApproval(old)).toMatchObject({ state: "waiting" });
    rules.ruleset = "Testing";
    rules.cap = 200;
    const now = await agent({ player: "kira", count: 500 });
    const fresh = id(now.text);
    expect(fresh).not.toBe(old);
    expect(now.text).toContain("Why: 500 credits is above the cap of 200 of this server's ruleset (Testing).");
    expect(now.text).not.toContain("Official");
    expect(await store.getApproval(old)).toMatchObject({ state: "expired", decidedBy: "the service" });
    expect((await store.getApproval(old))?.result).toContain(`Approval ${fresh} asks for it with that reason; this one is not run`);
    expect(await waiting()).toEqual([fresh]);
  });

  it("an agent's retry and a person's approval of the same call pay once: the retry claims the approval before it runs, and the person's approve then refuses", async () => {
    const { store, rules, reached, agent, id, approvals, setDuring } = await setup();
    const old = id((await agent({ player: "kira", count: 500 })).text);
    rules.ruleset = "Testing";
    rules.cap = undefined;
    // the retry has been decided and is paying; a person clicks approve on the parked call at that moment
    let approving: Promise<unknown> | undefined;
    setDuring(async () => {
      approving = approvals.approve(old, "operator").catch((e: unknown) => e);
      await approving;
    });
    expect((await agent({ player: "kira", count: 500 })).text).toBe("paid 500");
    const said = await approving;
    expect(said).toBeInstanceOf(ApprovalProblem);
    expect(String((said as Error).message)).toMatch(new RegExp(`^approval ${old} was closed by the service before anybody decided: the retry is being checked under the current rules.*It cannot be approved$`));
    expect(reached).toEqual([{ player: "kira", count: 500 }]);
    expect(await store.getApproval(old)).toMatchObject({ state: "expired", decidedBy: "the service" });
  });

  it("a person who approves while the retry claims wins: the call runs once, through the approval, and the retry says so instead of running", async () => {
    let approve: () => Promise<void> = async () => undefined;
    const { store, rules, reached, agent, id, waiting, approvals } = await setup(beforeClose(() => approve()));
    const old = id((await agent({ player: "kira", count: 500 })).text);
    rules.ruleset = "Testing";
    rules.cap = undefined;
    // between the claim's read and its conditional close, the person's approval wins its own conditional step and runs
    approve = async () => void (await approvals.approve(old, "operator"));
    const retry = await agent({ player: "kira", count: 500 });
    expect(retry.isError).toBe(false);
    expect(retry.text).toContain(`not run again: a person decided approval ${old} of this same call first, so it is not run by itself now.`);
    expect(retry.text).toContain(`approval ${old}: done.`);
    expect(reached).toEqual([{ player: "kira", count: 500 }]);
    expect(await store.getApproval(old)).toMatchObject({ state: "done", decidedBy: "operator" });
    expect(await waiting()).toEqual([]);
  });

  it("a person who refused while the retry claims is the answer: nothing runs, and the retry says it was refused", async () => {
    let refuse: () => Promise<void> = async () => undefined;
    const { rules, reached, agent, id, approvals } = await setup(beforeClose(() => refuse()));
    const old = id((await agent({ player: "kira", count: 500 })).text);
    rules.ruleset = "Testing";
    rules.cap = undefined;
    refuse = async () => void (await approvals.refuse(old, "operator", "not today"));
    const retry = await agent({ player: "kira", count: 500 });
    expect(retry.text).toContain(`approval ${old}: refused.`);
    expect(retry.text).toContain("Refused by operator");
    expect(reached).toEqual([]);
  });

  it("a replacement whose close loses to a person's decision makes no second approval and answers with the decision", async () => {
    let refuse: () => Promise<void> = async () => undefined;
    const { store, role, approvals, waiting } = await setup(beforeClose(() => refuse()));
    const call = { tool: "pay", args: { player: "kira", count: 500 }, role, client: "an-agent" };
    const old = await approvals.ask(call, "above the cap of 100");
    refuse = async () => void (await approvals.refuse(old.id, "operator"));
    const said = await approvals.park(call, "above the cap of 200");
    expect(said).toContain(`a person decided approval ${old.id} of this same call first`);
    expect(said).toContain("refused");
    expect(await waiting()).toEqual([]);
    expect((await store.approvals({ role })).map((a) => `${a.id}:${a.state}`)).toEqual([`${old.id}:refused`]);
  });

  it("identical calls at once end with exactly one waiting approval, whether the rules changed or not", async () => {
    const { rules, agent, id, waiting } = await setup();
    const first = await Promise.all(Array.from({ length: 6 }, () => agent({ player: "kira", count: 500 })));
    const ids = new Set(first.map((r) => id(r.text)));
    expect(ids.size).toBe(1);
    expect(await waiting()).toEqual([...ids]);
    rules.ruleset = "Testing";
    rules.cap = 200;
    const again = await Promise.all(Array.from({ length: 6 }, () => agent({ player: "kira", count: 500 })));
    const now = new Set(again.map((r) => id(r.text)));
    expect(now.size).toBe(1);
    expect(await waiting()).toEqual([...now]);
    expect([...now][0]).not.toBe([...ids][0]);
  });

  it("a retry that preflight refuses closes every waiting approval of the same call with the refusal, and nothing runs", async () => {
    const { store, reached, agent, id, waiting, approvals } = await setup();
    const old = id((await agent({ player: "kira", count: 500 })).text);
    expect(await waiting()).toEqual([old]);
    // the same call, now refused before any approval: the waiting row is closed with that refusal
    const refuse = "Official gives only what was earned";
    const blocked: ToolDefinition = {
      name: "pay",
      description: "Pays credits.",
      parameters: { type: "object", properties: {} },
      preflight: async () => refuse,
      execute: async (_id, p) => {
        reached.push(p);
        return textResult(`paid ${String(p.count)}`);
      },
    };
    const gated: Approvals = approvals;
    const retry = await runTool(
      {
        name: "test",
        version: "0.0.0",
        instructions: "",
        tools: [blocked],
        approvals: {
          policy: () => "risky",
          park: (call, reason, claimed) => gated.park(call, reason, claimed),
          ranByPerson: (call, person, reasons, result) => gated.ranByPerson(call, person, reasons, result),
          claim: (call) => gated.claim(call),
          withCall: (call, run) => gated.withCall(call, run),
          settle: (call, claim, result) => gated.settle(call, claim, result),
          refuseWaiting: (call, why) => gated.refuseWaiting(call, why),
        },
      },
      "pay",
      { player: "kira", count: 500 },
      { id: "1", client: "an-agent", role: (await store.getApproval(old))!.role },
    );
    expect(retry.text).toContain(refuse);
    expect(reached).toEqual([]);
    expect(await waiting()).toEqual([]);
    expect(await store.getApproval(old)).toMatchObject({ state: "expired", decidedBy: "the service" });
    expect((await store.getApproval(old))?.result).toContain("closed by a rule-profile change");
    expect((await store.getApproval(old))?.result).toContain(refuse);
    await expect(gated.approve(old, "operator")).rejects.toThrow(/was closed by the service before anybody decided/);
  });

  it("keeps one approval number across 50 concurrent retries, and one replacement after a rules change", async () => {
    let signalParking!: () => void;
    let resumeParking!: () => void;
    const parking = new Promise<void>((resolve) => { signalParking = resolve; });
    const resume = new Promise<void>((resolve) => { resumeParking = resolve; });
    let pause = false;
    const { store, role, rules, agent, id, reached } = await setup((real) => ({
      ...real,
      async expireApprovals(now) {
        if (pause) {
          pause = false;
          signalParking();
          await resume;
        }
        return real.expireApprovals(now);
      },
    }));
    const args = { player: "kira", count: 500 };
    const old = id((await agent(args)).text);
    const waiting = async () => (await store.approvals({ role, states: ["waiting"] })).filter((a) => a.args === JSON.stringify(args)).map((a) => a.id);
    pause = true;
    const first = agent(args);
    await parking;
    const concurrent = Array.from({ length: 49 }, () => agent(args));
    // An unrelated call can still park while the first retry is between claiming and parking.
    try {
      expect((await agent({ player: "kira", count: 600 })).text).toMatch(/^waiting for approval \d+/);
    } finally {
      resumeParking();
    }
    const same = await Promise.all([first, ...concurrent]);
    expect(new Set(same.map((r) => id(r.text)))).toEqual(new Set([old]));
    expect(await waiting()).toEqual([old]);

    rules.cap = 200;
    const replaced = await Promise.all(Array.from({ length: 50 }, () => agent(args)));
    const [fresh] = await waiting();
    expect(fresh).toBeGreaterThan(old);
    expect(new Set(replaced.map((r) => id(r.text)))).toEqual(new Set([fresh]));
    expect((await store.approvals({ role })).filter((a) => a.args === JSON.stringify(args)).map((a) => a.state)).toEqual(["waiting", "expired"]);
    expect(reached).toEqual([]);
  });

  it("a replacement ask that overlaps a person's approval returns that decision without parking another call", async () => {
    let approve: () => Promise<void> = async () => undefined;
    const { store, role, approvals, waiting, reached } = await setup(beforeClose(() => approve()));
    const call = { tool: "pay", args: { player: "kira", count: 500 }, role, client: "an-agent" };
    const old = await approvals.ask(call, "above the cap of 100");
    approve = async () => void (await approvals.approve(old.id, "operator"));
    const reply = await approvals.ask(call, "above the cap of 200");
    expect(reply).toMatchObject({ id: old.id, state: "done", decidedBy: "operator" });
    expect(await waiting()).toEqual([]);
    expect(reached).toEqual([call.args]);
    expect((await store.approvals({ role })).map((a) => a.id)).toEqual([old.id]);
  });

  it("matches a call by its arguments whatever the order of their keys", async () => {
    const { rules, reached, agent, id, waiting, store } = await setup();
    const old = id((await agent({ player: "kira", count: 500, note: { a: 1, b: 2 } })).text);
    expect(id((await agent({ note: { b: 2, a: 1 }, count: 500, player: "kira" })).text)).toBe(old);
    expect(await waiting()).toEqual([old]);
    rules.cap = undefined;
    expect((await agent({ count: 500, note: { b: 2, a: 1 }, player: "kira" })).text).toBe("paid 500");
    expect(reached).toHaveLength(1);
    expect(await store.getApproval(old)).toMatchObject({ state: "expired", decidedBy: "the service" });
    expect(await waiting()).toEqual([]);
  });
});

describe("risky and held: what a policy may waive", () => {
  // One tool with a held reason (more than 1,000: the economy) and a risky one (more than 100), and
  // a mode whose autonomy says yes to `give` only while `open` is true.
  async function setup(policy: "none" | "autonomous" | "risky" | "all") {
    const store = await openStore({});
    const reached: number[] = [];
    let open = true;
    const give: ToolDefinition = {
      name: "give",
      description: "Gives credits.",
      parameters: { type: "object", properties: {} },
      execute: (_id, p) => {
        const count = Number(p.count);
        if (count > 1000) needsPerson(`${count} credits is above the budget`);
        if (count > 100) needsApproval(`${count} credits is above the cap of 100`);
        reached.push(count);
        return textResult(`gave ${count}`);
      },
    };
    let approvals: Approvals | undefined;
    const options: McpOptions = {
      name: "test",
      version: "0.0.0",
      instructions: "",
      tools: [give],
      approvals: {
        policy: () => policy,
        changes: () => true,
        park: (call, reason) => (approvals as Approvals).park(call, reason),
        ranByPerson: (call, person, reasons, result) => (approvals as Approvals).ranByPerson(call, person, reasons, result),
        autonomy: async () => (open ? { ok: true } : { ok: false, why: "the mode's autonomy is paused" }),
        ranUnasked: (call, reasons, result) => (approvals as Approvals).ranUnasked(call, reasons, result),
      },
    };
    approvals = createApprovals({ store: async () => store, policy: () => policy, hours: () => 24, now: () => T0, run: async () => ({ text: "ran", isError: false }) });
    const agent = (count: number) => runTool(options, "give", { count }, { id: "1", client: "an-agent", role: "gamemaster" });
    return { store, agent, reached, close: () => (open = false) };
  }

  it("under autonomous, a risky reason on the mode's list runs and is recorded as ran without asking; a held one waits", async () => {
    const { store, agent, reached, close } = await setup("autonomous");
    expect((await agent(500)).text).toBe("gave 500");
    const [row] = await store.approvals({ unasked: true });
    expect(row).toMatchObject({ state: "done", how: "autonomy", decidedBy: "the gamemaster mode's autonomy", tool: "give", reason: "500 credits is above the cap of 100", result: "gave 500" });
    expect(approvalText(row as Approval)).toContain("Nobody was asked: it ran at");
    expect(await store.approvals({ unasked: false })).toEqual([]);
    // held: the economy waits under every policy but none
    expect((await agent(5000)).text).toMatch(/^waiting for approval \d+/);
    // not on the list now (paused): it waits, and the reason says why
    close();
    const waits = await agent(500);
    expect(waits.text).toContain("Why: 500 credits is above the cap of 100; it waits because the mode's autonomy is paused.");
    expect(reached).toEqual([500]);
    // nothing risky: nothing to record
    expect((await agent(50)).text).toBe("gave 50");
    expect(await store.approvals({ unasked: true })).toHaveLength(1);
  });

  it("under risky and all, risky and held both wait; under none, neither does", async () => {
    for (const policy of ["risky", "all"] as const) {
      const { agent, reached } = await setup(policy);
      expect((await agent(500)).text).toMatch(/^waiting for approval/);
      expect((await agent(5000)).text).toMatch(/^waiting for approval/);
      expect(reached).toEqual([]);
    }
    const { agent, reached, store } = await setup("none");
    expect((await agent(5000)).text).toBe("gave 5000");
    expect(reached).toEqual([5000]);
    expect(await store.approvals({})).toEqual([]);
  });

  it("a person and the service go past both, and nobody known goes past neither", async () => {
    expect(() => needsPerson("held")).toThrow(NeedsApproval);
    expect(() => needsApproval("risky")).toThrow(NeedsApproval);
    expect(asService(() => needsPerson("held"))).toBeUndefined();
    expect(asPerson("operator", () => (needsPerson("held"), callerNow()?.passed))).toEqual(["held"]);
  });
});
