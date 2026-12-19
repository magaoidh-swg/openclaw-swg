/**
 * The service's lease on each game server (bridge 10, docs/design/gm-bridge-protocol.md, `lease`; issues #539, #540).
 *
 * A game server of bridge 10 observes players (login, logout, survey, report, Chronicle, scene, prop and interest
 * events) and keeps what the bridge placed only while this service holds its lease there, and the lease is per game
 * server PROCESS, kept in that process's memory: `game any` reaches one of them only. So every round:
 *
 *   game enumerate → each game server process (pid, ospid, scene)
 *     → the game master switched off: `lease action=off` to each, once (nothing is held)
 *     → the switch cannot be read: nothing is renewed (fail closed), and the log and the pages say so
 *     → a process not leased yet (new, started again, its last renewal refused or unanswered): `lease action=renew ttl=900`
 *     → a leased one whose last renewal is LEASE_RENEW_MS old: renewed again
 *     → a process no longer listed: forgotten
 *
 * The clock calls `round` every minute, so a planet that started later is leased within a minute, and a process that
 * was started again (a new ospid) is unleased until the next round.
 *
 * **One renewal in flight per process**, whoever asks for it (the clock's round, a recovery, a loss): a second asker
 * joins the one under way, or waits for it and then sends its own, never one beside it.
 *
 * **Off is a latch.** `switchOff` (the Setup page's switch, the stop switch) and `offAll` (a graceful stop of the
 * service) set it in this process's memory before anything else is done; from then on no renewal starts, from the
 * clock, a recovery or a round already under way. Each process's final `off` is sent after that process's renewal in
 * flight has answered. A renewal that answers after the latch was set (the off's deadline passed before it answered)
 * is followed by an off to that process at once, so no renewal answer leaves the game leased after an off. `switchOn`
 * lifts the switch's latch; a stop's latch is never lifted.
 *
 * **A verb refused for want of the lease** (only the gated verbs, in the game's exact words: `LEASE_GATED`) asks for
 * `recover`: the refusing process alone is renewed (a planet's process for `world place` and `lair place`), and
 * concurrent recoveries of one process are one, not started again within RECOVER_GAP_MS of the last. For a player verb,
 * whose process the reply does not name, nothing that came before the refusal counts: every process the game has not
 * confirmed leased since the refusal is asked `lease action=get`, and one that answers `lease=0` is renewed; the answer
 * of a recovery for another refusal is never reused. Only a gated verb is sent again after it. **Any answer that says the bridge is not leased** (`saysNotLeased`, whatever
 * the verb, in a reply line or a result) calls `lost`: the process it names is marked lost at once and renewed, without
 * waiting for the clock, and the gap does not hold back a renewal of a process whose last answer was `lease=1`.
 *
 * **A row is what the game last answered, and when.** Nothing counts the time left down on this service's clock: a
 * lease that ends from outside (an off sent by hand, a game server's own clock) shows in the game's next answer, never
 * in a guess. `status`, the Home page and the overview say the answer and how long ago it came.
 *
 * **Handback mode ends the lease** (GM bridge 10, #566). A game server process in handback mode has given its lease up
 * and refuses a renewal in the words `HANDBACK_REFUSAL`. The service enters handback mode only after switching the game
 * master off (the latch above), and never sends a renewal to a process it knows is in handback mode (`setHandback`, or
 * such a refusal): its row says `handback`. Ending handback mode (`setHandback(pid, false)`, or a new process for the
 * planet) lets the next round renew it, once the game master is switched on; ending it leases nothing by itself.
 *
 * Nothing is stored: the rows are what the game answered since this service started. The switch is a setting
 * (`LEASE_OFF_KEY`), so it holds across a restart of the service.
 */
import type { BridgeMethod, BridgeReply } from "./bridge.js";
import { bridgeName, BRIDGE_REQUIRED, hasVerb, type BridgeInfo } from "./hello.js";
import type { GameServerRow } from "./parse.js";

/** The lease's length on each renewal, in seconds: the protocol's rhythm (15 minutes), within its 60 to 3600. */
export const LEASE_TTL_S = 900;
/** How often a leased process is renewed: every five minutes, three renewals inside one ttl. */
export const LEASE_RENEW_MS = 5 * 60_000;
/** A recovery (a verb refused for want of the lease) is not started again within this long of the last one. */
export const RECOVER_GAP_MS = 15_000;
/** A renewal answered this close to the end of the lease last confirmed is taken as a new lease (the game's clock and this one differ). */
export const ENDS_MARGIN_MS = 2_000;
/** At a stop, how long the list of game servers is waited for before the last known processes are used. */
export const LIST_STALL_MS = 2_000;
/** The setting that switches the game master off in the game: no lease is held while it is set. Its value: `{"why": …}`. */
export const LEASE_OFF_KEY = "bridge.lease.off";
export const leaseOffValue = (why: string): string => JSON.stringify({ why: why.trim().slice(0, 300) });

/** The game's refusal of a renewal on a game server in handback mode (gm.gm_bridge), word for word (#566). */
export const HANDBACK_REFUSAL = "handback: this game server is in handback mode (handback action=resume first)";

/** The game's own refusals for want of the lease (gm_bridge_lib.NOT_LEASED and what each verb adds), word for word. */
export const NOT_LEASED_PLACED = "the bridge is not leased on this game server (lease action=renew first); nothing placed";
export const NOT_LEASED_INTEREST = "the bridge is not leased on this game server (lease action=renew first); no interest kept";
/** What every refusal for want of the lease starts with (gm_bridge_lib.NOT_LEASED), whatever the verb adds after it. */
export const NOT_LEASED = "the bridge is not leased on this game server (lease action=renew first)";

/** Whether any answer of the game (a reply line, a result's detail) says that the game server holds no lease from this service. */
export const saysNotLeased = (text: string | undefined): boolean => (text ?? "").includes(NOT_LEASED);

/**
 * The verbs the game refuses for want of the lease, and where it says so: in the reply line (`world` and `lair`
 * `action=place`, on a planet's own process) or in the failed result (`spawn`, `prop`, `scene`, `interest action=add`,
 * on the player's process). Only these are renewed and sent again; any other refusal is answered as it came.
 */
export const LEASE_GATED: ReadonlyArray<{ method: BridgeMethod; action?: string; in: "reply" | "result"; refusal: string }> = [
  { method: "world", action: "place", in: "reply", refusal: NOT_LEASED_PLACED },
  { method: "lair", action: "place", in: "reply", refusal: NOT_LEASED_PLACED },
  { method: "spawn", in: "result", refusal: NOT_LEASED_PLACED },
  { method: "prop", in: "result", refusal: NOT_LEASED_PLACED },
  { method: "scene", in: "result", refusal: NOT_LEASED_PLACED },
  { method: "interest", action: "add", in: "result", refusal: NOT_LEASED_INTEREST },
];

/** Whether this answer of this call is the game's refusal for want of the lease (and so worth one renewal and one resend). */
export function leaseRefused(method: BridgeMethod, params: Record<string, unknown>, where: "reply" | "result", text: string | undefined): boolean {
  const said = (text ?? "").trim();
  return LEASE_GATED.some((g) => g.method === method && g.in === where && (g.action === undefined || params.action === g.action) && said === g.refusal);
}

/** How one game server process stands with this service's lease. */
export interface LeaseRow {
  pid: string;
  ospid: string;
  scene: string;
  /**
   * leased: the last renewal was answered `lease=1`. off: this service gave the lease up there (the switch is off).
   * refused: the game answered an error. unanswered: no reply line (a process that is starting, or stopped).
   * handback: the process is in handback mode (#566): it holds no lease and none is sent until handback mode ends there.
   * lost: an answer of the game said this process holds no lease (a verb refused for want of it, `get` answered
   * `lease=0`): ended from outside, or run out; a renewal is under way.
   */
  state: "leased" | "off" | "refused" | "unanswered" | "lost" | "handback";
  /**
   * When the game's last answer about this process's lease came, and the seconds the game said were left then. Never
   * counted down on this service's clock: the game's lease can end from outside, and only the game's answers say so.
   */
  at: string;
  left?: number;
  /** The game's words, for refused and unanswered. */
  why?: string;
}

/** What the last switch-off gave back that the lease does not (weather, war score, the login message), and what it could not. */
export interface GiveBack {
  at: string;
  done: string[];
  notDone: string[];
}

/** The lease as the pages show it: whether the game master is switched on in the game, and each process. */
export interface LeaseView {
  on: boolean;
  /** Why it is off, who switched it off and when. */
  off?: { why: string; by: string; at: string };
  /** Why no process is listed or none can be leased: the game is down, its bridge is older than 10, the switch cannot be read. */
  note?: string;
  /** The switch cannot be read: nothing is renewed until it can be (fail closed). */
  unreadable?: string;
  processes: LeaseRow[];
  /** What the last switch-off gave back, and what it could not (gm.ts `giveBack`). */
  giveBack?: GiveBack;
}

/** What an off came to on each process: confirmed `lease=0`, refused, or no answer (keeps the lease to its ttl). */
export interface OffReport {
  confirmed: string[];
  refused: string[];
  unanswered: string[];
  lines: string[];
}

export interface LeaseDeps {
  /** `game enumerate`, parsed: the game servers that run now. Throws when the console cannot be reached. */
  enumerate(signal?: AbortSignal): Promise<GameServerRow[]>;
  /** One `lease` call to one game server process (`game <pid> runScript gm.gm_bridge lease …`). */
  send(pid: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<BridgeReply>;
  /** What the game's bridge is (hello); undefined while the game is not up. */
  info(signal?: AbortSignal): Promise<BridgeInfo | undefined>;
  /** The switch: set when a person (or the stop switch) switched the game master off in the game. Throws when it cannot be read. */
  off(): Promise<{ why: string; by: string; at: string } | undefined>;
  now(): number;
  log(line: string): void;
  /** A process holds the lease again after it did not (the first lease, a recovery): what waited for it is tried again. */
  onLeased?(): void;
}

/** `lease=<0|1> left=<s> scene=<scene>`: the reply of every `lease` action. Undefined for anything else. */
export function parseLeaseReply(text: string): { lease: boolean; left: number; scene: string } | undefined {
  const m = /^lease=([01]) left=(\d+) scene=(\S*)$/.exec(text.trim());
  if (!m) return undefined;
  return { lease: m[1] === "1", left: Number(m[2]), scene: m[3] ?? "" };
}

const says = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A process, by its game server id and its process on the host: a planet started again has a new ospid. */
const keyOf = (row: Pick<GameServerRow, "pid" | "ospid">): string => `${row.pid}/${row.ospid}`;
const named = (g: Pick<GameServerRow, "pid" | "scene">): string => `${g.scene} (process ${g.pid})`;

/** How long ago, in plain words: `12 s ago`, `5 min ago`. */
export const agoWords = (seconds: number): string => (seconds < 120 ? `${seconds} s ago` : `${Math.round(seconds / 60)} min ago`);

/**
 * One line for each process: what the lease is there, for `status` and the logs. It says what the game last answered and
 * how long ago, never a time left counted down here: a lease ended from outside the service shows only in the game's
 * next answer.
 */
export function leaseLine(row: LeaseRow, now: number): string {
  const age = Math.max(0, Math.round((now - Date.parse(row.at)) / 1000));
  switch (row.state) {
    case "leased":
      return `${row.scene} (process ${row.pid}): leased: the game answered lease=1 with ${row.left ?? 0} s left, ${agoWords(age)}`;
    case "lost":
      return `${row.scene} (process ${row.pid}): not leased: the game said so ${agoWords(age)} (${row.why ?? "it holds no lease"}); renewed at once, or by the next round within a minute`;
    case "off":
      return `${row.scene} (process ${row.pid}): no lease (the game master is switched off in the game)`;
    case "refused":
      return `${row.scene} (process ${row.pid}): not leased, the game refused: ${row.why ?? "no reason given"}`;
    case "handback":
      return `${row.scene} (process ${row.pid}): no lease: in handback mode, which ended the lease there; nothing is renewed there until handback mode ends (End handback mode on the Setup page) and the game master is switched on`;
    default:
      return `${row.scene} (process ${row.pid}): not leased, no answer (${row.why ?? "the process may be starting"}); tried again within a minute`;
  }
}

export function createLease(d: LeaseDeps) {
  const rows = new Map<string, LeaseRow & { ms: number }>();
  /** Every process the last listing named: what a stop gives the lease up on when listing stalls. */
  let lastList: GameServerRow[] = [];
  /**
   * The order of what happens here: each refusal heard and each question sent takes the next number, so "sent after
   * that refusal" is exact (a clock's milliseconds can be equal).
   */
  let order = 0;
  const next = () => ++order;
  /** Each process's renewal in flight (one at most), and when it was sent (`order`): its off is sent after it has answered. */
  const pending = new Map<string, { p: Promise<LeaseRow>; n: number }>();
  /** When each process's last question about its lease was sent (`order`), by key: its row is the game's state since then. */
  const asked = new Map<string, number>();
  /** The latch, in this process's memory: set before any off is sent, and no renewal starts while it is. */
  let latched: { why: "stopping" | "switched"; at: string } | undefined;
  let note: string | undefined;
  let saidNote: string | undefined;
  let unreadable: string | undefined;
  let running: Promise<string[]> | undefined;
  let again = false;
  const recovering = new Map<string, Promise<boolean>>();
  const recovered = new Map<string, { ms: number; ok: boolean }>();
  /** The processes in handback mode (#566), by game server id, with the ospid they had then (a new ospid is a new process). */
  const inHandback = new Map<string, string | undefined>();
  const handbackHere = (game: Pick<GameServerRow, "pid" | "ospid">): boolean => {
    if (!inHandback.has(game.pid)) return false;
    const ospid = inHandback.get(game.pid);
    if (ospid === undefined || ospid === game.ospid) return true;
    inHandback.delete(game.pid); // started again: the new process is not in handback mode
    return false;
  };
  const handbackRow = (game: GameServerRow): LeaseRow & { ms: number } => ({ pid: game.pid, ospid: game.ospid, scene: game.scene, at: iso(), state: "handback", ms: d.now(), left: 0 });

  const iso = () => new Date(d.now()).toISOString();
  const games = async (signal?: AbortSignal) => {
    const list = (await d.enumerate(signal)).filter((g) => g.scene && g.scene !== "database");
    lastList = list;
    return list;
  };

  /** The switch as it stands: off (the latch, or the setting), on, or not readable (then nothing is renewed). */
  async function switchNow(): Promise<{ off?: { why: string; by: string; at: string }; unreadable?: string }> {
    if (latched?.why === "stopping") return { off: { why: "the service is stopping", by: "the service", at: latched.at } };
    try {
      const off = await d.off();
      if (unreadable) d.log("lease: the switch can be read again");
      unreadable = undefined;
      if (off) return { off };
      if (latched) return { off: { why: "switched off", by: "the service", at: latched.at } };
      return {};
    } catch (e) {
      const why = `the switch "the game master in the game" cannot be read (${says(e).slice(0, 200)}): no lease is renewed until it can be (fail closed); each game server keeps what it holds until its ttl`;
      if (unreadable !== why) d.log(`lease: ${why}`);
      unreadable = why;
      return { unreadable: why };
    }
  }

  /**
   * The lease tokens windows are opened under (bridge 10, windows.ts). Each game server process has its own lease, with
   * its own id in the game, and the game closes every window of `ask` and the countdown bar opened under a lease that is
   * not that process's live one. So a process's token is this run of the service, the process, and a number raised
   * each time a lease this service held there may have ended (the process said it holds none, was given up, went into
   * handback mode or stopped, or was renewed only after the lease it last confirmed had run out), or the game master
   * was switched off. The galaxy's token is raised at any of those on any process: a window whose process is not known
   * is taken as closed at any of them (one of an earlier run only once this run has seen a lease end: `windowGone`).
   */
  const run = `${Math.floor(d.now()).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let generation = 0;
  /** Switch-offs (and the stop's latch) in this run: every process's lease ended with them. */
  let offs = 0;
  /** Each process's leases that may have ended in this run, by game server id. */
  const ends = new Map<string, number>();
  /** When each process's lease ends, as its last `lease=1` answer said (ms): a renewal answered after it is a new lease. */
  const until = new Map<string, number>();
  const bump = (pid?: string) => {
    generation += 1;
    if (pid !== undefined) ends.set(pid, (ends.get(pid) ?? 0) + 1);
  };
  /** A process's lease is known to have ended (or may have): what was opened under it is closed. */
  const ended = (k: string) => {
    if (until.delete(k)) bump(k.split("/")[0]);
  };
  /** The lease token now: of a process (its game server id), or of the galaxy. */
  const epoch = (pid?: string): string => (pid === undefined ? `${run}.${generation}` : `${run}.p${pid}.${(ends.get(pid) ?? 0) + offs}`);

  function record(game: GameServerRow, row: LeaseRow & { ms: number }): LeaseRow {
    const k = keyOf(game);
    const before = rows.get(k)?.state;
    rows.set(k, row);
    if (row.state === "leased") {
      const now = d.now();
      const end = until.get(k);
      // a lease answered after the one this service last confirmed ran out is a new one (its id is new in the game)
      if (end !== undefined && now > end - ENDS_MARGIN_MS) bump(game.pid);
      until.set(k, now + (row.left ?? 0) * 1000);
    } else if (row.state === "lost" || row.state === "off" || row.state === "handback") ended(k);
    if (before !== row.state && row.state !== "leased" && row.state !== "off") d.log(`lease: ${leaseLine(row, d.now())}`);
    if (row.state === "leased" && before !== "leased") d.onLeased?.();
    return row;
  }

  /** Send one action to one process and keep what it answered. A renewal is never sent once the latch is set. */
  async function one(game: GameServerRow, action: "renew" | "off" | "get", signal?: AbortSignal): Promise<LeaseRow> {
    const at = iso();
    const base = { pid: game.pid, ospid: game.ospid, scene: game.scene, at };
    if (action === "renew" && latched) return rows.get(keyOf(game)) ?? { ...base, state: "off" };
    // never a renewal to a process in handback mode (#566)
    if (action === "renew" && handbackHere(game)) return record(game, handbackRow(game));
    const sent = next();
    let row: LeaseRow & { ms: number };
    try {
      const reply = await d.send(game.pid, action === "renew" ? { action, ttl: LEASE_TTL_S } : { action }, signal);
      const said = reply.ok ? parseLeaseReply(reply.text) : undefined;
      const scene = said?.scene || game.scene;
      if (action === "renew" && !reply.ok && reply.text.trim() === HANDBACK_REFUSAL) {
        // in handback mode, set there by a person or the console: kept, and not renewed again until it ends
        inHandback.set(game.pid, game.ospid);
        row = { ...handbackRow(game), scene };
      } else if (!reply.ok || !said) row = { ...base, state: "refused", ms: d.now(), why: reply.text || "no reason given" };
      else if (action === "off") row = said.lease ? { ...base, scene, state: "refused", ms: d.now(), why: "it answered lease=1 to an off" } : { ...base, scene, state: "off", ms: d.now(), left: 0 };
      else if (said.lease) row = { ...base, scene, state: "leased", ms: action === "get" ? d.now() - Math.max(0, LEASE_TTL_S - said.left) * 1000 : d.now(), left: said.left };
      else row = action === "get" ? { ...base, scene, state: "lost", ms: d.now(), left: 0, why: "lease action=get answered lease=0" } : { ...base, scene, state: "refused", ms: d.now(), why: "it answered lease=0 to a renewal" };
    } catch (e) {
      row = { ...base, state: "unanswered", ms: d.now(), why: says(e).slice(0, 200) };
    }
    asked.set(keyOf(game), Math.max(asked.get(keyOf(game)) ?? 0, sent));
    return record(game, row);
  }

  /**
   * A renewal of one process: the one in flight there, joined, or a new one, kept as that process's renewal in flight
   * until it has answered. One that answers after the latch was set is followed by an off, whatever it answered: the
   * game may hold the lease it gave, and the off is the last word.
   */
  function renew(game: GameServerRow, signal?: AbortSignal): Promise<LeaseRow> {
    const k = keyOf(game);
    const inFlight = pending.get(k);
    if (inFlight) return inFlight.p;
    if (latched) return Promise.resolve(rows.get(k) ?? { pid: game.pid, ospid: game.ospid, scene: game.scene, at: iso(), state: "off" as const });
    const p = (async () => {
      const row = await one(game, "renew", signal);
      if (!latched) return row;
      const after = await one(game, "off", signal);
      d.log(`lease: ${named(game)}: a renewal answered after the game master was switched off; the off was sent again: ${after.state === "off" ? "confirmed lease=0" : `not confirmed (${after.why ?? after.state}); the next off tries again`}`);
      return after;
    })();
    pending.set(k, { p, n: next() });
    void p.finally(() => {
      if (pending.get(k)?.p === p) pending.delete(k);
    });
    return p;
  }

  /** A renewal of one process sent after `since` (`order`): the one in flight if it was, else a new one after it. */
  async function renewSince(game: GameServerRow, since: number, signal?: AbortSignal): Promise<LeaseRow> {
    for (;;) {
      const inFlight = pending.get(keyOf(game));
      if (!inFlight || inFlight.n > since) return renew(game, signal);
      await inFlight.p.catch(() => undefined);
    }
  }

  /** The off of one process, sent after its renewal in flight has answered (or by `late`, when it has none by then). */
  async function offOne(game: GameServerRow, signal: AbortSignal | undefined, late?: Promise<"late">): Promise<LeaseRow | "late"> {
    const inFlight = pending.get(keyOf(game))?.p;
    if (inFlight) {
      const settled = inFlight.then((row) => row, () => undefined);
      const waited = await (late ? Promise.race([settled, late]) : settled);
      if (waited === "late") return "late";
      // a renewal that answered after the latch sent its own off then: that off, confirmed, is this one
      if (waited?.state === "off") return waited;
    }
    return late ? Promise.race([one(game, "off", signal), late]) : one(game, "off", signal);
  }

  /** Why nothing can be leased now, or undefined when the game can be. Said once in the log each time it changes. */
  async function blocked(signal?: AbortSignal): Promise<string | undefined> {
    const info = await d.info(signal).catch(() => undefined);
    if (!info) return "the game is not up: nothing to lease";
    if (!hasVerb(info, "lease")) return `the game runs ${bridgeName(info)}, which has no lease: this service speaks GM bridge ${BRIDGE_REQUIRED} (install the bridge release gm-bridge-${BRIDGE_REQUIRED}, compile, and restart the game)`;
    return undefined;
  }

  async function work(force: boolean, signal?: AbortSignal): Promise<string[]> {
    note = await blocked(signal);
    if (note) {
      rows.clear();
      if (saidNote !== note) d.log(`lease: ${note}`);
      saidNote = note;
      return [note];
    }
    saidNote = undefined;
    const list = await games(signal);
    const seen = new Set(list.map(keyOf));
    for (const k of [...rows.keys()]) {
      if (seen.has(k)) continue;
      rows.delete(k);
      ended(k);
    }
    const sw = await switchNow();
    if (sw.unreadable) return [sw.unreadable];
    const now = d.now();
    const out: string[] = [];
    await Promise.all(
      list.map(async (game) => {
        const prev = rows.get(keyOf(game));
        if (sw.off) {
          // given up once on each process while the switch is off; a process that starts meanwhile starts with none
          if (prev?.state === "off") return;
          const row = await offOne(game, signal);
          if (row !== "late") out.push(leaseLine(row, d.now()));
          return;
        }
        if (handbackHere(game)) {
          if (prev?.state !== "handback") out.push(leaseLine(record(game, handbackRow(game)), d.now()));
          return;
        }
        if (!force && prev?.state === "leased" && now - prev.ms < LEASE_RENEW_MS) return;
        out.push(leaseLine(await renew(game, signal), d.now()));
      }),
    );
    return out;
  }

  /** One round: every process leased, renewed when due, or given up when the switch is off. One at a time. Never throws. */
  function round(signal?: AbortSignal, force = false): Promise<string[]> {
    if (latched?.why === "stopping") return Promise.resolve(["the service is stopping: nothing is renewed"]);
    if (running) {
      if (force) again = true;
      return running;
    }
    running = (async () => {
      try {
        let lines = await work(force, signal);
        // asked for again while a round was under way (the switch was turned): once more, at once
        while (again) {
          again = false;
          lines = await work(true, signal);
        }
        return lines;
      } catch (e) {
        const why = `the game servers could not be listed: ${says(e)}`;
        if (saidNote !== why) d.log(`lease: ${why}`);
        saidNote = why;
        return [why];
      } finally {
        running = undefined;
      }
    })();
    return running;
  }

  /** The processes to give the lease up on: listed now, or, when listing fails or stalls, the last known ones. */
  async function processesForOff(signal: AbortSignal | undefined, stallMs: number): Promise<{ list: GameServerRow[]; note?: string }> {
    const known = (): GameServerRow[] => {
      const byKey = new Map<string, GameServerRow>();
      for (const g of lastList) byKey.set(keyOf(g), g);
      for (const r of rows.values()) byKey.set(keyOf(r), { pid: r.pid, ospid: r.ospid, address: "", scene: r.scene });
      return [...byKey.values()];
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<"stalled">((resolve) => {
      timer = setTimeout(() => resolve("stalled"), Math.max(0, stallMs));
      (timer as { unref?: () => void }).unref?.();
    });
    try {
      const listed = await Promise.race([games(signal), stalled]);
      if (listed !== "stalled") return { list: listed };
      return { list: known(), note: `listing the game servers did not answer within ${stallMs >= 1000 ? `${Math.round(stallMs / 1000)} s` : `${Math.round(stallMs)} ms`}: the off went to the ${known().length} last known` };
    } catch (e) {
      return { list: known(), note: `the game servers could not be listed (${says(e)}): the off went to the ${known().length} last known` };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Give the lease up on every process by `deadline` (each after its renewal in flight), and say who confirmed it. */
  async function giveUp(signal: AbortSignal | undefined, deadline: number): Promise<OffReport> {
    const { list, note: listNote } = await processesForOff(signal, Math.min(LIST_STALL_MS, Math.max(0, (deadline - d.now()) / 2)));
    const report: OffReport = { confirmed: [], refused: [], unanswered: [], lines: listNote ? [listNote] : [] };
    if (!list.length) {
      report.lines.push("no game server is known to run: nothing was leased");
      return report;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), Math.max(0, deadline - d.now()));
      (timer as { unref?: () => void }).unref?.();
    });
    const answers = await Promise.all(list.map((g) => offOne(g, signal, late)));
    if (timer) clearTimeout(timer);
    answers.forEach((a, i) => {
      const g = list[i] as GameServerRow;
      if (a === "late") report.unanswered.push(`${named(g)}: no answer by the deadline`);
      else if (a.state === "off") report.confirmed.push(named(g));
      else if (a.state === "unanswered") report.unanswered.push(`${named(g)}: ${a.why ?? "no answer"}`);
      else report.refused.push(`${named(g)}: ${a.why ?? "refused"}`);
    });
    if (report.confirmed.length) report.lines.push(`confirmed lease=0 (no lease, nothing observed, what was placed goes within 30 s): ${report.confirmed.join(", ")}`);
    if (report.refused.length) report.lines.push(`refused the off (each keeps its lease until its ttl, at most ${LEASE_TTL_S / 60} minutes): ${report.refused.join("; ")}`);
    if (report.unanswered.length) report.lines.push(`did not answer (each keeps its lease until its ttl, at most ${LEASE_TTL_S / 60} minutes): ${report.unanswered.join("; ")}`);
    return report;
  }

  /** One recovery of the refusing process (pid): renewed, after a renewal sent before the refusal if one is in flight. */
  async function recoverNow(pid: string, since: number, signal?: AbortSignal): Promise<boolean> {
    if (note || latched) return false;
    const sw = await switchNow();
    if (sw.off || sw.unreadable) return false;
    const game = (await games(signal)).find((g) => g.pid === pid);
    return game && !handbackHere(game) ? (await renewSince(game, since, signal)).state === "leased" : false;
  }

  /** Each process's check since a refusal whose process is unknown: joined by a later refusal's check when it started after it. */
  const checking = new Map<string, { p: Promise<LeaseRow>; n: number }>();

  /**
   * A refusal whose process the answer does not name: every process the game has not confirmed leased since the refusal
   * (`since`, its `order`) is asked (`get`), and one that holds none is renewed (a renewal sent after the refusal).
   */
  async function recoverUnknown(since: number, signal?: AbortSignal): Promise<boolean> {
    if (note || latched) return false;
    const sw = await switchNow();
    if (sw.off || sw.unreadable) return false;
    const list = await games(signal);
    const states = await Promise.all(
      list.filter((game) => !handbackHere(game)).map((game) => {
        const k = keyOf(game);
        const row = rows.get(k);
        if (row?.state === "leased" && (asked.get(k) ?? 0) > since) return row;
        const joined = checking.get(k);
        if (joined && joined.n > since) return joined.p;
        const p = (async () => {
          const now = await one(game, "get", signal);
          return now.state === "leased" ? now : renewSince(game, since, signal);
        })();
        checking.set(k, { p, n: next() });
        void p.finally(() => {
          if (checking.get(k)?.p === p) checking.delete(k);
        }).catch(() => undefined);
        return p;
      }),
    );
    return states.some((r) => r.state === "leased");
  }

  /**
   * A verb was refused for want of the lease: renew the process that refused (`pid`): concurrent recoveries of it are
   * one, and none starts again within RECOVER_GAP_MS of the last (its answer is given again). For a player verb whose
   * process is not named, each process not confirmed leased since this refusal is asked, and one that holds none renewed:
   * no answer that came before the refusal is reused. False when the switch is off, cannot be read, the service is
   * stopping, or nothing could be leased: the caller then reports the refusal as it came.
   */
  function recover(signal?: AbortSignal, pid?: string): Promise<boolean> {
    if (latched) return Promise.resolve(false);
    const since = next();
    if (pid === undefined) return recoverUnknown(since, signal).catch(() => false);
    const k = pid;
    const inFlight = recovering.get(k);
    if (inFlight) return inFlight;
    const last = recovered.get(k);
    if (last && d.now() - last.ms < RECOVER_GAP_MS) return Promise.resolve(last.ok);
    const p = recoverNow(pid, since, signal)
      .catch(() => false)
      .then((ok) => {
        recovered.set(k, { ms: d.now(), ok });
        return ok;
      })
      .finally(() => recovering.delete(k));
    recovering.set(k, p);
    return p;
  }

  return {
    round,

    recover,

    /**
     * An answer of the game said a game server holds no lease from this service (`saysNotLeased`: a verb refused for want
     * of it, whatever the verb). The process that said it (`pid`, when the call named one) is marked lost at once, and a
     * renewal is started without waiting for the clock: of that process, or, when the answer names none (a player verb),
     * of each process that answers `lease action=get` with `lease=0`. The same as `recover`, which it is.
     */
    lost(said: string, pid?: string, signal?: AbortSignal): Promise<boolean> {
      if (pid !== undefined && pid !== "any") {
        for (const [k, r] of rows) {
          if (r.pid !== pid || r.state !== "leased") continue;
          rows.set(k, { ...r, state: "lost", at: iso(), ms: d.now(), left: 0, why: said.trim().slice(0, 200) });
          ended(k);
          d.log(`lease: ${leaseLine(rows.get(k) as LeaseRow, d.now())}`);
          // news: the game's last word was lease=1, so the gap after the last recovery does not hold this renewal back
          recovered.delete(pid);
        }
      }
      return recover(signal, pid === "any" ? undefined : pid);
    },

    /**
     * The switch turned off (the Setup page, the stop switch): the latch first, so that no renewal starts from now on,
     * then `lease action=off` to every process, each after its renewal in flight, by `deadline`. The setting itself is
     * written by the caller.
     */
    async switchOff(signal?: AbortSignal, deadline = d.now() + 10_000): Promise<OffReport> {
      latched ??= { why: "switched", at: iso() };
      offs += 1;
      bump();
      return giveUp(signal, deadline);
    },

    /** The switch turned on again: the latch lifted (never a stop's), and every process leased at once. */
    async switchOn(signal?: AbortSignal): Promise<string[]> {
      if (latched?.why === "stopping") return ["the service is stopping: nothing is renewed"];
      latched = undefined;
      recovered.clear();
      return round(signal, true);
    },

    /**
     * Handback mode on one game server process (#566), as its answer to `handback action=clean` or `action=resume` said:
     * on, the process holds no lease and none is sent there; off, the next round may renew it, if the game master is
     * switched on (nothing is renewed by this call).
     */
    setHandback(pid: string, on: boolean): void {
      if (!on) {
        inHandback.delete(pid);
        for (const [key, row] of rows) {
          if (row.pid === pid && row.state === "handback") {
            rows.set(key, { ...row, state: "off", at: iso(), ms: d.now(), left: 0 });
          }
        }
        return;
      }
      const known = lastList.find((g) => g.pid === pid) ?? [...rows.values()].find((r) => r.pid === pid);
      inHandback.set(pid, known?.ospid);
      if (known) record({ pid, ospid: known.ospid, address: "", scene: known.scene }, handbackRow({ pid, ospid: known.ospid, address: "", scene: known.scene }));
    },

    /** The game server processes this service knows are in handback mode (#566). */
    handbackPids(): string[] {
      return [...inHandback.keys()];
    },

    /** The stop's latch: set at the first moment of a graceful stop, before any shutdown work. Never lifted. */
    latch(): void {
      latched = { why: "stopping", at: iso() };
      offs += 1;
      bump();
    },

    /**
     * The graceful stop: the latch, then `lease action=off` to every game server process, all at once, each after its
     * renewal in flight, by `deadline`. When listing the processes stalls, the last known ones. One line for who
     * confirmed lease=0, one for who refused, one for who did not answer by the deadline (each keeps its lease to its ttl).
     */
    async offAll(signal: AbortSignal, deadline: number): Promise<string[]> {
      latched = { why: "stopping", at: latched?.at ?? iso() };
      return (await giveUp(signal, deadline)).lines;
    },

    /** The lease token windows are opened under now (windows.ts): of a process, or of the galaxy without one. */
    epoch,

    /** The game server process that runs a planet, as last listed; undefined when none is known. */
    processOf(scene: string): string | undefined {
      const s = scene.trim().toLowerCase();
      return lastList.find((g) => g.scene.toLowerCase() === s)?.pid ?? [...rows.values()].find((r) => r.scene.toLowerCase() === s)?.pid;
    },

    /**
     * Before a window is opened (`ask`, the countdown bar): the lease token it is opened under (of `pid`, the player's
     * process when known; of the galaxy otherwise), once every game server process the game lists NOW holds this
     * service's lease (a window opened without a lease never answers). The list is read fresh, so a planet started since
     * the last round is not missed; a process not confirmed leased is renewed first (a round, when the switch is on).
     * Throws one sentence when the lease is not held after that; nothing is sent then. What can still happen between
     * this and the window (a lease ending, a process starting) the game refuses itself (windows.ts `NO_LEASE_WINDOW`).
     */
    async forWindows(signal?: AbortSignal, pid?: string): Promise<string> {
      const lacking = async (): Promise<string | undefined> => {
        const sw = await switchNow();
        if (sw.unreadable) return sw.unreadable;
        if (sw.off) return `the game master is switched off in the game (${sw.off.why})`;
        const why = await blocked(signal);
        if (why) return why;
        let list: GameServerRow[];
        try {
          list = await games(signal);
        } catch (e) {
          return `the game servers could not be listed (${says(e).slice(0, 200)})`;
        }
        // a process gone from the list: what was opened under its lease went with it
        const seen = new Set(list.map(keyOf));
        for (const k of [...rows.keys()]) {
          if (seen.has(k)) continue;
          rows.delete(k);
          ended(k);
        }
        if (!list.length) return "no game server runs now";
        const now = d.now();
        const not = list.filter((g) => rows.get(keyOf(g))?.state !== "leased" || (until.get(keyOf(g)) ?? 0) <= now);
        return not.length
          ? not
              .map((g) => {
                const r = rows.get(keyOf(g));
                return r ? leaseLine(r, now) : `${named(g)}: not leased yet (it started since the last round)`;
              })
              .join("; ")
          : undefined;
      };
      if (!(await lacking())) return epoch(pid);
      await round(signal);
      const why = await lacking();
      if (why) throw new Error(`no window was opened: a window opened without the game master's lease never answers, and the lease is not held on every game server now (${why})`);
      return epoch(pid);
    },

    /** Whether the game master is off in the game now: latched, switched off, or the switch cannot be read (fail closed). */
    async isOff(): Promise<boolean> {
      const sw = await switchNow();
      return !!sw.off || !!sw.unreadable;
    },

    view: async (): Promise<LeaseView> => {
      const sw = await switchNow();
      const processes = [...rows.values()].map(({ ms: _ms, ...row }) => row).sort((a, b) => a.scene.localeCompare(b.scene) || a.pid.localeCompare(b.pid));
      const why = sw.unreadable ?? note;
      return { on: !sw.off && !sw.unreadable, ...(sw.off ? { off: sw.off } : {}), ...(why ? { note: why } : {}), ...(sw.unreadable ? { unreadable: sw.unreadable } : {}), processes };
    },

    /** The lines for `status`: why nothing can be leased (asked now), or the switch and each process. */
    lines: async (signal?: AbortSignal): Promise<string[]> => {
      const why = await blocked(signal);
      if (why) return [`lease: ${why}`];
      const sw = await switchNow();
      const head = sw.unreadable
        ? `lease: ${sw.unreadable}`
        : sw.off
          ? `lease: the game master is switched off in the game (${sw.off.why}): no lease is held`
          : `lease: renewed every ${LEASE_RENEW_MS / 60_000} minutes for ${LEASE_TTL_S / 60} minutes on each game server`;
      const list = [...rows.values()];
      return [head, ...(list.length ? list.map((r) => `  ${leaseLine(r, d.now())}`) : sw.off || sw.unreadable ? [] : ["  no game server leased yet: the clock's next round leases each one, within a minute"])];
    },
  };
}

export type Lease = ReturnType<typeof createLease>;

/**
 * The lease as the service last confirmed it with the game, for the overview's bridge: held (every game server process's
 * last answer was `lease=1` and the switch is on), the seconds left the game said in the oldest of those answers, and
 * when that answer came. Undefined while no process has answered. Never the start-up `hello`'s, which is never asked again.
 */
export function leaseConfirmed(view: Pick<LeaseView, "on" | "processes">): { lease: boolean; leaseLeft: number; leaseAt: string } | undefined {
  const rows = view.processes;
  if (!rows.length) return undefined;
  const oldest = [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] as LeaseRow;
  const held = view.on && rows.every((r) => r.state === "leased");
  return { lease: held, leaseLeft: held ? Math.min(...rows.map((r) => r.left ?? 0)) : 0, leaseAt: oldest.at };
}

/** The sentence a verb reports when the game still refuses it for want of a lease after one renewal. */
export const LEASE_LAPSED =
  "The game says this game server holds no lease from this service, also after one renewal: the game master is switched off in the game (the Setup page), or the game refused the renewal (the lease line on the Home page says why). Nothing was placed.";
