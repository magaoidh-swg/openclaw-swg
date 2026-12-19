// The parts of a story or an arc drawn as a list that folds (#590): a story's quests, their steps, a choice's answers,
// a scene's cast and beats, an arc's phases. Each part folds to one line that says what plays out, and opens again.
// What a list opens with, how a change of the list moves what is open, which parts a refusal or a change of the
// Writer names, and the one line of each part are here, without React; the component is
// components/parts.tsx. Tested in packages/web/parts.test.ts.
import type { ArcPhase } from "./arc-fields";
import { isRecord, oneOf } from "./schema";
import { planetName } from "./scope";

/** The words the folding list shows, in one place. */
export const PART_WORDS = {
  collapseAll: "Collapse all",
  expandAll: "Expand all",
  /** The line under a list's buttons while some of its parts are folded. */
  folded: (shut: number, count: number) => `${shut} of ${count} folded to one line`,
  /** A mark on a part's line: values that are wrong, and fields still empty. */
  wrong: (n: number) => `${n} to fix`,
  empty: (n: number) => `${n} to fill in`,
  /** What a screen reader hears for the button of a part. */
  open: (what: string) => `Open ${what}`,
  close: (what: string) => `Fold ${what}`,
} as const;

/** From this many parts a list opens folded, with only its first (or its running) part open; a shorter list opens whole. */
export const MANY_PARTS = 4;

/** The parts a list opens with: all of a short list; of a long one, only the running part, or the first. */
export function firstOpen(count: number, active?: number): Set<number> {
  if (count < MANY_PARTS) return new Set(Array.from({ length: count }, (_, i) => i));
  return new Set([active !== undefined && active >= 0 && active < count ? active : 0]);
}

/** One part opened or folded. */
export function toggled(open: ReadonlySet<number>, i: number): Set<number> {
  const next = new Set(open);
  if (next.has(i)) next.delete(i);
  else next.add(i);
  return next;
}

/** Every part of a list of `count` open. */
export const allOpen = (count: number): Set<number> => new Set(Array.from({ length: count }, (_, i) => i));

/** Parts opened as well, without folding any. */
export const opened = (open: ReadonlySet<number>, more: Iterable<number>): Set<number> => new Set([...open, ...more]);

/** A part moved from one place to another: what was open stays open where it now is. */
export function movedOpen(open: ReadonlySet<number>, from: number, to: number): Set<number> {
  const order = Array.from({ length: Math.max(from, to, ...open) + 1 }, (_, i) => i);
  const [row] = order.splice(from, 1);
  order.splice(to, 0, row as number);
  return new Set(order.flatMap((was, now) => (open.has(was) ? [now] : [])));
}

/** A part taken out: the parts after it move up one, and keep whether they were open. */
export function removedOpen(open: ReadonlySet<number>, i: number): Set<number> {
  return new Set([...open].flatMap((n) => (n === i ? [] : [n > i ? n - 1 : n])));
}

// ---------------------------------------------------------------- where a part is, and what names it

/** Where a part is, as the service and the Writer name it: "quest 2 step 3", "phase 1". */
export const partWhere = (within: string, one: string, i: number): string => `${within} ${one} ${i + 1}`.trim();

const plain = (text: string): string => text.toLowerCase().replaceAll(",", " ").replace(/\s+/g, " ");
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a text names this part or something inside it: a refusal of the save ("quest 2 step 3 title: …"), a
 * problem of the Writer's ("quest 2, step 3: kind is needed."), a line of what is still needed ("Phase 2, reward
 * 1: …"), or a part a change touched. "quest 1" is not named by "quest 12".
 */
export function names(text: string, where: string): boolean {
  if (!where) return false;
  return new RegExp(`(^|[^a-z0-9])${escaped(plain(where))}(?![0-9])`).test(plain(text));
}

/** Whether any of the texts names this part. */
export const named = (texts: readonly string[], where: string): boolean => texts.some((text) => names(text, where));

/** What the form tells its folding lists: texts that name parts to open, and a count that moves at each new telling. */
export interface PartsTold {
  texts: readonly string[];
  seq: number;
}

/** A telling for the lists of a form, after the last one. */
export const told = (last: PartsTold, texts: readonly string[]): PartsTold => ({ texts, seq: last.seq + 1 });

/**
 * The parts a change touched, named as `partWhere` names them, the outer before the inner: every row of a list of
 * groups that differs ("quest 2", "quest 2 step 3"), added or taken out. A change that the Writer made opens them.
 */
export function changedParts(before: unknown, after: unknown, within = ""): string[] {
  if (!isRecord(before) && !isRecord(after)) return [];
  const was = isRecord(before) ? before : {};
  const now = isRecord(after) ? after : {};
  const out: string[] = [];
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const a = was[key];
    const b = now[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (Array.isArray(a) || Array.isArray(b)) {
      const rows = [Array.isArray(a) ? a : [], Array.isArray(b) ? b : []] as const;
      if (![...rows[0], ...rows[1]].some(isRecord)) continue;
      const one = oneOf(key);
      for (let i = 0; i < Math.max(rows[0].length, rows[1].length); i++) {
        if (JSON.stringify(rows[0][i]) === JSON.stringify(rows[1][i])) continue;
        const where = partWhere(within, one, i);
        // a row taken out is named, and nothing inside it: there is nothing left there to open
        out.push(where, ...(i < rows[1].length ? changedParts(rows[0][i], rows[1][i], where) : []));
      }
    } else if (isRecord(a) || isRecord(b)) out.push(...changedParts(a, b, within));
  }
  return out;
}

// ---------------------------------------------------------------- the one line of a part

/** A part folded to one line: its kind, its title or first words, and the few facts that tell what plays out. */
export interface PartLine {
  title: string;
  kind?: string;
  facts: string[];
}

const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);

/** The first words of a text, cut at a word near `max` characters. */
export function firstWords(words: string, max = 80): string {
  const flat = words.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/** A reward in a few words: "500 credits", "3 x stimpack", "200 combat xp", "buff medical". */
export function rewardWords(r: Record<string, unknown>): string {
  const count = num(r.count);
  const name = text(r.name);
  if (r.kind === "credits") return `${count ?? "?"} credits`;
  if (r.kind === "xp") return `${count ?? "?"} ${name ?? "?"} xp`;
  if (r.kind === "buff") return `buff ${name ?? "?"}`;
  return `${count && count > 1 ? `${count} x ` : ""}${name ?? text(r.kind) ?? "?"}`;
}

/** "pays 500 credits, stimpack", and "or one to choose of 3". */
function paysWords(held: Record<string, unknown>): string[] {
  const rewards = rows(held.rewards);
  const choose = rows(held.choose);
  const out: string[] = [];
  if (rewards.length) out.push(`pays ${rewards.map(rewardWords).join(", ")}`);
  if (choose.length) out.push(`${rewards.length ? "and " : ""}one to choose of ${choose.length}`);
  return out;
}

/** Where a step plays: its place, on its planet. */
function whereWords(step: Record<string, unknown>): string | undefined {
  const place = text(step.place);
  const planet = text(step.planet);
  if (!place && !planet) return undefined;
  return `at ${place ?? "a point"}${planet ? ` (${planetName(planet)})` : ""}`;
}

/** Who is in a scene: its cast by name, creature or cast entry, with how many. */
const castWords = (cast: Record<string, unknown>[]): string =>
  cast.map((c) => `${(num(c.count) ?? 1) > 1 ? `${num(c.count)} x ` : ""}${text(c.name) ?? text(c.creature) ?? text(c.cast) ?? text(c.id) ?? "?"}`).join(", ");

/** What a step asks of the player, and who is in it, by its kind. */
function stepFacts(step: Record<string, unknown>): string[] {
  const where = whereWords(step);
  switch (step.kind) {
    case "message":
      return [text(step.speaker) ? `a message from ${text(step.speaker)}` : "a message", ...(text(step.message) ? [`"${firstWords(text(step.message) as string, 50)}"`] : [])];
    case "go":
      return [`travel ${where ?? "somewhere"}`];
    case "hunt":
      return [`defeat ${num(step.count) ?? "?"} x ${text(step.name) ?? text(step.creature) ?? "?"}`, ...(where ? [where] : [])];
    case "find": {
      const thing = isRecord(step.thing) ? text(step.thing.name) : undefined;
      return [`find ${thing ? `"${thing}"` : "a thing"}`, ...(where ? [where] : [])];
    }
    case "scene": {
      const cast = rows(step.cast);
      const beats = Array.isArray(step.beats) ? step.beats.length : 0;
      return [...(cast.length ? [`with ${castWords(cast)}`] : []), ...(where ? [where] : []), `${beats} ${beats === 1 ? "beat" : "beats"}`, ...(cast.some((c) => c.fights === true) ? ["ends in a fight"] : [])];
    }
    case "choice": {
      const options = rows(step.options);
      return [`a choice of ${options.length}${options.length ? `: ${options.map((o) => `"${text(o.label) ?? "?"}"`).join(" / ")}` : ""}`];
    }
    case "notice":
      return [step.notice === "task" ? `waits for step ${text(step.task) ?? num(step.task) ?? "?"} of ${text(step.quest) ?? "a game quest"}` : step.notice === "group" ? `waits for a group${text(step.with) ? ` with ${text(step.with)}` : ""}` : step.notice === "collection" ? `waits for collection ${text(step.slot) ?? "?"}` : "waits for the game"];
    default:
      return where ? [where] : [];
  }
}

/** A beat of a scene in a line: who says, does or appears, or what is narrated. */
function beatLine(beat: Record<string, unknown>): PartLine {
  const actor = text(beat.actor);
  if (text(beat.say)) return { title: `${actor ?? "?"}: "${firstWords(text(beat.say) as string)}"`, kind: "say", facts: [] };
  if (text(beat.emote)) return { title: `${actor ?? "?"} ${text(beat.emote)}`, kind: "emote", facts: [] };
  if (text(beat.narrate)) return { title: firstWords(text(beat.narrate) as string), kind: "narrate", facts: [] };
  if (num(beat.wait) !== undefined) return { title: `waits ${num(beat.wait)} s`, kind: "wait", facts: [] };
  if (text(beat.ambush)) return { title: `${text(beat.ambush)} appear and attack`, kind: "ambush", facts: [] };
  return { title: actor ?? "", facts: [] };
}

/**
 * The line of one part of a list drawn from a schema, by what one of the list is called (`oneOf` of its name): a
 * quest, a step, an answer of a choice, one of a scene's cast, a beat, a reward. Read from the part as it is held;
 * nothing is made up, and a field that is empty is left out.
 */
export function partLine(one: string, row: unknown): PartLine {
  if (!isRecord(row)) return { title: typeof row === "string" ? firstWords(row) : "", facts: [] };
  const title = text(row.title) ?? text(row.label) ?? text(row.name);
  const first = text(row.text) ?? text(row.question) ?? text(row.message) ?? text(row.say) ?? text(row.narrate);
  switch (one) {
    case "quest": {
      const steps = rows(row.steps);
      const kinds = steps.map((s) => text(s.kind) ?? "?");
      const places = [...new Set(steps.flatMap((s) => (text(s.place) ? [text(s.place) as string] : [])))];
      return {
        title: title ?? (first ? firstWords(first) : ""),
        facts: [`${steps.length} ${steps.length === 1 ? "step" : "steps"}${kinds.length ? `: ${kinds.join(" → ")}` : ""}`, ...(places.length ? [`at ${places.join(", ")}`] : []), ...paysWords(row)],
      };
    }
    case "option": {
      const steps = rows(row.steps);
      return {
        title: text(row.label) ?? "",
        facts: [steps.length ? `${steps.length} ${steps.length === 1 ? "step" : "steps"}: ${steps.map((s) => text(s.kind) ?? "?").join(" → ")}` : "no steps", row.ends === true ? "then the story ends" : "then the story goes on", ...paysWords(row)],
      };
    }
    case "beat":
      return beatLine(row);
    case "cast":
      return {
        title: `${(num(row.count) ?? 1) > 1 ? `${num(row.count)} x ` : ""}${text(row.name) ?? text(row.creature) ?? text(row.cast) ?? text(row.id) ?? ""}`,
        kind: text(row.id),
        facts: [...(num(row.level) !== undefined ? [`level ${num(row.level)}`] : []), ...(row.enters === "ambush" ? ["ambush"] : []), ...(row.fights === true ? ["fights"] : [])],
      };
    case "reward":
    case "reward to choose":
      return { title: `${text(row.label) ? `${text(row.label)}: ` : ""}${rewardWords(row)}`, facts: [] };
    default:
      return { title: title ?? (first ? firstWords(first) : ""), kind: text(row.kind), facts: text(row.kind) ? stepFacts(row) : [] };
  }
}

/** How a phase of an arc ends, in a few words: "5 days", "or 30 raiders defeated". */
function phaseEnds(p: Partial<ArcPhase>): string {
  const by = [p.days !== undefined ? `after ${p.days} ${p.days === 1 ? "day" : "days"}` : undefined, p.count !== undefined ? `at ${p.count}${p.counts ? ` ${p.counts}` : ""}` : undefined, p.until ? (p.until.kind === "war" ? `when ${p.until.side ?? "?"} hold ${p.until.region || "a region"}` : `when ${p.until.type || "a resource"} runs out`) : undefined].filter(Boolean);
  return `ends ${by.length ? by.join(", or ") : "when it is advanced"}`;
}

/** The line of an arc's phase: its title, how it ends, its stories, what it pays and what it puts into the world. */
export function phaseLine(p: Partial<ArcPhase>): PartLine {
  const stories = p.stories?.length ?? 0;
  const world = p.world?.length ?? 0;
  return {
    title: text(p.title) ?? (text(p.text) ? firstWords(p.text as string) : ""),
    facts: [phaseEnds(p), ...(stories ? [`${stories} ${stories === 1 ? "story" : "stories"}`] : []), ...(p.rewards?.length ? [`pays ${p.rewards.map((r) => rewardWords(r as unknown as Record<string, unknown>)).join(", ")}`] : []), ...(world ? [`${world} ${world === 1 ? "world change" : "world changes"}`] : [])],
  };
}

// ---------------------------------------------------------------- what is wrong inside a part

/** What is wrong inside a part, counted: values that are wrong, and fields still to fill in. */
export interface PartMarks {
  wrong: number;
  empty: number;
}

export const NO_MARKS: PartMarks = { wrong: 0, empty: 0 };

/** Counted from a list of problems: a problem that is only an empty field is counted as to fill in. */
export function marksOf(problems: ReadonlyArray<{ missing: boolean }>): PartMarks {
  return { wrong: problems.filter((p) => !p.missing).length, empty: problems.filter((p) => p.missing).length };
}

/** Counted from the problems `shapeProblems` words (lib/story-tools.ts): "…: kind is needed." is a field to fill in. */
export function marksOfWords(problems: readonly string[]): PartMarks {
  return marksOf(problems.map((p) => ({ missing: / is needed\.$/.test(p) })));
}

/** The problems of a form (by path, `data.phases.1.title`) that are inside one part (`data.phases.1`). */
export const inside = <T extends { path: string }>(problems: readonly T[], at: string): T[] => problems.filter((p) => p.path === at || p.path.startsWith(`${at}.`));

// ---------------------------------------------------------------- a story's outline, by quest and step

/** One step of a story's outline: its line, and the lines under it. */
export interface OutlineStep {
  n: number;
  kind: string;
  line: string;
  more: string[];
}

/** One quest of a story's outline. */
export interface OutlineQuest {
  title: string;
  /** The quest's journal text, and its pay lines. */
  text: string[];
  steps: OutlineStep[];
  pays: string[];
}

/**
 * A story's outline (the service's `planOutline`) cut into its quests and their steps, so the page can fold them.
 * Undefined when the text is not one: the page then shows it whole.
 */
export function outlineParts(outline: string): { head: string[]; quests: OutlineQuest[] } | undefined {
  const head: string[] = [];
  const quests: OutlineQuest[] = [];
  for (const raw of outline.split("\n")) {
    const quest = /^QUEST \d+ of \d+: (.*)$/.exec(raw);
    if (quest) {
      quests.push({ title: quest[1] ?? "", text: [], steps: [], pays: [] });
      continue;
    }
    const at = quests.at(-1);
    if (!at) {
      head.push(raw);
      continue;
    }
    const step = /^ {2}(\d+)\. \[([a-z]+)\] (.*)$/.exec(raw);
    if (step) {
      at.steps.push({ n: Number(step[1]), kind: step[2] ?? "", line: step[3] ?? "", more: [] });
      continue;
    }
    // a line of the quest's own: its text before the steps, its pay after them
    if (/^ {2}\S/.test(raw)) {
      (at.steps.length ? at.pays : at.text).push(raw.trim());
      continue;
    }
    const last = at.steps.at(-1);
    if (last) last.more.push(raw.replace(/^ {3}/, ""));
    else at.text.push(raw.trim());
  }
  return quests.length ? { head, quests } : undefined;
}
