// A lore entry's form as it is held outside React (#433): the entry as the fields show it, and what the Writer
// changed in it, newest last, so that each change can be taken back.
//
//   a person types          → typed    → the entry changes; a part they changed is no longer marked as the Writer's
//   the Writer sets a value → written  → the entry changes; what it replaced is kept as a step, and the part is marked
//   Undo on a step          → undone   → what that step set is as it was before; what else was typed stays
//   the entry is saved      → saved    → the steps and the marks are forgotten
//
// A step keeps only the parts of the entry it changed (a part is one field of the form, one of the entry's
// details by its name, or one row of an arc's phases: `title`, `where`, `data.audience`, `data.phases.1.world.0`).
// Taking a step back puts those parts back and leaves the rest, so what a person typed elsewhere meanwhile is kept.
// A later step that set the same part is taken back with it: its value was built on the one that goes.
//
// Rows are named by their number, so a row that comes or goes moves the ones after it in its list (the phases, or
// one phase's world changes):
//   - taking back a step that added or removed a row takes back every later step on that row or one after it;
//   - once a person added or removed a row, the Writer's earlier steps on that row or one after it can no longer
//     be taken back: the rows they name are other rows now. The lines stay, without Undo.
//
// No React, no store and nothing that reads or writes: the store is form-store.ts. Tested in
// packages/web/form-state.test.ts.
import type { ArcOutcome, ArcPhase } from "./arc-fields";
import { dataOf, detailsOf, type Details } from "./form-changes";
import type { FormDraft } from "./lore-form";
import { isRecord, tidy } from "./schema";
import { levelsWords, scopeOf, takesScope, takesWho, type FormLevels } from "./scope";

/**
 * Who and where an entry is for, as the form holds it (#197, #496): `on` when the person chose "on these planets";
 * none ticked is everywhere. Sides and levels, on a kind that takes them: none ticked is every side, and a level
 * left out is the lowest or the highest.
 */
export interface Where {
  on: boolean;
  planets: string[];
  sides?: string[];
  levels?: FormLevels;
}

/** A lore entry as its form holds it. */
export interface LoreDraft extends FormDraft {
  where: Where;
}

export const EMPTY_DRAFT: LoreDraft = { kind: "theme", title: "", summary: "", text: "", data: "", starts: "", ends: "", where: { on: false, planets: [] } };

/** A date and time of the service's, as a datetime-local field holds it in the browser's own time. */
export const toLocal = (iso?: string): string => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
/** A datetime-local field's value as the service takes it; nothing for an empty field. */
export const fromLocal = (local: string): string | undefined => (local ? new Date(local).toISOString() : undefined);

/** The form as a save, or the check that saves nothing, is sent it. Throws when an arc's details cannot be read. */
export function entryOf(draft: LoreDraft, id?: string) {
  const data = draft.kind === "arc" ? (draft.data.trim() ? (JSON.parse(draft.data) as unknown) : undefined) : tidy(detailsOf(draft.data));
  const scope = scopeOf(draft.kind, draft.where);
  return { id, kind: draft.kind, title: draft.title, summary: draft.summary, text: draft.text, data, starts: fromLocal(draft.starts), ends: fromLocal(draft.ends), scope };
}

// ---------------------------------------------------------------- the parts of an entry

/** The fields of the form that are a part each. The entry's details are a part for each name they hold. */
const FIELDS = ["title", "summary", "text", "starts", "ends", "where"] as const;

/**
 * An arc's phases are cut finer than one part, because a person reads them as rows: a phase's own fields
 * (`data.phases.0`), its rewards (`data.phases.0.rewards`) and each of its world changes (`data.phases.0.world.1`).
 * So one row is marked, and one row is taken back.
 */
const ROW = /^data\.phases\.(\d+)(?:\.(rewards)|\.world\.(\d+))?$/;

/**
 * The rows a change from these parts to those moved, as a test of a part; undefined when no row came or went.
 * A phase that comes or goes moves every phase from the first one the change touched, with their rows; a world
 * change that comes or goes moves the world changes of its phase from the first one touched.
 */
function movedRows(from: Kept, to: Kept): ((part: string) => boolean) | undefined {
  let phase = Number.POSITIVE_INFINITY;
  let phaseMoved = false;
  const worlds = new Map<number, { from: number; moved: boolean }>();
  for (const part of Object.keys(from)) {
    const row = ROW.exec(part);
    // a phase's rewards are one part, whole: no row of them has a number
    if (!row || row[2]) continue;
    const gone = from[part] === null || to[part] === null;
    const i = Number(row[1]);
    if (row[3] === undefined) {
      phase = Math.min(phase, i);
      phaseMoved ||= gone;
    } else {
      const world = worlds.get(i) ?? { from: Number.POSITIVE_INFINITY, moved: false };
      worlds.set(i, { from: Math.min(world.from, Number(row[3])), moved: world.moved || gone });
    }
  }
  const first = phaseMoved ? phase : Number.POSITIVE_INFINITY;
  if (!phaseMoved && ![...worlds.values()].some((world) => world.moved)) return undefined;
  return (part) => {
    const row = ROW.exec(part);
    if (!row) return false;
    const i = Number(row[1]);
    if (i >= first) return true;
    const world = worlds.get(i);
    return world?.moved === true && row[3] !== undefined && Number(row[3]) >= world.from;
  };
}

const isRows = (value: unknown): value is Array<Record<string, unknown>> => Array.isArray(value) && value.every((one) => isRecord(one) && (one.world === undefined || Array.isArray(one.world)));

/** Each part of the entry, as JSON text: two entries hold the same in a part when the texts are equal. */
export function partsOf(draft: LoreDraft): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const field of FIELDS) parts[field] = JSON.stringify(draft[field]);
  for (const [key, value] of Object.entries(detailsOf(draft.data))) {
    if (key !== "phases" || !isRows(value)) {
      parts[`data.${key}`] = JSON.stringify(value);
      continue;
    }
    value.forEach((phase, i) => {
      const { rewards, world, ...own } = phase;
      parts[`data.phases.${i}`] = JSON.stringify(own);
      if (rewards !== undefined) parts[`data.phases.${i}.rewards`] = JSON.stringify(rewards);
      (Array.isArray(world) ? world : []).forEach((change, n) => (parts[`data.phases.${i}.world.${n}`] = JSON.stringify(change)));
    });
  }
  return parts;
}

/** What a step keeps: each part it changed, as it was before. `null`: the entry's details did not hold it. */
export type Kept = Record<string, string | null>;

/** A phase while its parts are put back: `own` undefined when the phase goes. */
interface Row {
  own: Record<string, unknown> | undefined;
  rewards: unknown;
  world: unknown[];
}
const GONE = Symbol("gone");

/** The entry with these parts as they are kept; every other part as it is. */
export function restored(draft: LoreDraft, kept: Kept): LoreDraft {
  const next: Record<string, unknown> = { ...draft };
  let details: Details | undefined;
  let rows: Row[] | undefined;
  for (const [part, value] of Object.entries(kept)) {
    const row = ROW.exec(part);
    if (row) {
      details ??= { ...detailsOf(draft.data) };
      rows ??= (isRows(details.phases) ? details.phases : []).map(({ rewards, world, ...own }) => ({ own, rewards, world: Array.isArray(world) ? [...(world as unknown[])] : [] }));
      const at = Number(row[1]);
      const phase = (rows[at] ??= { own: undefined, rewards: undefined, world: [] });
      const held = value === null ? undefined : (JSON.parse(value) as unknown);
      if (row[2]) phase.rewards = held;
      else if (row[3] !== undefined) phase.world[Number(row[3])] = value === null ? GONE : held;
      else phase.own = value === null ? undefined : (held as Record<string, unknown>);
    } else if (part.startsWith("data.")) {
      details ??= { ...detailsOf(draft.data) };
      if (value === null) delete details[part.slice(5)];
      else details[part.slice(5)] = JSON.parse(value) as unknown;
    } else if (value !== null) next[part] = JSON.parse(value) as unknown;
  }
  if (details && rows) {
    const phases = rows.flatMap((row) => {
      if (!row?.own) return [];
      const world = row.world.filter((change) => change !== GONE && change !== undefined);
      return [{ ...row.own, ...(row.rewards !== undefined ? { rewards: row.rewards } : {}), ...(world.length ? { world } : {}) }];
    });
    if (phases.length) details.phases = phases;
    else delete details.phases;
  }
  if (details) next.data = Object.keys(details).length ? dataOf(details) : "";
  return next as unknown as LoreDraft;
}

// ---------------------------------------------------------------- the form, and what the Writer did in it

/** One change the Writer made, or one it was refused. */
export interface Step {
  id: number;
  /** The request of the person it belongs to: 1 for the first time they asked. */
  turn: number;
  /** What happened, in words for the person. */
  line: string;
  /** The parts it changed, as they were before. Empty for a change that was refused. */
  kept: Kept;
  /** The same parts as it left them. `null`: it took the part out. */
  set: Kept;
  refused: boolean;
  undone: boolean;
  /** A person has since added or removed a row before one it changed: it can no longer be taken back. */
  stale?: true;
}

export interface FormState<D = LoreDraft> {
  draft: D;
  /** What the Writer did since the form was opened or saved, oldest first. */
  steps: readonly Step[];
  /** How many times the person asked the Writer. */
  turn: number;
  /** The parts the Writer set that nobody has changed since, each as the Writer left it: what the form marks. */
  marks: Readonly<Record<string, string>>;
}

/** How a form's entry is cut into parts: what a step keeps of it, and how those are put back. */
export interface Shape<D> {
  partsOf: (draft: D) => Record<string, string>;
  restored: (draft: D, kept: Kept) => D;
  /** For an entry with rows named by their number: the rows a change from parts to parts moved, as a test of a part; undefined when it moved none. */
  moved?: (from: Kept, to: Kept) => ((part: string) => boolean) | undefined;
}

/** A form whose entry is a flat record of fields: each field is a part. */
export function flatShape<D extends object>(): Shape<D> {
  return {
    partsOf: (draft) => Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, JSON.stringify(value)])),
    restored: (draft, kept) => ({ ...draft, ...Object.fromEntries(Object.entries(kept).flatMap(([key, value]) => (value === null ? [] : [[key, JSON.parse(value) as unknown]]))) }),
  };
}

/** The person asks the Writer: what it does from here on belongs to a new request. */
export const asked = <D>(state: FormState<D>): FormState<D> => ({ ...state, turn: state.turn + 1 });

/** Can this step be taken back? */
export const canUndo = (step: Step): boolean => !step.refused && !step.undone && !step.stale;

/** Is there anything of this request to take back? */
export const canUndoTurn = <D>(state: FormState<D>, turn: number = state.turn): boolean => state.steps.some((step) => step.turn === turn && canUndo(step));

/** The steps of the newest request, oldest first: the lines the box shows. */
export const stepsOfTurn = <D>(state: FormState<D>, turn: number = state.turn): Step[] => state.steps.filter((step) => step.turn === turn);

const nextId = <D>(state: FormState<D>): number => state.steps.reduce((most, step) => Math.max(most, step.id), 0) + 1;

/** The moves of a form whose entry is cut into parts this way. */
export function formOf<D>(shape: Shape<D>) {
  /** The parts in which `after` differs from `before`: as `before` holds them, and as `after` does. */
  function changed(before: D, after: D): { kept: Kept; set: Kept } {
    const was = shape.partsOf(before);
    const is = shape.partsOf(after);
    const kept: Kept = {};
    const set: Kept = {};
    for (const part of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (was[part] === is[part]) continue;
      kept[part] = was[part] ?? null;
      set[part] = is[part] ?? null;
    }
    return { kept, set };
  }

  /** A part is marked while it holds what the newest step still standing left in it. */
  function marksAfter(state: FormState<D>, draft: D, steps: readonly Step[], parts: readonly string[]): Record<string, string> {
    const marks = { ...state.marks };
    const is = shape.partsOf(draft);
    for (const part of parts) {
      const last = [...steps].reverse().find((step) => canUndo(step) && part in step.set);
      const left = last?.set[part];
      // a row the step only moved (another went or came before it) is marked as it was where it stood, not as one the step set
      const onlyMoved = last !== undefined && shape.moved?.(last.kept, last.set)?.(part) === true && Object.values(last.kept).includes(left ?? null);
      if (typeof left === "string" && left === is[part] && (!onlyMoved || Object.values(state.marks).includes(left))) marks[part] = left;
      else delete marks[part];
    }
    return marks;
  }

  /** The form with one step taken back (see `undone` below). */
  function undone(state: FormState<D>, id: number): FormState<D> {
    const from = state.steps.findIndex((step) => step.id === id && canUndo(step));
    if (from < 0) return state;
    const kept: Kept = {};
    const taken = new Set<number>();
    // taking back a step that added or removed a row moves the rows after it: later steps on those rows go with it
    const moves: Array<(part: string) => boolean> = [];
    for (const step of state.steps.slice(from)) {
      if (!canUndo(step)) continue;
      const parts = Object.keys(step.kept);
      if (step.id !== id && !parts.some((part) => part in kept || moves.some((moved) => moved(part)))) continue;
      taken.add(step.id);
      const moved = shape.moved?.(step.set, step.kept);
      if (moved) moves.push(moved);
      // the oldest of the steps taken back says what the part held before all of them
      for (const [part, value] of Object.entries(step.kept)) if (!(part in kept)) kept[part] = value;
    }
    const draft = shape.restored(state.draft, kept);
    const steps = state.steps.map((step) => (taken.has(step.id) ? { ...step, undone: true } : step));
    const marks = marksAfter(state, draft, steps, Object.keys(kept));
    // a row that moved up when the one before it went is no longer the row that was marked
    const is = shape.partsOf(draft);
    for (const part of Object.keys(marks)) if (is[part] !== marks[part]) delete marks[part];
    return { ...state, draft, steps, marks };
  }

  return {
    started: (draft: D): FormState<D> => ({ draft, steps: [], turn: 0, marks: {} }),

    /** A person changed fields of the form: what they changed is no longer marked as the Writer's. */
    typed(state: FormState<D>, patch: Partial<D>): FormState<D> {
      const draft = { ...state.draft, ...patch };
      const { kept, set } = changed(state.draft, draft);
      const touched = Object.keys(kept);
      // rows moved under the Writer's earlier steps: what those kept names other rows now
      const moved = shape.moved?.(kept, set);
      const steps = moved ? state.steps.map((step) => (canUndo(step) && Object.keys(step.kept).some(moved) ? { ...step, stale: true as const } : step)) : state.steps;
      if (!touched.some((part) => part in state.marks)) return { ...state, draft, steps };
      const marks = { ...state.marks };
      for (const part of touched) delete marks[part];
      return { ...state, draft, steps, marks };
    },

    /** The Writer set values: the form is `next`, and what it replaced is kept. A call that changed nothing is still a step. */
    written(state: FormState<D>, next: D, line: string): FormState<D> {
      const { kept, set } = changed(state.draft, next);
      const steps = [...state.steps, { id: nextId(state), turn: state.turn, line, kept, set, refused: false, undone: false }];
      return { ...state, draft: next, steps, marks: marksAfter(state, next, steps, Object.keys(set)) };
    },

    /** The Writer wanted to set values and was refused: the form is as it was, and the line says why. */
    refusedStep(state: FormState<D>, line: string): FormState<D> {
      return { ...state, steps: [...state.steps, { id: nextId(state), turn: state.turn, line, kept: {}, set: {}, refused: true, undone: false }] };
    },

    /**
     * The form with one step taken back: each part it changed is as it was before it. A later step that changed one of
     * the same parts is taken back with it, and so on from that one. Everything else stays as it is now.
     */
    undone,

    /** The form with everything the Writer set in one request taken back (the newest request unless one is named). */
    undoneTurn(state: FormState<D>, turn: number = state.turn): FormState<D> {
      let next = state;
      // newest first: each takes back only what is still its own
      for (const step of [...state.steps].reverse()) if (step.turn === turn && canUndo(step)) next = undone(next, step.id);
      return next;
    },

    /** The entry was saved: what the Writer did before is no longer taken back, and nothing is marked. */
    saved: (state: FormState<D>): FormState<D> => ({ ...state, steps: [], marks: {} }),
  };
}

export type Form<D> = ReturnType<typeof formOf<D>>;

/** The lore entry's form. */
export const loreForm = formOf<LoreDraft>({ partsOf, restored, moved: movedRows });
export const { started, typed, written, refusedStep, undone, undoneTurn, saved } = loreForm;

// ---------------------------------------------------------------- the form read back

const SHOWN = 600;
const BRIEF = 240;
const cut = (value: string, most: number): string => (value.length > most ? `${value.slice(0, most)}… (${value.length} characters)` : value);
const words = (value: string, most: number = SHOWN): string => (value.trim() ? cut(value, most) : "(empty)");

/** A value of the entry's details as the Writer reads it: exact, on one line, a long text cut. */
function exact(value: unknown): string {
  return JSON.stringify(value, (_key, held: unknown) => (typeof held === "string" ? cut(held, BRIEF) : held)) ?? "";
}

function phaseLines(phase: ArcPhase, i: number): string[] {
  const { title, text, world, rewards, ...rules } = phase;
  const lines = [`phase ${i + 1}: ${words(typeof title === "string" ? title : "", BRIEF)}`, `  text: ${words(typeof text === "string" ? text : "", BRIEF)}`];
  if (Object.keys(rules).length) lines.push(`  ends and gives: ${exact(rules)}`);
  lines.push(`  rewards: ${Array.isArray(rewards) && rewards.length ? exact(rewards) : "(none)"}`);
  (Array.isArray(world) ? world : []).forEach((change, n) => lines.push(`  world change ${n + 1}: ${exact(change)}`));
  if (!Array.isArray(world) || !world.length) lines.push("  world changes: (none)");
  return lines;
}

/** A story's quest as the Writer reads it: its words, what it pays, and each step on a line of its own, numbered from 1. */
function questLines(quest: unknown, i: number): string[] {
  const { title, text, rewards, steps, ...more } = isRecord(quest) ? quest : {};
  const lines = [`quest ${i + 1}: ${words(typeof title === "string" ? title : "", BRIEF)}`, `  text: ${words(typeof text === "string" ? text : "", BRIEF)}`];
  if (Object.keys(more).length) lines.push(`  also: ${exact(more)}`);
  lines.push(`  rewards: ${Array.isArray(rewards) && rewards.length ? exact(rewards) : "(none)"}`);
  (Array.isArray(steps) ? steps : []).forEach((step, n) => lines.push(`  step ${n + 1}: ${exact(step)}`));
  if (!Array.isArray(steps) || !steps.length) lines.push("  steps: (none)");
  return lines;
}

/**
 * The form as the Writer reads it: each field by its name with what it holds now, in the order of the form. A list
 * is numbered from 1, as the form tools name its rows. A long text is cut: the Writer is shown the form, not sent it.
 */
export function readBack(draft: LoreDraft): Record<string, string> {
  const out: Record<string, string> = { title: words(draft.title), summary: words(draft.summary), text: words(draft.text) };
  if (takesScope(draft.kind)) out.planets = draft.where.on && draft.where.planets.length ? draft.where.planets.join(", ") : "(everywhere)";
  if (takesWho(draft.kind)) {
    out.sides = draft.where.sides?.length ? draft.where.sides.join(", ") : "(every side)";
    out.levels = draft.where.levels && (draft.where.levels.min !== undefined || draft.where.levels.max !== undefined) ? levelsWords(draft.where.levels) : "(every level)";
  }
  const details = detailsOf(draft.data);
  if (draft.kind === "event" || draft.kind === "theme" || (draft.kind === "arc" && !isRecord(details.pattern))) {
    out.starts = fromLocal(draft.starts) ?? "(none)";
    out.ends = fromLocal(draft.ends) ?? "(none)";
  }
  const { phases, outcomes, quests, ...rest } = details;
  // a server event's schedule holds one word, read back under the name set_fields takes it by
  if (draft.kind === "event" && isRecord(rest.schedule) && Object.keys(rest.schedule).every((key) => key === "repeat")) {
    if (typeof rest.schedule.repeat === "string") out.repeat = rest.schedule.repeat;
    delete rest.schedule;
  }
  if (draft.kind === "arc") {
    out.phases = Array.isArray(phases) && phases.length ? (phases as ArcPhase[]).flatMap((phase, i) => phaseLines(isRecord(phase) ? (phase as unknown as ArcPhase) : { title: "", text: "" }, i)).join("\n") : "(none yet)";
    out.outcomes = Array.isArray(outcomes) && outcomes.length ? (outcomes as ArcOutcome[]).map((o) => `${o.id}: ${o.label}`).join("; ") : "(none)";
  } else {
    if (phases !== undefined) rest.phases = phases;
    if (outcomes !== undefined) rest.outcomes = outcomes;
  }
  if (draft.kind === "story") out.quests = Array.isArray(quests) && quests.length ? quests.flatMap((quest, i) => questLines(quest, i)).join("\n") : "(none yet)";
  else if (quests !== undefined) rest.quests = quests;
  // a detail that carries the name of one of the form's fields is read back under a name of its own
  for (const [key, value] of Object.entries(rest)) out[key in out ? `details.${key}` : key] = typeof value === "string" ? words(value) : exact(value);
  return out;
}

/** The read-back as lines: "- title: The raids". */
export const readBackLines = (draft: LoreDraft): string[] => Object.entries(readBack(draft)).map(([name, value]) => `- ${name}: ${value}`);
