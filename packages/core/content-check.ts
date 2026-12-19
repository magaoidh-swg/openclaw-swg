/**
 * The check of a content entry that saves nothing (#433).
 *
 *   a draft of an entry (typed into a form, or set there by the Writer)
 *     → checkDraft: the save's own checks, in the save's order
 *         its shape (checkContent) → the game (a story's plan, an arc's world changes, an event's holiday,
 *         a cast member's creature) → where it applies → when it runs (an arc's schedule, a theme's time)
 *     → refused, with what is wrong; or taken, with the names the game could not be asked about
 *     a field the kind does not have (#494) is said first and the rest is checked without it: it hides nothing
 *
 * The save route of the web application runs this and then saves; `POST /api/content/check` runs this and
 * stops. So "would this be accepted?" has one answer, and a value is refused before it is in a form
 * exactly when a save would refuse it. Nothing here writes: the store is only read.
 */
import { checkPhases, type ArcPhase } from "./arc.js";
import { storyProblemsAt } from "./arc-stories.js";
import { arcPhaseAt, asLocated, located, textsOf, type Located } from "./located.js";
import { checkContent, ContentProblem, StrayProblem, type ContentInput } from "./content.js";
import { distinct, phaseRefs, rewardRefs, worldRefs, type NameKind, type NameRef, type NameVerdict } from "./names.js";
import { storyCastProblems } from "./cast.js";
import { everyQuest, planRefs, type Plan } from "./plan.js";
import { scheduleProblemsIn, scheduleRefusal } from "./schedule.js";
import { scopeProblemsIn } from "./scope-store.js";
import type { Content, Store } from "./store.js";
import { themeProblemsIn, themeRefusal } from "./themes.js";

/**
 * Asks the running game whether it has each name: the smallest thing the check needs of a game. One verdict for each
 * name, in the order asked. The driver answers from the tables its tools are checked against (`Names.check`), so a
 * list a page offers from those tables (a catalog) and this check agree. Never throws.
 */
export type NameAsker = (refs: readonly NameRef[]) => Promise<NameVerdict[]>;

/** A name the entry holds that the game was not asked about, or could not answer for. */
export interface Unconfirmed {
  kind: NameKind;
  name: string;
  why: string;
}

export interface CheckDeps {
  store: Store;
  /** This game's ground planets, which "where it applies" may name. */
  ground?: readonly string[];
  /** What is wrong with a story's plan, an arc's phases, an event's fields, as the game is now. Unset: no game to ask. */
  /** Each problem a sentence, or a sentence with the parts it is about (#590). */
  verifyStory?: (plan: Plan) => Promise<Array<string | Located>>;
  verifyArc?: (phases: ArcPhase[]) => Promise<Array<string | Located>>;
  verifyEvent?: (data: string) => Promise<string[]>;
  /** What is wrong with a theme's time: a war region the game's table does not have (#499). */
  verifyTheme?: (theme: Pick<Content, "kind" | "data" | "starts" | "ends">) => Promise<string[]>;
  /** Unset: this server has no game to ask, and every name an entry holds is unconfirmed. */
  names?: NameAsker;
}

export type DraftVerdict =
  /** Taken: what a save would store, the entry it would replace, and the names nobody could confirm. */
  | { ok: true; input: ContentInput; old: Content | undefined; unconfirmed: Unconfirmed[] }
  /**
   * Refused: each thing that is wrong, and the whole sentence a save answers with. `located`: each thing that is wrong
   * with the parts of a story or an arc it is about (#590), for a form to open them.
   */
  | { ok: false; problems: string[]; refusal: string; located: Located[] };

/** The sentence a save or an approval answers with when a phase names a story it cannot (#497). */
export const storyRefusal = (problems: readonly string[], verdict: string): string => `A phase names a story that is not an approved playable story of the lore inside where the arc applies, so ${verdict}. ${numbered(problems)}`;

const numbered = (problems: readonly string[]) => problems.map((p, i) => `${i + 1}. ${p}`).join(" ");
const refused = (problems: string[], refusal: string, at?: Located[]): DraftVerdict => ({ ok: false, problems, refusal, located: at ?? problems.map((p) => located(p)) });

/** The phases of an arc's data; none when they cannot be read (checkContent says what is wrong with them). */
export function arcPhases(data: string): ArcPhase[] {
  try {
    return checkPhases(JSON.parse(data));
  } catch {
    return [];
  }
}

/** Every name of the game's an entry holds, by its kind: what a save looks up, and what a check reports on. */
export function draftRefs(input: Pick<ContentInput, "kind" | "data">): NameRef[] {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(input.data || "{}") as Record<string, unknown>;
  } catch {
    return [];
  }
  if (input.kind === "arc") return phaseRefs(arcPhases(input.data));
  if (input.kind === "cast") return distinct(worldRefs(data));
  if (input.kind === "event") {
    const attendance = (typeof data.attendance === "object" && data.attendance !== null ? data.attendance : {}) as { herald?: unknown; reward?: unknown };
    return distinct([...worldRefs(attendance.herald), ...rewardRefs([attendance.reward])]);
  }
  if (input.kind === "story") {
    const plan = data as unknown as Plan;
    if (!Array.isArray(plan.quests)) return [];
    const refs = planRefs(plan);
    return distinct([
      ...refs.creatures.map((name) => ({ kind: "creature" as const, name })),
      ...rewardRefs(everyQuest(plan).flatMap((quest) => [...(quest.rewards ?? []), ...(Array.isArray(quest.choose) ? quest.choose : [])])),
      ...refs.relics.map((name) => ({ kind: "relic" as const, name, what: "comm relic" })),
      ...refs.templates.map((name) => ({ kind: "template" as const, name })),
    ]);
  }
  return [];
}

/**
 * Would this entry be saved? `id` is the entry's own, or one made for a new entry. Reads the store and asks the game;
 * writes to neither.
 */
export async function checkDraft(deps: CheckDeps, body: Record<string, unknown>, id: string): Promise<DraftVerdict> {
  const { store } = deps;
  let input: ContentInput;
  let old: Content | undefined;
  // A field the kind does not have (#494) is said, and the rest of the entry is checked without it: an entry kept
  // from before such a field was refused is then told everything else a change to it made wrong, not that alone.
  let stray: string | undefined;
  try {
    old = await store.getContent(id);
    // where it applies: as sent, or kept as it was when the request does not name it
    const raw = { ...body, kind: old ? old.kind : body.kind, scope: "scope" in body ? body.scope : old?.scope };
    try {
      input = checkContent(raw, id, deps.ground);
    } catch (e) {
      if (!(e instanceof StrayProblem)) throw e;
      stray = e.message;
      input = checkContent({ ...raw, data: e.without }, id, deps.ground);
    }
  } catch (e) {
    if (e instanceof ContentProblem) return refused([e.message], e.message, e.located.length ? e.located : undefined);
    throw e;
  }
  const rest = await checkAgainstGame(deps, input, old, id);
  if (stray === undefined) return rest;
  return rest.ok ? refused([stray], stray) : refused([stray, ...rest.problems], `${stray}. ${rest.refusal}`, [located(stray), ...rest.located]);
}

/** The checks after an entry's shape: the game, the names it holds, where it applies and when it runs. */
async function checkAgainstGame(deps: CheckDeps, input: ContentInput, old: Content | undefined, id: string): Promise<DraftVerdict> {
  const { store } = deps;
  if (input.kind === "story") {
    const plan = JSON.parse(input.data) as Plan;
    // with a game, verifyStory (the driver's check) reads the cast entries; without one, the store still can
    const castProblems = deps.verifyStory ? [] : (await storyCastProblems(plan, (cid) => store.getContent(cid))).located;
    const gameProblems = deps.verifyStory ? (await deps.verifyStory(plan)).map(asLocated) : [];
    const found = [...castProblems, ...gameProblems];
    const problems = textsOf(found);
    if (problems.length) return refused(problems, `The story cannot be saved as it is: something this game does not have, a place where no player can stand, or a reward above the table for its level. ${numbered(problems)}`, found);
  }
  if (input.kind === "event" && deps.verifyEvent) {
    const problems = await deps.verifyEvent(input.data);
    if (problems.length) return refused(problems, `The event names a holiday this game cannot start. ${problems.join(" ")}`);
  }
  if (input.kind === "arc" && deps.verifyArc) {
    const found = (await deps.verifyArc(arcPhases(input.data))).map(asLocated);
    const problems = textsOf(found);
    if (problems.length) return refused(problems, `The arc names something this game does not have, or puts something where no player can stand. ${numbered(problems)}`, found);
  }
  if (input.kind === "theme" && deps.verifyTheme) {
    const problems = await deps.verifyTheme(input);
    if (problems.length) return refused(problems, `The theme names something this game does not have. ${numbered(problems)}`);
  }
  // Every name the entry holds, asked of the game once more for what it could not answer (its answers are kept a few minutes)
  const refs = draftRefs(input);
  const verdicts = refs.length && deps.names ? await deps.names(refs) : [];
  const unconfirmed: Unconfirmed[] = [];
  const unknown: string[] = [];
  refs.forEach((ref, i) => {
    const verdict = verdicts[i];
    if (!deps.names) unconfirmed.push({ kind: ref.kind, name: ref.name, why: "this server has no game to ask" });
    else if (!verdict || verdict.state === "unchecked") unconfirmed.push({ kind: ref.kind, name: ref.name, why: verdict?.why ?? "the game did not answer" });
    else if (verdict.state === "unknown") unknown.push(`the game has no ${ref.what ?? ref.kind} "${ref.name}"${verdict.close.length ? ` (close: ${verdict.close.join(", ")})` : ""}`);
  });
  // A cast member's creature is looked up nowhere else on this way in (the tool draft refuses it the same way)
  if (input.kind === "cast" && unknown.length) return refused(unknown, `The character appears as something this game does not have. ${numbered(unknown)}`);
  // Where it applies: an arc's world changes inside its planets, a character placed only on theirs (#197)
  const outside = await scopeProblemsIn(store, input);
  // an arc's: each names the phase whose world change it is (scope.ts gives the sentence alone)
  if (outside.length) return refused(outside, `It is placed outside where it applies, so nothing was saved. ${numbered(outside)}`, outside.map((p) => located(p, input.kind === "arc" ? arcPhaseAt(p) : [])));
  // The playable stories its phases name (#497): approved stories of the lore, inside where the arc applies
  const storiesAt = await storyProblemsAt(store, input);
  const stories = textsOf(storiesAt);
  if (stories.length) return refused(stories, storyRefusal(stories, "nothing was saved"), storiesAt);
  // When it runs: the arcs and the event it names, and no chain that comes back to it. A followed arc may be written later.
  if (input.kind === "arc") {
    const problems = await scheduleProblemsIn(store, { id, data: input.data, starts: input.starts, ends: input.ends }, false);
    if (problems.length) return refused(problems, scheduleRefusal(input.title, problems));
  }
  // A theme's time (#486): the event and the arcs it names. One named and not written yet may be written later.
  if (input.kind === "theme") {
    const problems = await themeProblemsIn(store, input, false);
    if (problems.length) return refused(problems, themeRefusal(input.title, problems));
  }
  return { ok: true, input, old, unconfirmed };
}
