/**
 * The playable stories of an arc's phase (#497, decision D5 of docs/design/domain.md, findings G3 and G4).
 *
 *   an arc's phase names stories (`phases[].stories`, ids of the lore)
 *     → on save and on approval: each is a story, approved, and inside where the arc applies (storyProblemsIn)
 *   the story runner finishes a run of one of them (not a rehearsal)
 *     → storyFinished: every running arc whose current phase names it
 *         who the arc is for (#496): a character outside it, or one the game cannot say, takes no line
 *         the ledger line `quest`, once for a character and story in the phase
 *         countBy "story": the character's first finished story of the phase adds one to the count
 *     → the clock (tickArcs) then ends the phase when its count is reached, and the ledger is paid as ever
 *
 * Nothing here touches the game: the runner reads the Chronicle's `complete` event, as it always has.
 */
import { phasesOf, type ArcPhase } from "./arc.js";
import { located, phaseAt, textsOf, type Located } from "./located.js";
import { entryPlanets, namesWho, scopeWords, whoWords, type Scope, type WhoVerdict } from "./scope.js";
import { CANON_STATES, type Content, type ContentKind, type Store } from "./store.js";

/** What a check needs of an entry: an arc, as it is saved or approved. */
export interface ArcEntry {
  id: string;
  kind: ContentKind;
  data: string;
  scope?: Scope;
}

const phaseName = (phase: Pick<ArcPhase, "title">, i: number): string => `phase ${i + 1} "${phase.title}"`;

/**
 * What is wrong with the stories an arc's phases name, as the lore is now: a story that is not in the lore, is not a
 * playable story, is not approved, or lies outside where the arc applies. None for another kind, or an arc that names none.
 */
export const storyProblemsIn = async (store: Store, c: ArcEntry): Promise<string[]> => textsOf(await storyProblemsAt(store, c));

/** `storyProblemsIn`, each with the phase that names the story (#590). */
export async function storyProblemsAt(store: Store, c: ArcEntry): Promise<Located[]> {
  if (c.kind !== "arc") return [];
  const phases = phasesOf(c as Content);
  const problems: Located[] = [];
  for (const [i, phase] of phases.entries()) {
    for (const id of phase.stories ?? []) {
      const story = await store.getContent(id);
      const at = `${phaseName(phase, i)} names the story ${id}`;
      const push = (text: string) => problems.push(located(text, [phaseAt(i)]));
      if (!story) push(`${at}, which is not in the lore (lore kind=story lists the playable stories)`);
      else if (story.kind !== "story") push(`${at}, which is not a playable story but ${story.kind === "arc" || story.kind === "event" ? "an" : "a"} ${story.kind}`);
      else if (!CANON_STATES.includes(story.state)) push(`${at} ("${story.title}"), which is ${story.state}: a person approves it on the Server lore page first`);
      else if (c.scope?.planets.length) {
        const outside = entryPlanets(story).filter((p) => !c.scope?.planets.includes(p));
        if (outside.length) push(`${at} ("${story.title}"), which is played on ${outside.join(", ")}, outside where the arc applies (${scopeWords(c.scope)})`);
      }
    }
  }
  return problems;
}

/** A story a phase names, as the lore holds it now: for the arc's page and its read. */
export interface NamedStory {
  /** The phase, counted from 0, and its title. */
  phase: number;
  phaseTitle: string;
  story: string;
  /** The story's title, when the lore holds it. */
  title?: string;
  /** Why it is not an approved playable story now (archived, sent back to draft, gone); unset when it is. */
  gone?: string;
}

/** Every story an arc's phases name, in order, each with whether the lore holds it as an approved playable story now. */
export async function namedStories(store: Store, arc: Content): Promise<NamedStory[]> {
  const out: NamedStory[] = [];
  for (const [i, phase] of phasesOf(arc).entries()) {
    for (const id of phase.stories ?? []) {
      const story = await store.getContent(id);
      const base = { phase: i, phaseTitle: phase.title, story: id, ...(story ? { title: story.title } : {}) };
      if (!story || story.kind !== "story") out.push({ ...base, gone: "not in the lore" });
      else if (!CANON_STATES.includes(story.state)) out.push({ ...base, gone: `${story.state}, not in the lore` });
      else out.push(base);
    }
  }
  return out;
}

/** The stories an arc's phases name that are not approved stories of the lore now. */
export const storiesGone = async (store: Store, arc: Content): Promise<NamedStory[]> => (await namedStories(store, arc)).filter((n) => n.gone !== undefined);

/** The stories a running phase names that can be started now, by title and id; those not in the lore are left out. */
export async function phaseStories(store: Store, phase: ArcPhase | undefined): Promise<Array<{ id: string; title: string }>> {
  const out: Array<{ id: string; title: string }> = [];
  for (const id of phase?.stories ?? []) {
    const story = await store.getContent(id);
    if (story?.kind === "story" && CANON_STATES.includes(story.state)) out.push({ id, title: story.title });
  }
  return out;
}

/** The ledger line of a finished story: its text ends with the story's id, so that it is written once for a character and story. */
export const finishedText = (title: string, content: string): string => `finished the story "${title}" (${content})`;
const FINISHED = /^finished the story ".*" \(([a-z0-9-]{3,60})\)$/;

/** The stories a character finished in a phase of an arc, by the ledger's lines: a story counts once there. */
export async function finishedIn(store: Store, arc: string, phase: number, player: string): Promise<string[]> {
  const rows = (await store.participation({ arc, phase, player, limit: 500 })).filter((r) => r.what === "quest");
  return rows.map((r) => FINISHED.exec(r.text)?.[1]).filter((id): id is string => id !== undefined);
}

/** A run of a playable story that the runner finished: its character, and the story of the lore it was started from. */
export interface Finished {
  player: string;
  /** The id of the story in the lore. */
  content: string;
  title: string;
}

/** What one finished story did to one arc. */
export interface StoryCounted {
  arc: string;
  title: string;
  phase: number;
  /** Put in the ledger now (false: they were already, for this story; or the arc is not for them). */
  ledger: boolean;
  /** The count before and after; equal when nothing was counted. */
  before: number;
  after: number;
  /** Why nothing was written, when nothing was. */
  why?: string;
}

/**
 * A run of a story finished: every running arc whose current phase names the story takes the character into its
 * ledger, once for a character and story, and a phase that counts by its stories counts the character's first.
 * `who` says whether the character is one an arc is for (only asked of an arc that names sides or levels). Writes
 * the arc's log; the caller lets the clock see the count.
 */
export async function storyFinished(store: Store, f: Finished, now: string, who: (arc: Content) => Promise<WhoVerdict>): Promise<StoryCounted[]> {
  const out: StoryCounted[] = [];
  for (const run of await store.listArcRuns(["running"])) {
    const arc = await store.getContent(run.arc);
    if (!arc || arc.kind !== "arc") continue;
    const phase = phasesOf(arc)[run.phase];
    if (!phase?.stories?.includes(f.content)) continue;
    const base = { arc: arc.id, title: arc.title, phase: run.phase, before: run.count, after: run.count };
    if (namesWho(arc.scope)) {
      const verdict = await who(arc);
      if (verdict.is !== "in") {
        const why =
          verdict.is === "out"
            ? `${f.player} ${verdict.why}: the arc is for ${whoWords(arc.scope)}`
            : `the game could not say ${f.player}'s ${verdict.missing}, and the arc is for ${whoWords(arc.scope)}: a person may put them in it with arc action=credit`;
        await store.addArcLog(arc.id, "ledger", `${f.player} finished the story "${f.title}" (${f.content}) of ${phaseName(phase, run.phase)} and is not in its ledger: ${why}`, now);
        out.push({ ...base, ledger: false, why });
        continue;
      }
    }
    const finished = await finishedIn(store, arc.id, run.phase, f.player);
    if (finished.includes(f.content)) {
      out.push({ ...base, ledger: false, why: `${f.player} finished "${f.title}" in this phase before: it counts once` });
      continue;
    }
    await store.addParticipation({ ts: now, player: f.player, arc: arc.id, phase: run.phase, what: "quest", amount: 0, text: finishedText(f.title, f.content) });
    // each character's first finished story of the phase counts one; another story of the same phase, or the same again, does not
    const counts = phase.countBy === "story" && phase.count !== undefined && !finished.length;
    const after = counts ? run.count + 1 : run.count;
    if (counts) await store.updateArcRun(arc.id, { count: after }, now);
    await store.addArcLog(
      arc.id,
      counts ? "count" : "ledger",
      `${f.player} finished the story "${f.title}" (${f.content}) of ${phaseName(phase, run.phase)}: in its ledger${counts ? `, +1 ${phase.counts ?? "counted"} (${Math.min(after, phase.count ?? after)} of ${phase.count})` : ""}`,
      now,
    );
    out.push({ ...base, ledger: true, after });
  }
  return out;
}

/** The running arcs whose current phase names a story: for the start of a run, held to who each arc is for (#496). */
export async function arcsNaming(store: Store, content: string): Promise<Array<{ arc: Content; phase: ArcPhase; index: number }>> {
  const out: Array<{ arc: Content; phase: ArcPhase; index: number }> = [];
  for (const run of await store.arcRunsNamingStory(content)) {
    const arc = await store.getContent(run.arc);
    if (!arc || arc.kind !== "arc") continue;
    const phase = phasesOf(arc)[run.phase];
    if (phase?.stories?.includes(content)) out.push({ arc, phase, index: run.phase });
  }
  return out;
}
