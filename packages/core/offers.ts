/**
 * A character of an arc's phase offers the phase's playable story to whoever says its word near it (#500). This file is
 * the part that knows no game: the shape of an offer's question, how long a player rests after one, and the decision
 * whether to offer, made from facts the driver reads (drivers/swg-source/offers.ts).
 *
 *   a player says the word near the character (a `heard` scene event of a `wo-`/`wv-` change, under 30 s old)
 *     → the server's switch "Characters that offer stories" is on, the phase is running and names the story
 *     → decide(), cheapest first: no window of this server already open, no rest, no story the server runs for them,
 *       fewer than 5 open story records, the story not finished in this phase, who the arc is for, `forSelf` for a story
 *       that stages a fight, the reward table and the budgets (the arc's too), and at most 3 of the game's 4 Chronicles
 *     → the character that heard is still the keeper's (the game's `world check`)
 *     → the offer's binding is kept with its question, then the game's own yes/no window, made only of words a person
 *       approved (the story's and its first quest's)
 *   Yes, from the speaker (name, object id, window kind, in the question's life) → the question moves to `accepted` in
 *     one store step that only one answer wins → `starting` (one caller) → every check again, the arc's check and its
 *     promise in one serialised step → the start, online only, as the service, carrying the arc → `started`
 *   No, closed, or no answer → nothing is written; a rest before the next window
 *
 *   A restart between `accepted` and `started` is resumed by the question's id (the run carries it).
 *
 * A protected character is guarded against others only: the speaker is the only character an offer acts on, so a
 * protected character's own word and Yes start it (the owner's decision on #500).
 */
import type { WhoVerdict } from "./scope.js";
import { STORY_OPEN_MAX } from "./store.js";

/** The server's switch, kept in the store's key-value table: "on", or anything else for off (the default). */
export const OFFERS_SWITCH_KEY = "offers:on";
/** A `heard` event older than this is not answered: the service reads the event file from where it stopped after a restart. */
export const OFFER_FRESH_MS = 30_000;
/** How long the window stays open before "no answer" is recorded, in minutes. */
export const OFFER_MINUTES = 3;
/** No new window for a player this long after one closed, was not answered, or could not start. */
export const OFFER_REST_MS = 60_000;
/** No new window for a player this long after they said No. */
export const OFFER_REST_NO_MS = 10 * 60_000;
/** The game's Chronicles: at most this many in a journal at once (the bridge refuses a fifth). */
export const CHRONICLES_MAX = 4;
/** The prefix of an offer's question id. No agent is woken for its answer (wake.ts reads qa- and qt- only). */
export const OFFER_ASK_PREFIX = "qo";
/** An offer's question's purpose: the change whose character offered, and the story. */
export const OFFER_PURPOSE = /^offer:(w[ov]-[a-z0-9]{8}):([a-z0-9-]{3,60})$/;
export const offerPurpose = (change: string, story: string): `offer:${string}` => `offer:${change}:${story}`;
/** The key under which a player's rest is kept: the time it ends. */
export const OFFER_REST_KEY = (player: string) => `offer:rest:${player.toLowerCase()}`;
/**
 * Where an offer's question stands, kept with the question itself (verbs.ts `Question.offer`), written before its
 * window is sent: open (the window), accepted (the speaker's Yes, recorded in the same store step as the answer),
 * starting (one caller claimed the start), started or refused (final).
 */
export type OfferStage = "open" | "accepted" | "starting" | "started" | "refused";
/** An offer's binding: the change whose character offered, the actor that heard, the speaker's object id, the arc and its phase, and the story. */
export interface OfferBound {
  change: string;
  story: string;
  arc: string;
  phase: number;
  actor: string;
  /** The object id of the character who said the word (the `heard` event's who_oid): only its answer counts. */
  speaker: string;
  stage: OfferStage;
  /** When the Yes was recorded, and the story record a start made. */
  accepted?: string;
  run?: string;
}
/** The ref prefix of what an acceptance promises for the offered story's quests (`${ref}:<k>`, k from `everyQuest`), until each is written or the run ends. */
export const OFFER_RESERVE_REF = (question: string) => `offer:${question}`;
/** An accepted start not resumed within this is refused: the player has long moved on. */
export const OFFER_RESUME_MS = 10 * 60_000;
/** After a refusal or a window that could not be opened, the same character's word to the same character is not looked at again for this long. */
export const OFFER_QUIET_MS = 60_000;
/** Most pairs of speaker and character that quiet is kept for at once: the oldest goes first. */
export const OFFER_QUIET_MAX = 2000;
/** The key under which a player's walking away from an offer's character is kept, by its question. */
export const OFFER_LEFT_KEY = (question: string) => `offer:left:${question}`;

/** What the driver read before it decides; every field is about the speaker now. A field not read yet is given its passing value (`PASSING`), so the driver can stop at the first reason. */
export interface OfferFacts {
  /** A window of this server is open for them now (not asked on their Yes: it is that window). */
  window: boolean;
  /** When their rest ends (ms); undefined: no rest. */
  restUntil?: number;
  now: number;
  /** A story the server runs for them now, its id. */
  running?: string;
  /** Their open story records. */
  open: number;
  /** They finished this story in this phase already. */
  finished: boolean;
  /** Who the arc is for, against them; undefined when the arc is for everyone. */
  who?: WhoVerdict;
  /** Why the ruleset's `forSelf` holds this story for them: it stages a fight others nearby can join (#500, #548); undefined when it does not. */
  held?: string;
  /** Why the story's rewards are over the reward table or a budget for them; empty when inside, or the caps are off. */
  over: readonly string[];
  /** The Chronicles in their journal now; undefined when the game could not say. */
  chronicles: number | undefined;
}

/** The passing value of every fact: what decide() is given for a fact not read yet. */
export const PASSING = { window: false, open: 0, finished: false, over: [] as readonly string[], chronicles: 0 } as const;

export type OfferVerdict = { offer: true } | { offer: false; why: string };

/** Whether to offer (or, on a Yes, to start), and why not. The first reason that holds is the one given. */
export function decide(f: OfferFacts, player: string): OfferVerdict {
  const no = (why: string): OfferVerdict => ({ offer: false, why });
  if (f.window) return no(`a window of this server is open for ${player} already`);
  if (f.restUntil !== undefined && f.restUntil > f.now) return no(`${player} rests from offers for ${Math.ceil((f.restUntil - f.now) / 1000)} s more`);
  if (f.running) return no(`${player} is playing a story the server runs (${f.running}): one at a time`);
  if (f.open >= STORY_OPEN_MAX) return no(`${player} has ${f.open} open story records, the most there may be (${STORY_OPEN_MAX})`);
  if (f.finished) return no(`${player} finished this story in this phase already: it counts once`);
  if (f.who?.is === "out") return no(`${player} ${f.who.why}`);
  if (f.who?.is === "unknown") return no(`the game could not say ${player}'s ${f.who.missing}, and the arc is not for everyone`);
  if (f.held) return no(f.held);
  if (f.over.length) return no(`its rewards are over for ${player}: ${f.over.join("; ")}`);
  if (f.chronicles === undefined) return no(`the game could not say how many quests ${player} has in their journal`);
  if (f.chronicles >= CHRONICLES_MAX) return no(`${player} has ${f.chronicles} of the game's ${CHRONICLES_MAX} quests in their journal`);
  return { offer: true };
}

/** The window's title and text, from words a person approved: the story's title, its first quest's title and text. */
export function offerWindow(story: string, quest: { title: string; text: string }, chronicles: number, max = { title: 60, text: 1000 }): { title: string; text: string } {
  const tail = ` It goes in your journal (you have ${chronicles} of ${CHRONICLES_MAX} quests there). Will you take it?`;
  const head = `${quest.title}: ${quest.text}`.replace(/\s+/g, " ").trim();
  const room = max.text - tail.length;
  return { title: story.replace(/\s+/g, " ").trim().slice(0, max.title), text: `${head.length > room ? `${head.slice(0, room - 1)}…` : head}${tail}` };
}

/** How long a player rests after an offer's window ended this way. */
export const restAfter = (how: "yes" | "no" | "closed" | "no_answer" | "not_started"): number => (how === "no" ? OFFER_REST_NO_MS : OFFER_REST_MS);
