/**
 * Taking in one tell, the same for every driver. A driver reads its game's inbox its own way (the
 * swg-source driver tails a file, the Core3 driver long-polls the game's REST inbox) and hands each
 * tell here. It is kept once (its key is unique) with what the names table decides about it
 * (route.ts); a routed tell becomes a turn of the runner (desk.ts), or the player hears why not;
 * a sender who was refused by a name that exists is told why, at most once in ten minutes.
 */
import type { TurnDesk } from "./desk.js";
import { findName, needsSender, refusalAnswer, REFUSAL_ANSWER_MS, routeTell, TELL_FRESH_MS, type Sender, type TellRules } from "./route.js";
import type { Store } from "./store.js";
import { characterKey, tellKey, type InboxTell } from "./tells.js";

/** off: the game's inbox is not read. on: every tell is kept, routed by the names table and answered here. */
export const TELL_INTAKE = ["off", "on"] as const;
export type TellIntakeMode = (typeof TELL_INTAKE)[number];
/**
 * The values of the time when a name could be answered outside this application (issue #229), still
 * read so that a configuration file that has one keeps working: each means `on`.
 */
const TELL_INTAKE_WAS = ["record", "answer-refusals"];

/** A setting's value, or `fallback` (each driver says its own default). */
export const parseTellIntake = (value: unknown, fallback: TellIntakeMode = "on"): TellIntakeMode => {
  if (typeof value !== "string") return fallback;
  if (TELL_INTAKE_WAS.includes(value)) return "on";
  return (TELL_INTAKE as readonly string[]).includes(value) ? (value as TellIntakeMode) : fallback;
};

export interface TellTakerDeps {
  settings: { agentChatName: string };
  /** Send a tell to a character, from a name (the game's agent name when none is given). */
  sendTell: (to: string, text: string, signal?: AbortSignal, from?: string) => Promise<unknown>;
  /** The turns of this application's runner: a routed tell is handed there. Unset (a test of the routing alone): tells are recorded only. */
  turns?: Pick<TurnDesk, "take">;
  now?: () => number;
  log?: (message: string) => void;
  /** The ruleset's rules of names, read for every tell (#324). Unset (a test of the routing alone): nothing is held by it. */
  rules?: () => Promise<TellRules | undefined>;
}

/**
 * Take in one tell. `sender`: what the game says about who sent it, asked only when a name's rule
 * needs it. False when the tell was taken in before (it is not kept, answered or queued twice).
 */
export function tellTaker(deps: TellTakerDeps): (store: Store, tell: InboxTell, sender: () => Promise<Sender>, signal?: AbortSignal) => Promise<boolean> {
  const { settings } = deps;
  const now = deps.now ?? Date.now;
  return async (store, tell, sender, signal) => {
    const names = await store.tellNames();
    // A tell without a name is the game's one agent name.
    const to = tell.to.trim() || settings.agentChatName;
    const asked = { from: tell.from, to, text: tell.text };
    const routing = routeTell(asked, names, needsSender(asked, names) ? await sender() : {}, await deps.rules?.());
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
    // Read before (the inbox was read again, or the place could not be saved last time): nothing more is done with it.
    if (n === undefined) return false;
    // Someone who wrote long ago has moved on: the tell is kept, and nothing answers it.
    const written = Date.parse(tell.ts);
    if (!Number.isNaN(written) && now() - written > TELL_FRESH_MS) return true;
    const name = findName(names, to);
    // A routed tell becomes a turn of the runner, or the player hears why not; a refused one may say why.
    let answer: string | undefined;
    if (routing.decision === "routed" && name) {
      if (!deps.turns) return true;
      const taken = await deps.turns.take({ ...kept, n, from: characterKey(tell.from) }, name).catch((e: unknown) => {
        deps.log?.(`the tell of ${tell.from} to ${to} could not be queued: ${e instanceof Error ? e.message : String(e)}`);
        return { refused: undefined };
      });
      answer = taken.refused;
    } else {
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
  };
}
