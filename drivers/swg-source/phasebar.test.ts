// The countdown bar of a phase's last hour (#396): its prompt, the part of its hour already gone, and the bar's own
// rules against a made-up game and store: who is in the ledger (all of it, however many lines), shown once, shown again
// at a login, closed when the phase ends early or the setting goes off (and tried again until the game says so),
// forgotten when the character is not online, the bars of before a restart, the shows the game refused for good, the
// Game master's narrate switched off, one tick at a time and so many shows a minute. The flows through the service's
// own tools are in story.test.ts.
import { describe, expect, it } from "vitest";
import { BAR_KEY, BAR_SECONDS, BAR_SHOWS_PER_TICK, BAR_TRIES, barElapsed, barPrompt, createPhaseBar, type PhaseBarDeps } from "./phasebar.ts";
import { openStore, type ArcRun, type Content } from "../../packages/core/store.ts";
import type { CloseAnswer, TimerAnswer } from "./countdown.ts";

describe("the bar of a phase's last hour", () => {
  const ends = Date.parse("2027-01-02T10:00:00Z");
  it("counts the part of the hour already gone, and nothing outside the hour", () => {
    expect(barElapsed(ends, ends - BAR_SECONDS * 1000)).toBe(0);
    expect(barElapsed(ends, ends - 30 * 60_000)).toBe(1800);
    expect(barElapsed(ends, ends - 1500)).toBe(BAR_SECONDS - 2);
    expect(barElapsed(ends, ends - 1)).toBe(BAR_SECONDS - 1);
    // before the hour, at the end and after it: no bar (a login after the deadline sends nothing)
    expect(barElapsed(ends, ends - BAR_SECONDS * 1000 - 1000)).toBeUndefined();
    expect(barElapsed(ends, ends)).toBeUndefined();
    expect(barElapsed(ends, ends + 60_000)).toBeUndefined();
  });

  it("says what the seconds count, in one line the bridge takes", () => {
    expect(barPrompt({ title: "The Pass" }, { title: "Hold the pass" })).toBe("The Pass: Hold the pass ends in");
    const long = barPrompt({ title: "A".repeat(80) }, { title: "B".repeat(80) + "\n" + "C".repeat(80) });
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).toMatch(/… ends in$/);
    expect(long).not.toContain("\n");
  });
});

const DAY = 86_400_000;
const START = Date.parse("2027-01-01T10:00:00Z");
/** Half an hour before the one-day phase ends. */
const IN_HOUR = START + DAY - 30 * 60_000;

/** A made-up game and store: one arc of a one-day phase, its ledger, who is online, and what the game answers. */
function world(o: { ledger?: string[]; online?: string[]; on?: boolean; kept?: string; leases?: boolean } = {}) {
  let now = IN_HOUR;
  const run: ArcRun = { arc: "the-pass", state: "running", phase: 0, phaseStarted: new Date(START).toISOString(), count: 0, started: new Date(START).toISOString(), updated: new Date(START).toISOString() };
  const arc = { id: "the-pass", kind: "arc", title: "The Pass", data: JSON.stringify({ phases: [{ title: "Hold the pass", text: "Hold it.", days: 1 }, { title: "After", text: "Quiet." }] }) } as Content;
  const kv = new Map<string, string>(o.kept ? [[BAR_KEY, o.kept]] : []);
  const g = {
    run,
    kv,
    ledger: new Set(o.ledger ?? ["kira", "vess"]),
    online: o.online ?? ["kira", "tobin"],
    on: o.on ?? true,
    /** What the game does with the next shows and closes; empty: it does what was asked. */
    showSays: [] as Array<TimerAnswer | Error>,
    closeSays: [] as Array<CloseAnswer | Error>,
    off: undefined as string | undefined,
    refuse: new Set<string>(),
    /** Each bar the game holds open, by player, and every call it got. */
    bars: new Map<string, string>(),
    calls: [] as string[],
    decided: [] as string[],
    log: [] as string[],
    page: 100,
    /** The live lease token (o.leases): a bar opened under another is closed by the game (bridge 10). */
    epoch: "run.0",
    move: (ms: number) => void (now += ms),
    at: (ms: number) => void (now = ms),
  };
  const deps: PhaseBarDeps = {
    now: () => now,
    store: async () => ({
      listArcRuns: async () => (g.run.state === "running" ? [g.run] : []),
      getContent: async (id: string) => (id === arc.id ? arc : undefined),
      ledgerPlayers: async (a: string, phase: number) => (a === run.arc && phase === 0 ? [...g.ledger] : []),
      settings: async () => (g.on ? { arcPhaseBar: { value: "on", by: "operator", at: "x" } } : {}),
      kvGet: async (k: string) => g.kv.get(k),
      kvSet: async (k: string, v: string) => void g.kv.set(k, v),
    }) as never,
    online: async () => g.online,
    off: async () => g.off,
    decide: async (player) => {
      g.decided.push(player);
      return g.refuse.has(player) ? `a test's refusal for ${player}` : undefined;
    },
    show: async (player, _text, seconds, elapsed) => {
      g.calls.push(`show ${player} ${seconds} elapsed=${elapsed}`);
      const said = g.showSays.shift();
      if (said instanceof Error) throw said;
      if (said) return said;
      const page = String(++g.page);
      g.bars.set(player, page);
      return { kind: "shown", page, seconds, left: seconds - elapsed, ...(o.leases ? { mark: { lease: g.epoch, pid: "10" } } : {}) };
    },
    ...(o.leases ? { gone: (mark: { lease: string }) => mark.lease !== g.epoch } : {}),
    close: async (player, page) => {
      g.calls.push(`close ${player} ${page}`);
      const said = g.closeSays.shift();
      if (said instanceof Error) throw said;
      if (said) return said;
      if (g.bars.get(player) !== page) return g.bars.has(player) ? { kind: "other_open", page, open: g.bars.get(player) ?? "" } : { kind: "none" };
      g.bars.delete(player);
      return { kind: "closed", page };
    },
    log: (line) => void g.log.push(line),
  };
  return { g, bar: createPhaseBar(deps), deps };
}
const shows = (calls: readonly string[]) => calls.filter((c) => c.startsWith("show"));
const closes = (calls: readonly string[]) => calls.filter((c) => c.startsWith("close"));

describe("the service's countdown bar, against a made-up game", () => {
  it("is shown once to the ledger online, again at a login, and closed by its page when the phase ends early", async () => {
    const { g, bar } = world();
    await bar.tick();
    // kira is in the ledger and online; tobin is online and not in it; vess is in it and offline
    expect(g.calls).toEqual(["show kira 3600 elapsed=1800"]);
    await bar.tick();
    await bar.tick();
    expect(shows(g.calls)).toHaveLength(1);
    // the game drops the bar with the logout; at the login it is shown again, with the time already gone
    g.bars.clear();
    bar.logout("kira");
    g.move(10 * 60_000);
    await bar.login("Kira");
    expect(g.calls.at(-1)).toBe("show kira 3600 elapsed=2400");
    // vess comes online: hers at the next minute
    g.online.push("vess");
    await bar.tick();
    expect(g.calls.at(-1)).toMatch(/^show vess 3600 elapsed=2400$/);
    // the phase ends early: each bar closed by its own page, then nothing more
    const pages = { kira: g.bars.get("kira"), vess: g.bars.get("vess") };
    g.run.phase = 1;
    g.run.phaseStarted = new Date(IN_HOUR + 10 * 60_000).toISOString();
    await bar.tick();
    expect(closes(g.calls).sort()).toEqual([`close kira ${pages.kira}`, `close vess ${pages.vess}`]);
    expect(bar.open().size).toBe(0);
    expect(g.bars.size).toBe(0);
    await bar.tick();
    expect(g.calls).toHaveLength(5);
  });

  it("shows nothing while the setting is off, and closes the bars it opened when it goes off", async () => {
    const { g, bar } = world({ on: false });
    await bar.tick();
    expect(g.calls).toEqual([]);
    g.on = true;
    await bar.tick();
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800"]);
    g.on = false;
    await bar.tick();
    expect(closes(g.calls)).toEqual([`close kira 101`]);
    expect(g.log.at(-1)).toBe("kira: the bar of the-pass phase 1 is closed (the setting is off)");
    expect(bar.open().size).toBe(0);
  });

  it("tries a close the game did not confirm again each minute, until the game says so or the bar reaches zero", async () => {
    const { g, bar } = world();
    await bar.tick();
    g.on = false;
    // the game cannot reach kira's client, then the bridge does not answer: the bar is still theirs to close
    g.closeSays.push({ kind: "no_client", page: "101" }, new Error("the game did not answer"));
    await bar.tick();
    await bar.tick();
    expect(bar.open().has("kira")).toBe(true);
    expect(g.log.slice(-2)).toEqual([expect.stringContaining("was not closed (the setting is off): their client is not connected; tried again"), expect.stringContaining("could not be closed (the setting is off): the game did not answer; tried again")]);
    await bar.tick();
    expect(closes(g.calls)).toEqual(["close kira 101", "close kira 101", "close kira 101"]);
    expect(bar.open().size).toBe(0);
    expect(g.bars.size).toBe(0);
    // a close that never goes through is given up when the bar reached zero by itself
    const other = world();
    await other.bar.tick();
    other.g.on = false;
    other.g.closeSays.push(...Array.from({ length: 5 }, () => ({ kind: "no_client", page: "101" }) as CloseAnswer));
    await other.bar.tick();
    other.g.at(START + DAY);
    await other.bar.tick();
    expect(closes(other.g.calls)).toEqual(["close kira 101"]);
    expect(other.bar.open().size).toBe(0);
  });

  it("forgets a character who is not online any more, so a missed logout does not hide the bar at the next login", async () => {
    const { g, bar } = world();
    await bar.tick();
    // kira logs out and no logout event comes (the game writes none without the bridge's lease)
    g.online = ["tobin"];
    g.bars.clear();
    await bar.tick();
    expect(bar.open().size).toBe(0);
    expect(closes(g.calls)).toEqual([]);
    // back, and no login event either: the next minute shows it again
    g.online = ["kira", "tobin"];
    g.move(5 * 60_000);
    await bar.tick();
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800", "show kira 3600 elapsed=2100"]);
  });

  it("bridge 10: a bar the game closed at the end of its lease, or by a handback clean of the character, is shown again; a bar shown after the clean is kept", async () => {
    const { g, bar, deps } = world({ leases: true });
    await bar.tick();
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800"]);
    expect(bar.open().get("kira")?.mark).toEqual({ lease: "run.0", pid: "10" });
    // the lease of her game server ended: the game closed the bar, writing nothing; the next minute shows it again
    g.epoch = "run.1";
    g.bars.clear();
    g.move(60_000);
    await bar.tick();
    expect(g.log.some((l) => l.includes("kira: the bar of the-pass phase 1 was closed by the game at the end of the lease it was opened under"))).toBe(true);
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800", "show kira 3600 elapsed=1860"]);
    expect(closes(g.calls)).toEqual([]);
    // a clean of her from before that bar was shown: it is not the bar the clean closed, and it stays
    bar.cleaned("Kira", deps.now() - 1000);
    expect(bar.open().has("kira")).toBe(true);
    // a clean after it: the clean closed it, and the next minute shows it again
    g.move(60_000);
    g.bars.clear();
    bar.cleaned("Kira", deps.now());
    expect(bar.open().has("kira")).toBe(false);
    await bar.tick();
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800", "show kira 3600 elapsed=1860", "show kira 3600 elapsed=1920"]);
  });

  it("knows the bars it opened before a restart: one whose phase ended is closed by its page, one still running is not shown twice", async () => {
    const before = world();
    await before.bar.tick();
    expect(JSON.parse(before.g.kv.get(BAR_KEY) ?? "[]")).toEqual([["kira", { arc: "the-pass", phase: 0, ends: START + DAY, page: "101", at: IN_HOUR }]]);
    // the service stops without its graceful stop, and starts again while the phase still runs: nothing is sent twice
    const still = world({ kept: before.g.kv.get(BAR_KEY) });
    await still.bar.tick();
    expect(still.g.calls).toEqual([]);
    expect([...still.bar.open().keys()]).toEqual(["kira"]);
    // it starts again after the phase ended early: kira's bar (page 101 of this service's) is closed; another bar is not touched
    const after = world({ kept: before.g.kv.get(BAR_KEY) });
    after.g.bars.set("kira", "101");
    after.g.bars.set("vess", "7");
    after.g.run.state = "ended";
    await after.bar.tick();
    expect(after.g.calls).toEqual(["close kira 101"]);
    expect([...after.g.bars.keys()]).toEqual(["vess"]);
    expect(JSON.parse(after.g.kv.get(BAR_KEY) ?? "")).toEqual([]);
    // the open bar is another page now (someone else's): it is left open, and this service's is forgotten
    const other = world({ kept: before.g.kv.get(BAR_KEY) });
    other.g.bars.set("kira", "55");
    other.g.run.state = "ended";
    await other.bar.tick();
    expect(other.g.bars.get("kira")).toBe("55");
    expect(other.bar.open().size).toBe(0);
    // a bar whose hour is over by the time the service is back is only forgotten
    const late = world({ kept: before.g.kv.get(BAR_KEY) });
    late.g.at(START + DAY + 60_000);
    await late.bar.tick();
    expect(late.g.calls).toEqual([]);
    expect(late.bar.open().size).toBe(0);
  });

  it("asks the roles once a window, and does not retry a show the game refused for good; a passing failure is tried BAR_TRIES times", async () => {
    const { g, bar } = world({ ledger: ["kira", "vess", "tobin"], online: ["kira", "vess", "tobin"] });
    g.refuse.add("vess");
    // the bridge has no timer for kira (the service's own refusal), and tobin's client is busy every time
    g.showSays.push({ kind: "refused", text: "narrate how=timer needs bridge 9; the game runs bridge 8" });
    for (let i = 0; i < 10; i++) g.showSays.push({ kind: "not_opened" });
    for (let i = 0; i < 5; i++) await bar.tick();
    expect(g.decided.filter((p) => p === "vess")).toHaveLength(1);
    expect(shows(g.calls).filter((c) => c.startsWith("show kira"))).toHaveLength(1);
    expect(shows(g.calls).filter((c) => c.startsWith("show tobin"))).toHaveLength(BAR_TRIES);
    expect(g.log.filter((l) => l.startsWith("tobin")).at(-1)).toContain(`${BAR_TRIES} tries failed: not tried again in this phase's last hour`);
    expect(bar.open().size).toBe(0);
  });

  it("shows nothing while the Game master's narrate is switched off, and says so once", async () => {
    const { g, bar } = world();
    g.off = "the tool narrate is switched off for this agent on this server (Rules)";
    await bar.tick();
    await bar.tick();
    await bar.login("kira");
    expect(g.calls).toEqual([]);
    expect(g.decided).toEqual([]);
    expect(g.log.filter((l) => l.includes("switched off"))).toEqual(["no countdown bar is shown: the tool narrate is switched off for this agent on this server (Rules)"]);
    g.off = undefined;
    await bar.tick();
    expect(g.log).toContain("countdown bars are shown again");
    expect(shows(g.calls)).toEqual(["show kira 3600 elapsed=1800"]);
  });

  it("runs one tick at a time, and sends BAR_SHOWS_PER_TICK shows a minute at most", async () => {
    const many = Array.from({ length: BAR_SHOWS_PER_TICK + 5 }, (_, i) => `hero${i}`);
    const { g, bar, deps } = world({ ledger: many, online: many });
    // the game is slow: a second minute that comes while the first runs does nothing
    let release: () => void = () => undefined;
    const slow = new Promise<void>((r) => (release = r));
    const show = deps.show;
    deps.show = async (...a) => {
      await slow;
      return show(...a);
    };
    const first = bar.tick();
    expect(await bar.tick()).toEqual([]);
    release();
    await first;
    expect(shows(g.calls)).toHaveLength(BAR_SHOWS_PER_TICK);
    expect(g.log).toContain(`${BAR_SHOWS_PER_TICK} bars were sent this minute: the others get theirs at the next minute`);
    await bar.tick();
    expect(new Set(shows(g.calls).map((c) => c.split(" ")[1]))).toEqual(new Set(many));
  });

  it("closes every bar it opened at a graceful stop, and keeps one the game did not close for the next start", async () => {
    const { g, bar } = world({ online: ["kira", "vess"] });
    await bar.tick();
    // kira's client does not answer the close; vess's bar is closed
    g.closeSays.push({ kind: "no_client", page: "101" });
    const lines = await bar.stop();
    expect(lines).toEqual([expect.stringMatching(/^kira: .* was not closed \(the service stops\)/), expect.stringMatching(/^vess: .* is closed \(the service stops\)$/)]);
    expect(JSON.parse(g.kv.get(BAR_KEY) ?? "")).toEqual([["kira", expect.objectContaining({ page: "101" })]]);
  });
});

describe("the bar's ledger, in a store", () => {
  it("holds every character of the phase, past the 2000 newest lines", async () => {
    const store = await openStore({});
    try {
      const at = new Date(START).toISOString();
      await store.saveContent({ id: "the-pass", kind: "arc", title: "The Pass", summary: "Hold it.", text: "Raiders.", author: "human", data: JSON.stringify({ phases: [{ title: "Hold the pass", text: "Hold it.", days: 1 }] }) }, "operator", at);
      await store.startArcRun("the-pass", at);
      await store.setSetting("arcPhaseBar", "on", "operator", at);
      // kira's one line is the oldest; 2100 newer lines of vess's bury it
      await store.addParticipation({ ts: at, arc: "the-pass", phase: 0, player: "kira", what: "count", amount: 1, text: "" });
      for (let i = 0; i < 2100; i++) await store.addParticipation({ ts: at, arc: "the-pass", phase: 0, player: "vess", what: "count", amount: 1, text: "" });
      const shown: string[] = [];
      const bar = createPhaseBar({
        store: async () => store,
        now: () => IN_HOUR,
        online: async () => ["kira"],
        decide: async () => undefined,
        show: async (player, _t, seconds, elapsed) => {
          shown.push(player);
          return { kind: "shown", page: "1", seconds, left: seconds - elapsed };
        },
        close: async () => ({ kind: "none" }),
      });
      await bar.tick();
      expect(shown).toEqual(["kira"]);
    } finally {
      await store.close();
    }
  }, 60_000);
});
