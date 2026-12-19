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
  /** A mark on a part's line: values that are wrong, fields still empty, and what the last save (or the Writer's call) was refused for. */
  wrong: (n: number) => `${n} to fix`,
  empty: (n: number) => `${n} to fill in`,
  refused: (n: number) => `${n} refused`,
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

/**
 * What the form tells its folding lists: for each thing told (a problem of a refusal, a line of "Still needed", a part
 * the Writer changed), the parts it is about, as `partWhere` names them. Each of them opens, and every part around
 * it. `refused`: the things told are what a save or the Writer's call was refused for, and each marks the lines of
 * its parts. `all`: open every list (a refusal that names no part of the form). `seq` moves at each new telling.
 */
export interface PartsTold {
  wheres: ReadonlyArray<readonly string[]>;
  refused: boolean;
  all?: boolean;
  seq: number;
}

export const NOTHING_TOLD: PartsTold = { wheres: [], refused: false, seq: 0 };

/** A telling for the lists of a form, after the last one. */
export const told = (last: PartsTold, wheres: ReadonlyArray<readonly string[]>, o: { refused?: boolean; all?: boolean } = {}): PartsTold => ({ wheres, refused: o.refused ?? false, ...(o.all ? { all: true } : {}), seq: last.seq + 1 });

/** Whether a where is this part, or a part inside it: "quest 1 step 2" is inside "quest 1", "quest 12" is not. */
export const isWithin = (where: string, part: string): boolean => !!part && (where === part || where.startsWith(`${part} `));

/** Whether what was told opens this part: it names it, or a part inside it. */
export const toldOpens = (t: PartsTold, part: string): boolean => !!t.all || t.wheres.some((ws) => ws.some((w) => isWithin(w, part)));

/** How many of the refused things told are about this part or a part inside it: the mark on its line. */
export const refusedIn = (t: PartsTold, part: string): number => (t.refused ? t.wheres.filter((ws) => ws.some((w) => isWithin(w, part))).length : 0);

// ---------------------------------------------------------------- where a refusal's part is: its path, or its words

/** A path in an entry's data, as the service sends it beside a refusal (packages/core/located.ts): ["quests", 0, "steps", 2]. */
export type PartPath = ReadonlyArray<string | number>;

/** A problem of a refusal, and the parts of the entry it is about (none: the entry as a whole). */
export interface Located {
  text: string;
  at: readonly PartPath[];
}

/** Where the part at a path is, as `partWhere` names it: ["quests", 0, "choose", 1] is "quest 1 reward to choose 2". */
export function pathWhere(at: PartPath): string {
  const out: string[] = [];
  for (let i = 0; i < at.length; i++) {
    const key = at[i];
    const next = at[i + 1];
    if (typeof key === "string" && typeof next === "number") {
      out.push(`${oneOf(key)} ${next + 1}`);
      i++;
    }
  }
  return out.join(" ");
}

/** The parts of each located problem, as `partWhere` names them. */
export const locatedWheres = (problems: readonly Located[]): string[][] => problems.map((p) => p.at.map(pathWhere).filter(Boolean));

/** A row of a list of groups in a form's data: where it is, what one of its list is called, and the words it holds itself (not its rows'). */
interface DataPart {
  where: string;
  one: string;
  words: string[];
}

/** Each part of a form's data that is a row of a list of groups. */
function partsOf(data: unknown, within = ""): DataPart[] {
  if (!isRecord(data)) return [];
  const out: DataPart[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value)) {
      if (isRecord(value)) out.push(...partsOf(value, within));
      continue;
    }
    value.forEach((row, i) => {
      if (!isRecord(row)) return;
      const where = partWhere(within, oneOf(key), i);
      const words: string[] = [];
      const own = (r: Record<string, unknown>) => {
        for (const v of Object.values(r)) {
          if (typeof v === "string" && v.trim()) words.push(v.trim());
          else if (isRecord(v)) own(v);
        }
      };
      own(row);
      out.push({ where, one: oneOf(key), words }, ...partsOf(row, where));
    });
  }
  return out;
}

/** "quest 2's answer 1": where the answer is, the choice being its quest's last step. */
function answerWhere(data: unknown, quest: number, option: number): string | undefined {
  const quests = isRecord(data) && Array.isArray(data.quests) ? data.quests : [];
  const q = quests[quest - 1];
  const steps = isRecord(q) && Array.isArray(q.steps) ? q.steps : [];
  const choice = steps.findIndex((s) => isRecord(s) && s.kind === "choice");
  return choice < 0 ? undefined : `quest ${quest} step ${choice + 1} option ${option}`;
}

/** What one of a list is called in a sentence of the services: "quest 2", "Phase 2, reward 1", "world change 1 of phase 2". */
const ONES = ["phase", "quest", "step", "option", "cast", "beat", "reward to choose", "reward", "outcome", "world change", "story"];
/** The lists a story's or an arc's form has at its top: a position names a part only from one of them. */
const TOPS = ["quest", "phase"];

/**
 * The parts a sentence names, read from its words, for a refusal that carries no path (a tool's on the Tools page,
 * the service's check the Writer's call was refused for, a line of "Still needed"). In the words the services use:
 * a position ("quest 2 step 3", "quest 1, step 2", "Phase 2, reward 1", "quest 1 choose 2"), an answer of a choice
 * ("quest 1's answer 2 step 1"), or else a title or a name in quotes found in the form's data ("the scene "The
 * meeting"", "the game has no creature named "x""): every part that holds it. None: the sentence names no part.
 */
export function wordsWhere(text: string, data?: unknown): string[] {
  const flat = text
    .toLowerCase()
    .replace(/\bquest (\d+)'s answer (\d+)/g, (all, q: string, o: string) => answerWhere(data, Number(q), Number(o)) ?? all)
    .replace(/\bchoose (\d+)/g, "reward to choose $1")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ");
  // the lists of this form's data count too (a tool's own lists on the Tools page), the longest name first
  const parts = partsOf(data);
  const ones = [...new Set([...ONES, ...parts.map((p) => p.one)])].sort((a, b) => b.length - a.length).map(escaped);
  const tops = new Set([...TOPS, ...parts.filter((p) => !p.where.includes(" ", p.one.length + 1)).map((p) => p.one)]);
  const chain = new RegExp(`\\b(?:${ones.join("|")}) \\d+(?: (?:${ones.join("|")}) \\d+)*`, "g");
  // only a chain that starts with a part a form's top lists has ("quest 1", "phase 2"): "step 3" alone names nothing
  const found = [...flat.matchAll(chain)].map((m) => m[0]).filter((w) => [...tops].some((top) => w.startsWith(`${top} `)));
  if (found.length) return [...new Set(found.map((w) => w.replace(/ (world change|story|outcome) \d+.*$/, "")))];
  if (data === undefined) return [];
  // a title or a name in quotes: the innermost parts that hold it
  const quoted = [...text.matchAll(/"([^"]{1,200})"/g)].map((m) => (m[1] ?? "").trim()).filter(Boolean);
  if (!quoted.length) return [];
  const hits = parts.filter((p) => quoted.some((q) => p.words.includes(q)));
  // a part and a part inside it both hold it: the inner one (its line opens the outer one too)
  return hits.filter((p) => !hits.some((o) => o !== p && isWithin(o.where, p.where))).map((p) => p.where);
}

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

/** What is wrong inside a part, counted: values that are wrong, fields still to fill in, and what the last save was refused for. */
export interface PartMarks {
  wrong: number;
  empty: number;
  refused?: number;
}

/** The marks in words, for a screen reader: "1 refused, 2 to fill in". Empty when there are none. */
export const marksWords = (m: PartMarks): string =>
  [m.refused ? PART_WORDS.refused(m.refused) : "", m.wrong ? PART_WORDS.wrong(m.wrong) : "", m.empty ? PART_WORDS.empty(m.empty) : ""].filter(Boolean).join(", ");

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
