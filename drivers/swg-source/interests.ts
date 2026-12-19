/**
 * Interests (bridge 10, docs/design/gm-bridge-protocol.md, `interest`; issues #556, #558): the service asks a player's
 * observer in the game to notice one fact once, and the game writes one `interest` event when it happens.
 *
 *   a story's notice step opens → interest add (key, run, ttl, kind and its subject) → the game's `result`
 *     → added, with the baseline (how things stand now) → the step waits for the `interest` event
 *     → the baseline already says the fact holds (a quest step already complete, a slot already there): the game's own
 *       read says so, and the step is done at once
 *     → refused (an unknown quest, a hidden slot, eight interests already): said in the story's log, the step waits for
 *       story action=restage
 *   the `interest` event → routed by its key to the run that set it, and only when its `run` (the run and the step it
 *     was set for) is the run's open step now; anything else is dropped and logged
 *   logout, a restart of the player's game server → the game drops every interest of the character; the next login
 *     event sets those of the running stories again. Nothing assumes one survived.
 *
 * Interests live in the game's memory only. What this service keeps (`interests:<player>`) is which keys it set, so that a
 * ninth is refused here with a sentence before anything is sent: the game keeps at most eight a character (hello's
 * `interestCap`). It is emptied at the character's logout, as the game empties its own.
 *
 * Pure parsers, and `createInterests`, which sends through the functions it is given (the made-up game of the tests).
 */
import type { Store } from "../../packages/core/store.js";
import type { PlanNotice } from "../../packages/core/plan.js";
import type { AgentEvent, BridgeMethod, BridgeReply } from "./bridge.js";
import { notLeased } from "./lease.js";
import { Refusal } from "./parse.js";

/** How long an interest is kept in the game: the protocol's most, a day. A story's interest is set again at each login. */
export const INTEREST_TTL_S = 86_400;
/** Set again this long before its ttl runs out, for a player who stays online that long (the runner's clock). */
export const INTEREST_REFRESH_MS = 60 * 60_000;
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
  if (Array.isArray(v.with)) out.with = v.with.filter((w): w is string => typeof w === "string").slice(0, 8);
  return out;
}

/** What a notice says happened, in a line for a story's log. */
export function noticeSaid(n: InterestNotice): string {
  if (n.kind === "task") return `the game reports step ${n.task ?? "?"} of ${n.quest ?? "the quest"} done (${n.state === "quest_complete" ? "the quest completed with it" : n.state === "quest_cleared" ? "the step cleared the quest" : "the quest goes on"})`;
  if (n.kind === "group") return `the game reports ${n.player} in a group of ${n.members ?? "?"} with ${n.with?.length ? n.with.join(", ") : "another player"} present`;
  return `the game reports ${n.player}'s collection slot ${n.slot ?? "?"} at ${n.current ?? "?"} (wanted ${n.value ?? "?"})`;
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
 * The run of a story's interest, as the game carries it back in the event: the story's run and where it stands (its
 * quest, branch and journal task), at most 60 characters. An event whose run is not the run's open step now is dropped.
 */
export function noticeRun(story: string, quest: number, branch: number | undefined, task: number): string {
  return `${story.slice(-40)}.${quest + 1}.${branch === undefined ? "m" : branch + 1}.${task}`.replace(/[^A-Za-z0-9_.:-]/g, "x").slice(0, 60);
}

export interface InterestDeps {
  bridge: (method: BridgeMethod, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<BridgeReply>;
  waitResult: (id: string, timeoutMs: number, signal?: AbortSignal) => Promise<AgentEvent | undefined>;
  resultWaitMs: number;
  /** Refuses, with the sentence that names both versions, when the game's bridge lacks the verb. */
  need: (verb: BridgeMethod, signal?: AbortSignal) => Promise<void>;
  /** The most interests a character keeps, as the game's hello says. */
  cap: (signal?: AbortSignal) => Promise<number>;
  /** The lease renewed now, once; true when the game took it (lease.ts). Unset: no lease is kept. */
  renewLease?: (signal?: AbortSignal) => Promise<boolean>;
  store: () => Promise<Store>;
  now: () => number;
}

/** What an add came to: the game keeps it and waits, or the game's own read says the fact holds already. */
export type AddOutcome = { state: "added"; added: InterestAdded } | { state: "holds"; why: string };

export function createInterests(d: InterestDeps) {
  type Kept = { key: string; until: number };
  const registry = async (player: string): Promise<Kept[]> => {
    try {
      const list = JSON.parse((await (await d.store()).kvGet(REGISTRY(player))) ?? "[]") as unknown;
      return Array.isArray(list) ? (list as Kept[]).filter((k) => typeof k?.key === "string" && typeof k.until === "number" && k.until > d.now()) : [];
    } catch {
      return [];
    }
  };
  const keep = async (player: string, list: Kept[]): Promise<void> => (await d.store()).kvSet(REGISTRY(player), JSON.stringify(list));

  /** One add, and its result. A refusal for want of the lease renews the lease once and sends it once more. */
  async function sendAdd(player: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<AgentEvent | undefined> {
    for (let tries = 0; ; tries++) {
      const reply = await d.bridge("interest", { player, action: "add", ...params }, signal);
      if (!reply.ok) throw new Refusal(`the bridge refused interest: ${reply.text || "no reason given"}`, 4);
      const ev = await d.waitResult(reply.id, d.resultWaitMs, signal);
      if (tries === 0 && ev?.ok === false && notLeased(ev.detail) && d.renewLease && (await d.renewLease(signal).catch(() => false))) continue;
      return ev;
    }
  }

  /** Take one interest of a character back (or all, without a key). Best effort: the game drops them at logout anyway. */
  async function clear(player: string, key?: string, signal?: AbortSignal): Promise<void> {
    const kept = await registry(player);
    await keep(player, key ? kept.filter((k) => k.key !== key) : []);
    const reply = await d.bridge("interest", { player, action: "clear", ...(key ? { key } : {}) }, signal).catch(() => undefined);
    if (reply?.ok) await d.waitResult(reply.id, d.resultWaitMs, signal).catch(() => undefined);
  }

  return {
    clear,

    /**
     * Ask the game to notice one fact for `player` once. Refuses, with a sentence, a ninth interest of the character (the
     * game's cap), and whatever the game refuses; answers whether the game keeps it or says it holds already.
     */
    async add(player: string, key: string, run: string, spec: PlanNotice, signal?: AbortSignal): Promise<AddOutcome> {
      await d.need("interest", signal);
      if (!INTEREST_KEY.test(key) || !INTEREST_RUN.test(run)) throw new Refusal(`interest: a key of [A-Za-z0-9_-]{1,40} and a run of [A-Za-z0-9_.:-]{1,60}`);
      const cap = await d.cap(signal).catch(() => INTEREST_CAP_DEFAULT);
      const kept = (await registry(player)).filter((k) => k.key !== key);
      if (kept.length >= cap) {
        throw new Refusal(`${player} already has ${kept.length} things the game watches for this service, and the game keeps at most ${cap} a character: the ninth is not sent. It is set when one of the others is done or its story ends`, 4);
      }
      const ev = await sendAdd(player, { key, run, ttl: INTEREST_TTL_S, ...addParams(spec) }, signal);
      if (!ev) throw new Refusal(`the game did not say within ${Math.round(d.resultWaitMs / 1000)} s whether it keeps the interest; it is set again at ${player}'s next login`, 5);
      if (ev.ok === false) {
        const there = ALREADY_THERE.exec(ev.detail ?? "");
        if (there) return { state: "holds", why: `the game says slot ${there[1]} is already at ${there[2]} (wanted ${there[3]})` };
        const full = FULL.exec(ev.detail ?? "");
        if (full) throw new Refusal(`${player} already has ${full[1]} things the game watches, the most the game keeps a character: the game refused the ninth`, 4);
        throw new Refusal(`the game refused the interest: ${ev.detail || "no reason given"}`, 4);
      }
      const added = parseAdded(ev.detail);
      if (!added) throw new Refusal(`the game answered the interest in words this service does not read: ${(ev.detail ?? "").slice(0, 200)}`, 5);
      await keep(player, [...kept, { key, until: d.now() + added.ttl * 1000 }]);
      const holds = holdsAlready(added);
      if (holds) {
        // it will never be noticed as a change: the game's own read says it holds; the interest is taken back
        await clear(player, key, signal).catch(() => undefined);
        return { state: "holds", why: holds };
      }
      return { state: "added", added };
    },

    /**
     * What the game reported: an interest it wrote is consumed there (forgotten here too), and a logout drops every
     * interest of the character in the game (and here). Never throws.
     */
    async seen(events: readonly AgentEvent[]): Promise<void> {
      for (const ev of events) {
        try {
          if (ev.type === "logout" && ev.player) {
            const player = ev.player.toLowerCase();
            if ((await registry(player)).length) await keep(player, []);
          } else if (ev.type === "interest") {
            const n = parseNotice(ev);
            if (n) await keep(n.player, (await registry(n.player)).filter((k) => k.key !== n.key));
          }
        } catch {
          // a registry that cannot be written now is put right at the next login or logout
        }
      }
    },

    /** The keys this service set for a character and the game still keeps (as far as this service knows). */
    keys: async (player: string): Promise<string[]> => (await registry(player)).map((k) => k.key),
  };
}

export type Interests = ReturnType<typeof createInterests>;
