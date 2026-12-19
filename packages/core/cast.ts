// A cast entry of the lore, read as the character it is (#498). A world change and a playable
// story's scene both name one by id. This is the one place that says what that entry is: an
// approved cast entry, for the planet it is placed on, appearing as its creature, under its
// title, with its bearing, and who it is (its summary, its text, its other details, what it knows).
import { choiceOf, type Plan, type PlanStep } from "./plan.js";
import { answerAt, type Located, type PartPath } from "./located.js";
import { WORLD_MOBILE, WORLD_MOOD, WORLD_NAME_MAX } from "./world.js";

/** Enough of a lore entry to read a character from it. */
export interface CastEntry {
  kind: string;
  state: string;
  title: string;
  summary: string;
  text: string;
  data: string;
  scope?: { planets: string[] };
}

/** What an approved cast entry appears as, and who it is. */
export interface CastAppearance {
  /** The creature (`mobile`). */
  mobile: string;
  /** The name shown over it: the title, cut to what the game shows. */
  title: string;
  /** Its bearing, when the entry names one the game can be given. */
  mood?: string;
  /** Who it is: the summary, the text, and the other details, as a placed character is told them. */
  about: string;
  /** What it knows, the detail `knows`, before a voice cuts the list to what a model is given. */
  knows: string[];
}

const CANON = new Set(["approved", "active"]);

function readData(data: string): Record<string, unknown> {
  try {
    const value = JSON.parse(data) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * The other details, one a line ("owes: a smuggler"): not the creature, the bearing, or what it knows.
 * An entry saved before a field its kind does not have was refused (#494) is still read, so a character
 * still knows those details. A save takes no new one.
 */
function detailLines(data: Record<string, unknown>): string {
  return Object.entries(data)
    .filter(([key, held]) => key !== "mobile" && key !== "mood" && (typeof held === "string" || typeof held === "number" || typeof held === "boolean"))
    .map(([key, held]) => `${key}: ${String(held)}`)
    .join("\n");
}

function known(data: Record<string, unknown>): string[] {
  const list = data.knows;
  return Array.isArray(list) ? list.filter((fact): fact is string => typeof fact === "string") : [];
}

/**
 * Why this entry cannot stand in for a character, or undefined when it can.
 * `planet` set: the entry must be for that planet, or for everywhere.
 * `placed`: the world tool's sentence, which says nothing was placed.
 */
export function castEntryProblem(entry: CastEntry | undefined, id: string, planet?: string, placed = false): string | undefined {
  if (!entry || entry.kind !== "cast" || !CANON.has(entry.state)) return `${id} is not an approved cast entry of the lore`;
  if (entry.scope?.planets.length && planet && !entry.scope.planets.includes(planet)) {
    const where = entry.scope.planets.join(", ");
    return placed
      ? `the character ${id} is for ${where}, not ${planet}: nothing was placed. Place them on one of their planets, or change where the cast entry applies on the Server lore page`
      : `the character ${id} is for ${where}, not ${planet}`;
  }
  const data = readData(entry.data);
  if (typeof data.mobile !== "string" || !WORLD_MOBILE.test(data.mobile)) return `the cast entry ${id} names no creature: give it the structured field mobile (a creature name from catalog)`;
  return undefined;
}

/** The creature, the title, the bearing, and who the entry is. The caller has already accepted the entry. */
export function castAppearance(entry: Pick<CastEntry, "title" | "summary" | "text" | "data">): CastAppearance {
  const data = readData(entry.data);
  const mobile = typeof data.mobile === "string" ? data.mobile : "";
  const mood = typeof data.mood === "string" && WORLD_MOOD.test(data.mood) ? data.mood : undefined;
  return {
    mobile,
    title: entry.title.slice(0, WORLD_NAME_MAX),
    ...(mood ? { mood } : {}),
    about: [entry.summary, entry.text, detailLines(data)].filter(Boolean).join("\n"),
    knows: known(data),
  };
}

interface SceneUse {
  where: string;
  /** The step's path in the story's data (#590). */
  at: PartPath;
  step: Extract<PlanStep, { kind: "scene" }>;
}

/** Every scene of a plan, with where it sits, so a refusal can name the step. */
function scenesOf(plan: Plan): SceneUse[] {
  const out: SceneUse[] = [];
  const visit = (steps: readonly PlanStep[], where: string, at: PartPath | undefined): void => {
    steps.forEach((step, si) => {
      if (step.kind === "scene") out.push({ where: `${where} step ${si + 1} ("${step.title}")`, at: at ? [...at, "steps", si] : [], step });
    });
  };
  (plan.quests ?? []).forEach((quest, qi) => {
    visit(quest.steps ?? [], `quest ${qi + 1}`, ["quests", qi]);
    choiceOf(quest)?.options.forEach((option, oi) => visit(option.steps, `quest ${qi + 1}'s answer ${oi + 1}`, answerAt(plan, qi, oi)));
  });
  return out;
}

/** The cast entries a plan's scenes name, each once. */
export function castIds(plan: Plan): string[] {
  const ids = new Set<string>();
  for (const { step } of scenesOf(plan)) for (const group of step.cast) if (group.cast) ids.add(group.cast);
  return [...ids];
}

/**
 * The name a step list shows for a cast entry (#529). An archived entry keeps its title, with a short
 * note beside it. Any other state is the title alone.
 */
export function castListName(entry: Pick<CastEntry, "title" | "state">): string {
  return entry.state === "archived" ? `${entry.title} (archived)` : entry.title;
}

/**
 * The title of each cast entry a plan's scenes name, for a step list (#524).
 * An id with no title here is no longer in the lore: the outline shows the id and says so.
 * A cast entry of any state that is still stored keeps its title, and an archived one carries the note (#529).
 */
export async function castTitles(plan: Plan, get: (id: string) => Promise<Pick<CastEntry, "kind" | "title" | "state"> | undefined>): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  for (const id of castIds(plan)) {
    const entry = await get(id);
    if (entry?.kind === "cast" && entry.title) titles.set(id, castListName(entry));
  }
  return titles;
}

/**
 * What is wrong with the cast entries a story's scenes name, and the creatures of the ones that
 * are accepted (so the game can be asked whether it has them). One sentence for each group that
 * is wrong: the entry exists, is a cast entry, is approved, names a creature, and is for the
 * step's planet. A planet that is wrong names both planets.
 */
export async function storyCastProblems(plan: Plan, get: (id: string) => Promise<CastEntry | undefined>): Promise<{ problems: string[]; located: Located[]; mobiles: string[]; mobileOf: Map<string, string> }> {
  const problems: string[] = [];
  const found: Located[] = [];
  const mobiles: string[] = [];
  const mobileOf = new Map<string, string>();
  const loaded = new Map<string, CastEntry | undefined>();
  const entryOf = async (id: string): Promise<CastEntry | undefined> => {
    if (!loaded.has(id)) loaded.set(id, await get(id));
    return loaded.get(id);
  };
  for (const { where, at, step } of scenesOf(plan)) {
    for (const [ci, group] of step.cast.entries()) {
      if (!group.cast) continue;
      const entry = await entryOf(group.cast);
      const problem = castEntryProblem(entry, group.cast, step.planet);
      if (problem) {
        const text = `${where}, cast ${ci + 1}: ${problem}`;
        problems.push(text);
        found.push({ text, at: at.length ? [[...at, "cast", ci]] : [] });
      } else if (entry) {
        const mobile = castAppearance(entry).mobile;
        if (mobile) mobileOf.set(group.cast, mobile);
        if (mobile && !mobiles.includes(mobile)) mobiles.push(mobile);
      }
    }
  }
  return { problems, located: found, mobiles, mobileOf };
}
