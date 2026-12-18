/**
 * The news: headlines about what happened in the stories this server tells.
 *
 * A headline is one or two sentences with a planet (or everywhere), where it came from, and when
 * it stops being news. Most are made by rule, here, from the titles and outcomes an author wrote:
 * an arc starts, a phase ends, a count passes half, a playable story is finished. A person or an
 * agent can write one too. An edition is the newest few for a planet. It is told to agents in the
 * situation report, to characters that answer by themselves, and (once the game has the script) to
 * the NewsNet terminals in the starports.
 *
 * The rules are pure. The one function that writes (`postNews`) is given the store.
 */
import type { ArcPhase } from "./arc.js";
import type { Scope } from "./scope.js";
import type { Headline, NewsSource, Store } from "./store.js";

export const NEWS_TEXT_MAX = 200;
/** Headlines in one edition. */
export const EDITION_SIZE = 6;
/** Headlines from the resource report in one edition, at most (issue #171). */
export const EDITION_RESOURCES_MAX = 2;
/** An edition as text stays under this: what one bridge call carries, and what a window shows without much scrolling. */
export const EDITION_TEXT_MAX = 900;
/** Days a headline is news when nothing else is said. */
export const NEWS_DAYS = 7;
export const NEWS_DAYS_MAX = 60;
/** A headline's id: n- and eight characters. */
export const NEWS_ID = /^n-[a-z0-9]{8}$/;
/** A planet as the game names its zones: tatooine, yavin4, endor. */
export const NEWS_PLANET = /^[a-z][a-z0-9_]{1,31}$/;

export class NewsProblem extends Error {}

const DAY_MS = 24 * 60 * 60 * 1000;

export function newsId(random: () => number = Math.random): string {
  return `n-${Math.floor(random() * 36 ** 8)
    .toString(36)
    .padStart(8, "0")}`;
}

/** A headline's text as it is kept: one line, no control characters, 1 to 200 characters. Throws NewsProblem. */
export function checkHeadline(value: unknown): string {
  if (typeof value !== "string") throw new NewsProblem(`text: the headline, one or two sentences of up to ${NEWS_TEXT_MAX} characters`);
  const text = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.length > NEWS_TEXT_MAX) throw new NewsProblem(`text: the headline, one or two sentences of 1 to ${NEWS_TEXT_MAX} characters (this is ${text.length})`);
  return text;
}

/** The planet a headline is for: "" for everywhere (nothing, "everywhere", "all"), else the game's name of the planet. Throws NewsProblem. */
export function checkPlanet(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new NewsProblem("planet: a planet's name such as naboo, or leave it out for everywhere");
  const planet = value.trim().toLowerCase();
  if (planet === "" || planet === "everywhere" || planet === "all") return "";
  if (!NEWS_PLANET.test(planet) || planet.startsWith("space_")) throw new NewsProblem("planet: a planet's name as the game has it, such as naboo or tatooine; leave it out for everywhere");
  return planet;
}

/** How many days a headline is news: a number from 1 to 60, seven when nothing is said. Throws NewsProblem. */
export function checkDays(value: unknown): number {
  if (value === undefined || value === null || value === "") return NEWS_DAYS;
  const days = typeof value === "string" && /^[0-9]+([.][0-9]+)?$/.test(value.trim()) ? Number(value) : value;
  if (typeof days !== "number" || !Number.isFinite(days) || days < 1 || days > NEWS_DAYS_MAX) throw new NewsProblem(`days: how long it is news, from 1 to ${NEWS_DAYS_MAX}`);
  return days;
}

/** A headline as a person writes one: its text, its planet ("" for everywhere) and how many days it is news. */
export interface NewsDraft {
  text: string;
  planet: string;
  days: number;
}

/**
 * A headline a person wrote, as it would be kept. Throws NewsProblem for the first thing wrong. The News page's save
 * runs this and then stores; its check that saves nothing (POST /api/news/check) runs this and stops (#433).
 */
export function checkNewsDraft(body: Record<string, unknown>): NewsDraft {
  return { text: checkHeadline(body.text), planet: checkPlanet(body.planet), days: checkDays(body.days) };
}

/** When a headline written at `now` stops being news. */
export function expiresFrom(now: string, days: number = NEWS_DAYS): string {
  return new Date(Date.parse(now) + days * DAY_MS).toISOString();
}

// ---------------------------------------------------------------- who

export interface NewsPerson {
  /** The character's first name, as the game reports it. */
  name: string;
  /** What they are, in a word or two ("smuggler", "bounty hunter"), when it is known. */
  profession?: string;
}

/** A first name as it is printed: with a capital letter. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const PROFESSIONS: ReadonlyArray<[RegExp, string]> = [
  [/^smuggler/, "smuggler"],
  [/^bounty_hunter/, "bounty hunter"],
  [/^officer/, "officer"],
  [/^commando/, "commando"],
  [/^medic/, "medic"],
  [/^spy/, "spy"],
  [/^entertainer/, "entertainer"],
  [/^trader/, "trader"],
  [/^pilot/, "pilot"],
];

/** The profession word for the game's skill template (`smuggler_1a`, `trader_0b`); undefined when it is not one we know. */
export function professionWord(template: string | undefined): string | undefined {
  const t = (template ?? "").trim().toLowerCase();
  return PROFESSIONS.find(([pattern]) => pattern.test(t))?.[1];
}

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const numberWord = (n: number) => NUMBERS[n] ?? String(n);
const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");
const plural = (word: string) => (word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`);
const list = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/**
 * Who did it, as a newspaper says it. With names: "Kira", "Kira and Tobin", "Kira, Tobin and
 * 3 others". Without: what they are ("a smuggler", "two pilots", "a medic and two smugglers"),
 * and "a traveller" for one whose profession is not known. Empty for nobody.
 */
export function whoText(people: readonly NewsPerson[], names: boolean): string {
  const seen = new Set<string>();
  const each = people.filter((p) => {
    const key = p.name.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!each.length) return "";
  if (names) {
    const shown = each.slice(0, each.length > 3 ? 2 : 3).map((p) => firstName(p.name));
    const rest = each.length - shown.length;
    return rest ? `${shown.join(", ")} and ${rest} others` : list(shown);
  }
  const groups = new Map<string, number>();
  for (const p of each) {
    const word = p.profession?.trim().toLowerCase() || "traveller";
    groups.set(word, (groups.get(word) ?? 0) + 1);
  }
  if (groups.size > 3) return `${numberWord(each.length)} travellers`;
  return list([...groups.entries()].map(([word, n]) => (n === 1 ? `${article(word)} ${word}` : `${numberWord(n)} ${plural(word)}`)));
}

// ---------------------------------------------------------------- headlines by rule

export type NewsFact =
  | { what: "arc_started"; arc: string; title: string; phase: string }
  /** An arc that ran past its end by date, its most days or its event, and ended in whatever phase. */
  | { what: "arc_expired"; arc: string; title: string }
  | {
      what: "phase_ended";
      arc: string;
      title: string;
      /** The phase that ended, counted from 0, and its title. */
      index: number;
      phase: string;
      /** Why: the outcome someone gave, the count that was reached, or its days being over. */
      why: { by: "outcome"; text: string } | { by: "count"; count: number; counts: string } | { by: "time" };
      /** The title of the phase that begins; none when the arc is over. */
      next?: string;
      /** When the arc is over and names outcomes: the words of the one it ended with. */
      outcome?: string;
      /** Who is in the ledger for the phase. */
      who: readonly NewsPerson[];
    }
  | { what: "count_half"; arc: string; title: string; index: number; count: number; of: number; counts: string }
  | { what: "story_done"; story: string; title: string; who: NewsPerson };

export interface MadeHeadline {
  text: string;
  sourceKind: NewsSource;
  sourceId: string;
  /** The same fact is never news twice. */
  key: string;
}

/** A title as it stands inside a sentence: without the full stop an author may have ended it with. */
const bare = (title: string) =>
  title
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.:;,\s]+$/, "");

/** Text as a sentence: one line, a capital first letter, a full stop when it ends without one. */
export function sentence(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const capital = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?…]["”']?$/.test(capital) ? capital : `${capital}.`;
}

/** The sentences that fit in a headline, in order of what may be dropped: `keep` always, `extra` when there is room. The first of `keep` is cut when even they do not fit. */
function fit(keep: string[], extra?: { at: number; text: string }): string {
  const parts = keep.filter(Boolean);
  if (extra?.text) {
    const withExtra = [...parts.slice(0, extra.at), extra.text, ...parts.slice(extra.at)].join(" ");
    if (withExtra.length <= NEWS_TEXT_MAX) return withExtra;
  }
  const whole = parts.join(" ");
  if (whole.length <= NEWS_TEXT_MAX) return whole;
  const [first = "", ...rest] = parts;
  const room = NEWS_TEXT_MAX - rest.join(" ").length - (rest.length ? 1 : 0);
  if (room < 20) return `${whole.slice(0, NEWS_TEXT_MAX - 1)}…`;
  return [`${first.slice(0, room - 1).trimEnd()}…`, ...rest].join(" ");
}

/**
 * The headline for something that happened, from the titles and the outcome the author wrote.
 * `names` off: characters are described, not named.
 */
export function headlineFrom(fact: NewsFact, names: boolean): MadeHeadline {
  if (fact.what === "arc_started") {
    return { text: fit([`${bare(fact.title)} has begun: ${bare(fact.phase)}.`]), sourceKind: "arc", sourceId: fact.arc, key: `${fact.arc}:0:start` };
  }
  if (fact.what === "arc_expired") {
    return { text: fit([`${bare(fact.title)} is over: its time has run out.`]), sourceKind: "arc", sourceId: fact.arc, key: `${fact.arc}:expired` };
  }
  if (fact.what === "count_half") {
    return { text: fit([`${bare(fact.title)}: ${fact.count} of ${fact.of} ${bare(fact.counts)}.`]), sourceKind: "arc", sourceId: fact.arc, key: `${fact.arc}:${fact.index}:half` };
  }
  if (fact.what === "phase_ended") {
    const lead = fact.why.by === "outcome" ? sentence(fact.why.text) : fact.why.by === "count" ? `${bare(fact.phase)}: all ${fact.why.count} ${bare(fact.why.counts)}.` : `${bare(fact.phase)} is over.`;
    const tail = fact.next ? `Next in ${bare(fact.title)}: ${bare(fact.next)}.` : fact.outcome ? `${bare(fact.title)} ended: ${bare(fact.outcome)}.` : `${bare(fact.title)} is over.`;
    const who = whoText(fact.who, names);
    return { text: fit([lead, tail], who ? { at: 1, text: sentence(`${who} took part`) } : undefined), sourceKind: "arc", sourceId: fact.arc, key: `${fact.arc}:${fact.index}:end` };
  }
  const who = whoText([fact.who], names) || "a traveller";
  return { text: fit([`${who.charAt(0).toUpperCase()}${who.slice(1)} finished "${bare(fact.title)}".`]), sourceKind: "story", sourceId: fact.story, key: `story:${fact.story}:done` };
}

/** Whether a count that went from `before` to `after` passed half of `of` without reaching it (reaching it ends the phase, which is its own news). */
export function passedHalf(before: number, after: number, of: number): boolean {
  return of > 1 && before * 2 < of && after * 2 >= of && after < of;
}

/**
 * The planet an arc is news on: its one planet when it applies on one (#197); else the one planet all its world changes
 * are on; "" (everywhere) when they are on several, or it has none.
 */
export function arcPlanet(phases: readonly ArcPhase[], scope?: Scope): string {
  if (scope?.planets.length === 1) return scope.planets[0] as string;
  const planets = new Set<string>();
  for (const phase of phases) {
    for (const spec of phase.world ?? []) {
      const planet = spec.planet ?? /^gcw_region_([a-z0-9]+?)_\d+$/.exec(spec.region ?? "")?.[1];
      if (planet) planets.add(planet);
    }
  }
  return planets.size === 1 ? ([...planets][0] as string) : "";
}

// ---------------------------------------------------------------- editions

/**
 * The edition for a planet: the newest published headlines that are still news, those for the
 * planet and those for everywhere together. With no planet: those for everywhere only. Of the
 * headlines from the resource report, the newest two at most: a planet has dozens of types, and the
 * stories come first.
 */
export function edition(all: readonly Headline[], planet: string | undefined, nowMs: number, size: number = EDITION_SIZE): Headline[] {
  const here = planet ?? "";
  let resources = 0;
  return all
    .filter((h) => h.state === "published" && Date.parse(h.expires) > nowMs && (h.planet === "" || h.planet === here))
    .sort((a, b) => (a.created === b.created ? (a.id < b.id ? 1 : -1) : a.created < b.created ? 1 : -1))
    .filter((h) => h.sourceKind !== "resources" || ++resources <= EDITION_RESOURCES_MAX)
    .slice(0, size);
}

/** The planets that have a headline of their own now, in order of their names. */
export function newsPlanets(all: readonly Headline[], nowMs: number): string[] {
  return [...new Set(all.filter((h) => h.state === "published" && h.planet && Date.parse(h.expires) > nowMs).map((h) => h.planet))].sort();
}

/** An edition as text, newest first, one headline a paragraph. The oldest are left out until it is under `max` characters. */
export function editionText(headlines: readonly Headline[], max: number = EDITION_TEXT_MAX, between = "\n"): string {
  const lines = headlines.map((h) => h.text);
  while (lines.length && lines.join(between).length >= max) lines.pop();
  return lines.join(between);
}

/** What a NewsNet window is called on a planet: "Naboo NewsNet". */
export function editionTitle(planet: string | undefined): string {
  if (!planet) return "NewsNet";
  const name = planet.replace(/_/g, " ").replace(/([a-z])([0-9])/g, "$1 $2");
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} NewsNet`;
}

// ---------------------------------------------------------------- writing

/** Whether characters are named in the news: the switch on the News page when it was set, else the server's configuration. */
export const NEWS_NAMES_KEY = "news:names";
export async function newsNames(store: Store, fallback: boolean): Promise<boolean> {
  const set = await store.kvGet(NEWS_NAMES_KEY);
  return set === "on" ? true : set === "off" ? false : fallback;
}

/** Publish a rule-made headline. False when the same fact was already news. */
export async function postNews(store: Store, made: MadeHeadline, planet: string, now: string, random: () => number = Math.random): Promise<boolean> {
  return store.addNews({ id: newsId(random), text: checkHeadline(made.text), planet, sourceKind: made.sourceKind, sourceId: made.sourceId, key: made.key, expires: expiresFrom(now) }, now);
}

/** What the rules that write news need to know about this server. */
export interface NewsOptions {
  /** Whether characters are named. Default: named. */
  names?: boolean;
  /** What a character is, in a word ("smuggler"), when the game can say; used when names are off. */
  profession?: (player: string) => Promise<string | undefined>;
}

/** The people of a ledger as the news describes them: with their professions only when names are off, since only then they are used. */
export async function newsPeople(players: readonly string[], o: NewsOptions | undefined): Promise<NewsPerson[]> {
  const out: NewsPerson[] = [];
  for (const name of players) {
    const profession = o?.names === false && o.profession && out.length < 12 ? await o.profession(name).catch(() => undefined) : undefined;
    out.push({ name, ...(profession ? { profession } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------- a model's voice

/**
 * Whether a model writes the news again in a bulletin's voice: the News page's switch, off until a
 * person turns it on. Kept as the time it was turned on, so that only news from then on is
 * rewritten. What a model writes waits for a person; it is never published by itself.
 */
export const NEWS_MODEL_KEY = "news:model";
export async function newsModelSince(store: Store): Promise<string | undefined> {
  const set = await store.kvGet(NEWS_MODEL_KEY);
  return set && !Number.isNaN(Date.parse(set)) ? set : undefined;
}
export async function setNewsModel(store: Store, on: boolean, now: string): Promise<void> {
  if (on && (await newsModelSince(store))) return;
  await store.kvSet(NEWS_MODEL_KEY, on ? now : "off");
}

/** A model's headline carries the key of the rule-made one it rewrites, with this after it. */
export const BY_MODEL = ":model";
export const byModel = (h: Pick<Headline, "key">): boolean => h.key.endsWith(BY_MODEL);
/**
 * Where a headline came from, as `news action=read` says it: the News page's words (`writtenBy` in
 * apps/web/src/lib/news.ts; packages/web/news.test.ts holds them equal), with the id an agent reads it by (#447).
 */
export function newsFrom(h: Pick<Headline, "sourceKind" | "sourceId" | "key">): string {
  const what = h.sourceKind === "arc" ? `the arc ${h.sourceId}` : h.sourceKind === "story" ? `the story ${h.sourceId}` : h.sourceId;
  if (byModel(h)) return `written again by a model, from the rule-made headline of ${what}`;
  if (h.sourceKind === "operator") return "written here by a person";
  if (h.sourceKind === "agent") return "written by an agent";
  if (h.sourceKind === "resources") return `made by rule from the resource report, about ${h.sourceId}`;
  return `made by rule from ${what}`;
}
/** A headline the rules made: it has a key, and is not a model's. */
const byRule = (h: Pick<Headline, "key" | "sourceKind">): boolean => !!h.key && !byModel(h) && (h.sourceKind === "arc" || h.sourceKind === "story");

/** What a model is given to write one headline: the rule-made one, where it is news, and what it was made from. */
export interface NewsAsk {
  headline: string;
  /** The planet, or "" for everywhere. */
  place: string;
  facts: string[];
}

/** Asks a model (the Studio's job "Writing the news") for a headline in a bulletin's voice. Empty text: nothing usable. */
export type WriteNews = (ask: NewsAsk, signal?: AbortSignal) => Promise<{ text: string; model: string }>;

/** Rule-made headlines asked about in one look, at most: news comes a few a day, and a model's call takes seconds. */
export const REWRITES_AT_ONCE = 3;
/** How often a headline is asked about before it is left as the rules wrote it. */
export const REWRITE_TRIES = 3;

/**
 * The rule-made headlines a model is to write again now: published and still news, written since
 * the switch was turned on, without a model's headline yet (in any state: one a person removed is
 * not asked for again), and not tried too often. Oldest first.
 */
export function toRewrite(all: readonly Headline[], since: string, tries: ReadonlyMap<string, number>, nowMs: number): Headline[] {
  const done = new Set(all.filter(byModel).map((h) => h.key.slice(0, -BY_MODEL.length)));
  return all
    .filter((h) => byRule(h) && h.state === "published" && Date.parse(h.expires) > nowMs && h.created >= since && !done.has(h.key) && (tries.get(h.key) ?? 0) < REWRITE_TRIES)
    .sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : 0))
    .slice(0, REWRITES_AT_ONCE);
}

/** Numbers in a model's headline that are not in what it was given: a model that added one changed the news. */
export function addedNumbers(text: string, given: readonly string[]): string[] {
  const known = new Set(given.join(" ").match(/\d+/g) ?? []);
  return [...new Set(text.match(/\d+/g) ?? [])].filter((n) => !known.has(n));
}

/**
 * Ask a model for a rule-made headline in a bulletin's voice, and keep what it wrote as a headline
 * that waits for a person, beside the rule-made one: same planet, source and end. Answers what
 * happened in a few words. Throws what the model's call threw.
 */
export async function rewriteNews(store: Store, rule: Headline, facts: string[], write: WriteNews, now: string, signal?: AbortSignal, random: () => number = Math.random): Promise<"kept" | "nothing" | "same" | "added a number" | "already"> {
  const reply = await write({ headline: rule.text, place: rule.planet, facts }, signal);
  let text: string;
  try {
    text = checkHeadline(reply.text);
  } catch {
    return "nothing";
  }
  if (text === rule.text) return "same";
  if (addedNumbers(text, [rule.text, ...facts]).length) return "added a number";
  const kept = await store.addNews({ id: newsId(random), text, planet: rule.planet, sourceKind: rule.sourceKind, sourceId: rule.sourceId, key: `${rule.key}${BY_MODEL}`, state: "waiting", expires: rule.expires }, now);
  return kept ? "kept" : "already";
}

/**
 * A person publishes a headline that waits. A model's takes the place of the rule-made headline it
 * rewrites, which is removed. Throws NewsProblem for one that does not wait.
 */
export async function publishWaiting(store: Store, id: string, now: string): Promise<Headline> {
  const h = await store.getNews(id);
  if (!h || h.state !== "waiting") throw new NewsProblem("only a headline that waits for a person can be published");
  await store.updateNews(id, { state: "published" }, now);
  if (byModel(h)) {
    const base = h.key.slice(0, -BY_MODEL.length);
    for (const rule of await store.listNews({ states: ["published"], limit: 500 })) {
      if (rule.key === base) await store.updateNews(rule.id, { state: "removed" }, now);
    }
  }
  return (await store.getNews(id)) as Headline;
}
