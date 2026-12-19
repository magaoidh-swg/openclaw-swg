/**
 * A character of an arc's phase that offers the phase's playable story (#500): the rule in the driver. The decision is
 * packages/core/offers.ts; this reads its facts from the store and the game, opens the game's yes/no window, and starts
 * the story on a Yes. The service decides: an event line from the game is input to check, never proof.
 *
 * Where the start belongs under the who-is-affected switches (packages/core/ruleset.ts): it is the service's own start
 * (`asService`, through the runner), on the player's explicit Yes, of a story a person approved and a person's arc
 * names. `forOthers` and `forWorld` are not asked: the start acts on the speaker alone, and the character was placed by
 * the phase. `forSelf` is asked of a story that stages a fight (creatures others nearby can fight, `stagesFight`), as
 * for any start of one (#548): the fight affects shared space whoever approved the story. `askedGifts` is not asked:
 * the rewards a person approved are earned by finishing it. What also holds it: the server's switch "Characters that
 * offer stories" (off by default), `caps` (the reward table and the budgets, the arc's included, checked before the
 * window and again on the Yes, where the arc's check and the promise of the whole story are one serialised step; with
 * caps off nothing is over), and who the arc is for.
 *
 * Where an offer stands is kept with its question (verbs.ts, `Question.offer`), written before its window is sent:
 * open → accepted (the speaker's Yes, in the same store step as the answer) → starting (one caller) → started or
 * refused. A stop between accepted and started is resumed by the question's id (the run carries it).
 */
import { asService } from "../../packages/core/approvals.js";
import { phasesOf } from "../../packages/core/arc.js";
import { finishedIn } from "../../packages/core/arc-stories.js";
import { saysWord } from "../../packages/core/attendance.js";
import {
  decide,
  OFFER_ASK_PREFIX,
  OFFER_FRESH_MS,
  OFFER_LEFT_KEY,
  OFFER_MINUTES,
  OFFER_PURPOSE,
  OFFER_QUIET_MAX,
  OFFER_QUIET_MS,
  OFFER_RESERVE_REF,
  OFFER_REST_KEY,
  OFFER_RESUME_MS,
  offerPurpose,
  OFFERS_SWITCH_KEY,
  offerWindow,
  PASSING,
  restAfter,
  type OfferBound,
  type OfferFacts,
  type OfferVerdict,
} from "../../packages/core/offers.js";
import { everyQuest, type Plan } from "../../packages/core/plan.js";
import { namesWho, notFor, type Who, type WhoVerdict } from "../../packages/core/scope.js";
import { CANON_STATES, STORY_OPEN_MAX, type Content, type Store, type WorldChange } from "../../packages/core/store.js";
import { OFFERS_ID, type WorldSpec } from "../../packages/core/world.js";
import { ASK_TEXT_MAX, ASK_TITLE_MAX, type AgentEvent } from "./bridge.js";
import type { StoryRunner } from "./storyrun.js";
import type { Question } from "./verbs.js";

export interface OfferDeps {
  store: () => Promise<Store>;
  iso: () => string;
  runner: Pick<StoryRunner, "startNow" | "run">;
  online: (player: string, signal?: AbortSignal) => Promise<boolean>;
  /** A character's side and level as the game says them now. */
  whoOf: (player: string, signal?: AbortSignal) => Promise<Pick<Who, "side" | "level">>;
  /** Why the ruleset's `forSelf` holds this story for the character (it stages a fight); undefined when it does not. */
  held: (player: string, plan: Plan, signal?: AbortSignal) => Promise<string | undefined>;
  /** Why the story's quests are over the reward table or a budget (the arc's too) for this character; empty when not, or the caps are off. */
  over: (player: string, plan: Plan, title: string, arc: string, signal?: AbortSignal) => Promise<string[]>;
  /** Promise what each quest of the story may pay (`everyQuest`), carrying the arc, under `${ref}:<k>`: the acceptance's hold on the budgets until each quest is written. */
  reserve: (player: string, plan: Plan, title: string, arc: string, ref: string, signal?: AbortSignal) => Promise<void>;
  /** The Chronicles in the character's journal, as the game says it; undefined when it cannot. */
  chronicles: (player: string, signal?: AbortSignal) => Promise<number | undefined>;
  /** Whether a window of this server is open for the character now. */
  windowOpen: (player: string) => Promise<boolean>;
  /** The character's questions that are open now. */
  openFor: (player: string) => Promise<Question[]>;
  /**
   * Whether this actor is the change's character in the game now: the change's keeper and the actor are both there
   * (the game's `world check`; the keeper puts back a character that is gone, with a new id). Undefined: the game could
   * not say.
   */
  actorLive: (change: WorldChange, actor: string, signal?: AbortSignal) => Promise<boolean | undefined>;
  openOffer: (o: { player: string; title: string; text: string; minutes: number; purpose: `offer:${string}`; prefix: string; offer: OfferBound }, signal?: AbortSignal) => Promise<Question>;
  /** Move an offer's question between stages in one store step that only one caller wins (verbs.ts). */
  moveOffer: (id: string, from: readonly OfferBound["stage"][], to: Partial<OfferBound>) => Promise<Question | undefined>;
  /** A message with an OK button; false when it could not be shown. */
  notice: (player: string, title: string, text: string, signal?: AbortSignal) => Promise<boolean>;
}

type OfferSpec = WorldSpec & { offers: { story: string; word: string } };

/** Where an offer stands: its change, its arc's running phase, and the story. */
interface Standing {
  change: WorldChange;
  spec: OfferSpec;
  arc: Content;
  phase: number;
  story: Content;
  plan: Plan;
}

/** How long the switch read in the store is trusted on the path every spoken line takes; set() updates it at once. */
const SWITCH_CACHE_MS = 5_000;

const specOf = (change: WorldChange | undefined): OfferSpec | undefined => {
  if (!change) return undefined;
  try {
    const spec = JSON.parse(change.spec) as WorldSpec;
    return spec.offers ? (spec as OfferSpec) : undefined;
  } catch {
    return undefined;
  }
};

export function createOffers(d: OfferDeps) {
  const says = (e: unknown) => (e instanceof Error ? e.message : String(e));
  /** The offers whose start this process is making now: the sweep does not resume one of them. */
  const starting = new Set<string>();
  /**
   * Pairs of speaker and character refused lately, until when: a word said again within a minute is not looked at again
   * (nothing read, nothing logged). At most OFFER_QUIET_MAX pairs, the oldest let go first.
   */
  const quiet = new Map<string, number>();
  /** One serialised step at a time for each arc: an acceptance's check of the arc's budget and its promise (#500). */
  const arcTurns = new Map<string, Promise<unknown>>();
  let switchSeen: { at: number; on: boolean } | undefined;

  async function on(): Promise<boolean> {
    const now = Date.parse(d.iso());
    const value = (await (await d.store()).kvGet(OFFERS_SWITCH_KEY).catch(() => undefined)) === "on";
    switchSeen = { at: now, on: value };
    return value;
  }
  /** The switch, read again at most every few seconds: the path every line said near such a character takes. */
  async function onLately(): Promise<boolean> {
    const now = Date.parse(d.iso());
    return switchSeen && now - switchSeen.at < SWITCH_CACHE_MS ? switchSeen.on : on();
  }

  function quietNow(key: string): boolean {
    const until = quiet.get(key);
    if (until === undefined) return false;
    if (until > Date.parse(d.iso())) return true;
    quiet.delete(key);
    return false;
  }
  function hush(key: string): void {
    quiet.delete(key);
    quiet.set(key, Date.parse(d.iso()) + OFFER_QUIET_MS);
    while (quiet.size > OFFER_QUIET_MAX) quiet.delete(quiet.keys().next().value as string);
  }

  function serial<T>(arc: string, work: () => Promise<T>): Promise<T> {
    const next = (arcTurns.get(arc) ?? Promise.resolve()).then(work, work);
    const settled = next.catch(() => undefined);
    arcTurns.set(arc, settled);
    void settled.then(() => {
      if (arcTurns.get(arc) === settled) arcTurns.delete(arc);
    });
    return next;
  }

  /** The change's arc's running phase that names the story, and the story, approved; undefined when any is not so. */
  async function standing(store: Store, change: WorldChange | undefined, expect?: { arc: string; phase: number; story: string }): Promise<Standing | undefined> {
    const spec = specOf(change);
    if (!change || !spec || change.state !== "applied" || !change.arc || change.phase === undefined) return undefined;
    if (expect && (expect.arc !== change.arc || expect.phase !== change.phase || expect.story !== spec.offers.story)) return undefined;
    const run = await store.getArcRun(change.arc);
    if (!run || run.state !== "running" || run.phase !== change.phase) return undefined;
    const arc = await store.getContent(change.arc);
    if (!arc || arc.kind !== "arc" || !phasesOf(arc)[run.phase]?.stories?.includes(spec.offers.story)) return undefined;
    const story = await store.getContent(spec.offers.story);
    if (!story || story.kind !== "story" || !CANON_STATES.includes(story.state)) return undefined;
    let plan: Plan;
    try {
      plan = JSON.parse(story.data) as Plan;
    } catch {
      return undefined;
    }
    // a story written for one character is that character's: it is not offered to whoever comes
    if (!Array.isArray(plan.quests) || !plan.quests.length || (typeof plan.for === "string" && plan.for.trim())) return undefined;
    return { change, spec, arc, phase: run.phase, story, plan };
  }

  /**
   * Whether to offer (or, on a Yes, to start) for this character now, cheapest first (#500): each fact is read only when
   * every reason before it passed, so a refusal costs what its reason costs. `asked`: their Yes, so the window that is
   * open is this offer's, and their rest was before it.
   */
  async function verdict(store: Store, s: Standing, player: string, asked: boolean, signal?: AbortSignal): Promise<OfferVerdict & { chronicles?: number }> {
    let f: OfferFacts = { ...PASSING, now: Date.parse(d.iso()) };
    const step = (more: Partial<OfferFacts>): OfferVerdict => decide((f = { ...f, ...more }), player);
    const rest = asked ? undefined : await store.kvGet(OFFER_REST_KEY(player));
    let v = step({ window: asked ? false : await d.windowOpen(player), ...(rest ? { restUntil: Date.parse(rest) } : {}) });
    if (!v.offer) return v;
    // the player's own open story records (at most as many as may be open) and their runs, not every run there is
    const open = await store.listStories({ player, status: "open", limit: STORY_OPEN_MAX });
    let running: string | undefined;
    for (const kept of open) {
      const run = await d.runner.run(kept.id);
      if (run?.state === "running" && !run.rehearsal) {
        running = run.story;
        break;
      }
    }
    v = step({ ...(running ? { running } : {}), open: open.length });
    if (!v.offer) return v;
    let who: WhoVerdict | undefined;
    if (namesWho(s.arc.scope)) who = notFor(s.arc.scope, await d.whoOf(player, signal));
    v = step({ finished: (await finishedIn(store, s.arc.id, s.phase, player)).includes(s.story.id), ...(who ? { who } : {}) });
    if (!v.offer) return v;
    const held = await d.held(player, s.plan, signal);
    v = step(held ? { held } : {});
    if (!v.offer) return v;
    const chronicles = await d.chronicles(player, signal);
    v = step({ over: await d.over(player, s.plan, s.story.title, s.arc.id, signal), chronicles });
    return v.offer ? { offer: true, ...(chronicles !== undefined ? { chronicles } : {}) } : v;
  }

  async function arcLog(store: Store, arc: string, text: string): Promise<void> {
    await store.addArcLog(arc, "offer", text, d.iso()).catch(() => undefined);
  }

  async function rest(store: Store, player: string, ms: number): Promise<void> {
    await store.kvSet(OFFER_REST_KEY(player), new Date(Date.parse(d.iso()) + ms).toISOString());
  }

  /** Let go what an acceptance promised for each quest of the story (a refusal, or before it is promised again). */
  async function release(store: Store, ref: string, plan: Plan | undefined): Promise<void> {
    const n = plan && Array.isArray(plan.quests) ? everyQuest(plan).length : 0;
    for (let k = 0; k < n; k++) await store.dropPromises(`${ref}:${k}`, d.iso()).catch(() => undefined);
  }

  /** The plan of an offer's story as the lore holds it now, for letting go of what was reserved; undefined when it is gone. */
  async function planOf(store: Store, story: string): Promise<Plan | undefined> {
    try {
      const c = await store.getContent(story);
      return c ? (JSON.parse(c.data) as Plan) : undefined;
    } catch {
      return undefined;
    }
  }

  /** A run this offer's Yes already started (a stop came between the start and its record): its story, among the player's latest. */
  async function startedBy(store: Store, player: string, question: string): Promise<string | undefined> {
    for (const kept of await store.listStories({ player, limit: 10 })) if ((await d.runner.run(kept.id))?.offer === question) return kept.id;
    return undefined;
  }

  /** The start, claimed by this caller (stage `starting`): every check again, the arc's check and promise in one step, the start online only. */
  async function start(store: Store, q: Question, bound: OfferBound): Promise<void> {
    const player = q.player.toLowerCase();
    const ref = OFFER_RESERVE_REF(q.id);
    let plan: Plan | undefined;
    const refuse = async (why: string) => {
      await release(store, ref, plan ?? (await planOf(store, bound.story)));
      await d.moveOffer(q.id, ["starting"], { stage: "refused" });
      await rest(store, player, restAfter("not_started"));
      await arcLog(store, bound.arc, `${player} said yes to the offer of ${bound.story} (question ${q.id}), and it was not started: ${why}`);
      await d.notice(q.player, q.title, `This story cannot start now: ${why}.`).catch(() => false);
    };
    try {
      if (Date.parse(d.iso()) - Date.parse(bound.accepted ?? q.ended ?? q.asked) > OFFER_RESUME_MS) return await refuse("the Yes is too old to start it now");
      if (!(await on())) return await refuse("characters do not offer stories on this server now");
      const s = await standing(store, await store.getWorldChange(bound.change), bound);
      if (!s) return await refuse("the phase that offered it is over, or its character or story is gone");
      plan = s.plan;
      if (await store.kvGet(OFFER_LEFT_KEY(q.id))) return await refuse(`${player} walked away from ${s.spec.name ?? "the character"}`);
      const live = await d.actorLive(s.change, bound.actor);
      if (live !== true) return await refuse(live === false ? "the character that offered it is not the one in the game now" : "the game could not say whether the character that offered it is still there");
      if (!(await d.online(player))) return await refuse(`${player} is not in the game`);
      // the arc's check and its promise, one step for each arc: two Yeses are never both inside the same remaining amount
      const checked = await serial(s.arc.id, async () => {
        await release(store, ref, s.plan);
        const v = await verdict(store, s, player, true);
        if (v.offer) await d.reserve(player, s.plan, s.story.title, s.arc.id, ref);
        return v;
      });
      if (!checked.offer) return await refuse(checked.why);
      // after every await above: the switch, the phase and the character again, and the player still in the game
      if (!(await on())) return await refuse("characters do not offer stories on this server now");
      if (!(await standing(store, await store.getWorldChange(bound.change), bound))) return await refuse("the phase that offered it is over, or its character or story is gone");
      if (!(await d.online(player))) return await refuse(`${player} left the game while it was checked`);
      const story = await asService(() => d.runner.startNow(s.story.id, player, { arc: s.arc.id, offer: q.id, reserved: ref }));
      await d.moveOffer(q.id, ["starting"], { stage: "started", run: story });
      await arcLog(store, bound.arc, `${player} said yes to the offer of "${s.story.title}" (question ${q.id}): "${s.story.title}" started for ${player} as story ${story}`);
    } catch (e) {
      await refuse(says(e));
    }
  }

  /** A character's walking away from a character whose offer is open to them is kept against that offer. */
  async function left(store: Store, player: string, change: string): Promise<void> {
    for (const q of await d.openFor(player)) if (q.offer?.change === change && q.offer.stage === "open") await store.kvSet(OFFER_LEFT_KEY(q.id), d.iso());
  }

  return {
    on,

    async set(value: boolean): Promise<void> {
      await (await d.store()).kvSet(OFFERS_SWITCH_KEY, value ? "on" : "off");
      switchSeen = { at: Date.parse(d.iso()), on: value };
    },

    /**
     * A scene event of a character that may offer: a `heard` with its word opens the window when every check passes;
     * a `left` of the character a window was opened at is kept, so that its Yes starts nothing. True when the line was
     * the offer's word (a character that also answers says nothing to it). Never throws.
     */
    async heard(ev: AgentEvent, signal?: AbortSignal): Promise<boolean> {
      try {
        if (ev.type !== "scene" || !ev.scene || !OFFERS_ID.test(ev.scene) || !ev.who || !ev.actor || (ev.kind !== "heard" && ev.kind !== "left")) return false;
        if (!(await onLately())) return false;
        const store = await d.store();
        const player = ev.who.trim().toLowerCase();
        if (ev.kind === "left") {
          await left(store, player, ev.scene);
          return false;
        }
        // cheapest first: the change and its word (one read), the line's age, and a refusal of a moment ago
        const change = await store.getWorldChange(ev.scene);
        const spec = specOf(change);
        if (!change || !spec || !saysWord(ev.text, spec.offers.word)) return false;
        // the service reads the event file from where it stopped: a word said while it was down is not answered minutes later
        const at = Date.parse(ev.ts);
        if (!Number.isFinite(at) || Date.parse(d.iso()) - at > OFFER_FRESH_MS) return true;
        const key = `${player}\u0000${change.id}`;
        if (quietNow(key)) return true;
        const s = await standing(store, change);
        if (!s) return true;
        const not = async (why: string): Promise<true> => {
          hush(key);
          await arcLog(store, s.arc.id, `${player} said "${s.spec.offers.word}" near ${s.spec.name ?? s.change.id} and was not offered "${s.story.title}": ${why}`);
          return true;
        };
        // only the speaker's own answer counts, by their object id: a line that does not say who spoke offers nothing
        if (!ev.whoOid) return await not("the game did not say which character spoke");
        const v = await verdict(store, s, player, false, signal);
        if (!v.offer) return await not(v.why);
        // the character that heard is the change's in the game now (the keeper may have put back one that was gone)
        const live = await d.actorLive(change, ev.actor, signal);
        if (live !== true) return await not(live === false ? "the character that heard is not the one in the game now" : "the game could not say whether the character that heard is still there");
        // the switch and the phase again, after the game was asked
        if (!(await on()) || !(await standing(store, await store.getWorldChange(change.id), { arc: s.arc.id, phase: s.phase, story: s.story.id }))) return true;
        const first = s.plan.quests[0];
        const window = offerWindow(s.story.title, { title: first?.title ?? s.story.title, text: first?.text ?? s.story.summary ?? "" }, v.chronicles ?? 0, { title: ASK_TITLE_MAX, text: ASK_TEXT_MAX });
        const offer: OfferBound = { change: s.change.id, story: s.story.id, arc: s.arc.id, phase: s.phase, actor: ev.actor, speaker: ev.whoOid, stage: "open" };
        let q: Question;
        try {
          // the binding is kept with the question before its window is sent (verbs.ts)
          q = await d.openOffer({ player, ...window, minutes: OFFER_MINUTES, purpose: offerPurpose(s.change.id, s.story.id), prefix: OFFER_ASK_PREFIX, offer }, signal);
        } catch (e) {
          hush(key);
          await rest(store, player, restAfter("not_started"));
          await arcLog(store, s.arc.id, `${player} said "${s.spec.offers.word}" and "${s.story.title}" could not be offered: ${says(e)}`);
          return true;
        }
        await arcLog(store, s.arc.id, `offered "${s.story.title}" to ${player}, who said "${s.spec.offers.word}" near ${s.spec.name ?? s.change.id} (question ${q.id})`);
        return true;
      } catch (e) {
        console.error(`[swg-gamemaster] a word to a character that offers a story was not handled: ${says(e)}`);
        return false;
      }
    },

    /**
     * An offer's question ended (verbs.ts calls this), or the sweep found one whose start a stop cut short: a Yes is
     * claimed by one caller and started once, as the service; anything else rests the player. Never throws.
     */
    async ended(q: Question): Promise<void> {
      if (!OFFER_PURPOSE.test(q.purpose) || !q.offer) return;
      const store = await d.store();
      const player = q.player.toLowerCase();
      const bound = q.offer;
      if (q.state !== "answered" || q.answer !== "yes") {
        await rest(store, player, restAfter(q.state === "answered" ? "no" : q.state === "closed" ? "closed" : "no_answer"));
        await arcLog(store, bound.arc, `${player} ${q.state === "answered" ? "said no to" : q.state === "closed" ? "closed the window of" : "did not answer"} the offer of ${bound.story} (question ${q.id}): nothing was started`);
        return;
      }
      if (starting.has(q.id)) return;
      starting.add(q.id);
      try {
        if (bound.stage === "starting") {
          // a stop came after the start was claimed: a run this Yes made is found by the question's id, never made twice
          const made = await startedBy(store, player, q.id);
          if (made) {
            await d.moveOffer(q.id, ["starting"], { stage: "started", run: made });
            await arcLog(store, bound.arc, `the start of ${bound.story} for ${player} (question ${q.id}) was found made after a restart: story ${made}`);
            return;
          }
          await start(store, q, bound);
          return;
        }
        // one caller claims the start: another answer handler, or the sweep, finds it claimed
        const claimed = await d.moveOffer(q.id, ["accepted"], { stage: "starting" });
        if (claimed?.offer) await start(store, claimed, claimed.offer);
      } finally {
        starting.delete(q.id);
      }
    },
  };
}

export type Offers = ReturnType<typeof createOffers>;
