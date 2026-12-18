/**
 * The service's own intake of the tells and mail staff send to the Core3 agent's name: a long poll
 * of the game's REST inbox (chat.ts), with the place it has read to (`after`) saved in the store,
 * so that a restart neither loses a message nor takes one in twice. Each message is taken in as
 * every driver takes a tell (packages/core/intake.ts): kept once, routed by the names table with
 * the admin level the game reports for the sender, and handed to the turn desk.
 *
 * The game's own events (from `Server`, admin level 0) are not requests: each one a name chose
 * (the Agents page) starts at most one quiet turn of that name, by the rules of events.ts (issue #264).
 * A mail comes as one message, its text "mail from <name>: <subject>" and the body.
 */
import type { TurnDesk } from "../../packages/core/desk.js";
import { tellTaker, type TellIntakeMode, type TellTakerDeps } from "../../packages/core/intake.js";
import { needsSender, routeTell, TELL_FRESH_MS, type Sender, type TellName } from "../../packages/core/route.js";
import type { Store } from "../../packages/core/store.js";
import { laneOf, TURN_TEXT_MAX } from "../../packages/core/turns.js";
import type { ChatClient, ChatMessage } from "./chat.js";
import { eventWake, LOGIN_EVERY_MS, parseEvent, TICKET_OPEN_MS, type Core3Event } from "./events.js";

/** Where the reader of the inbox stands, in the store's key-value table. */
export const CORE3_INBOX_KEY = "core3_inbox_after";
/** How long one poll waits for a message (the server waits at most 25 s). */
export const POLL_WAIT_S = 20;
/** After a failed poll, the next one waits this long. */
export const RETRY_MS = 5_000;

export interface Core3IntakeDeps extends Omit<TellTakerDeps, "settings" | "sendTell" | "turns"> {
  settings: { tellIntake: TellIntakeMode; agentChatName: string };
  store: () => Promise<Store>;
  chat: ChatClient;
  /** The turn desk: a tell is taken, an event wakes a name (issue #264). Unset: tells are recorded only, events start nothing. */
  turns?: Pick<TurnDesk, "take" | "wake">;
  /** An online character's admin level, as the game's online file says; undefined when it cannot be told. */
  adminLevel?: (name: string, signal?: AbortSignal) => Promise<number | undefined>;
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
    ...(deps.rules ? { rules: deps.rules } : {}),
  });

  /** What a character has open with a name, for a login: undefined when nothing, or when a login turn of theirs is recent. */
  async function openFor(store: Store, name: TellName, player: string): Promise<string | undefined> {
    const lane = laneOf(name.name, player);
    const at = now();
    const turns = await store.turns({ lane, limit: 50 });
    const since = (t: { created: string }) => at - Date.parse(t.created);
    if (turns.some((t) => t.kind === "game" && t.about === "event login" && since(t) < LOGIN_EVERY_MS)) return undefined;
    for (const a of await store.approvals({ states: ["waiting"], limit: 200 })) {
      if (a.turn === undefined) continue;
      if ((await store.getTurn(a.turn))?.lane === lane) return `approval ${a.id} (${a.tool}), asked for them in turn ${a.turn} and still waiting for a person`;
    }
    const ticket = turns.find((t) => t.kind === "game" && t.about === "event ticket" && since(t) < TICKET_OPEN_MS);
    if (ticket) return `the help ticket they filed (turn ${ticket.n}): ${/"([^"]*)"/.exec(ticket.text)?.[1] ?? "read it on the Turns page"}`;
    return undefined;
  }

  /** One event of the game: at most one turn, of the first name (in name order) that chose its kind and takes it. */
  async function event(store: Store, m: ChatMessage, ev: Core3Event, signal?: AbortSignal): Promise<boolean> {
    if (!deps.turns || !ev.player) return false;
    // what happened long ago is not acted on (the game queues events only while this service reads)
    if (m.time !== undefined && now() - m.time * 1000 > TELL_FRESH_MS) return false;
    const player = ev.player;
    const names = (await store.tellNames()).filter((n) => n.answers && n.events?.includes(ev.kind)).sort((a, b) => a.name.localeCompare(b.name));
    let sender: Sender | undefined;
    for (const name of names) {
      // The character must be one this name takes a tell from: its access, and the admin level the game reports for them.
      // A name switched off for players' tells still hears the game's events, as on every driver.
      const asked = { from: player, to: name.name, text: `event ${ev.kind}` };
      const one = [{ ...name, on: true }];
      if (needsSender(asked, one) && sender === undefined) {
        const level = await deps.adminLevel?.(player, signal).catch(() => undefined);
        sender = level === undefined ? {} : { admin: level > 0, level };
      }
      const routing = routeTell(asked, one, sender ?? {}, await deps.rules?.());
      if (routing.decision !== "routed") {
        deps.log?.(`event ${ev.kind} of ${player} started no turn of ${name.name}: ${routing.note}`);
        continue;
      }
      const open = ev.kind === "login" ? await openFor(store, name, player) : undefined;
      const w = eventWake(ev, { name: name.name, mode: name.mode, key: `${m.time ?? 0}-${m.id}`, ...(open ? { open } : {}) });
      if (!w) continue;
      const r = await deps.turns.wake(w).catch((e: unknown) => {
        deps.log?.(`event ${ev.kind} of ${player} started no turn: ${e instanceof Error ? e.message : String(e)}`);
        return undefined;
      });
      if (r?.turn) return r.added === true;
    }
    return false;
  }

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
      } else {
        const ev = parseEvent(m.text);
        if (ev) await event(store, m, ev, signal).catch((e: unknown) => deps.log?.(`event ${ev.kind} could not be looked at: ${e instanceof Error ? e.message : String(e)}`));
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
