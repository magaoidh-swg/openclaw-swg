/**
 * Interests (bridge 10, docs/design/gm-bridge-protocol.md, `interest`; issues #556, #558): the service asks a player's
 * observer in the game to notice one fact once, and the game writes one `interest` event when it happens.
 *
 *   a story's notice step opens → interest add (key, run with a fresh revision, ttl, kind and its subject) → the game's `result`
 *     → added, with the baseline (how things stand now): the registration is CONFIRMED (its revision, kind and subject,
 *       as the game answered them) → the step waits for the `interest` event
 *     → the baseline already says the fact holds (a quest step already complete, a slot already there): the game's own
 *       read says so, and the step is done at once
 *     → refused (an unknown quest, a hidden slot, eight interests already): said in the story's log, the step waits for
 *       the next login, the clock's retry or story action=restage
 *     → no result in time: the attempt may be live in the game; it is kept as an attempt (never confirmed), counted
 *       against the cap, cleared when the story ends, and the step is tried again
 *   the `interest` event → accepted only when it matches a confirmed registration exactly: the player, the key, the run
 *     with its revision, the kind, and the subject (the quest and its step; the named companion among those present; the
 *     slot and its value). Only then is the registration consumed. Anything else (an event from before a re-login, a
 *     wrong kind or subject, an unknown key) is dropped and logged once, and nothing is consumed
 *   logout, a restart of the player's game server → the game drops every interest of the character; the registry of
 *     the character is emptied at the logout, and the next login event sets those of the running stories again
 *
 * Interests live in the game's memory only. What this service keeps (`interests:<player>`) is each key it set, its
 * confirmed registration and an attempt in flight, so that a ninth is refused here with a sentence before anything is
 * sent: the game keeps at most eight a character (hello's `interestCap`). Every change to a character's registry runs
 * one at a time (a lock for each character), so two stories can never both take the eighth place.
 *
 * What reaches the story's log (an agent reads it) is only the fact that moves the step: that the condition was met,
 * and for a named companion that THAT character was present. Never the other names present, never the group's size.
 *
 * Pure parsers, and `createInterests`, which sends through the functions it is given (the made-up game of the tests).
 */
import type { Store } from "../../packages/core/store.js";
import type { PlanNotice } from "../../packages/core/plan.js";
import type { AgentEvent, BridgeMethod, BridgeReply } from "./bridge.js";
import { leaseRefused } from "./lease.js";
import { Refusal } from "./parse.js";

/** How long an interest is kept in the game: the protocol's most, a day. A story's interest is set again at each login. */
export const INTEREST_TTL_S = 86_400;
/** Set again this long before its ttl runs out, for a player who stays online that long (the runner's clock). */
export const INTEREST_REFRESH_MS = 60 * 60_000;
/** A notice step the game does not watch (refused, no answer, the player was away) is tried again this often by the clock. */
export const NOTICE_RETRY_MS = 5 * 60_000;
/** The most interests a character keeps, when the game did not say (hello's interestCap). */
export const INTEREST_CAP_DEFAULT = 8;
/** An interest's key and its run, as the bridge takes them. */
export const INTEREST_KEY = /^[A-Za-z0-9_-]{1,40}$/;
export const INTEREST_RUN = /^[A-Za-z0-9_.:-]{1,60}$/;
/** The game's refusal of a collection interest whose slot is already at the value: the fact holds already. */
export const ALREADY_THERE = /^slot (\S+) is already at (\d+) \(value (\d+)\): nothing to cross$/;
/** The game's refusal when the character keeps as many interests as it may. */
export const FULL = /^full: (\d+) interests on this character/;
const REGISTRY = (player: string) => `interests:${player}`;

/** What the game answered to an add: `interest <key> added kind=<kind> <subject> run=<run> ttl=<s> baseline=<…> (<n> of <cap>)`. */
export interface InterestAdded {
  key: string;
  kind: "task" | "group" | "collection";
  subject: string;
  run: string;
  ttl: number;
  baseline: string;
  count: number;
  cap: number;
}

export function parseAdded(detail: string | undefined): InterestAdded | undefined {
  const m = /^interest (\S+) added kind=(task|group|collection) (.+?) run=(\S+) ttl=(\d+) baseline=(.+) \((\d+) of (\d+)\)$/.exec((detail ?? "").trim());
  if (!m) return undefined;
  return { key: m[1] as string, kind: m[2] as InterestAdded["kind"], subject: m[3] as string, run: m[4] as string, ttl: Number(m[5]), baseline: m[6] as string, count: Number(m[7]), cap: Number(m[8]) };
}

/** What a registration waits for, as the game answered it at the add: the subject of `interest … added kind=<kind> <subject>`. */
export type Subject = { kind: "task"; quest: string; task: number } | { kind: "group"; with?: string } | { kind: "collection"; slot: string; value: number };

/** The subject the game answered (`quest=<q> task=<n>`, `with=<name|any>`, `slot=<s> value=<n>`). Undefined for other words. */
export function parseSubject(kind: InterestAdded["kind"], subject: string): Subject | undefined {
  if (kind === "task") {
    const m = /^quest=(\S+) task=(\d+)$/.exec(subject);
    return m ? { kind, quest: m[1] as string, task: Number(m[2]) } : undefined;
  }
  if (kind === "group") {
    const m = /^with=(\S+)$/.exec(subject);
    return m ? (m[1] === "any" ? { kind } : { kind, with: (m[1] as string).toLowerCase() }) : undefined;
  }
  const m = /^slot=(\S+) value=(\d+)$/.exec(subject);
  return m ? { kind, slot: m[1] as string, value: Number(m[2]) } : undefined;
}

/**
 * Whether the baseline the game read when the interest was added says the fact holds already, and so will never be
 * noticed as a change: the quest step is complete (the quest still active), or the whole quest is. Read by the game, not
 * guessed. A group never holds already: a player already in a group is noticed when someone joins it.
 */
export function holdsAlready(added: InterestAdded): string | undefined {
  if (added.kind !== "task") return undefined;
  if (/^quest=complete\b/.test(added.baseline)) return "the game says the whole quest is already complete";
  if (/^quest=active task=complete$/.test(added.baseline)) return "the game says that step is already complete";
  return undefined;
}

/** One `interest` event, read from its line. Undefined for a line that is not one. */
export interface InterestNotice {
  player: string;
  oid?: string;
  key: string;
  run: string;
  kind: "task" | "group" | "collection";
  quest?: string;
  task?: number;
  state?: string;
  group?: string;
  leader?: string;
  /** Who of the group was present, as the game wrote it: read to check a named companion, never written anywhere an agent reads. */
  with?: string[];
  members?: number;
  slot?: string;
  collection?: string;
  value?: number;
  current?: number;
}

export function parseNotice(ev: AgentEvent): InterestNotice | undefined {
  if (ev.type !== "interest") return undefined;
  let v: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(ev.raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    v = parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const str = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const num = (k: string) => (typeof v[k] === "number" && Number.isFinite(v[k]) ? (v[k] as number) : undefined);
  const key = str("key");
  const run = str("run");
  const kind = str("kind");
  const player = str("player");
  if (!key || !INTEREST_KEY.test(key) || !run || !INTEREST_RUN.test(run) || !player || (kind !== "task" && kind !== "group" && kind !== "collection")) return undefined;
  const out: InterestNotice = { player: player.trim().toLowerCase().split(" ")[0] ?? "", key, run, kind };
  if (ev.oid) out.oid = ev.oid;
  for (const k of ["quest", "state", "group", "leader", "slot", "collection"] as const) {
    const x = str(k);
    if (x !== undefined) out[k] = x;
  }
  for (const k of ["task", "members", "value", "current"] as const) {
    const x = num(k);
    if (x !== undefined) out[k] = x;
  }
  if (Array.isArray(v.with)) out.with = v.with.filter((w): w is string => typeof w === "string").map((w) => w.toLowerCase()).slice(0, 8);
  return out;
}

/**
 * What a notice says happened, in a line for a story's log: only the fact that moves the step. A group step names the
 * companion the plan named (and says that they were present), or says "another player" for one that named nobody;
 * never who else was there, nor how many.
 */
export function noticeSaid(n: InterestNotice, subject?: Subject): string {
  if (n.kind === "task") return `the game reports step ${n.task ?? "?"} of ${n.quest ?? "the quest"} done (${n.state === "quest_complete" ? "the quest completed with it" : n.state === "quest_cleared" ? "the step cleared the quest" : "the quest goes on"})`;
  if (n.kind === "group") {
    const named = subject?.kind === "group" ? subject.with : undefined;
    return named ? `the game reports ${n.player} in a group with ${named} present` : `the game reports ${n.player} in a group with another player present`;
  }
  return `the game reports ${n.player}'s collection slot ${n.slot ?? "?"} at its wanted value (${n.value ?? "?"})`;
}

/** The params of an add for a step of a plan (`PlanNotice`). */
export function addParams(spec: PlanNotice): Record<string, string | number> {
  if (spec.notice === "task") return { kind: "task", quest: spec.quest, task: spec.task };
  if (spec.notice === "group") return { kind: "group", ...(spec.with ? { with: spec.with } : {}) };
  return { kind: "collection", slot: spec.slot, ...(spec.value !== undefined ? { value: spec.value } : {}) };
}

/**
 * The key of a story's interest: one for each run, quest, branch and journal task, so a key from a step the run left is
 * never the open step's. At most 40 characters of the bridge's own.
 */
export function noticeKey(story: string, quest: number, branch: number | undefined, task: number): string {
  return `ni-${story.slice(-24)}-${quest + 1}-${branch === undefined ? "m" : branch + 1}-${task}`.replace(/[^A-Za-z0-9_-]/g, "x").slice(0, 40);
}

/**
 * The run of a story's interest, as the game carries it back in the event: the story's run, where it stands (its quest,
 * branch and journal task) and a revision new at every add (`rev`), at most 60 characters. Only an event whose run is the
 * one the game confirmed at the last add of the open step moves it: one from an earlier add (before a re-login, a
 * restage, the clock's refresh) is dropped.
 */
export function noticeRun(story: string, quest: number, branch: number | undefined, task: number, rev: string): string {
  return `${story.slice(-30)}.${quest + 1}.${branch === undefined ? "m" : branch + 1}.${task}.${rev.slice(0, 12)}`.replace(/[^A-Za-z0-9_.:-]/g, "x").slice(0, 60);
}

export interface InterestDeps {
  bridge: (method: BridgeMethod, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<BridgeReply>;
  waitResult: (id: string, timeoutMs: number, signal?: AbortSignal) => Promise<AgentEvent | undefined>;
  resultWaitMs: number;
  /** Refuses, with the sentence that names both versions, when the game's bridge lacks the verb. */
  need: (verb: BridgeMethod, signal?: AbortSignal) => Promise<void>;
  /** The most interests a character keeps, as the game's hello says. */
  cap: (signal?: AbortSignal) => Promise<number>;
  /** The lease recovered after the game refused an add for want of it (lease.ts `recover`): true when it holds now. */
  recoverLease?: (signal?: AbortSignal) => Promise<boolean>;
  store: () => Promise<Store>;
  now: () => number;
  /** A line in the service's own log (never an agent's): an event dropped, and why. */
  log?: (line: string) => void;
}

/**
 * What an add came to: the game keeps it and waits (`added`, the registration confirmed), the game's own read says the
 * fact holds already (`holds`), or no result came in time (`lost`: the add may be live in the game, never confirmed).
 */
export type AddOutcome = { state: "added"; added: InterestAdded; subject: Subject } | { state: "holds"; why: string } | { state: "lost"; why: string };

/** One key a character's registry holds: the registration the game confirmed, and an add in flight or whose result was lost. */
interface Kept {
  key: string;
  confirmed?: { run: string; subject: Subject; until: number };
  trying?: { run: string; until: number };
}

/** Whether an event is what a confirmed registration waits for: its kind and its subject, as the game answered them at the add. */
function matches(n: InterestNotice, subject: Subject): string | undefined {
  if (n.kind !== subject.kind) return `its kind is ${n.kind}, and the registration's ${subject.kind}`;
  if (subject.kind === "task") {
    if (n.quest !== subject.quest || n.task !== subject.task) return `it reports ${n.quest ?? "?"} step ${n.task ?? "?"}, and the registration waits for ${subject.quest} step ${subject.task}`;
    if (n.state !== "task_complete" && n.state !== "quest_complete" && n.state !== "quest_cleared") return "it does not say the step was done";
    return undefined;
  }
  if (subject.kind === "group") {
    if (!n.with?.length) return "it names nobody present";
    if (subject.with && !n.with.includes(subject.with)) return "the companion the registration names was not among those present";
    return undefined;
  }
  if (n.slot !== subject.slot || n.value !== subject.value) return `it reports slot ${n.slot ?? "?"} value ${n.value ?? "?"}, and the registration waits for ${subject.slot} value ${subject.value}`;
  if (n.current === undefined || n.current < subject.value) return "the slot is not at the value";
  return undefined;
}

export function createInterests(d: InterestDeps) {
  const live = (k: Kept, now: number): Kept | undefined => {
    const out: Kept = { key: k.key };
    if (k.confirmed && k.confirmed.until > now) out.confirmed = k.confirmed;
    if (k.trying && k.trying.until > now) out.trying = k.trying;
    return out.confirmed || out.trying ? out : undefined;
  };
  const registry = async (player: string): Promise<Kept[]> => {
    try {
      const list = JSON.parse((await (await d.store()).kvGet(REGISTRY(player))) ?? "[]") as unknown;
      if (!Array.isArray(list)) return [];
      const now = d.now();
      return (list as Kept[]).filter((k) => typeof k?.key === "string").flatMap((k) => live(k, now) ?? []);
    } catch {
      return [];
    }
  };
  const keep = async (player: string, list: Kept[]): Promise<void> => (await d.store()).kvSet(REGISTRY(player), JSON.stringify(list));

  /** Every change to a character's registry, one at a time: two stories never both take the last place. */
  const locks = new Map<string, Promise<unknown>>();
  function locked<T>(player: string, work: () => Promise<T>): Promise<T> {
    const before = locks.get(player) ?? Promise.resolve();
    const next = before.then(work, work);
    const tail = next.catch(() => undefined);
    locks.set(player, tail);
    void tail.then(() => {
      if (locks.get(player) === tail) locks.delete(player);
    });
    return next;
  }

  /** Change one key's entry of a character's registry (undefined: the key is gone). */
  async function update(player: string, key: string, change: (k: Kept | undefined) => Kept | undefined): Promise<void> {
    const list = await registry(player);
    const at = list.findIndex((k) => k.key === key);
    const next = change(at >= 0 ? list[at] : undefined);
    const rest = list.filter((k) => k.key !== key);
    await keep(player, next ? [...rest, next] : rest);
  }

  /** One add, and its result. A refusal for want of the lease (the game's exact words) recovers the lease once and sends it once more. */
  async function sendAdd(player: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<AgentEvent | undefined> {
    for (let tries = 0; ; tries++) {
      const reply = await d.bridge("interest", { player, action: "add", ...params }, signal);
      if (!reply.ok) throw new Refusal(`the bridge refused interest: ${reply.text || "no reason given"}`, 4);
      const ev = await d.waitResult(reply.id, d.resultWaitMs, signal);
      if (tries === 0 && ev?.ok === false && leaseRefused("interest", { action: "add" }, "result", ev.detail) && d.recoverLease && (await d.recoverLease(signal).catch(() => false))) continue;
      return ev;
    }
  }

  /** Take one interest of a character back (or all, without a key). Best effort: the game drops them at logout anyway. */
  function clear(player: string, key?: string, signal?: AbortSignal): Promise<void> {
    return locked(player, async () => {
      if (key) await update(player, key, () => undefined);
      else await keep(player, []);
      const reply = await d.bridge("interest", { player, action: "clear", ...(key ? { key } : {}) }, signal).catch(() => undefined);
      if (reply?.ok) await d.waitResult(reply.id, d.resultWaitMs, signal).catch(() => undefined);
    });
  }

  const dropped = (n: InterestNotice, why: string) => d.log?.(`interest ${n.key} (run ${n.run}) for ${n.player} dropped: ${why}`);

  return {
    clear,

    /**
     * Ask the game to notice one fact for `player` once. Refuses, with a sentence, a ninth interest of the character (the
     * game's cap; an attempt whose result was lost counts, as it may be live), and whatever the game refuses; answers
     * whether the game keeps it (confirmed), says it holds already, or did not answer in time.
     */
    add(player: string, key: string, run: string, spec: PlanNotice, signal?: AbortSignal): Promise<AddOutcome> {
      return locked(player, async () => {
        await d.need("interest", signal);
        if (!INTEREST_KEY.test(key) || !INTEREST_RUN.test(run)) throw new Refusal(`interest: a key of [A-Za-z0-9_-]{1,40} and a run of [A-Za-z0-9_.:-]{1,60}`);
        const cap = await d.cap(signal).catch(() => INTEREST_CAP_DEFAULT);
        const others = (await registry(player)).filter((k) => k.key !== key);
        if (others.length >= cap) {
          throw new Refusal(`${player} already has ${others.length} things the game watches for this service, and the game keeps at most ${cap} a character: this one is not sent. It is set when one of the others is done or its story ends`, 4);
        }
        // the attempt counts from before it is sent: a result that never comes leaves it possibly live in the game
        await update(player, key, (k) => ({ key, ...(k?.confirmed ? { confirmed: k.confirmed } : {}), trying: { run, until: d.now() + INTEREST_TTL_S * 1000 } }));
        let ev: AgentEvent | undefined;
        try {
          ev = await sendAdd(player, { key, run, ttl: INTEREST_TTL_S, ...addParams(spec) }, signal);
        } catch (e) {
          // not taken by the bridge: the game keeps what it kept before
          await update(player, key, (k) => (k?.confirmed ? { key, confirmed: k.confirmed } : undefined));
          throw e;
        }
        if (!ev) return { state: "lost", why: `the game did not say within ${Math.round(d.resultWaitMs / 1000)} s whether it keeps it` };
        if (ev.ok === false) {
          // refused: the game keeps what it kept before under this key
          await update(player, key, (k) => (k?.confirmed ? { key, confirmed: k.confirmed } : undefined));
          const there = ALREADY_THERE.exec(ev.detail ?? "");
          if (there) return { state: "holds", why: `the game says slot ${there[1]} is already at ${there[2]} (wanted ${there[3]})` };
          const full = FULL.exec(ev.detail ?? "");
          if (full) throw new Refusal(`${player} already has ${full[1]} things the game watches, the most the game keeps a character: the game refused this one`, 4);
          throw new Refusal(`the game refused the interest: ${ev.detail || "no reason given"}`, 4);
        }
        const added = parseAdded(ev.detail);
        const subject = added && added.key === key && added.run === run ? parseSubject(added.kind, added.subject) : undefined;
        if (!added || !subject) {
          // taken, in words this service does not read: possibly live, never confirmed
          return { state: "lost", why: `the game answered in words this service does not read: ${(ev.detail ?? "").slice(0, 200)}` };
        }
        await update(player, key, () => ({ key, confirmed: { run, subject, until: d.now() + added.ttl * 1000 } }));
        const holds = holdsAlready(added);
        if (holds) {
          // it will never be noticed as a change: the game's own read says it holds; the interest is taken back
          await update(player, key, () => undefined);
          const reply = await d.bridge("interest", { player, action: "clear", key }, signal).catch(() => undefined);
          if (reply?.ok) await d.waitResult(reply.id, d.resultWaitMs, signal).catch(() => undefined);
          return { state: "holds", why: holds };
        }
        return { state: "added", added, subject };
      });
    },

    /**
     * Whether an `interest` event matches a confirmed registration exactly (player, key, the run with its revision, kind,
     * subject). Answers that registration's subject, or undefined: then the event is dropped, logged once here, and
     * nothing is consumed.
     */
    async accept(n: InterestNotice): Promise<Subject | undefined> {
      const k = (await registry(n.player)).find((x) => x.key === n.key);
      if (!k) {
        dropped(n, "no registration of this service has that key for that character now (unknown, cleared, or from before a logout)");
        return undefined;
      }
      if (!k.confirmed) {
        dropped(n, "the add of that key was never confirmed by the game");
        return undefined;
      }
      if (k.confirmed.run !== n.run) {
        dropped(n, `it is from an earlier add (the registration confirmed now is ${k.confirmed.run})`);
        return undefined;
      }
      const why = matches(n, k.confirmed.subject);
      if (why) {
        dropped(n, why);
        return undefined;
      }
      return k.confirmed.subject;
    },

    /** A confirmed registration done with (its event accepted): the game wrote it and forgot it, and so does this service. */
    consume(player: string, key: string, run: string): Promise<void> {
      return locked(player, () =>
        update(player, key, (k) => {
          if (!k || k.confirmed?.run !== run) return k;
          // an add in flight under the same key is not this one: it stays counted
          return k.trying ? { key, trying: k.trying } : undefined;
        }),
      );
    },

    /** A logout drops every interest of the character in the game, and here. Never throws. */
    async seen(events: readonly AgentEvent[]): Promise<void> {
      for (const ev of events) {
        try {
          if (ev.type === "logout" && ev.player) {
            const player = ev.player.toLowerCase();
            await locked(player, async () => {
              if ((await registry(player)).length) await keep(player, []);
            });
          }
        } catch {
          // a registry that cannot be written now is put right at the next login or logout
        }
      }
    },

    /** The keys this service set for a character that may be live in the game (confirmed, or an attempt not answered). */
    keys: async (player: string): Promise<string[]> => (await registry(player)).map((k) => k.key),
  };
}

export type Interests = ReturnType<typeof createInterests>;
