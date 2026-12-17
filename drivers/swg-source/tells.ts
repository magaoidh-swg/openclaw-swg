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
import { tellTaker, type TellIntakeMode } from "../../packages/core/intake.js";
import { SENDER_CACHE_MS, type Sender } from "../../packages/core/route.js";
import type { Store } from "../../packages/core/store.js";
import { characterKey, parseInboxLine, parseStaffFlags, type InboxTell } from "../../packages/core/tells.js";
import { createTailer, type TailExec } from "./tail.js";
import type { TurnDesk } from "../../packages/core/desk.js";

// The modes of the intake are every driver's (packages/core/intake.ts); this driver reads tells by default.
export { parseTellIntake, TELL_INTAKE, type TellIntakeMode } from "../../packages/core/intake.js";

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

  // Keeping, routing, queueing and answering one tell is every driver's (packages/core/intake.ts).
  const taker = tellTaker({ settings, sendTell: deps.sendTell, ...(deps.turns ? { turns: deps.turns } : {}), now, ...(deps.log ? { log: deps.log } : {}) });
  const take = (store: Store, tell: InboxTell, signal?: AbortSignal) => taker(store, tell, () => senderOf(tell, signal), signal);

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
