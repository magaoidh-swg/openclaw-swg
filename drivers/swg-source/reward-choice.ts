/**
 * A reward with a choice (#402): when a chronicle with `choose` completes, the player picks one reward in the game's
 * list window (the bridge's `ask`, kind=list), and this server pays the one they picked, once, through `grant`.
 *
 * The game's own reward-choice window cannot be used: it opens only for a ground quest of the game's quest tables,
 * which the client must have too. The list window is the one a story's choice and the `ask` tool already open.
 *
 * What is kept, all in the store: the chronicle's record (`chronicle:<oid>`, its `choice`), and the list of the
 * chronicles whose choice is not settled (`reward-choices`), so that a login finds them. The window itself lives only
 * in the game's memory: it is gone at a logout or a restart of the game, and is opened again at the player's next
 * login, or when they speak near one of the game master's characters after closing it. Nothing is ever chosen for the
 * player. A choice not made in REWARD_CHOICE_DAYS lapses: nothing is paid, and its promise stops counting.
 */
import type { AgentEvent } from "./bridge.js";
import type { Store } from "../../packages/core/store.js";
import type { GiftFrom, Giver } from "../../packages/core/gifts.js";

/** One reward of a chronicle's `choose`: the line the player picks in the window, and what it pays. */
export interface ChronicleChoice {
  label: string;
  kind: string;
  name?: string;
  count?: number;
}

/** Where a chronicle's reward with a choice stands. */
export interface RewardChoice {
  /** The promised gift that holds the most valuable option against the budgets until it is settled. */
  promise?: number;
  /**
   * Unset: the quest is not complete. waiting: complete, and the window is not up (the player was offline, the game did
   * not open it). open: opened at `at`. closed: the player closed it without a pick. answered: the pick was paid (or
   * tried). lapsed: never picked in time; nothing was paid.
   */
  state?: "waiting" | "open" | "closed" | "answered" | "lapsed";
  /** When the quest completed. */
  since?: string;
  /** When the window was last opened, and how many times it was. */
  at?: string;
  shown?: number;
  /** The option picked (from 0). */
  picked?: number;
}

/** What the choice reads of a chronicle's record (gm.ts keeps the whole of it under chronicle:<oid>). */
export interface ChoiceRecord {
  player: string;
  story?: string;
  arc?: string;
  asker?: Giver;
  spec: { title: string; choose?: ChronicleChoice[] };
  choice?: RewardChoice;
}

/** The id of a reward choice's window: the same for every time it is opened, so an answer to any of them counts. */
export const REWARD_CHOICE_ID = /^rc-(\d{1,30})$/;
export const rewardChoiceId = (oid: string) => `rc-${oid}`;
/** The chronicles whose reward choice is not settled. */
export const REWARD_CHOICES_KEY = "reward-choices";
/** How long a choice may wait for the player's pick. */
export const REWARD_CHOICE_DAYS = 14;
/** The window is not opened again sooner than this after it was opened (a story's choice keeps the same gap). */
export const REWARD_CHOICE_GAP_MS = 60_000;
const DAY_MS = 86_400_000;
const TITLE_MAX = 60;

/** The sentence the window asks, written by this server. */
export const choiceQuestion = (title: string) => `"${title}" is complete. Choose one reward:`;

const settled = (c: RewardChoice | undefined) => c?.state === "answered" || c?.state === "lapsed";

export interface RewardChoiceDeps {
  store: () => Promise<Store>;
  iso: () => string;
  /** Open a list window for a player and wait for the game's word that it is open; throws when it is not (verbs.sendAsk). */
  ask: (player: string, id: string, title: string, text: string, choices: string[], signal?: AbortSignal) => Promise<void>;
  /** Pay one reward through `grant` as the service, with where it comes from; returns the grant's text. */
  pay: (player: string, reward: { kind: string; name?: string; count?: number }, from: GiftFrom, signal?: AbortSignal) => Promise<string>;
  /** A line in the story's log, when the chronicle is a story's. */
  log: (story: string | undefined, text: string) => Promise<void>;
  /** A line in the journal: a window was opened. */
  journal: (player: string, id: string, detail: string) => void;
}

export function createRewardChoices(d: RewardChoiceDeps) {
  const key = (oid: string) => `chronicle:${oid}`;
  const load = async (oid: string): Promise<ChoiceRecord | undefined> => {
    const raw = await (await d.store()).kvGet(key(oid));
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as ChoiceRecord;
    } catch {
      return undefined;
    }
  };
  /** Write the choice back onto the record as it is in the store now: the rest of the record is never overwritten. */
  const save = async (oid: string, choice: RewardChoice): Promise<void> => {
    const store = await d.store();
    const raw = await store.kvGet(key(oid));
    if (!raw) return;
    await store.kvSet(key(oid), JSON.stringify({ ...(JSON.parse(raw) as object), choice }));
  };
  const list = async (): Promise<string[]> => {
    try {
      const v = JSON.parse((await (await d.store()).kvGet(REWARD_CHOICES_KEY)) ?? "[]") as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  const listed = async (oid: string, on: boolean): Promise<void> => {
    const now = await list();
    if (on === now.includes(oid)) return;
    await (await d.store()).kvSet(REWARD_CHOICES_KEY, JSON.stringify(on ? [...now, oid] : now.filter((x) => x !== oid)));
  };
  const says = (e: unknown) => (e instanceof Error ? e.message : String(e));

  /** Open the window, or open it again. Never throws: a window that cannot be opened waits for the next login. */
  async function offer(oid: string, signal?: AbortSignal): Promise<boolean> {
    const record = await load(oid);
    const choose = record?.spec.choose;
    const was = record?.choice;
    if (!record || !choose?.length || !was?.state || settled(was)) return false;
    const at = d.iso();
    // marked open before it is sent: its answer cannot arrive before the record says so
    const open: RewardChoice = { ...was, state: "open", at, shown: (was.shown ?? 0) + 1 };
    await save(oid, open);
    try {
      await d.ask(record.player, rewardChoiceId(oid), record.spec.title.slice(0, TITLE_MAX), choiceQuestion(record.spec.title), choose.map((c) => c.label), signal);
    } catch (e) {
      const now = (await load(oid))?.choice;
      if (now?.state === "open" && now.at === at) await save(oid, { ...now, state: "waiting" });
      await d.log(record.story, `"${record.spec.title}": the window to choose its reward could not be opened (${says(e)}). It opens when ${record.player} next logs in`);
      return false;
    }
    d.journal(record.player, rewardChoiceId(oid), `asked ${record.player} to choose the reward of "${record.spec.title}": ${choose.map((c) => c.label).join(" | ")}`);
    return true;
  }

  return {
    /**
     * The quest completed: its choice is due. Written first (listed, and its state `waiting`), then the window is opened.
     * Never throws.
     */
    async due(oid: string, signal?: AbortSignal): Promise<string> {
      try {
        const record = await load(oid);
        if (!record?.spec.choose?.length || record.choice?.state) return "";
        await save(oid, { ...record.choice, state: "waiting", since: d.iso(), shown: 0 });
        await listed(oid, true);
        return (await offer(oid, signal)) ? "; the window to choose a reward was opened" : "; the window to choose a reward was NOT opened: it opens at their next login";
      } catch (e) {
        console.error(`[swg-gamemaster] a reward choice was not set up: ${says(e)}`);
        return "";
      }
    },

    /** An answer event: true when it was the window of a reward choice (and so nobody else's). Never throws. */
    async answered(ev: AgentEvent, signal?: AbortSignal): Promise<boolean> {
      const oid = ev.id ? REWARD_CHOICE_ID.exec(ev.id)?.[1] : undefined;
      if (!oid) return false;
      try {
        const record = await load(oid);
        const choice = record?.choice;
        const choose = record?.spec.choose;
        // settled already, or never due: a second answer, or one replayed, pays nothing
        if (!record || !choose?.length || !choice?.state || settled(choice)) return true;
        const index = ev.answer === "choice" && typeof ev.index === "number" ? ev.index : -1;
        const pick = choose[index];
        if (!pick) {
          await save(oid, { ...choice, state: "closed" });
          await d.log(record.story, `"${record.spec.title}": the window to choose its reward was closed without a pick. It opens again when ${record.player} next logs in, or speaks near one of this server's characters`);
          return true;
        }
        // Marked first: whatever happens next, it is never paid twice.
        await save(oid, { ...choice, state: "answered", picked: index });
        await listed(oid, false);
        const store = await d.store();
        let paid: string;
        try {
          const from: GiftFrom = { source: "quest", ...(record.story ? { story: record.story } : {}), ...(record.arc ? { arc: record.arc } : {}), ref: key(oid), text: `${record.spec.title}: chose "${pick.label}"`, ...(record.asker ? { giver: record.asker } : {}) };
          const out = await d.pay(record.player, { kind: pick.kind, ...(pick.name ? { name: pick.name } : {}), ...(pick.count !== undefined ? { count: pick.count } : {}) }, from, signal);
          paid = /result: .* ok /.test(out) ? "paid" : "sent, result not seen";
        } catch (e) {
          paid = `NOT paid (${says(e)})`;
        }
        // The pick is recorded as given by the grant itself; the promise that held the most valuable option is let go.
        if (choice.promise !== undefined) await store.settleGift(choice.promise, "dropped", d.iso()).catch(() => undefined);
        await d.log(record.story, `"${record.spec.title}": ${record.player} chose "${pick.label}"; ${paid}`);
      } catch (e) {
        console.error(`[swg-gamemaster] a reward choice's answer was not handled: ${says(e)}`);
      }
      return true;
    },

    /**
     * Open again the windows this player has not answered. `login`: every one (the game closed them at the logout).
     * `spoke`: only one they closed, or that could not be opened, and not within a minute of the last. Never throws.
     */
    async reopen(player: string, why: "login" | "spoke", signal?: AbortSignal): Promise<number> {
      let n = 0;
      try {
        const who = player.toLowerCase();
        const now = Date.parse(d.iso());
        for (const oid of await list()) {
          const record = await load(oid);
          const c = record?.choice;
          if (!record || record.player.toLowerCase() !== who || !c?.state || settled(c)) continue;
          if (why === "spoke" && (c.state === "open" || (c.at && now - Date.parse(c.at) < REWARD_CHOICE_GAP_MS))) continue;
          if (await offer(oid, signal)) n += 1;
        }
      } catch (e) {
        console.error(`[swg-gamemaster] reward choices were not opened again: ${says(e)}`);
      }
      return n;
    },

    /** The clock's part: a choice not made in REWARD_CHOICE_DAYS lapses, and one settled leaves the list. Never throws. */
    async sweep(): Promise<number> {
      let lapsed = 0;
      try {
        const now = Date.parse(d.iso());
        const gone: string[] = [];
        for (const oid of await list()) {
          const record = await load(oid);
          const c = record?.choice;
          if (!record || !c?.state || settled(c)) {
            gone.push(oid);
            continue;
          }
          if (!c.since || now - Date.parse(c.since) < REWARD_CHOICE_DAYS * DAY_MS) continue;
          await save(oid, { ...c, state: "lapsed" });
          if (c.promise !== undefined) await (await d.store()).settleGift(c.promise, "dropped", d.iso()).catch(() => undefined);
          await d.log(record.story, `"${record.spec.title}": no reward was chosen in ${REWARD_CHOICE_DAYS} days, so none is paid`);
          gone.push(oid);
          lapsed += 1;
        }
        if (gone.length) await (await d.store()).kvSet(REWARD_CHOICES_KEY, JSON.stringify((await list()).filter((x) => !gone.includes(x))));
      } catch (e) {
        console.error(`[swg-gamemaster] reward choices could not be looked at: ${says(e)}`);
      }
      return lapsed;
    },

    /** A line for each choice this player has not made, for history. */
    async pending(player: string): Promise<string[]> {
      const out: string[] = [];
      const who = player.toLowerCase();
      for (const oid of await list()) {
        const record = await load(oid);
        const c = record?.choice;
        if (!record || record.player.toLowerCase() !== who || !c?.state || settled(c) || !record.spec.choose) continue;
        const until = c.since ? new Date(Date.parse(c.since) + REWARD_CHOICE_DAYS * DAY_MS).toISOString().slice(0, 16) : "?";
        const window = c.state === "open" ? `its window opened ${c.at?.slice(0, 16) ?? "?"}Z` : c.state === "closed" ? "its window was closed without a pick" : "its window is not up";
        out.push(`"${record.spec.title}" (chronicle ${oid}): ${record.spec.choose.map((x, i) => `${i + 1}. ${x.label}`).join("; ")}; ${window}; it opens again at their next login; nothing is paid if none is chosen by ${until}Z`);
      }
      return out;
    },
  };
}

export type RewardChoices = ReturnType<typeof createRewardChoices>;
