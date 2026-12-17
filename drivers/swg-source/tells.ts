/**
 * The service's own intake of tells. The game's chat server appends every tell to an agent's name
 * to the inbox file (settings.inboxFile); this reads it the way server.ts reads the bridge's
 * events: one reader, by byte offset, with the position saved in the store, so a restart neither
 * loses a tell nor takes one in twice. Each tell is kept once (its key is unique) with what the
 * names table decides about it (packages/core/route.ts). No model runs here: a routed tell is
 * recorded as "would go to <name> (<mode>)".
 *
 * An external host's channel plugin may read the same file: each reader keeps its own position.
 * So that such a server does not get two voices, this intake says nothing to a player unless
 * `tellIntake` is `answer-refusals`, and then only why a tell to a name that exists was refused,
 * at most once per sender in ten minutes.
 */
import { posix } from "node:path";
import { findName, needsSender, refusalAnswer, REFUSAL_ANSWER_MS, routeTell, SENDER_CACHE_MS, TELL_FRESH_MS, type Sender } from "../../packages/core/route.js";
import type { Store } from "../../packages/core/store.js";
import { characterKey, parseInboxLine, parseStaffFlags, tellKey, type InboxTell } from "../../packages/core/tells.js";
import { createTailer, type TailExec } from "./tail.js";
import type { TurnDesk } from "../../packages/core/desk.js";

/** off: the inbox is not read. record: tells are kept and routed, nothing is said. answer-refusals: a refused sender is also told why. */
export const TELL_INTAKE = ["off", "record", "answer-refusals"] as const;
export type TellIntakeMode = (typeof TELL_INTAKE)[number];

export const parseTellIntake = (value: unknown): TellIntakeMode => (typeof value === "string" && (TELL_INTAKE as readonly string[]).includes(value) ? (value as TellIntakeMode) : "record");

/** Where the reader of the inbox stands, in the store's key-value table. */
export const INBOX_POSITION_KEY = "inbox_position";

export interface TellIntakeDeps {
  settings: { tellIntake: TellIntakeMode; inboxFile: string; swgMainDir: string; agentChatName: string };
  store: () => Promise<Store>;
  /** Run a command in the game's container. */
  exec: TailExec;
  /** What the game says of a character (the bridge's `inspect`): `admin=true` when its account is in the game's admin table. */
  inspect: (name: string, signal?: AbortSignal) => Promise<string>;
  /** Send a tell to a character, from a name (the game's agent name when none is given). */
  sendTell: (to: string, text: string, signal?: AbortSignal, from?: string) => Promise<unknown>;
  /**
   * The turns of this application's runner (turns.ts): a routed tell to a name that this
   * application answers is handed here. Unset: tells are recorded only.
   */
  turns?: Pick<TurnDesk, "take">;
  now?: () => number;
  log?: (message: string) => void;
}

export interface TellIntake {
  /** Read what is new in the inbox, once. How many tells were kept. Calls run one after another. */
  round(signal?: AbortSignal): Promise<number>;
  start(intervalMs: number): void;
  stop(): void;
}

export function createTellIntake(deps: TellIntakeDeps): TellIntake {
  const { settings } = deps;
  const now = deps.now ?? Date.now;
  const path = posix.isAbsolute(settings.inboxFile) ? settings.inboxFile : posix.join(settings.swgMainDir, settings.inboxFile);
  const tail = createTailer(path, deps.exec);
  /** What the game said about a sender, for a few minutes. A question that failed is not remembered. */
  const senders = new Map<string, { at: number; admin: boolean; level?: number }>();

  async function prime(store: Store, signal?: AbortSignal): Promise<void> {
    if (tail.primed) return;
    const saved = await store.kvGet(INBOX_POSITION_KEY);
    const p = saved ? (JSON.parse(saved) as { offset?: unknown; inode?: unknown }) : undefined;
    if (p && typeof p.offset === "number") {
      tail.primeAt(p.offset, typeof p.inode === "string" ? p.inode : undefined);
      return;
    }
    // The first start: nothing written before it is taken in. The place is saved at once, so that
    // a restart before the first tell does not skip what was written in between.
    await tail.prime("end", signal);
    const at = tail.position();
    if (at) await store.kvSet(INBOX_POSITION_KEY, JSON.stringify(at));
  }

  async function senderOf(tell: InboxTell, signal?: AbortSignal): Promise<Sender> {
    const key = characterKey(tell.from);
    const known = senders.get(key);
    if (known && now() - known.at <= SENDER_CACHE_MS) return { admin: known.admin, ...(known.level !== undefined ? { level: known.level } : {}) };
    try {
      const flags = parseStaffFlags(await deps.inspect(key, signal));
      const fresh = { at: now(), admin: flags.admin, ...(flags.adminLevel !== undefined ? { level: flags.adminLevel } : {}) };
      senders.set(key, fresh);
      while (senders.size > 500) senders.delete(senders.keys().next().value as string);
      return { admin: fresh.admin, ...(fresh.level !== undefined ? { level: fresh.level } : {}) };
    } catch {
      // offline, unknown, or the bridge is down: it cannot be confirmed, and routing refuses
      return {};
    }
  }

  async function take(store: Store, tell: InboxTell, signal?: AbortSignal): Promise<boolean> {
    const names = await store.tellNames();
    // A line without a name is the chat server's one agent name.
    const to = tell.to.trim() || settings.agentChatName;
    const asked = { from: tell.from, to, text: tell.text };
    const routing = routeTell(asked, names, needsSender(asked, names) ? await senderOf(tell, signal) : {});
    const at = new Date(now()).toISOString();
    const kept = {
      // one tell, to one name: the same words sent to two names in one second are two tells
      key: `${tellKey(tell)}:${characterKey(to)}`,
      ts: tell.ts && !Number.isNaN(Date.parse(tell.ts)) ? tell.ts : at,
      from: tell.from,
      to,
      text: tell.text,
      ...(tell.where ? { where: tell.where } : {}),
      ...(routing.name ? { name: routing.name, mode: routing.mode } : {}),
      decision: routing.decision,
      reason: routing.reason,
      note: routing.note,
    };
    const n = await store.addTell(kept);
    // Read before (the file was replaced, or the place could not be saved last time): nothing more is done with it.
    if (n === undefined) return false;
    // Someone who wrote long ago has moved on: the tell is kept, and nothing answers it.
    const written = Date.parse(tell.ts);
    if (!Number.isNaN(written) && now() - written > TELL_FRESH_MS) return true;
    const name = findName(names, to);
    // A name this application answers: the tell becomes a turn of the runner, or the player hears why not.
    const answered = name?.answers === true && deps.turns !== undefined;
    let answer: string | undefined;
    if (answered && routing.decision === "routed") {
      const taken = await deps.turns!.take({ ...kept, n, from: characterKey(tell.from) }, name).catch((e: unknown) => {
        deps.log?.(`the tell of ${tell.from} to ${to} could not be queued: ${e instanceof Error ? e.message : String(e)}`);
        return { refused: undefined };
      });
      answer = taken.refused;
    } else if (answered || settings.tellIntake === "answer-refusals") {
      answer = refusalAnswer(routing, name);
    }
    if (!answer) return true;
    // A sender who was told lately is not told again.
    const last = Date.parse((await store.lastTellAnswer(tell.from)) ?? "");
    if (!Number.isNaN(last) && now() - last < REFUSAL_ANSWER_MS) return true;
    // Marked first: a tell that cannot be sent is not tried again, and never sent twice.
    await store.markTellAnswered(n, at);
    await deps.sendTell(tell.from, answer, signal, name?.name).catch((e: unknown) => deps.log?.(`could not tell ${tell.from} why their tell was refused: ${e instanceof Error ? e.message : String(e)}`));
    return true;
  }

  let turn: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setInterval> | undefined;
  let warned = false;

  function round(signal?: AbortSignal): Promise<number> {
    const mine = turn.then(async () => {
      if (settings.tellIntake === "off") return 0;
      const store = await deps.store();
      await prime(store, signal);
      const before = tail.position();
      let kept = 0;
      try {
        for (const line of await tail.read(signal)) {
          const tell = parseInboxLine(line);
          if (tell && (await take(store, tell, signal))) kept += 1;
        }
        const at = tail.position();
        if (at && JSON.stringify(at) !== JSON.stringify(before)) await store.kvSet(INBOX_POSITION_KEY, JSON.stringify(at));
      } catch (e) {
        // What was read and not kept is read again: a tell that was kept is not kept twice.
        if (before) tail.primeAt(before.offset, before.inode);
        throw e;
      }
      return kept;
    });
    turn = mine.catch(() => undefined);
    return mine;
  }

  return {
    round,
    start(intervalMs) {
      if (timer || settings.tellIntake === "off") return;
      timer = setInterval(() => {
        round().then(
          () => (warned = false),
          (e: unknown) => {
            // A stopped game or no container: said once, and tried again.
            if (!warned) deps.log?.(`tells are not being read: ${e instanceof Error ? e.message : String(e)}`);
            warned = true;
          },
        );
      }, Math.max(500, intervalMs));
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
