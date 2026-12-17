/**
 * The service's own intake of the tells and mail staff send to the Core3 agent's name: a long poll
 * of the game's REST inbox (chat.ts), with the place it has read to (`after`) saved in the store,
 * so that a restart neither loses a message nor takes one in twice. Each message is taken in as
 * every driver takes a tell (packages/core/intake.ts): kept once, routed by the names table with
 * the admin level the game reports for the sender, and handed to the turn desk when its name is
 * answered here.
 *
 * The game's own events (from `Server`, admin level 0) are passed over: they are not requests.
 * A mail comes as one message, its text "mail from <name>: <subject>" and the body.
 */
import { tellTaker, type TellIntakeMode, type TellTakerDeps } from "../../packages/core/intake.js";
import type { Store } from "../../packages/core/store.js";
import { TURN_TEXT_MAX } from "../../packages/core/turns.js";
import type { ChatClient, ChatMessage } from "./chat.js";

/** Where the reader of the inbox stands, in the store's key-value table. */
export const CORE3_INBOX_KEY = "core3_inbox_after";
/** How long one poll waits for a message (the server waits at most 25 s). */
export const POLL_WAIT_S = 20;
/** After a failed poll, the next one waits this long. */
export const RETRY_MS = 5_000;

export interface Core3IntakeDeps extends Omit<TellTakerDeps, "settings" | "sendTell"> {
  settings: { tellIntake: TellIntakeMode; agentChatName: string };
  store: () => Promise<Store>;
  chat: ChatClient;
  waitSeconds?: number;
}

export interface Core3Intake {
  /** Read what is new in the inbox, once (one long poll). How many messages were kept. */
  round(signal?: AbortSignal): Promise<number>;
  /** Poll again and again until stopped. */
  start(): void;
  stop(): void;
}

/** The game's own events are not requests. */
const isEvent = (m: ChatMessage) => m.from === "Server" && (m.adminLevel ?? 0) === 0;

export function createCore3Intake(deps: Core3IntakeDeps): Core3Intake {
  const now = deps.now ?? Date.now;
  const take = tellTaker({
    settings: deps.settings,
    // A refusal is said through the reply endpoint: always from the agent's one name.
    sendTell: (to, text, signal) => deps.chat.reply({ to, text, ...(signal ? { signal } : {}) }),
    ...(deps.turns ? { turns: deps.turns } : {}),
    now,
    ...(deps.log ? { log: deps.log } : {}),
  });

  async function round(signal?: AbortSignal): Promise<number> {
    if (deps.settings.tellIntake === "off") return 0;
    const store = await deps.store();
    const saved = Number((await store.kvGet(CORE3_INBOX_KEY)) ?? 0);
    let after = Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
    const inbox = await deps.chat.fetchInbox({ after, waitSeconds: deps.waitSeconds ?? POLL_WAIT_S, ...(signal ? { signal } : {}) });
    // The game started again and numbers from 1: its inbox answered as for after=0, so read from there.
    if (inbox.lastId !== undefined && inbox.lastId < after) after = 0;
    let kept = 0;
    for (const m of inbox.messages) {
      if (m.id <= after) continue;
      if (!isEvent(m)) {
        const tell = {
          ts: m.time !== undefined ? new Date(m.time * 1000).toISOString() : new Date(now()).toISOString(),
          from: m.from,
          to: inbox.agent ?? deps.settings.agentChatName,
          text: m.text.slice(0, TURN_TEXT_MAX),
        };
        // The game says who the sender is with each message: its account's admin level.
        const level = m.adminLevel ?? 0;
        if (await take(store, tell, async () => ({ admin: level > 0, level }), signal)) kept += 1;
      }
      after = m.id;
      // Saved after each message: a restart now does not take it in again, and a failure later does not lose it.
      await store.kvSet(CORE3_INBOX_KEY, String(after));
    }
    return kept;
  }

  let running = false;
  let controller: AbortController | undefined;
  let warned = false;
  return {
    round,
    start() {
      if (running || deps.settings.tellIntake === "off") return;
      running = true;
      void (async () => {
        while (running) {
          controller = new AbortController();
          try {
            await round(controller.signal);
            warned = false;
          } catch (e) {
            if (!running) break;
            // A game that is down, or a wrong key: said once, and tried again.
            if (!warned) deps.log?.(`the game's inbox is not being read: ${e instanceof Error ? e.message : String(e)}`);
            warned = true;
            await new Promise((r) => setTimeout(r, RETRY_MS).unref?.());
          }
        }
      })();
    },
    stop() {
      running = false;
      controller?.abort();
    },
  };
}
