// GM bridge 10, the service's side (#539, #556, #558, #542, #540, #538): the lease kept on each game server process, the
// interests a story sets, the game's own effects and what the bridge left. Each piece is driven by a scripted bridge that
// answers in the exact words of the game's scripts (swgsource-dsrc, script/gm/gm_bridge*.java).
import { describe, expect, it } from "vitest";
import { leaseWords } from "../../apps/web/src/lib/login.ts";
import { checkPlan, noticeLine, type PlanNotice } from "../../packages/core/plan.ts";
import { openStore } from "../../packages/core/store.ts";
import { parseEventLine, type AgentEvent, type BridgeMethod, type BridgeReply, type JournalEntry } from "./bridge.ts";
import { createBridgeTen, EFFECT_RANGE, handbackPlayerLines, parseEffectTable, parseHandbackHere, parseHandbackPlayer, parsePlayedAt, parsePlayedHere } from "./bridge10.ts";
import { BRIDGE_REQUIRED, bridgeCheck, interestCap, parseHello, requiredSentence, reservedWarnings, speaksRequired } from "./hello.ts";
import { addParams, createInterests, holdsAlready, noticeKey, noticeRun, parseAdded, parseNotice } from "./interests.ts";
import { createLease, LEASE_LAPSED, LEASE_RENEW_MS, LEASE_TTL_S, leaseLine, notLeased, parseLeaseReply } from "./lease.ts";
import type { GameServerRow } from "./parse.ts";
import { gracefulStop } from "./stop.ts";

const HELLO_10 =
  "protocol=2 bridge=10 verbs=act,actor,ask,chronicle,effect,eval,grant,handback,hello,interest,lease,narrate,place eval=0 scene=tatooine detached=1 builder=0 builderCredits=0 lease=1 leaseLeft=840 interestCap=8 reserved=gm:1,support:1";
/** The game's refusal of a placement without the lease (gm_bridge.java, requireLease). */
const NOT_LEASED_TEXT = "the bridge is not leased on this game server (lease action=renew first); nothing placed";

describe("hello of bridge 10", () => {
  it("reads the lease, its time left, the interests' cap and the reserved names", () => {
    const info = parseHello(HELLO_10, "b1");
    expect(info).toMatchObject({ bridge: 10, lease: true, leaseLeft: 840, interestCap: 8, reserved: { gm: true, support: true } });
    expect(speaksRequired(info)).toBe(true);
    expect(interestCap(info)).toBe(8);
    expect(reservedWarnings(info)).toEqual([]);
    expect(bridgeCheck(info).lines.filter((l) => l.startsWith("warning:"))).toEqual([]);
  });

  it("warns, with what to do, when the game does not reserve a name players tell the game master by", () => {
    const info = parseHello(HELLO_10.replace("reserved=gm:1,support:1", "reserved=gm:0,support:1"), "b1");
    const warnings = reservedWarnings(info);
    expect(warnings).toEqual([
      'The game does not reserve the name "gm": a player can make a character called Gm and read the tells players send to that name. Install the bridge\'s edit of datatables/name/reserved.tab (the bridge\'s release, install.sh), rebuild the game\'s tables and restart the game, with nobody online.',
    ]);
    expect(bridgeCheck(info).lines).toContain(`warning: ${warnings[0]}`);
  });

  it("names the bridge the service speaks for a game that runs an older one", () => {
    const nine = parseHello("protocol=2 bridge=9 verbs=act,hello,place eval=0 scene=tatooine", "b1");
    if (!nine) throw new Error("no hello");
    expect(BRIDGE_REQUIRED).toBe(10);
    expect(speaksRequired(nine)).toBe(false);
    expect(requiredSentence(nine)).toBe("this service speaks GM bridge 10; the game runs bridge 9: install the bridge release gm-bridge-10, compile, and restart the game");
    expect(nine.interestCap).toBeUndefined();
    expect(interestCap(nine)).toBe(8);
    expect(reservedWarnings(nine)).toEqual([]);
  });
});

/** A made-up cluster of game server processes, each with its own lease, answering `lease` as gm_bridge.java does. */
function cluster(start: Array<[string, string, string]> = [["4", "280", "database"], ["10", "297", "naboo"], ["13", "300", "tatooine"]]) {
  let clock = Date.parse("2026-12-19T10:00:00Z");
  const games: GameServerRow[] = start.map(([pid, ospid, scene]) => ({ pid, ospid, address: "10.0.0.3", scene }));
  /** Each process's lease: when it ends, on the process's own clock; a new process starts without one. */
  const leases = new Map<string, number>();
  const sent: Array<{ pid: string; params: Record<string, string | number> }> = [];
  const logs: string[] = [];
  let off: { why: string; by: string; at: string } | undefined;
  let hello: string | undefined = HELLO_10;
  /** Processes that answer nothing (starting, hung), and ones that answer only after a while. */
  const silent = new Set<string>();
  const slow = new Map<string, number>();
  const key = (g: GameServerRow) => `${g.pid}/${g.ospid}`;
  const lease = createLease({
    enumerate: async () => [...games],
    send: async (pid, params): Promise<BridgeReply> => {
      sent.push({ pid, params });
      const g = games.find((x) => x.pid === pid);
      if (!g || silent.has(pid)) throw new Error("the bridge did not answer (no reply line)");
      const wait = slow.get(pid);
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const id = `l${sent.length}`;
      const action = String(params.action);
      if (action === "renew") {
        const ttl = Number(params.ttl);
        if (!Number.isInteger(ttl) || ttl < 60 || ttl > 3600) return { ok: false, id, text: "ttl: 60 to 3600 seconds" };
        leases.set(key(g), clock + ttl * 1000);
      } else if (action === "off") leases.delete(key(g));
      const until = leases.get(key(g));
      const left = until && until > clock ? Math.round((until - clock) / 1000) : 0;
      return { ok: true, id, text: `lease=${left > 0 ? 1 : 0} left=${left} scene=${g.scene}` };
    },
    info: async () => (hello ? parseHello(hello, "b1") : undefined),
    off: async () => off,
    now: () => clock,
    log: (line) => logs.push(line),
  });
  return {
    lease,
    games,
    leases,
    sent,
    logs,
    silent,
    slow,
    advance: (ms: number) => void (clock += ms),
    now: () => clock,
    setOff: (v: typeof off) => void (off = v),
    setHello: (v: string | undefined) => void (hello = v),
    renewals: () => sent.filter((s) => s.params.action === "renew").map((s) => s.pid),
  };
}

describe("the lease on each game server process (#539)", () => {
  it("leases every game server process, not the database's, with lease action=renew ttl=900 in exact words", async () => {
    const c = cluster();
    await c.lease.round();
    expect(c.sent).toEqual([
      { pid: "10", params: { action: "renew", ttl: 900 } },
      { pid: "13", params: { action: "renew", ttl: 900 } },
    ]);
    const view = await c.lease.view();
    expect(view.on).toBe(true);
    expect(view.processes.map((p) => [p.scene, p.pid, p.state, p.left])).toEqual([
      ["naboo", "10", "leased", 900],
      ["tatooine", "13", "leased", 900],
    ]);
    expect(LEASE_TTL_S).toBe(900);
  });

  it("renews every five minutes, well inside the ttl, and not before", async () => {
    const c = cluster();
    await c.lease.round();
    c.advance(60_000);
    await c.lease.round();
    expect(c.renewals()).toEqual(["10", "13"]);
    c.advance(LEASE_RENEW_MS - 60_000);
    await c.lease.round();
    expect(c.renewals()).toEqual(["10", "13", "10", "13"]);
    // three renewals fit in one ttl: a missed one still leaves the lease in place
    expect(LEASE_TTL_S * 1000).toBeGreaterThanOrEqual(3 * LEASE_RENEW_MS);
  });

  it("leases a planet started later, and a process started again, in the next round", async () => {
    const c = cluster();
    await c.lease.round();
    c.sent.length = 0;
    // corellia starts; tatooine's process is started again (a new ospid, and the game keeps leases in memory only)
    c.games.push({ pid: "17", ospid: "350", address: "10.0.0.3", scene: "corellia" });
    const tatooine = c.games.find((g) => g.scene === "tatooine");
    if (tatooine) tatooine.ospid = "351";
    c.advance(60_000);
    await c.lease.round();
    expect(c.sent.map((s) => s.pid).sort()).toEqual(["13", "17"]);
    expect((await c.lease.view()).processes.map((p) => `${p.scene}:${p.state}`)).toEqual(["corellia:leased", "naboo:leased", "tatooine:leased"]);
  });

  it("forgets a process that is no longer listed", async () => {
    const c = cluster();
    await c.lease.round();
    c.games.splice(1, 1);
    c.advance(60_000);
    await c.lease.round();
    expect((await c.lease.view()).processes.map((p) => p.scene)).toEqual(["tatooine"]);
  });

  it("holds no lease while the game master is switched off: off once to each process, then nothing", async () => {
    const c = cluster();
    await c.lease.round();
    c.sent.length = 0;
    c.setOff({ why: "a quiet evening", by: "operator", at: "2026-12-19T10:01:00.000Z" });
    expect(await c.lease.renewNow()).toBe(false);
    expect(c.sent).toEqual([
      { pid: "10", params: { action: "off" } },
      { pid: "13", params: { action: "off" } },
    ]);
    expect(c.leases.size).toBe(0);
    c.advance(LEASE_RENEW_MS);
    await c.lease.round();
    expect(c.sent.length).toBe(2);
    const view = await c.lease.view();
    expect(view).toMatchObject({ on: false, off: { why: "a quiet evening" } });
    expect(view.processes.every((p) => p.state === "off")).toBe(true);
    expect(await c.lease.lines()).toEqual([
      "lease: the game master is switched off in the game (a quiet evening): no lease is held",
      "  naboo (process 10): no lease (the game master is switched off in the game)",
      "  tatooine (process 13): no lease (the game master is switched off in the game)",
    ]);
    // switched on again: every process is leased at once
    c.setOff(undefined);
    expect(await c.lease.renewNow()).toBe(true);
    expect(c.renewals()).toEqual(["10", "13"]);
  });

  it("renewNow renews every process at once, whatever is due, and says whether one holds the lease", async () => {
    const c = cluster();
    await c.lease.round();
    c.leases.clear();
    expect(await c.lease.renewNow()).toBe(true);
    expect(c.renewals()).toEqual(["10", "13", "10", "13"]);
    c.silent.add("10");
    c.silent.add("13");
    expect(await c.lease.renewNow()).toBe(false);
  });

  it("says a process that does not answer, and tries it again in the next round", async () => {
    const c = cluster();
    c.silent.add("10");
    await c.lease.round();
    const naboo = (await c.lease.view()).processes.find((p) => p.scene === "naboo");
    expect(naboo?.state).toBe("unanswered");
    expect(c.logs).toEqual(["lease: naboo (process 10): not leased, no answer (the bridge did not answer (no reply line)); tried again within a minute"]);
    c.silent.clear();
    c.advance(60_000);
    await c.lease.round();
    expect((await c.lease.view()).processes.map((p) => p.state)).toEqual(["leased", "leased"]);
  });

  it("leases nothing on a game whose bridge has no lease, and says why once", async () => {
    const c = cluster();
    c.setHello("protocol=2 bridge=9 verbs=act,hello,place eval=0 scene=tatooine");
    expect(await c.lease.round()).toEqual([
      "the game runs bridge 9, which has no lease: this service speaks GM bridge 10 (install the bridge release gm-bridge-10, compile, and restart the game)",
    ]);
    await c.lease.round();
    expect(c.sent).toEqual([]);
    expect(c.logs.length).toBe(1);
    expect((await c.lease.view()).note).toContain("which has no lease");
    c.setHello(undefined);
    expect(await c.lease.lines()).toEqual(["lease: the game is not up: nothing to lease"]);
  });

  it("gives the lease up on every process within the stop's one deadline", async () => {
    const c = cluster();
    await c.lease.round();
    c.slow.set("13", 400);
    const lines = await c.lease.offAll(new AbortController().signal, c.now() + 100);
    expect(lines).toEqual([
      "naboo (process 10): no lease (the game master is switched off in the game)",
      "tatooine (process 13): no answer by the deadline; its lease ends at its ttl",
    ]);
    expect(c.sent.filter((s) => s.params.action === "off").map((s) => s.pid)).toEqual(["10", "13"]);
  });

  it("reads the game's lease reply and its refusal", () => {
    expect(parseLeaseReply("lease=1 left=900 scene=tatooine")).toEqual({ lease: true, left: 900, scene: "tatooine" });
    expect(parseLeaseReply("lease=0 left=0 scene=naboo")).toEqual({ lease: false, left: 0, scene: "naboo" });
    expect(parseLeaseReply("accepted")).toBeUndefined();
    expect(notLeased(NOT_LEASED_TEXT)).toBe(true);
    expect(notLeased("the bridge is not leased on this game server (lease action=renew first); no interest kept")).toBe(true);
    expect(notLeased("player offline")).toBe(false);
    expect(LEASE_LAPSED).toContain("also after one renewal");
    expect(leaseLine({ pid: "13", ospid: "300", scene: "tatooine", state: "refused", at: "2026-12-19T10:00:00.000Z", why: "ttl: 60 to 3600 seconds" }, Date.parse("2026-12-19T10:00:00Z"))).toBe(
      "tatooine (process 13): not leased, the game refused: ttl: 60 to 3600 seconds",
    );
  });

  it("is shown on the pages per process, with the switch and a partial lease said plainly", () => {
    const now = Date.parse("2026-12-19T10:01:00Z");
    const at = "2026-12-19T10:00:00.000Z";
    const on = leaseWords({ on: true, processes: [{ pid: "10", scene: "naboo", state: "leased", at, left: 900 }] }, now);
    expect(on).toEqual({ level: "on", head: "The game master holds its lease on every game server (1): renewed every 5 minutes for 15", lines: ["naboo (process 10): leased, 840 s left"] });
    const partial = leaseWords({ on: true, processes: [{ pid: "10", scene: "naboo", state: "leased", at, left: 900 }, { pid: "13", scene: "tatooine", state: "unanswered", at }] }, now);
    expect(partial?.level).toBe("partial");
    expect(partial?.head).toMatch(/^1 of 2 game servers hold no lease/);
    const off = leaseWords({ on: false, off: { why: "a quiet evening", by: "operator", at }, processes: [] }, now);
    expect(off?.level).toBe("off");
    expect(off?.head).toContain("(a quiet evening; by a person, 2026-12-19 10:00)");
    expect(leaseWords({ on: true, processes: [] }, now)?.head).toBe("No game server has been leased yet: it is tried every minute");
  });
});

describe("the graceful stop gives the lease up beside the rest (#539)", () => {
  it("runs the lease's off with the clearing, under the one backstop", async () => {
    const order: string[] = [];
    const lines: string[] = [];
    let code: number | undefined;
    await gracefulStop({
      waitMs: 2000,
      log: (l: string) => lines.push(l),
      close: () => void order.push("close"),
      exit: (c: number) => void (code = c),
      clear: async () => {
        order.push("clear:start");
        await new Promise((r) => setTimeout(r, 30));
        order.push("clear:end");
        return [];
      },
      leaseOff: async () => {
        order.push("lease");
        return ["naboo (process 10): no lease (the game master is switched off in the game)"];
      },
    });
    expect(code).toBe(0);
    // the lease is given up while the clearing still runs: both inside the one deadline
    expect(order.indexOf("lease")).toBeLessThan(order.indexOf("clear:end"));
    expect(lines).toContain("lease: naboo (process 10): no lease (the game master is switched off in the game)");
  });
});

const TASK_STEP: PlanNotice = { kind: "notice", title: "The herald", text: "Hear the herald out.", notice: "task", quest: "naboo_theed_herald", task: "2" } as PlanNotice;

/** A scripted game answering interest as gm_bridge_player.java does: a result event per add, the cap of 8, the lease. */
async function interestGame(opts: { leased?: boolean; cap?: number } = {}) {
  const store = await openStore({});
  const sent: Array<{ method: string; params: Record<string, string | number | undefined> }> = [];
  const results = new Map<string, AgentEvent>();
  const kept = new Map<string, string[]>();
  let leased = opts.leased ?? true;
  let renewals = 0;
  /** What the game's baseline read says of the quest step (active, or already complete). */
  let baseline = "quest=active task=active";
  const result = (id: string, ok: boolean, detail: string) => results.set(id, { ts: "2026-12-19T10:00:00.000Z", type: "result", id, ok, detail, raw: "" });
  const interests = createInterests({
    bridge: async (method: BridgeMethod, params) => {
      sent.push({ method, params });
      const id = `i${sent.length}`;
      const player = String(params.player);
      const mine = kept.get(player) ?? [];
      if (params.action === "clear") {
        kept.set(player, params.key ? mine.filter((k) => k !== params.key) : []);
        result(id, true, `cleared ${params.key ? 1 : mine.length}`);
      } else if (!leased) result(id, false, "the bridge is not leased on this game server (lease action=renew first); no interest kept");
      else if (params.kind === "collection" && params.slot === "kill_bantha_01") result(id, false, "slot kill_bantha_01 is already at 1 (value 1): nothing to cross");
      else if (mine.length >= (opts.cap ?? 8) && !mine.includes(String(params.key))) result(id, false, `full: ${mine.length} interests on this character (clear one first)`);
      else {
        kept.set(player, [...mine.filter((k) => k !== params.key), String(params.key)]);
        const subject = params.kind === "task" ? `quest=${params.quest} task=${params.task}` : params.kind === "group" ? `with=${params.with ?? "any"}` : `slot=${params.slot} value=${params.value ?? 1}`;
        result(id, true, `interest ${params.key} added kind=${params.kind} ${subject} run=${params.run} ttl=${params.ttl} baseline=${params.kind === "task" ? baseline : params.kind === "group" ? "alone" : "current=0"} (${kept.get(player)?.length} of 8)`);
      }
      return { ok: true, id, text: "accepted" };
    },
    waitResult: async (id) => results.get(id),
    resultWaitMs: 2000,
    need: async () => undefined,
    cap: async () => opts.cap ?? 8,
    renewLease: async () => {
      renewals += 1;
      leased = true;
      return true;
    },
    store: async () => store,
    now: () => Date.parse("2026-12-19T10:00:00Z"),
  });
  return { interests, sent, kept, renewals: () => renewals, setBaseline: (b: string) => void (baseline = b), setLeased: (v: boolean) => void (leased = v) };
}

describe("interests (#556, #558)", () => {
  it("adds one in the bridge's exact words and keeps its key", async () => {
    const g = await interestGame();
    const key = noticeKey("the-herald-ab12", 0, undefined, 2);
    const run = noticeRun("the-herald-ab12", 0, undefined, 2);
    expect(key).toBe("ni-the-herald-ab12-1-m-2");
    expect(run).toBe("the-herald-ab12.1.m.2");
    const out = await g.interests.add("kira", key, run, TASK_STEP);
    expect(out).toMatchObject({ state: "added", added: { key, kind: "task", run, ttl: 86400, baseline: "quest=active task=active", count: 1, cap: 8 } });
    expect(g.sent).toEqual([{ method: "interest", params: { player: "kira", action: "add", key, run, ttl: 86400, kind: "task", quest: "naboo_theed_herald", task: "2" } }]);
    expect(await g.interests.keys("kira")).toEqual([key]);
  });

  it("sends a group with a named character, and a collection slot with its value", () => {
    expect(addParams({ kind: "notice", title: "t", text: "t", notice: "group", with: "tobin" } as PlanNotice)).toEqual({ kind: "group", with: "tobin" });
    expect(addParams({ kind: "notice", title: "t", text: "t", notice: "group" } as PlanNotice)).toEqual({ kind: "group" });
    expect(addParams({ kind: "notice", title: "t", text: "t", notice: "collection", slot: "col_kill_womprat_01", value: 5 } as PlanNotice)).toEqual({ kind: "collection", slot: "col_kill_womprat_01", value: 5 });
  });

  it("refuses a ninth with a sentence, before anything is sent", async () => {
    const g = await interestGame();
    for (let i = 0; i < 8; i++) await g.interests.add("kira", `k${i}`, `r.${i}`, TASK_STEP);
    g.sent.length = 0;
    await expect(g.interests.add("kira", "k8", "r.8", TASK_STEP)).rejects.toThrow(
      "kira already has 8 things the game watches for this service, and the game keeps at most 8 a character: the ninth is not sent. It is set when one of the others is done or its story ends",
    );
    expect(g.sent).toEqual([]);
    // the same key again replaces itself, as the game does
    await expect(g.interests.add("kira", "k3", "r.3", TASK_STEP)).resolves.toMatchObject({ state: "added" });
  });

  it("says the game's own refusal when the game is full (interests set before this service knew)", async () => {
    const g = await interestGame({ cap: 0 });
    // the service thinks the cap is 0, the game says it is full: both are sentences
    await expect(g.interests.add("kira", "k0", "r.0", TASK_STEP)).rejects.toThrow(/the ninth is not sent/);
  });

  it("finishes at once what the game's own read says holds already", async () => {
    const g = await interestGame();
    g.setBaseline("quest=active task=complete");
    expect(await g.interests.add("kira", "k1", "r.1", TASK_STEP)).toEqual({ state: "holds", why: "the game says that step is already complete" });
    // the interest is taken back: it would never be noticed as a change
    expect(g.sent.map((s) => s.params.action)).toEqual(["add", "clear"]);
    expect(await g.interests.keys("kira")).toEqual([]);
    expect(await g.interests.add("kira", "k2", "r.2", { kind: "notice", title: "t", text: "t", notice: "collection", slot: "kill_bantha_01", value: 1 } as PlanNotice)).toEqual({
      state: "holds",
      why: "the game says slot kill_bantha_01 is already at 1 (wanted 1)",
    });
  });

  it("renews the lease once and sends again when the game refuses for want of it", async () => {
    const g = await interestGame({ leased: false });
    expect(await g.interests.add("kira", "k1", "r.1", TASK_STEP)).toMatchObject({ state: "added" });
    expect(g.renewals()).toBe(1);
    expect(g.sent.length).toBe(2);
  });

  it("reports plainly when the lease still lacks after one renewal", async () => {
    const g = await interestGame({ leased: false });
    const stubborn = createInterests({
      bridge: async () => ({ ok: true, id: "x1", text: "accepted" }),
      waitResult: async () => ({ ts: "", type: "result", id: "x1", ok: false, detail: "the bridge is not leased on this game server (lease action=renew first); no interest kept", raw: "" }),
      resultWaitMs: 1000,
      need: async () => undefined,
      cap: async () => 8,
      renewLease: async () => true,
      store: async () => openStore({}),
      now: () => 0,
    });
    await expect(stubborn.add("kira", "k1", "r.1", TASK_STEP)).rejects.toThrow("the game refused the interest: the bridge is not leased on this game server (lease action=renew first); no interest kept");
    expect(g.renewals()).toBe(0);
  });

  it("forgets every interest of a character at logout, and one the game reported", async () => {
    const g = await interestGame();
    await g.interests.add("kira", "k1", "r.1", TASK_STEP);
    await g.interests.add("kira", "k2", "r.2", TASK_STEP);
    const event = (line: string) => parseEventLine(line) as AgentEvent;
    await g.interests.seen([event(JSON.stringify({ ts: "2026-12-19T10:00:00Z", type: "interest", player: "Kira", oid: "1", key: "k1", run: "r.1", kind: "task", quest: "naboo_theed_herald", task: 2, state: "task_complete" }))]);
    expect(await g.interests.keys("kira")).toEqual(["k2"]);
    await g.interests.seen([event(JSON.stringify({ ts: "2026-12-19T10:00:00Z", type: "logout", player: "Kira", oid: "1" }))]);
    expect(await g.interests.keys("kira")).toEqual([]);
  });

  it("reads the game's interest events of each kind", () => {
    const ev = (o: Record<string, unknown>) => parseNotice(parseEventLine(JSON.stringify({ ts: "2026-12-19T10:00:00Z", type: "interest", ...o })) as AgentEvent);
    expect(ev({ player: "Kira Tal", oid: "1", key: "k1", run: "r.1", kind: "task", quest: "naboo_theed_herald", task: 2, state: "quest_complete" })).toEqual({
      player: "kira",
      oid: "1",
      key: "k1",
      run: "r.1",
      kind: "task",
      quest: "naboo_theed_herald",
      task: 2,
      state: "quest_complete",
    });
    expect(ev({ player: "Kira", key: "k2", run: "r.2", kind: "group", group: "77", leader: "2", with: ["tobin"], with_oids: ["2"], members: 2 })).toMatchObject({ kind: "group", with: ["tobin"], members: 2, leader: "2" });
    expect(ev({ player: "Kira", key: "k3", run: "r.3", kind: "collection", slot: "col_kill_womprat_01", collection: "col_womprat", value: 5, current: 5 })).toMatchObject({ kind: "collection", slot: "col_kill_womprat_01", value: 5, current: 5 });
    expect(ev({ player: "Kira", key: "bad key!", run: "r.1", kind: "task" })).toBeUndefined();
    expect(ev({ player: "Kira", key: "k1", run: "r.1", kind: "weather" })).toBeUndefined();
  });

  it("reads the add's result and what its baseline says", () => {
    const added = parseAdded("interest k1 added kind=task quest=naboo_theed_herald task=2 run=r.1 ttl=86400 baseline=quest=complete task=none (1 of 8)");
    expect(added).toMatchObject({ key: "k1", kind: "task", subject: "quest=naboo_theed_herald task=2", baseline: "quest=complete task=none", count: 1, cap: 8 });
    expect(added && holdsAlready(added)).toBe("the game says the whole quest is already complete");
    const group = parseAdded("interest k2 added kind=group with=any run=r.2 ttl=86400 baseline=alone (2 of 8)");
    expect(group && holdsAlready(group)).toBeUndefined();
    expect(parseAdded("accepted")).toBeUndefined();
  });
});

describe("a plan's notice step (#556, #558)", () => {
  const plan = (step: Record<string, unknown>) => ({
    for: "Kira",
    by: "Dravis",
    quests: [{ title: "Hear the herald", text: "Theed's herald has work.", steps: [{ kind: "notice", title: "The herald", text: "Hear the herald out.", ...step }] }],
  });

  it("takes each kind, and strips quest/ off a quest's name", () => {
    expect(checkPlan(plan({ notice: "task", quest: "quest/naboo_theed_herald", task: 2 })).quests[0]?.steps[0]).toMatchObject({ kind: "notice", notice: "task", quest: "naboo_theed_herald", task: "2" });
    expect(checkPlan(plan({ notice: "group", with: "Tobin" })).quests[0]?.steps[0]).toMatchObject({ notice: "group", with: "tobin" });
    expect(checkPlan(plan({ notice: "group" })).quests[0]?.steps[0]).toMatchObject({ notice: "group" });
    expect(checkPlan(plan({ notice: "collection", slot: "col_kill_womprat_01", value: 5 })).quests[0]?.steps[0]).toMatchObject({ notice: "collection", slot: "col_kill_womprat_01", value: 5 });
  });

  it("refuses a field of another kind, and an unknown kind", () => {
    expect(() => checkPlan(plan({ notice: "task", quest: "naboo_theed_herald", task: 2, with: "tobin" }))).toThrow(/with: only for notice=group/);
    expect(() => checkPlan(plan({ notice: "group", slot: "x" }))).toThrow(/slot: only for notice=collection/);
    expect(() => checkPlan(plan({ notice: "collection", slot: "col_kill_womprat_01", task: 2 }))).toThrow(/task: only for notice=task/);
    expect(() => checkPlan(plan({ notice: "weather" }))).toThrow(/notice must be one of task, group, collection/);
    expect(() => checkPlan(plan({ notice: "task", quest: "naboo_theed_herald" }))).toThrow(/task/);
  });

  it("says what it waits for", () => {
    expect(noticeLine({ kind: "notice", notice: "task", quest: "naboo_theed_herald", task: "2" })).toMatch(/^Waits until the game reports step 2 of its own quest naboo_theed_herald completed for the player\./);
    expect(noticeLine({ kind: "notice", notice: "group", with: "tobin" })).toMatch(/^Waits until the game reports the player in a group with tobin present/);
  });
});

/** The game's storyteller table: a header, a row of types, an item row each (datatables/item/master_item/storyteller_item.tab). */
const TABLE = [
  "name\ttemplate_name\ttype\tunique",
  "s\ts\ts\tb",
  "st_ie_fireworks_red\tclienteffect/frs_light_grant.cef\timmediate_effect\t0",
  "st_ie_smoke_cloud\tappearance/pt_smoke_puff.prt\timmediate_effect\t0",
  "st_pr_crate\tobject/tangible/container/general/shared_crate.iff\tprop\t0",
  "st_ie_bad file\tclienteffect/x.cef\timmediate_effect\t0",
].join("\n");

function effectGame() {
  const sent: Array<{ at?: string; method: string; params: Record<string, string | number | undefined> }> = [];
  const journal: JournalEntry[] = [];
  const results = new Map<string, AgentEvent>();
  let reads = 0;
  const ten = createBridgeTen({
    bridge: async (method, params) => {
      sent.push({ method, params });
      const id = `e${sent.length}`;
      if (method === "effect") results.set(id, { ts: "", type: "result", id, ok: true, detail: `played ${params.name} (clienteffect/frs_light_grant.cef) at 3470 -4850 on tatooine for 2 player(s) within ${params.range ?? 80} m`, raw: "" });
      if (method === "handback" && params.player)
        results.set(id, {
          ts: "",
          type: "result",
          id,
          ok: true,
          detail: `handback Kira: scripts=gm.gm_bridge_observer objvars=none items=${params.from ? "none" : "8001(scripts=gm.gm_story_relic objvars=gm.story)"} from=${params.from ?? 0} looked=${params.from ? 3 : 25} more=${params.from ? 0 : 1}`,
          raw: "",
        });
      return method === "handback" && !params.player ? { ok: true, id, text: "motd=1 scene=tatooine" } : { ok: true, id, text: "accepted" };
    },
    bridgeAt: async (scene, method, params) => {
      sent.push({ at: scene, method, params });
      return { ok: true, id: `e${sent.length}`, text: `played=${params.name} file=clienteffect/frs_light_grant.cef scene=${scene} x=${params.x} z=${params.z} players=0` };
    },
    waitResult: async (id) => results.get(id),
    resultWaitMs: 2000,
    need: async () => undefined,
    guardProtected: (player) => {
      if (player === "owner") throw new Error("owner is kept from every change");
    },
    record: (e) => (journal.push(e), e),
    iso: () => "2026-12-19T10:00:00.000Z",
    now: () => 0,
    readTable: async () => (reads++, TABLE),
    scenes: async () => ["naboo", "tatooine"],
  });
  return { ten, sent, journal, reads: () => reads };
}

describe("the game's own effects (#542)", () => {
  it("names the game's immediate effects from its table, and reads it once in ten minutes", async () => {
    expect(parseEffectTable(TABLE)).toEqual([
      { name: "st_ie_fireworks_red", file: "clienteffect/frs_light_grant.cef" },
      { name: "st_ie_smoke_cloud", file: "appearance/pt_smoke_puff.prt" },
    ]);
    const g = effectGame();
    expect(await g.ten.effect({ action: "list" })).toBe(
      "The game's 2 immediate effects (effect action=play name=<name>, at player=<name>, or at planet=<planet> x=<x> z=<z>):\nst_ie_fireworks_red  clienteffect/frs_light_grant.cef\nst_ie_smoke_cloud  appearance/pt_smoke_puff.prt",
    );
    await g.ten.effect({});
    expect(g.reads()).toBe(1);
  });

  it("plays one at a player, as an async player verb, and journals it", async () => {
    const g = effectGame();
    expect(await g.ten.effect({ name: "st_ie_fireworks_red", player: "Kira", range: 40 })).toBe("played st_ie_fireworks_red at kira (3470 -4850 on tatooine): 2 player(s) within 40 m saw it. Nothing stays in the world.");
    expect(g.sent).toEqual([{ method: "effect", params: { player: "kira", name: "st_ie_fireworks_red", range: 40 } }]);
    expect(g.journal).toMatchObject([{ tool: "effect", player: "kira", detail: "effect st_ie_fireworks_red played at kira", ok: true }]);
  });

  it("plays one at a place, on the game server of that planet", async () => {
    const g = effectGame();
    expect(await g.ten.effect({ action: "play", name: "st_ie_smoke_cloud", planet: "naboo", x: -4890, z: 4100 })).toBe("played st_ie_smoke_cloud at -4890 4100 on naboo: 0 player(s) within 80 m saw it. Nothing stays in the world.");
    expect(g.sent).toEqual([{ at: "naboo", method: "effect", params: { scene: "naboo", name: "st_ie_smoke_cloud", x: -4890, z: 4100 } }]);
    expect(parsePlayedHere("played=st_ie_smoke_cloud file=appearance/pt_smoke_puff.prt scene=naboo x=-4890 z=4100 players=0")).toMatchObject({ scene: "naboo", players: 0 });
    expect(parsePlayedAt("played st_ie_smoke_cloud (appearance/pt_smoke_puff.prt) at 1 2 on naboo for 0 player(s) within 16 m")).toMatchObject({ range: 16 });
  });

  it("refuses an effect the table does not name, a range out of the game's, a planet with no game server, and the owner", async () => {
    const g = effectGame();
    await expect(g.ten.effect({ name: "st_ie_fireworks_blue", player: "kira" })).rejects.toThrow("st_ie_fireworks_blue is not one of the game's 2 immediate effects (close: st_ie_fireworks_red): effect action=list names them");
    await expect(g.ten.effect({ name: "fireworks", player: "kira" })).rejects.toThrow(/name: one of the game's immediate effects/);
    await expect(g.ten.effect({ name: "st_ie_fireworks_red", player: "kira", range: EFFECT_RANGE.max + 1 })).rejects.toThrow("range (metres around it that see it): a whole number from 16 to 165");
    await expect(g.ten.effect({ name: "st_ie_fireworks_red", planet: "corellia", x: 0, z: 0 })).rejects.toThrow("corellia has no game server running now (running: naboo, tatooine): nothing was played");
    await expect(g.ten.effect({ name: "st_ie_fireworks_red", planet: "naboo", x: 0, z: 0, player: "kira" })).rejects.toThrow(/at a player or at a place/);
    await expect(g.ten.effect({ name: "st_ie_fireworks_red", player: "owner" })).rejects.toThrow(/kept from every change/);
    expect(g.sent).toEqual([]);
  });
});

describe("what the bridge left (#540)", () => {
  it("reads it server-wide and says what to do", async () => {
    const g = effectGame();
    const out = await g.ten.handback({});
    expect(out.here).toEqual({ motd: true, scene: "tatooine" });
    expect(out.text).toMatch(/^The login message is set .* news action=login_clear takes it out\.$/);
    expect(g.sent).toEqual([{ method: "handback", params: {} }]);
    expect(parseHandbackHere("motd=0 scene=naboo")).toEqual({ motd: false, scene: "naboo" });
    await expect(g.ten.handback({ from: 25 })).rejects.toThrow("from: a page of one character's inventory; give player too");
  });

  it("reads one character a page at a time, and names the next page", async () => {
    const g = effectGame();
    const first = await g.ten.handback({ player: "Kira" });
    expect(first.player).toEqual({ player: "Kira", scripts: ["gm.gm_bridge_observer"], objvars: [], items: [{ oid: "8001", scripts: ["gm.gm_story_relic"], objvars: ["gm.story"] }], from: 0, looked: 25, more: true });
    expect(first.text.split("\n")).toEqual([
      "Kira: the bridge's scripts gm.gm_bridge_observer are attached; none of the bridge's objvars is set",
      "  object 8001: scripts gm.gm_story_relic; objvars gm.story",
      "  more: the inventory and datapad hold more objects; the next page is handback player=kira from=25",
      "The bridge's scripts come off when the bridge is uninstalled and the game restarted (bridge/README.md, Uninstalling); objects the bridge put into the game are taken out with the tools that placed them, or by the game when it removes what has no script.",
    ]);
    const next = await g.ten.handback({ player: "kira", from: 25 });
    expect(g.sent[1]).toEqual({ method: "handback", params: { player: "kira", from: 25 } });
    expect(next.player?.more).toBe(false);
    const clean = parseHandbackPlayer("handback Kira: scripts=none objvars=none items=none from=0 looked=12 more=0");
    expect(clean && handbackPlayerLines(clean)).toEqual(["Kira: none of the bridge's scripts is attached; none of the bridge's objvars is set", "  objects 1 to 12 of the inventory and datapad: none carries the bridge's scripts or objvars", "Nothing of the bridge is left on this character."]);
  });
});
