/**
 * A character of an arc's phase that offers the phase's playable story (#500): the rule in the driver. The decision is
 * packages/core/offers.ts; this reads its facts from the store and the game, opens the game's yes/no window, and starts
 * the story on a Yes.
 *
 * Where the start belongs under the who-is-affected switches (packages/core/ruleset.ts): it is the service's own start
 * (`asService`, through the runner), on the player's explicit Yes, of a story a person approved and a person's arc
 * names. No agent and no turn is in it, so the switches that hold an agent's call in a player's turn (`forSelf`,
 * `forOthers`, `forWorld`, `askedGifts`) are not asked: what they hold is an agent doing what a player asked, and here
 * the player can take only what a person placed for the phase. The start acts on the speaker alone. What does hold it is
 * the server's switch "Characters that offer stories" (off by default), `caps` (the reward table and the budgets, the
 * arc's included, are checked before the window and again on the Yes; with caps off nothing is over), and who the arc is
 * for. `agentGives` would allow it either way: a quest's own reward is earned by finishing it.
 */
import { asService } from "../../packages/core/approvals.js";
import { phasesOf } from "../../packages/core/arc.js";
import { finishedIn } from "../../packages/core/arc-stories.js";
import { saysWord } from "../../packages/core/attendance.js";
import {
  decide,
  OFFER_ASK_PREFIX,
  OFFER_CLAIM_KEY,
  OFFER_FRESH_MS,
  OFFER_LEFT_KEY,
  OFFER_MINUTES,
  OFFER_PURPOSE,
  OFFER_REST_KEY,
  offerPurpose,
  OFFERS_SWITCH_KEY,
  offerWindow,
  restAfter,
  type OfferFacts,
} from "../../packages/core/offers.js";
import type { Plan } from "../../packages/core/plan.js";
import { namesWho, notFor, type Who, type WhoVerdict } from "../../packages/core/scope.js";
import { CANON_STATES, type Content, type Store, type WorldChange } from "../../packages/core/store.js";
import { OFFERS_ID, type WorldSpec } from "../../packages/core/world.js";
import { ASK_TEXT_MAX, ASK_TITLE_MAX, type AgentEvent } from "./bridge.js";
import type { StoryRunner } from "./storyrun.js";
import type { Question } from "./verbs.js";

export interface OfferDeps {
  store: () => Promise<Store>;
  iso: () => string;
  runner: Pick<StoryRunner, "start" | "runs">;
  online: (player: string, signal?: AbortSignal) => Promise<boolean>;
  /** A character's side and level as the game says them now. */
  whoOf: (player: string, signal?: AbortSignal) => Promise<Pick<Who, "side" | "level">>;
  /** Why the story's quests are over the reward table or a budget (the arc's too) for this character; empty when not, or the caps are off. */
  over: (player: string, plan: Plan, title: string, arc: string, signal?: AbortSignal) => Promise<string[]>;
  /** The Chronicles in the character's journal, as the game says it; undefined when it cannot. */
  chronicles: (player: string, signal?: AbortSignal) => Promise<number | undefined>;
  /** Whether a window of this server is open for the character now. */
  windowOpen: (player: string) => Promise<boolean>;
  openOffer: (o: { player: string; title: string; text: string; minutes: number; purpose: `offer:${string}`; prefix: string }, signal?: AbortSignal) => Promise<Question>;
  /** A message with an OK button; false when it could not be shown. */
  notice: (player: string, title: string, text: string, signal?: AbortSignal) => Promise<boolean>;
}

/** Where an offer stands: its change, its arc's running phase, and the story. */
interface Standing {
  change: WorldChange;
  spec: WorldSpec & { offers: { story: string; word: string } };
  arc: Content;
  phase: number;
  story: Content;
  plan: Plan;
}

/** What is kept of an open offer, under offer:of:<question>. */
interface Kept {
  change: string;
  story: string;
  arc: string;
  phase: number;
  actor: string;
}
const KEPT_KEY = (question: string) => `offer:of:${question}`;
const OPEN_KEY = (player: string) => `offer:open:${player.toLowerCase()}`;

export function createOffers(d: OfferDeps) {
  const says = (e: unknown) => (e instanceof Error ? e.message : String(e));
  /** The claims made in this process: a second Yes read before the first was stored is still refused. */
  const claimed = new Set<string>();
  /** When a "not offered" line was last written for a character and change: one a minute, so that a player saying the word again and again does not fill the arc's log. */
  const logged = new Map<string, number>();

  async function on(): Promise<boolean> {
    return (await (await d.store()).kvGet(OFFERS_SWITCH_KEY).catch(() => undefined)) === "on";
  }

  /** The change, its arc's running phase that names the story, and the story, approved; undefined when any is not so. */
  async function standing(store: Store, id: string, expect?: { arc: string; phase: number; story: string }): Promise<Standing | undefined> {
    const change = await store.getWorldChange(id);
    if (!change || change.state !== "applied" || !change.arc || change.phase === undefined) return undefined;
    let spec: WorldSpec;
    try {
      spec = JSON.parse(change.spec) as WorldSpec;
    } catch {
      return undefined;
    }
    if (!spec.offers) return undefined;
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
    return { change, spec: spec as Standing["spec"], arc, phase: run.phase, story, plan };
  }

  /** The facts of an offer for this character now. `asked`: their Yes, so the window that is open is this offer's. */
  async function facts(store: Store, s: Standing, player: string, asked: boolean, signal?: AbortSignal): Promise<OfferFacts> {
    const now = Date.parse(d.iso());
    const rest = await store.kvGet(OFFER_REST_KEY(player));
    const running = (await d.runner.runs()).find((r) => r.state === "running" && r.player.toLowerCase() === player);
    let who: WhoVerdict | undefined;
    if (namesWho(s.arc.scope)) who = notFor(s.arc.scope, await d.whoOf(player, signal));
    return {
      window: asked ? false : await d.windowOpen(player),
      ...(rest && !asked ? { restUntil: Date.parse(rest) } : {}),
      now,
      ...(running ? { running: running.story } : {}),
      open: await store.countOpen(player),
      finished: (await finishedIn(store, s.arc.id, s.phase, player)).includes(s.story.id),
      ...(who ? { who } : {}),
      over: await d.over(player, s.plan, s.story.title, s.arc.id, signal),
      chronicles: await d.chronicles(player, signal),
    };
  }

  async function arcLog(store: Store, arc: string, text: string): Promise<void> {
    await store.addArcLog(arc, "offer", text, d.iso()).catch(() => undefined);
  }

  async function rest(store: Store, player: string, ms: number): Promise<void> {
    await store.kvSet(OFFER_REST_KEY(player), new Date(Date.parse(d.iso()) + ms).toISOString());
  }

  return {
    on,

    async set(value: boolean): Promise<void> {
      await (await d.store()).kvSet(OFFERS_SWITCH_KEY, value ? "on" : "off");
    },

    /**
     * A scene event of a character that may offer: a `heard` with its word opens the window when every check passes;
     * a `left` of the character a window was opened at is kept, so that its Yes starts nothing. True when the line was
     * the offer's word (a character that also answers says nothing to it). Never throws.
     */
    async heard(ev: AgentEvent, signal?: AbortSignal): Promise<boolean> {
      try {
        if (ev.type !== "scene" || !ev.scene || !OFFERS_ID.test(ev.scene) || !ev.who || !ev.actor) return false;
        if (!(await on())) return false;
        const store = await d.store();
        const player = ev.who.trim().toLowerCase();
        if (ev.kind === "left") {
          const open = await store.kvGet(OPEN_KEY(player));
          const kept = open ? await keptOf(store, open) : undefined;
          if (open && kept?.change === ev.scene && kept.actor === ev.actor) await store.kvSet(OFFER_LEFT_KEY(open), d.iso());
          return false;
        }
        if (ev.kind !== "heard") return false;
        const s = await standing(store, ev.scene);
        if (!s || !saysWord(ev.text, s.spec.offers.word)) return false;
        // the service reads the event file from where it stopped: a word said while it was down is not answered minutes later
        const at = Date.parse(ev.ts);
        if (!Number.isFinite(at) || Date.parse(d.iso()) - at > OFFER_FRESH_MS) return true;
        const f = await facts(store, s, player, false, signal);
        const verdict = decide(f, player);
        if (!verdict.offer) {
          const key = `${player}\u0000${ev.scene}`;
          const now = Date.parse(d.iso());
          if ((logged.get(key) ?? 0) + 60_000 <= now) {
            logged.set(key, now);
            await arcLog(store, s.arc.id, `${player} said "${s.spec.offers.word}" near ${s.spec.name ?? s.change.id} and was not offered "${s.story.title}": ${verdict.why}`);
          }
          return true;
        }
        const first = s.plan.quests[0];
        const window = offerWindow(s.story.title, { title: first?.title ?? s.story.title, text: first?.text ?? s.story.summary ?? "" }, f.chronicles ?? 0, { title: ASK_TITLE_MAX, text: ASK_TEXT_MAX });
        let q: Question;
        try {
          q = await d.openOffer({ player, ...window, minutes: OFFER_MINUTES, purpose: offerPurpose(s.change.id, s.story.id), prefix: OFFER_ASK_PREFIX }, signal);
        } catch (e) {
          await arcLog(store, s.arc.id, `${player} said "${s.spec.offers.word}" and "${s.story.title}" could not be offered: ${says(e)}`);
          return true;
        }
        const kept: Kept = { change: s.change.id, story: s.story.id, arc: s.arc.id, phase: s.phase, actor: ev.actor };
        await store.kvSet(KEPT_KEY(q.id), JSON.stringify(kept));
        await store.kvSet(OPEN_KEY(player), q.id);
        await arcLog(store, s.arc.id, `offered "${s.story.title}" to ${player}, who said "${s.spec.offers.word}" near ${s.spec.name ?? s.change.id} (question ${q.id})`);
        return true;
      } catch (e) {
        console.error(`[swg-gamemaster] a word to a character that offers a story was not handled: ${says(e)}`);
        return false;
      }
    },

    /**
     * An offer's question ended (verbs.ts calls this): Yes checks everything again and starts the story once, as the
     * service; anything else rests the player. Never throws.
     */
    async ended(q: Question): Promise<void> {
      const m = OFFER_PURPOSE.exec(q.purpose);
      if (!m) return;
      const store = await d.store();
      const player = q.player.toLowerCase();
      if ((await store.kvGet(OPEN_KEY(player))) === q.id) await store.kvSet(OPEN_KEY(player), "");
      const kept = await keptOf(store, q.id);
      const yes = q.state === "answered" && q.answer === "yes";
      if (!yes || !kept) {
        await rest(store, player, restAfter(q.state === "answered" ? "no" : q.state === "closed" ? "closed" : "no_answer"));
        if (kept) await arcLog(store, kept.arc, `${player} ${q.state === "answered" ? "said no to" : q.state === "closed" ? "closed the window of" : "did not answer"} the offer of ${kept.story} (question ${q.id}): nothing was started`);
        return;
      }
      // claimed once: in this process, and in the store, before anything is started
      if (claimed.has(q.id) || (await store.kvGet(OFFER_CLAIM_KEY(q.id)))) return;
      claimed.add(q.id);
      await store.kvSet(OFFER_CLAIM_KEY(q.id), d.iso());
      const refuse = async (why: string) => {
        await rest(store, player, restAfter("not_started"));
        await arcLog(store, kept.arc, `${player} said yes to the offer of ${kept.story} (question ${q.id}), and it was not started: ${why}`);
        await d.notice(q.player, q.title, `This story cannot start now: ${why}.`).catch(() => false);
      };
      try {
        if (!(await on())) return await refuse("characters do not offer stories on this server now");
        const s = await standing(store, kept.change, kept);
        if (!s) return await refuse("the phase that offered it is over, or its character or story is gone");
        if (!(s.change.result ?? "").split(/[^0-9]+/).includes(kept.actor)) return await refuse("the character that offered it is not the one in the game now");
        if (!(await d.online(player))) return await refuse(`${player} is not in the game`);
        if (await store.kvGet(OFFER_LEFT_KEY(q.id))) return await refuse(`${player} walked away from ${s.spec.name ?? "the character"}`);
        const verdict = decide(await facts(store, s, player, true), player);
        if (!verdict.offer) return await refuse(verdict.why);
        const out = await asService(() => d.runner.start(s.story.id, player));
        await arcLog(store, kept.arc, `${player} said yes to the offer of "${s.story.title}" (question ${q.id}): ${out}`);
      } catch (e) {
        await refuse(says(e));
      }
    },
  };

  async function keptOf(store: Store, question: string): Promise<Kept | undefined> {
    try {
      const raw = await store.kvGet(KEPT_KEY(question));
      return raw ? (JSON.parse(raw) as Kept) : undefined;
    } catch {
      return undefined;
    }
  }
}

export type Offers = ReturnType<typeof createOffers>;
