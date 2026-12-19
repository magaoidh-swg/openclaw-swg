/**
 * An event's attendance, run from the lore (issue #325; packages/core/attendance.ts has the rules):
 *
 *   every minute (main.ts) → sync: an approved event that counts attendance and is in force (`inForce`,
 *     packages/core/when.ts) is opened (its reward and rule fixed, its herald placed as a world change `wh-…`); a game
 *     that started again closes the presences of the start before; the accounts of the characters seen are read from
 *     the game's database (read only), kept as a keyed hash; an event past the end of its window is closed. An event
 *     that comes back every year has a run for each window (`runKey`, attendance.ts): it opens again each year, and
 *     an account is paid once a year
 *   the event intake (server.ts → gm.gameEvents) → seen: the herald's near, left and heard, and every logout, as
 *     presence intervals in the store
 *   close (at the end, or a person on the Server lore page) → one payout for each account that attended, paid at the
 *     character's next login through the payout path of the arcs (gm.ts payNow → grant), once
 *   the Server lore page → view: who attended, by character, and what was paid
 *
 * Everything the game is asked goes through the functions this is given, so the made-up game of the tests plays it.
 */
import { randomBytes } from "node:crypto";
import { accountKey, accountScript, attended, checkAttendance, closePresence, eventOfRun, heraldId, runKey, yearOfRun, HERALD_ID, HERALD_REACH_M, parseAccounts, payees, presentSeconds, rewardVerdict, rewardWords, saysWord, type AttendanceRule, type AttendanceSpec, type EventReward } from "../../packages/core/attendance.js";
import { repeats } from "../../packages/core/content.js";
import { checkHoliday } from "../../packages/core/holidays.js";
import { inForce, whenOf, windows } from "../../packages/core/when.js";
import type { Attendance, Content, EventRun, Payout, Store } from "../../packages/core/store.js";
import { worldText, type WorldSpec } from "../../packages/core/world.js";
import type { AgentEvent } from "./bridge.js";

/** Where the service keeps the key of the accounts' hashes: made once, at the first account it reads. */
export const ACCOUNT_KEY = "attendance:key";
/** The herald's world change is kept under this key. */
export const heraldKey = (run: string): string => `event:${run}`;

/**
 * Whether an event's open run still stands, to be closed and paid at its window's end: the event is in the lore, or
 * it is ended and its window is over (the clock ends an event only after its end). Any other is taken out while it
 * ran, and nobody is paid: sent back to draft, archived, or ended by a person before its end.
 */
const stands = (c: Content, over: boolean): boolean => c.state === "approved" || c.state === "active" || (c.state === "ended" && over);

export interface EventDeps {
  store: () => Promise<Store>;
  iso: () => string;
  /** The start of the game now; undefined when it is not up. */
  gameBoot: (signal?: AbortSignal) => Promise<string | undefined>;
  /** Why the game's database cannot be read (a setting is missing); undefined when it can. */
  dbUnset: () => string | undefined;
  sqlplus?: (script: string, signal?: AbortSignal) => Promise<{ code: number; out: string }>;
  /** The ruleset's name now: official, personal, testing or custom. */
  ruleset: () => Promise<string>;
  /** Bring the world in line now (a herald placed or taken out). */
  syncWorld: () => void;
  /** Take a world change out of the game and the store, by its key. */
  dropWorld: (key: string) => Promise<void>;
  /** Pay what is owed to whoever is online now. */
  payPending: () => void;
}

/** What the Server lore page shows of an event that counts attendance. */
export interface EventView {
  event: string;
  /** waiting, open, closing (ended, accounts still being read) or closed; "not yet" before it opened. */
  state: string;
  result?: string;
  reward: string;
  rule: string;
  herald?: string;
  opened?: string;
  closed?: string;
  warning?: string;
  /** For an event that comes back every year: the year the window shown began in, and the result of each year before it. */
  year?: number;
  earlier?: Array<{ year: number; result: string }>;
  /** By character, never by account. */
  attendees: Array<{ character: string; minutes: number; said: boolean; attended: boolean; here: boolean; paid: boolean; sameAccount: boolean }>;
  payouts: Array<{ character: string; paid?: string; result?: string }>;
}

const ruleOf = (run: Pick<EventRun, "rule">): AttendanceRule => {
  try {
    const r = JSON.parse(run.rule) as AttendanceRule;
    return { minutes: Number(r.minutes) || 10, ...(r.word ? { word: r.word } : {}) };
  } catch {
    return { minutes: 10 };
  }
};
const rewardOf = (run: Pick<EventRun, "reward">): EventReward | undefined => {
  try {
    return JSON.parse(run.reward) as EventReward;
  } catch {
    return undefined;
  }
};
/** The minutes use the 16 m volume. Saying the word is ordinary speech, heard at 50 m, not inside that volume. */
const ruleWords = (r: AttendanceRule): string => `${r.minutes} minutes within ${HERALD_REACH_M} m of the herald${r.word ? `, or saying "${r.word}" to it once` : ""}`;

/** The attendance an event of the lore asks for; undefined when it asks for none or its fields no longer pass. */
export function attendanceOf(c: Content): AttendanceSpec | undefined {
  if (c.kind !== "event") return undefined;
  try {
    const data = JSON.parse(c.data) as unknown;
    return checkAttendance(data, checkHoliday(data), c.ends);
  } catch {
    return undefined;
  }
}

/** The key of the accounts' hashes: made once and kept in the store. The audit report labels accounts with it too. */
export async function accountSecret(store: Store): Promise<string> {
  const kept = await store.kvGet(ACCOUNT_KEY);
  if (kept) return kept;
  const made = randomBytes(32).toString("hex");
  await store.kvSet(ACCOUNT_KEY, made);
  return (await store.kvGet(ACCOUNT_KEY)) ?? made;
}

export type Events = ReturnType<typeof createEvents>;

export function createEvents(d: EventDeps) {
  let syncing: Promise<string[]> | undefined;
  let seeing: Promise<void> = Promise.resolve();

  /** Read the accounts of these characters from the game's database; undefined, with why, when it cannot be read. */
  async function resolve(store: Store, rows: readonly Attendance[], signal?: AbortSignal): Promise<string | undefined> {
    const todo = rows.filter((a) => !a.account && a.oid);
    if (!todo.length) return undefined;
    const unset = d.dbUnset();
    if (unset || !d.sqlplus) return unset ?? "this server has no database container";
    try {
      const r = await d.sqlplus(accountScript(todo.map((a) => a.oid as string)), signal);
      if (r.code !== 0) return `the game's database refused (sqlplus exited ${r.code}): ${r.out.trim().slice(0, 200) || "no output"}`;
      const found = parseAccounts(r.out);
      const k = await accountSecret(store);
      for (const a of todo) {
        const station = found.get(a.oid as string);
        if (station) await store.putAttendance({ ...a, account: accountKey(k, station) });
      }
      return undefined;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  /** Every run of an event, the newest window first: one for an event with one window, one a year for one that comes back. */
  async function runsOf(store: Store, event: string): Promise<EventRun[]> {
    const one = await store.getEventRun(event);
    const yearly = (await store.eventRuns({ limit: 2000 })).filter((r) => r.event !== event && eventOfRun(r.event) === event);
    return [...yearly, ...(one ? [one] : [])].sort((a, b) => (yearOfRun(b.event) ?? 0) - (yearOfRun(a.event) ?? 0));
  }

  /** When the window an open run was opened in ends (ms). A window its event's dates no longer have ends now. */
  function runEnds(c: Content, run: EventRun, t: number): number | undefined {
    if (!repeats(c)) return c.ends ? Date.parse(c.ends) : undefined;
    const when = whenOf(c).when;
    const opened = run.opened ? Date.parse(run.opened) : t;
    return (when ? windows(when, opened, opened)[0]?.to : undefined) ?? t;
  }

  async function open(store: Store, c: Content, key: string, spec: AttendanceSpec, run: EventRun | undefined, now: string): Promise<string | undefined> {
    const base = { event: key, reward: JSON.stringify(spec.reward), rule: JSON.stringify({ minutes: spec.minutes, ...(spec.word ? { word: spec.word } : {}) }) };
    const wait = async (why: string) => {
      if (run?.state === "waiting" && run.result === why) return undefined;
      await store.putEventRun({ ...base, state: "waiting", result: why }, now);
      return `"${c.title}" (${c.id}) is not opened: ${why}`;
    };
    const verdict = rewardVerdict(spec.reward, await d.ruleset());
    if (verdict.refused) return wait(verdict.refused);
    const unset = d.dbUnset();
    if (unset || !d.sqlplus) return wait(`attendance is counted by account, which is read from the game's database, and this server does not read it: ${unset ?? "no database container"}`);
    const herald = heraldId();
    const heraldSpec: WorldSpec = { ...spec.herald, kind: "npc", listens: true, attackable: false };
    await store.addWorldChange({ id: herald, key: heraldKey(key), kind: "npc", spec: JSON.stringify(heraldSpec) }, now);
    await store.putEventRun({ ...base, state: "open", herald, opened: now }, now);
    d.syncWorld();
    return `"${c.title}" (${c.id}) opened: its herald (${worldText(heraldSpec)}) counts ${ruleWords(ruleOf(base))}; every account that attends gets ${rewardWords(spec.reward)}`;
  }

  /**
   * Close an event: its presences end at `at`, the herald leaves, the accounts are read, and one payout is queued for
   * each account that attended. An event already closed pays nothing more. When the accounts cannot be read it stays
   * closing, and the clock tries again every minute.
   */
  async function closeRun(store: Store, run: EventRun, at: string, now: string, signal?: AbortSignal): Promise<string> {
    if (run.state === "closed") return `${run.event} is already closed: nothing more is paid. ${run.result ?? ""}`.trim();
    if (run.state !== "open") return `${run.event} was never opened: ${run.result ?? "nothing was counted"}`;
    const closing = run.closed ?? at;
    for (const a of await store.attendance(run.event)) if (a.since) await store.putAttendance(closePresence(a, closing));
    if (run.herald) await d.dropWorld(heraldKey(run.event));
    const rows = await store.attendance(run.event);
    const rule = ruleOf(run);
    const failed = await resolve(store, rows.filter((a) => attended(a, rule, closing)), signal);
    if (failed) {
      const why = `closing: the accounts of those who attended could not be read, tried again every minute (${failed})`;
      await store.putEventRun({ ...run, closed: closing, result: why }, now);
      return `${run.event} ${why}`;
    }
    const reward = rewardOf(run);
    const verdict = reward ? rewardVerdict(reward, await d.ruleset()) : { refused: "its reward could not be read" };
    if (!reward || verdict.refused) {
      const why = `closed and NOT paid: ${verdict.refused}`;
      await store.putEventRun({ ...run, state: "closed", closed: closing, result: why }, now);
      return `${run.event} ${why}`;
    }
    const counted = await store.attendance(run.event);
    const { pay, waiting, sameAccount } = payees(counted, rule, closing);
    let queued = 0;
    for (const a of pay) {
      if (await store.addPayout({ player: a.player, arc: run.event, phase: 0, rewards: JSON.stringify([reward]) }, now)) queued += 1;
      await store.putAttendance({ ...a, paid: true });
    }
    const came = counted.filter((a) => attended(a, rule, closing)).length;
    const parts = [`${came} character(s) attended by the rule (${ruleWords(rule)})`, `${queued} account(s) are paid ${rewardWords(reward)} at their next login`];
    if (sameAccount) parts.push(`${sameAccount} more character(s) of an account already counted get nothing`);
    if (waiting.length) parts.push(`${waiting.length} character(s) whose account the game's database does not know get nothing`);
    const result = `closed: ${parts.join("; ")}`;
    await store.putEventRun({ ...run, state: "closed", closed: closing, result }, now);
    if (queued) d.payPending();
    return `${run.event} ${result}`;
  }

  /** One scene event or logout, into the store. */
  async function one(store: Store, ev: AgentEvent, open: Map<string, EventRun>): Promise<void> {
    const ts = ev.ts && !Number.isNaN(Date.parse(ev.ts)) ? new Date(Date.parse(ev.ts)).toISOString() : d.iso();
    if (ev.type === "logout" && ev.player) {
      for (const a of await store.openPresences(ev.player.trim().toLowerCase())) await store.putAttendance(closePresence(a, ts));
      return;
    }
    if (ev.type !== "scene" || !ev.scene || !HERALD_ID.test(ev.scene) || !ev.who || !ev.kind) return;
    const run = open.get(ev.scene);
    if (!run || run.closed) return;
    const player = ev.who.trim().toLowerCase();
    if (!/^[a-z][a-z'-]{1,39}$/.test(player)) return;
    const rows = await store.attendance(run.event);
    let a: Attendance = rows.find((r) => r.player === player) ?? { event: run.event, player, seconds: 0, said: false, first: ts, last: ts, paid: false };
    if (ev.whoOid) a = { ...a, oid: ev.whoOid };
    if (ev.kind === "near") a = { ...a, since: a.since ?? ts, last: ts };
    else if (ev.kind === "left") a = a.since ? closePresence(a, ts) : { ...a, last: ts };
    else if (ev.kind === "heard") a = { ...a, since: a.since ?? ts, last: ts, said: a.said || saysWord(ev.text, ruleOf(run).word) };
    else return;
    await store.putAttendance(a);
  }

  return {
    /** The event intake's part: the herald's near, left and heard, and every logout. Never throws. */
    seen(events: readonly AgentEvent[]): Promise<void> {
      const mine = events.filter((ev) => ev.type === "logout" || (ev.type === "scene" && !!ev.scene && HERALD_ID.test(ev.scene)));
      if (!mine.length) return seeing;
      seeing = seeing.then(async () => {
        try {
          const store = await d.store();
          const open = new Map((await store.eventRuns({ states: ["open"] })).flatMap((r) => (r.herald ? [[r.herald, r] as const] : [])));
          for (const ev of mine) await one(store, ev, open);
        } catch (e) {
          console.error(`[swg-gamemaster] attendance: events were not counted: ${e instanceof Error ? e.message : String(e)}`);
        }
      });
      return seeing;
    },

    /** The clock's part, every minute: open, keep, read accounts, close. Never throws; returns what it did. */
    sync(signal?: AbortSignal): Promise<string[]> {
      syncing ??= (async () => {
        const did: string[] = [];
        try {
          await seeing;
          const store = await d.store();
          const now = d.iso();
          const t = Date.parse(now);
          const events = await store.listContent({ kind: "event" });
          const byId = new Map(events.map((c) => [c.id, c]));
          for (const c of events) {
            if (c.state !== "approved" && c.state !== "active") continue;
            const spec = attendanceOf(c);
            if (!spec) continue;
            // in force by its dates, this year's window for one that comes back: each window has a run of its own
            const force = inForce(c, t);
            if (force.state !== "in_force" || force.to === undefined) continue;
            const key = runKey(c.id, repeats(c), force.from);
            const run = await store.getEventRun(key);
            if (!run || run.state === "waiting") {
              const line = await open(store, c, key, spec, run, now);
              if (line) did.push(line);
            }
          }
          const boot = await d.gameBoot(signal).catch(() => undefined);
          for (const run of await store.eventRuns({ states: ["open"] })) {
            const c = byId.get(eventOfRun(run.event));
            const ends = c ? runEnds(c, run, t) : undefined;
            const over = ends !== undefined && t >= ends;
            // taken out of the lore while it ran: it closes, and pays nothing. An event the clock ended is over, not
            // taken out: its run closes at its end and pays, whichever of the two looks first
            if (!c || !stands(c, over) || !attendanceOf(c)) {
              for (const a of await store.attendance(run.event)) if (a.since) await store.putAttendance(closePresence(a, now));
              if (run.herald) await d.dropWorld(heraldKey(run.event));
              await store.putEventRun({ ...run, state: "closed", closed: run.closed ?? now, result: "closed and NOT paid: the event was taken out of the lore while it ran" }, now);
              did.push(`${run.event} closed and NOT paid: it was taken out of the lore`);
              continue;
            }
            if (run.closed || over) {
              did.push(await closeRun(store, run, run.closed ?? (ends !== undefined && ends < t ? new Date(ends).toISOString() : now), now, signal));
              continue;
            }
            // the game started again: what was open belonged to the start before, and ended when it was last seen up
            if (boot) {
              if (run.boot && run.boot !== boot) for (const a of await store.attendance(run.event)) if (a.since) await store.putAttendance(closePresence(a, run.alive ?? now));
              await store.putEventRun({ ...run, boot, alive: now }, now);
            }
            const why = await resolve(store, await store.attendance(run.event), signal);
            if (why && run.result !== `accounts not read yet: ${why}`) await store.putEventRun({ ...run, ...(boot ? { boot, alive: now } : {}), result: `accounts not read yet: ${why}` }, now);
          }
        } catch (e) {
          did.push(`attendance could not be looked at: ${e instanceof Error ? e.message : String(e)}`);
        }
        return did;
      })().finally(() => (syncing = undefined));
      return syncing;
    },

    /** A person closes an event before its end (or again: then nothing more is paid). */
    async close(event: string, signal?: AbortSignal): Promise<string> {
      await seeing;
      const store = await d.store();
      // the run that is open now; of an event that comes back every year, else its newest
      const runs = await runsOf(store, event);
      const run = runs.find((r) => r.state === "open") ?? runs[0];
      if (!run) return `${event} has not opened: it counts attendance only while it is approved and in force`;
      const now = d.iso();
      return closeRun(store, run, run.closed ?? now, now, signal);
    },

    /** What the Server lore page shows. Undefined when the event counts no attendance. */
    async view(event: string): Promise<EventView | undefined> {
      const store = await d.store();
      const c = await store.getContent(event);
      const spec = c ? attendanceOf(c) : undefined;
      // the window that is open or was last; of an event that comes back every year, the years before it as a line each
      const runs = await runsOf(store, event);
      const run = runs.find((r) => r.state === "open") ?? runs[0];
      if (!spec && !run) return undefined;
      const now = d.iso();
      const year = run ? yearOfRun(run.event) : undefined;
      const earlier = runs.flatMap((r) => (r !== run && yearOfRun(r.event) !== undefined ? [{ year: yearOfRun(r.event) as number, result: r.result ?? r.state }] : []));
      const rule = run ? ruleOf(run) : { minutes: spec?.minutes ?? 10, ...(spec?.word ? { word: spec.word } : {}) };
      const reward = run ? rewardOf(run) : spec?.reward;
      const at = run?.closed ?? now;
      const rows = run ? await store.attendance(run.event) : [];
      // the one character each account is counted through: the one paid, or the one that would be paid now
      const through = new Set([...rows.filter((a) => a.paid).map((a) => a.player), ...payees(rows, rule, at).pay.map((a) => a.player)]);
      const counted = new Set(rows.filter((a) => through.has(a.player) && a.account).map((a) => a.account as string));
      const payouts: Payout[] = run ? await store.payouts({ arc: run.event }) : [];
      const verdict = reward ? rewardVerdict(reward, await d.ruleset()) : {};
      return {
        event,
        state: !run ? "not yet" : run.state === "open" && run.closed ? "closing" : run.state,
        ...(run?.result ? { result: run.result } : {}),
        reward: reward ? rewardWords(reward) : "unknown",
        rule: ruleWords(rule),
        ...(spec ? { herald: worldText({ ...spec.herald, kind: "npc" }) } : {}),
        ...(run?.opened ? { opened: run.opened } : {}),
        ...(run?.closed ? { closed: run.closed } : {}),
        ...(verdict.warning || verdict.refused ? { warning: verdict.refused ?? verdict.warning } : {}),
        ...(year !== undefined ? { year } : {}),
        ...(earlier.length ? { earlier } : {}),
        attendees: rows.map((a) => ({
          character: a.player,
          minutes: Math.floor(presentSeconds(a, at) / 60),
          said: a.said,
          attended: attended(a, rule, at),
          here: Boolean(a.since) && !run?.closed,
          paid: a.paid,
          sameAccount: !through.has(a.player) && attended(a, rule, at) && Boolean(a.account) && counted.has(a.account as string),
        })),
        payouts: payouts.map((p) => ({ character: p.player, ...(p.paid ? { paid: p.paid } : {}), ...(p.result ? { result: p.result } : {}) })),
      };
    },
  };
}
