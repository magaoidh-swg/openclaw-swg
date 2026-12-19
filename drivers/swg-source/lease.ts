/**
 * The service's lease on each game server (bridge 10, docs/design/gm-bridge-protocol.md, `lease`; issues #539, #540).
 *
 * A game server of bridge 10 observes players (login, logout, survey, report, Chronicle, scene, prop and interest
 * events) and keeps what the bridge placed only while this service holds its lease there, and the lease is per game
 * server PROCESS, kept in that process's memory: `game any` reaches one of them only. So every round:
 *
 *   game enumerate → each game server process (pid, ospid, scene)
 *     → the game master switched off: `lease action=off` to each, once (nothing is held)
 *     → a process not leased yet (new, started again, its last renewal refused or unanswered): `lease action=renew ttl=900`
 *     → a leased one whose last renewal is LEASE_RENEW_MS old: renewed again
 *     → a process no longer listed: forgotten
 *
 * The clock calls `round` every minute, so a planet that started later is leased within a minute, and a process that
 * was started again (a new ospid) is unleased until the next round. A verb the game refuses with "the bridge is not leased
 * on this game server" asks for `renewNow`, and is sent once more (server.ts, gm.ts). A graceful stop sends `off` to
 * every process within the stop's one deadline (`offAll`, stop.ts).
 *
 * Nothing is stored: the rows are what the game answered since this service started. The switch is a setting
 * (`LEASE_OFF_KEY`), so it holds across a restart of the service.
 */
import { NOT_LEASED, type BridgeReply } from "./bridge.js";
import { bridgeName, BRIDGE_REQUIRED, hasVerb, type BridgeInfo } from "./hello.js";
import type { GameServerRow } from "./parse.js";

/** The lease's length on each renewal, in seconds: the protocol's rhythm (15 minutes), within its 60 to 3600. */
export const LEASE_TTL_S = 900;
/** How often a leased process is renewed: every five minutes, three renewals inside one ttl. */
export const LEASE_RENEW_MS = 5 * 60_000;
/** The setting that switches the game master off in the game: no lease is held while it is set. Its value: `{"why": …}`. */
export const LEASE_OFF_KEY = "bridge.lease.off";
export const leaseOffValue = (why: string): string => JSON.stringify({ why: why.trim().slice(0, 300) });

/** How one game server process stands with this service's lease. */
export interface LeaseRow {
  pid: string;
  ospid: string;
  scene: string;
  /**
   * leased: the last renewal was answered `lease=1`. off: this service gave the lease up there (the switch is off).
   * refused: the game answered an error. unanswered: no reply line (a process that is starting, or stopped).
   */
  state: "leased" | "off" | "refused" | "unanswered";
  /** When the last answer came, and the seconds the game said were left then. */
  at: string;
  left?: number;
  /** The game's words, for refused and unanswered. */
  why?: string;
}

/** The lease as the pages show it: whether the game master is switched on in the game, and each process. */
export interface LeaseView {
  on: boolean;
  /** Why it is off, who switched it off and when. */
  off?: { why: string; by: string; at: string };
  /** Why no process is listed or none can be leased: the game is down, or its bridge is older than 10. */
  note?: string;
  processes: LeaseRow[];
}

export interface LeaseDeps {
  /** `game enumerate`, parsed: the game servers that run now. Throws when the console cannot be reached. */
  enumerate(signal?: AbortSignal): Promise<GameServerRow[]>;
  /** One `lease` call to one game server process (`game <pid> runScript gm.gm_bridge lease …`). */
  send(pid: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<BridgeReply>;
  /** What the game's bridge is (hello); undefined while the game is not up. */
  info(signal?: AbortSignal): Promise<BridgeInfo | undefined>;
  /** The switch: set when a person (or the stop switch) switched the game master off in the game. */
  off(): Promise<{ why: string; by: string; at: string } | undefined>;
  now(): number;
  log(line: string): void;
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

/** One line for each process: what the lease is there, for `status` and the logs. */
export function leaseLine(row: LeaseRow, now: number): string {
  const age = Math.max(0, Math.round((now - Date.parse(row.at)) / 1000));
  switch (row.state) {
    case "leased":
      return `${row.scene} (process ${row.pid}): leased, ${Math.max(0, (row.left ?? 0) - age)} s left, renewed ${age} s ago`;
    case "off":
      return `${row.scene} (process ${row.pid}): no lease (the game master is switched off in the game)`;
    case "refused":
      return `${row.scene} (process ${row.pid}): not leased, the game refused: ${row.why ?? "no reason given"}`;
    default:
      return `${row.scene} (process ${row.pid}): not leased, no answer (${row.why ?? "the process may be starting"}); tried again within a minute`;
  }
}

export function createLease(d: LeaseDeps) {
  const rows = new Map<string, LeaseRow & { ms: number }>();
  let note: string | undefined;
  let saidNote: string | undefined;
  let running: Promise<string[]> | undefined;
  let again = false;

  const iso = () => new Date(d.now()).toISOString();
  const games = async (signal?: AbortSignal) => (await d.enumerate(signal)).filter((g) => g.scene && g.scene !== "database");

  /** Send one action to one process and keep what it answered. */
  async function one(game: GameServerRow, action: "renew" | "off", signal?: AbortSignal): Promise<LeaseRow> {
    const at = iso();
    let row: LeaseRow & { ms: number };
    try {
      const reply = await d.send(game.pid, action === "renew" ? { action, ttl: LEASE_TTL_S } : { action }, signal);
      const said = reply.ok ? parseLeaseReply(reply.text) : undefined;
      if (!reply.ok || !said) row = { pid: game.pid, ospid: game.ospid, scene: game.scene, state: "refused", at, ms: d.now(), why: reply.text || "no reason given" };
      else if (action === "off") row = { pid: game.pid, ospid: game.ospid, scene: said.scene || game.scene, state: "off", at, ms: d.now(), left: 0 };
      else if (said.lease) row = { pid: game.pid, ospid: game.ospid, scene: said.scene || game.scene, state: "leased", at, ms: d.now(), left: said.left };
      else row = { pid: game.pid, ospid: game.ospid, scene: said.scene || game.scene, state: "refused", at, ms: d.now(), why: `it answered lease=0 to a renewal` };
    } catch (e) {
      row = { pid: game.pid, ospid: game.ospid, scene: game.scene, state: "unanswered", at, ms: d.now(), why: says(e).slice(0, 200) };
    }
    const before = rows.get(keyOf(game))?.state;
    rows.set(keyOf(game), row);
    if (before !== row.state && row.state !== "leased" && row.state !== "off") d.log(`lease: ${leaseLine(row, d.now())}`);
    return row;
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
    for (const k of [...rows.keys()]) if (!seen.has(k)) rows.delete(k);
    const off = await d.off().catch(() => undefined);
    const now = d.now();
    const out: string[] = [];
    await Promise.all(
      list.map(async (game) => {
        const prev = rows.get(keyOf(game));
        if (off) {
          // given up once on each process while the switch is off; a process that starts meanwhile starts with none
          if (prev?.state === "off") return;
          out.push(leaseLine(await one(game, "off", signal), d.now()));
          return;
        }
        if (!force && prev?.state === "leased" && now - prev.ms < LEASE_RENEW_MS) return;
        out.push(leaseLine(await one(game, "renew", signal), d.now()));
      }),
    );
    return out;
  }

  /** One round: every process leased, renewed when due, or given up when the switch is off. One at a time. Never throws. */
  function round(signal?: AbortSignal, force = false): Promise<string[]> {
    if (running) {
      if (force) again = true;
      return running;
    }
    running = (async () => {
      try {
        let lines = await work(force, signal);
        // a lapse reported while a round was under way: renewed once more, at once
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

  return {
    round,

    /**
     * A round now, whatever is due: every process renewed, or, with the switch off, given up. Called when a verb was
     * refused for want of the lease, and when the switch was turned. Answers whether at least one process is leased now,
     * so the caller sends its verb once more; false when the switch is off or nothing could be leased.
     */
    async renewNow(signal?: AbortSignal): Promise<boolean> {
      await round(signal, true);
      if (await d.off().catch(() => undefined)) return false;
      return [...rows.values()].some((r) => r.state === "leased");
    },

    /**
     * The graceful stop: `lease action=off` to every game server process, all at once, by `deadline`. What each answered,
     * one line each; a process that did not answer by the deadline keeps its lease until its ttl runs out.
     */
    async offAll(signal: AbortSignal, deadline: number): Promise<string[]> {
      let list: GameServerRow[];
      try {
        list = await games(signal);
      } catch (e) {
        return [`the game servers could not be listed (${says(e)}): each keeps its lease until its ttl runs out (at most ${LEASE_TTL_S / 60} minutes)`];
      }
      if (!list.length) return ["no game server runs: nothing was leased"];
      const late = new Promise<"late">((resolve) => setTimeout(() => resolve("late"), Math.max(0, deadline - d.now())).unref?.());
      const answers = await Promise.all(list.map((g) => Promise.race([one(g, "off", signal), late])));
      return answers.map((a, i) => (a === "late" ? `${list[i]?.scene} (process ${list[i]?.pid}): no answer by the deadline; its lease ends at its ttl` : leaseLine(a, d.now())));
    },

    view: async (): Promise<LeaseView> => {
      const off = await d.off().catch(() => undefined);
      const processes = [...rows.values()].map(({ ms: _ms, ...row }) => row).sort((a, b) => a.scene.localeCompare(b.scene) || a.pid.localeCompare(b.pid));
      return { on: !off, ...(off ? { off } : {}), ...(note ? { note } : {}), processes };
    },

    /** The lines for `status`: why nothing can be leased (asked now), or the switch and each process. */
    lines: async (signal?: AbortSignal): Promise<string[]> => {
      const why = await blocked(signal);
      if (why) return [`lease: ${why}`];
      const off = await d.off().catch(() => undefined);
      const head = off ? `lease: the game master is switched off in the game (${off.why}): no lease is held` : `lease: renewed every ${LEASE_RENEW_MS / 60_000} minutes for ${LEASE_TTL_S / 60} minutes on each game server`;
      const list = [...rows.values()];
      return [head, ...(list.length ? list.map((r) => `  ${leaseLine(r, d.now())}`) : off ? [] : ["  no game server leased yet: the clock's next round leases each one, within a minute"])];
    },
  };
}

export type Lease = ReturnType<typeof createLease>;

/** Whether a game's answer is the lease's refusal. */
export const notLeased = (text: string | undefined): boolean => NOT_LEASED.test(text ?? "");

/** The sentence a verb reports when the game still refuses it for want of a lease after one renewal. */
export const LEASE_LAPSED =
  "The game says this game server holds no lease from this service, also after one renewal: the game master is switched off in the game (the Setup page), or the game refused the renewal (the lease line on the Home page says why). Nothing was placed.";
