/**
 * Running a playable story (packages/core/plan.ts) for a character.
 *
 * A started story is a story record (the same kind an agent opens) plus a run: which quest and
 * which journal task the player is on, and what was put into the game for the step that is open.
 * The game's own events drive it: a task is done, the next one opens, and whatever that step
 * needs is placed. No model is asked anything. The in-game agent only answers when a player
 * speaks to one of a scene's characters.
 *
 *   step      journal task                         when it opens                    done when
 *   message   a comm call, or a task this server   a plain message: its window      the call is over; a plain
 *             completes                            is opened by this server         message: the player pressed
 *                                                                                   OK (bridge 8), or the window
 *                                                                                   was shown (bridge 7 or older)
 *   go        travel to a waypoint                 -                                the player arrives
 *   hunt      defeat N of a creature               the creatures are kept there     the game has counted N
 *   find      something to find at a waypoint      the thing is placed there        the player opens it
 *   scene     travel there, then the scene         cast placed, lines said in order its fighters are defeated,
 *                                                                                   or the last line is said
 *   choice    a task only this server completes    a window asks the question       the player picks an answer
 *
 * A choice is the last step of its quest (packages/core/plan.ts says why). The answer is an event of
 * the game; the task is completed for the player, the quest completes, and the branch of that
 * answer is written into the journal as a quest of its own. When the branch is done the story goes
 * on with the next quest of the plan, or ends. A window that was closed without an answer is opened
 * again when the player next arrives (the game reports a login on every planet change), when they
 * speak near one of the game master's characters, and by story action=restage.
 *
 * A plain message on a game with bridge 8 is a window with an OK button only (ask kind=ok). OK completes the step.
 * Closing it any other way completes nothing: the message stays the step, and is shown again by the same three. A player
 * who logs out with it open sends nothing, and it is shown again at their next login.
 *
 * Everything here goes through the functions it is given, so it can be run against a made-up game.
 */
import { branchQuest, choiceOf, planOutline, stepOfTask, PLAN_EMOTES, type Plan, type PlanCast, type PlanQuest, type PlanStep } from "../../packages/core/plan.js";
import type { Store } from "../../packages/core/store.js";
import { FIND_TARGET, RELIC_FIND, RELIC_GOTO_ANYWHERE, type AgentEvent } from "./bridge.js";
import { Refusal } from "./parse.js";
import { placedIn, waitSentence, type ZoneChange, type ZoneWait } from "../../packages/core/zones.js";

/** A comm relic that is a plain window: a message with no speaker's face. */
export const RELIC_MESSAGE_BOX = "relic_comm_message_box";
/** The target of a scene's journal task: no creature has this name, so only this server completes the task. */
export const SCENE_TARGET = "gm_scene";
/**
 * The target of a plain message's journal task: completed by this server when the player presses OK in its window
 * (bridge 8, issue #313), or once it has shown the window (bridge 7 or older). The game's own message window
 * (relic_comm_message_box) was seen not to complete its task when OK was pressed (issue #304).
 */
export const MESSAGE_TARGET = "gm_message";
/** The target of a choice's journal task: completed by this server when the player has answered. */
export const CHOICE_TARGET = "gm_choice";
/** A window that was closed is opened again at most this often when the player speaks. */
export const CHOICE_ASK_GAP_MS = 60_000;
/** Most creatures a hunt keeps standing at once; the rest come as these are defeated. */
export const HUNT_STANDING_MAX = 8;
/** A scene's cast stays this long without being played out before it leaves. */
export const SCENE_MINUTES = 45;
/** A scene's characters who are still standing leave this long after the scene is over, not in the same second. */
export const SCENE_LINGER_MS = 45_000;
/** The game's limit of actors in one scene call. */
const SCENE_CALL_MAX = 6;

export interface RunState {
  story: string;
  /** The content it was started from, and the plan as it was then: a later edit does not change a story in play. */
  content: string;
  version: number;
  player: string;
  plan: Plan;
  /** Which quest (from 0) and which of its journal tasks (from 1; 0 before the first opens). */
  quest: number;
  task: number;
  /** The option (from 0) whose branch is the quest in the journal now; unset while the plan's own quest is. */
  branch?: number;
  /** The option the player picked at the choice of the plan's quest, kept until that quest completes. */
  chose?: number;
  /** The game's object id of the current quest. */
  chronicle?: string;
  /**
   * "service": its plain message steps are tasks this server completes after showing their window (MESSAGE_TARGET).
   * Unset in a run started before that: its journal holds the game's own window, which story action=restage completes.
   */
  messages?: "service";
  state: "running" | "done" | "abandoned";
  /** The open task's step is on a zone that is not up, or that a person switched off: nothing is placed, and it is set up when the zone is up. */
  waiting?: { task: number; zone: string; why: ZoneWait; since: string; told?: boolean };
  /** What is in the game for the task that is open. */
  staged?: {
    task: number;
    boot?: string;
    world?: string;
    prop?: string;
    /** A choice's question, or a plain message's OK window (bridge 8): its id, when its window was last opened, and how it stands. */
    ask?: { id: string; at: string; state: "open" | "closed" | "answered" };
    scene?: { id: string; actors: Record<string, string[]>; fighters: string[]; defeated: number; played: boolean; fallen?: string[] };
  };
}

export interface StoryRunDeps {
  store: () => Promise<Store>;
  iso: () => string;
  /** Whose name quests carry in the journal when the plan names nobody. */
  agentName: string;
  sleep: (ms: number) => Promise<void>;
  online: (player: string) => Promise<boolean>;
  /** The character's level, for creatures a step leaves at the character's level; undefined when it cannot be read. */
  level: (player: string) => Promise<number | undefined>;
  boot: () => Promise<string | undefined>;
  /**
   * How a step's zone stands: why the step must wait (when it must), the mark of the zone's run (it changes when the
   * zone was started again), and whether the zone was seen up before. Unset: zones are not told apart.
   */
  zone?: (planet: string, fresh?: boolean) => Promise<{ wait?: ZoneWait; mark?: string; wasUp: boolean }>;
  /** Problems with a plan against the game as it is now: names that do not exist, planets that are not running. */
  verify: (plan: Plan) => Promise<string[]>;
  openStory: (player: string, title: string, brief: string) => Promise<string>;
  closeStory: (story: string, result: "done" | "abandoned", text: string) => Promise<void>;
  note: (story: string, kind: string, text: string) => Promise<void>;
  /** chronicle, prop and scene as the service calls them; each answers the tool's text. */
  chronicle: (p: Record<string, unknown>) => Promise<string>;
  prop: (p: Record<string, unknown>) => Promise<string>;
  scene: (p: Record<string, unknown>) => Promise<string>;
  /** One action of one actor. False when the actor did not answer. */
  actor: (oid: string, action: string, extra?: { text?: string; target?: string }) => Promise<boolean>;
  /** Throws when the game answered that it could not show it. */
  narrate: (player: string, how: "message" | "box", text: string, title?: string) => Promise<void>;
  destroy: (oids: string[]) => Promise<void>;
  /** Keep something in the world under a key until it is dropped (packages/core/world.ts). */
  worldKeep: (key: string, spec: Record<string, unknown>) => Promise<void>;
  worldDrop: (key: string) => Promise<void>;
  /** Open a window with a list of answers for a player. The answer comes later, as an "answer" event with this id. Throws when the game cannot ask. */
  ask?: (player: string, id: string, title: string, text: string, choices: string[]) => Promise<void>;
  /**
   * Open a window with the message and an OK button only (ask kind=ok, bridge 8); its answer comes later, as an "answer"
   * event with this id: "yes" for OK, "closed" otherwise. False, and nothing sent, when the game's bridge has no such
   * window (bridge 7 or older): the message is then shown with narrate and completed at once. Throws when the game
   * cannot show it. Unset: as on an older bridge.
   */
  okWindow?: (player: string, id: string, title: string, text: string) => Promise<boolean>;
  /**
   * A character of a scene answers a player by itself: one line from a model, said through the character. Unset: the
   * server has no model to ask, and the in-game agent is woken to answer as before.
   */
  speak?: (ev: AgentEvent, part: { character: string; about: string; world: string; place: string; planet?: string }) => Promise<void>;
}

/** A scene's id: its characters answer by themselves (sv-), or the in-game agent answers through them (st-). An agent's channel tells them apart by this. */
export const SCENE_ID_VOICED = /^sv-/;

/** The planet a step puts something on (creatures to hunt, a thing to find, a scene); none for a step that places nothing. */
export const stagedPlanet = (step: PlanStep): string | undefined => (step.kind === "find" || step.kind === "scene" || (step.kind === "hunt" && step.spawn) ? step.planet : undefined);

const RUN = (story: string) => `run:${story}`;
const RUN_OF = (chronicle: string) => `runof:${chronicle}`;
const QUEUE = (player: string) => `runqueue:${player}`;
const ACTIVE = "runs:active";

const oidsIn = (text: string): string[] => /objects=([0-9,]+)/.exec(text)?.[1]?.split(",").filter(Boolean) ?? [];
const says = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The journal tasks of one quest, as chronicle takes them. A scene is two: the way there, and the scene. */
export function questTasks(quest: PlanQuest): Record<string, unknown>[] {
  const tasks: Record<string, unknown>[] = [];
  for (const step of quest.steps) {
    const head = { title: step.title, text: step.text };
    if (step.kind === "message") {
      tasks.push(step.speaker ? { relic: step.speaker, ...head, message: step.message } : { relic: RELIC_FIND, ...head, count: 1, target: MESSAGE_TARGET });
      continue;
    }
    if (step.kind === "choice") {
      tasks.push({ relic: RELIC_FIND, ...head, count: 1, target: CHOICE_TARGET });
      continue;
    }
    const where = { planet: step.planet, x: step.x, z: step.z, place: step.place };
    if (step.kind === "go") tasks.push({ relic: RELIC_GOTO_ANYWHERE, ...head, ...where });
    else if (step.kind === "hunt") tasks.push({ relic: RELIC_FIND, ...head, count: step.count, target: step.creature, ...where });
    else if (step.kind === "find") tasks.push({ find: true, ...head, ...where });
    else {
      tasks.push({ relic: RELIC_GOTO_ANYWHERE, title: `To ${step.place}`.slice(0, 60), text: `Go to ${step.place}.`, ...where });
      tasks.push({ relic: RELIC_FIND, ...head, count: 1, target: SCENE_TARGET, ...where });
    }
  }
  return tasks;
}

/** What the in-game agent is told about a story the service runs: its part is small and exact. */
const REST =
  "Stage nothing, grant nothing, complete nothing, and do not start another quest for this story. If the player is stuck, say so to the owner; story action=restage places the open step again.";

export function runBrief(title: string, player: string, plan: Plan, voiced = false): string {
  const head = [
    `THIS STORY IS RUN BY THE SERVER for ${player}: "${title}". Its quests, creatures, things to find and scenes are placed and completed by rule as the player goes.`,
    voiced
      ? `Its characters answer the player by themselves, in their own voice: you are not told what they hear, and you do not speak through them. ${REST}`
      : `Your part: when the player speaks to one of its characters, answer in that character's voice with actor, in keeping with what follows. ${REST}`,
    "",
  ].join("\n");
  const outline = planOutline(plan);
  const room = 3900 - head.length;
  return head + (outline.length > room ? `${outline.slice(0, room - 40)}\n… (the rest is in the canon)` : outline);
}

export function createStoryRunner(d: StoryRunDeps) {
  /** One thing at a time for one story: events and scenes would otherwise overtake each other. */
  const chains = new Map<string, Promise<unknown>>();
  const inTurn = <T>(story: string, work: () => Promise<T>): Promise<T> => {
    const next = (chains.get(story) ?? Promise.resolve()).then(work, work);
    chains.set(
      story,
      next.catch(() => undefined),
    );
    return next;
  };
  /** Events for a quest whose run is not saved yet (a first task can complete while the quest is still being written). */
  const early = new Map<string, AgentEvent[]>();

  const load = async (story: string): Promise<RunState | undefined> => {
    const raw = await (await d.store()).kvGet(RUN(story));
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as RunState;
    } catch {
      return undefined;
    }
  };
  const save = async (run: RunState): Promise<void> => {
    await (await d.store()).kvSet(RUN(run.story), JSON.stringify(run));
  };
  const active = async (): Promise<string[]> => {
    try {
      const list = JSON.parse((await (await d.store()).kvGet(ACTIVE)) ?? "[]") as unknown;
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  const setActive = async (story: string, on: boolean): Promise<void> => {
    const now = (await active()).filter((s) => s !== story);
    await (await d.store()).kvSet(ACTIVE, JSON.stringify(on ? [...now, story] : now));
  };
  const worldKey = (run: RunState, task: number) => `story:${run.story}:${run.quest}:${task}`;
  /** The quest that is in the journal: the plan's own, or the branch of the answer the player gave. */
  const questOf = (run: RunState): PlanQuest | undefined => {
    const own = run.plan.quests[run.quest];
    return own && run.branch !== undefined ? branchQuest(own, run.branch) : own;
  };
  /** A question's id: the same for every window of one choice, so an answer to any of them counts. */
  const askId = (run: RunState, task: number) => `qs-${run.story.slice(-24)}-${run.quest + 1}-${task}`.replace(/[^A-Za-z0-9_-]/g, "x");

  /** Open the window of the choice that is the open task. */
  async function askChoice(run: RunState, task: number, step: Extract<PlanStep, { kind: "choice" }>): Promise<void> {
    if (!d.ask) throw new Refusal("this server cannot ask a player a question");
    const id = askId(run, task);
    await d.ask(run.player, id, step.title, step.question, step.options.map((o) => o.label));
    run.staged = { task, boot: await d.boot(), ask: { id, at: d.iso(), state: "open" } };
    await save(run);
  }

  /** Take out whatever the open task put into the game. `now`: a scene's characters go at once (it is being staged again). */
  async function clear(run: RunState, now = false): Promise<void> {
    const staged = run.staged;
    if (!staged) return;
    run.staged = undefined;
    try {
      if (staged.world) await d.worldDrop(staged.world);
      if (staged.prop) await d.destroy([staged.prop]);
      // The defeated lie where they fell, for the game to clear in its own time (a body can be searched).
      // Whoever still stands walks off a little later: a scene that vanishes with its last word looks broken.
      const fallen = new Set(staged.scene?.fallen ?? []);
      const standing = staged.scene ? Object.values(staged.scene.actors).flat().filter((oid) => !fallen.has(oid)) : [];
      if (standing.length) {
        void d
          .sleep(now ? 0 : SCENE_LINGER_MS)
          .then(() => d.destroy(standing))
          .catch(() => undefined);
      }
    } catch (e) {
      await d.note(run.story, "run", `could not clear everything of task ${staged.task}: ${says(e)}`);
    }
  }

  /** Spawn one cast group next to the player; the game takes six at a time. */
  async function enter(run: RunState, sceneId: string, group: PlanCast, hold: boolean): Promise<string[]> {
    const made: string[] = [];
    for (let left = group.count; left > 0; left -= SCENE_CALL_MAX) {
      const text = await d.scene({
        player: run.player,
        scene: sceneId,
        mobile: group.creature,
        name: group.name,
        count: Math.min(left, SCENE_CALL_MAX),
        radius: group.count > 1 ? 8 : 4,
        level: group.level,
        toughness: group.toughness,
        minutes: SCENE_MINUTES,
        hold,
        story: run.story,
      });
      made.push(...oidsIn(text));
    }
    return made;
  }

  /** Play a scene: the cast that is there from the start, each beat in order, then the fight if it has one. */
  async function playScene(story: string, task: number): Promise<void> {
    const mine = async (): Promise<RunState | undefined> => {
      const run = await load(story);
      return run && run.state === "running" && run.task === task && run.staged?.task === task ? run : undefined;
    };
    let run = await mine();
    const at = run ? stepOfTask(questOf(run) as PlanQuest, task) : undefined;
    if (!run || !at || at.step.kind !== "scene" || at.journey) return;
    const step = at.step;
    const sceneId = `${d.speak ? "sv" : "st"}-${story.slice(-4)}-${run.quest + 1}-${task}`.replace(/[^a-z0-9_-]/g, "x");
    const scene: NonNullable<NonNullable<RunState["staged"]>["scene"]> = { id: sceneId, actors: {}, fighters: [], defeated: 0, played: false };
    try {
      for (const group of step.cast.filter((c) => c.enters === "start")) scene.actors[group.id] = await enter(run, sceneId, group, true);
      run.staged = { ...(run.staged ?? { task }), task, boot: (await zoneOf(step.planet))?.mark ?? (await d.boot()), scene };
      await save(run);
      if (!Object.values(scene.actors).flat().length && step.cast.some((c) => c.enters === "start")) throw new Refusal("the game placed none of the scene's characters");
      await d.sleep(3000);
      for (const beat of step.beats) {
        if (!(await mine())) return; // abandoned, restaged or moved on while it played
        if ("wait" in beat) {
          await d.sleep(beat.wait * 1000);
          continue;
        }
        if ("narrate" in beat) await d.narrate(run.player, "message", beat.narrate);
        else if ("ambush" in beat) {
          const group = step.cast.find((c) => c.id === beat.ambush);
          if (group) {
            scene.actors[group.id] = await enter(run, sceneId, group, false);
            for (const oid of scene.actors[group.id] ?? []) await d.actor(oid, "attack", { target: run.player });
          }
        } else {
          const speaker = scene.actors[beat.actor]?.[0];
          if (speaker) await ("say" in beat ? d.actor(speaker, "say", { text: beat.say, target: run.player }) : d.actor(speaker, "emote", { text: PLAN_EMOTES[beat.emote] }));
        }
        // a line needs a moment to be read before the next one
        if (!("ambush" in beat)) await d.sleep("say" in beat ? Math.min(6000, 1500 + beat.say.length * 40) : 1500);
      }
      run = await mine();
      if (!run) return;
      // The talking is over: whoever was to ambush and has not, does; everyone who fights, attacks.
      for (const group of step.cast.filter((c) => c.enters === "ambush" && !scene.actors[c.id])) scene.actors[group.id] = await enter(run, sceneId, group, false);
      for (const group of step.cast.filter((c) => c.fights)) {
        for (const oid of scene.actors[group.id] ?? []) {
          await d.actor(oid, "attack", { target: run.player });
          scene.fighters.push(oid);
        }
      }
      scene.played = true;
      run = await mine();
      if (!run) return;
      run.staged = { ...(run.staged ?? { task }), task, scene };
      await save(run);
      await d.note(story, "run", `scene "${step.title}" played${scene.fighters.length ? `; ${scene.fighters.length} to defeat` : ""}`);
      if (!scene.fighters.length) await advance(run, task);
    } catch (e) {
      await d.note(story, "run", `scene "${step.title}" could not be played: ${says(e)}. story action=restage story=${story} tries again.`);
    }
  }

  /** Complete a task that only this server can complete. */
  async function advance(run: RunState, task: number): Promise<void> {
    if (!run.chronicle) return;
    try {
      await d.chronicle({ player: run.player, action: "advance", chronicle: run.chronicle, task });
    } catch (e) {
      await d.note(run.story, "run", `task ${task} could not be completed for the player: ${says(e)}. story action=restage story=${run.story} tries again.`);
    }
  }

  const zoneOf = async (planet: string, fresh = false) => {
    try {
      return await d.zone?.(planet, fresh);
    } catch {
      return undefined; // not known this moment: the step is tried as before
    }
  };

  /**
   * The step's zone is not up, or a person switched it off: nothing is tried and nothing fails. The run waits, the
   * story's log says so once, and the player is told once, by a message. A message and not the journal: a quest's
   * text is written with the quest and cannot be changed after. And only when the place was there before (the zone
   * was up and went away, or was switched off): a planet that has merely not started yet starts when the player
   * travels there, and saying it cannot be reached would keep them from the one thing that starts it.
   */
  async function park(run: RunState, task: number, step: PlanStep, planet: string, zone: { wait?: ZoneWait; wasUp: boolean }, before: RunState["waiting"]): Promise<void> {
    const why = zone.wait ?? "down";
    const first = !before || before.zone !== planet || before.why !== why;
    let told = !first && before?.told === true;
    if (!told && (why === "off" || zone.wasUp)) {
      try {
        await d.narrate(run.player, "message", `${"place" in step ? step.place : planet} on ${planet} cannot be reached at the moment. "${step.title}" stays in your journal, and what waits for you there is set out when the planet is back.`);
        told = true;
      } catch {
        // not online now: told when the step is next looked at
      }
    }
    run.waiting = { task, zone: planet, why, since: first ? d.iso() : (before?.since ?? d.iso()), told };
    await save(run);
    if (first) await d.note(run.story, "run", `step "${step.title}" waits: ${waitSentence(planet, why)}. It is set up when ${planet} is up.`);
  }

  /**
   * A plain message step. On a game with bridge 8: a window with an OK button only, and the task is completed when the
   * player presses OK (the "answer" event). On an older one: its window, then the task completed for the player at once.
   * In a run whose journal holds the game's own window (started before #304), nothing is shown when the task opens (the
   * game shows its window), and a restage completes the task, since the game opens its window only once.
   */
  async function message(run: RunState, task: number, step: Extract<PlanStep, { kind: "message" }>, restage: boolean): Promise<void> {
    if (run.messages !== "service") {
      if (restage) await advance(run, task);
      return;
    }
    const id = askId(run, task);
    let ok = false;
    try {
      ok = (await d.okWindow?.(run.player, id, step.title, step.message)) === true;
      if (!ok) await d.narrate(run.player, "box", step.message, step.title);
    } catch (e) {
      await d.note(run.story, "run", `the message "${step.title}" could not be shown: ${says(e)}. It is shown when the player next logs in, and by story action=restage story=${run.story}.`);
      return;
    }
    if (ok) {
      // completed when the player presses OK
      run.staged = { task, boot: await d.boot(), ask: { id, at: d.iso(), state: "open" } };
      await save(run);
      return;
    }
    await advance(run, task);
  }

  /** A task has opened: put into the game what its step needs. `restage`: a person or an agent asked for it again. */
  async function open(run: RunState, task: number, restage = false): Promise<void> {
    const quest = questOf(run);
    const at = quest ? stepOfTask(quest, task) : undefined;
    const before = run.waiting?.task === task ? run.waiting : undefined;
    run.task = task;
    run.staged = undefined;
    run.waiting = undefined;
    await save(run);
    if (!at || at.journey) return;
    const step: PlanStep = at.step;
    if (step.kind === "message") {
      if (!step.speaker) await message(run, task, step, restage);
      return;
    }
    const planet = stagedPlanet(step);
    const zone = planet ? await zoneOf(planet, true) : undefined;
    if (planet && zone?.wait) {
      await park(run, task, step, planet, zone, before);
      return;
    }
    try {
      if (step.kind === "hunt" && step.spawn) {
        const key = worldKey(run, task);
        const level = step.level ?? (await d.level(run.player));
        await d.worldKeep(key, { kind: "npc", mobile: step.creature, name: step.name, count: Math.min(step.count, HUNT_STANDING_MAX), radius: 14, wander: true, attackable: true, respawn: 30, level, planet: step.planet, x: step.x, z: step.z });
        run.staged = { task, world: key };
        await save(run);
      } else if (step.kind === "find") {
        const text = await d.prop({ player: run.player, name: step.thing.name, text: step.thing.text, template: step.thing.template, planet: step.planet, x: step.x, z: step.z, chronicle: run.chronicle, task, minutes: 720, story: run.story });
        run.staged = { task, boot: zone?.mark ?? (await d.boot()), prop: oidsIn(text)[0] };
        await save(run);
      } else if (step.kind === "scene") {
        run.staged = { task };
        await save(run);
        // long: it must not hold up the events that follow
        void playScene(run.story, task);
      } else if (step.kind === "choice") {
        await askChoice(run, task, step);
      }
    } catch (e) {
      await d.note(run.story, "run", `step "${step.title}" could not be set up: ${says(e)}. story action=restage story=${run.story} tries again.`);
    }
  }

  /** Write the quest into the player's journal and open its first task. */
  async function startQuest(run: RunState): Promise<void> {
    const quest = questOf(run);
    if (!quest) return;
    const text = await d.chronicle({
      player: run.player,
      action: "create",
      story: run.story,
      title: quest.title,
      text: quest.text,
      by: run.plan.by ?? d.agentName,
      tasks: questTasks(quest),
      rewards: quest.rewards,
    });
    const oid = oidsIn(text)[0];
    if (!oid) throw new Refusal(`the quest "${quest.title}" was sent but the game gave no id for it: ${text.split("\n")[0] ?? ""}`);
    run.chronicle = oid;
    run.messages = "service";
    run.task = 0;
    run.staged = undefined;
    await save(run);
    await (await d.store()).kvSet(RUN_OF(oid), run.story);
    await open(run, 1);
    // what the game reported while the quest was being written
    const waiting = early.get(oid) ?? [];
    early.delete(oid);
    for (const ev of waiting) await questEvent(run.story, ev);
  }

  async function finish(run: RunState, how: "done" | "abandoned", text: string): Promise<void> {
    await clear(run);
    run.state = how;
    await save(run);
    await setActive(run.story, false);
    try {
      await d.closeStory(run.story, how, text);
    } catch (e) {
      await d.note(run.story, "run", `the story could not be closed: ${says(e)}`);
    }
  }

  /**
   * Look at the open step of a run again: set it up when what it needs is gone (the game or its zone was started
   * again, a day away) or was never placed because its zone was not up; let it wait when its zone is not up now.
   * `player`: only this player's runs, at their login. `zones`: only steps on these zones, when they came or went.
   */
  async function again(id: string, only: { player?: string; zones?: ReadonlySet<string> }): Promise<void> {
    await inTurn(id, async () => {
      const run = await load(id);
      if (!run || run.state !== "running" || !run.chronicle || !run.task) return;
      if (only.player !== undefined && run.player !== only.player) return;
      const at = stepOfTask(questOf(run) as PlanQuest, run.task);
      if (!at || at.journey) return;
      const planet = stagedPlanet(at.step);
      if (only.zones && (!planet || !only.zones.has(planet))) return;
      const waiting = run.waiting?.task === run.task ? run.waiting : undefined;
      const zone = planet ? await zoneOf(planet, true) : undefined;
      if (planet && zone?.wait) {
        await park(run, run.task, at.step, planet, zone, waiting);
        return;
      }
      const mark = zone?.mark ?? (await d.boot());
      const staged = run.staged;
      const gone = !staged || (staged.boot !== undefined && !(mark !== undefined && placedIn(staged.boot, mark)));
      // A scene is played next to the player: it is staged again when they come back, never because a zone did.
      const scene = at.step.kind === "scene" && only.player !== undefined && (gone || !staged?.scene || (staged.scene.played && !staged.scene.fighters.length));
      // A choice's window is opened again for the player who is back: it is gone with the game's restart, was closed, or was never opened. One that may still be open is left alone.
      const unasked = at.step.kind === "choice" && only.player !== undefined && (gone || !staged?.ask || staged.ask.state === "closed");
      // A plain message this server shows: still the open task, so its window was not shown (the player was away), or,
      // with an OK window, not yet answered with OK (closed, or open when they logged out: the game sends nothing then).
      // One opened less than a minute ago is left alone: the same login can have just opened it (a story started at login).
      const fresh = staged?.ask?.state === "open" && Date.parse(d.iso()) - Date.parse(staged.ask.at) < CHOICE_ASK_GAP_MS;
      const unshown = at.step.kind === "message" && !at.step.speaker && run.messages === "service" && only.player !== undefined && !fresh;
      const needs = waiting !== undefined || unasked || unshown || (at.step.kind === "find" && (gone || !staged?.prop)) || scene;
      if (!needs) return;
      // what a step places is placed for a player who is there to see it
      if (only.player === undefined && !(await d.online(run.player))) return;
      await clear(run, true);
      await open(run, run.task);
      if (!run.waiting) await d.note(run.story, "run", `"${at.step.title}" was set up again ${only.player !== undefined ? "for the returning player" : `now that ${planet ?? "its planet"} is up`}`);
    });
  }

  /** One event of the game about a quest of a run. Called in the story's turn. */
  async function questEvent(story: string, ev: AgentEvent): Promise<void> {
    const run = await load(story);
    if (!run || run.state !== "running" || ev.oid !== run.chronicle) return;
    const quest = questOf(run);
    if (!quest) return;
    if (ev.kind === "abandoned" || ev.kind === "destroyed") {
      await finish(run, "abandoned", `the player abandoned "${quest.title}"`);
      return;
    }
    if (ev.kind === "task") {
      let done = 0;
      try {
        done = Number((JSON.parse(ev.raw) as { task?: unknown }).task ?? 0);
      } catch {
        // without its number the task cannot be told from another
      }
      if (!Number.isInteger(done) || done < 1 || done < run.task) return; // told twice
      await clear(run);
      if (done < questTasks(quest).length) await open(run, done + 1);
      else await save(run);
      return;
    }
    if (ev.kind !== "complete") return;
    await clear(run);
    // A quest that ended with a choice: the branch of the answer is the next quest in the journal.
    const own = run.plan.quests[run.quest] as PlanQuest;
    const picked = choiceOf(own)?.options[run.branch ?? run.chose ?? -1];
    if (run.branch === undefined && picked?.steps.length) {
      run.branch = run.chose;
      run.chose = undefined;
      run.chronicle = undefined;
      await save(run);
      try {
        await startQuest(run);
      } catch (e) {
        await d.note(run.story, "run", `the branch "${picked.label}" could not be started: ${says(e)}. story action=restage story=${run.story} tries again.`);
      }
      return;
    }
    run.branch = undefined;
    run.chose = undefined;
    if (picked?.ends) {
      await finish(run, "done", `played to the end the player chose ("${picked.label}"): ${run.plan.quests.slice(0, run.quest + 1).map((q) => `"${q.title}"`).join(", ")}`);
      return;
    }
    if (run.quest + 1 < run.plan.quests.length) {
      run.quest += 1;
      run.chronicle = undefined;
      await save(run);
      try {
        await startQuest(run);
      } catch (e) {
        await d.note(run.story, "run", `the next quest could not be started: ${says(e)}. story action=restage story=${run.story} tries again.`);
      }
      return;
    }
    await finish(run, "done", `played to the end: ${run.plan.quests.map((q) => `"${q.title}"`).join(", ")}`);
  }

  /** Start an approved story for a character who is online. */
  async function begin(contentId: string, player: string): Promise<string> {
    const store = await d.store();
    const content = await store.getContent(contentId);
    if (!content || content.kind !== "story") throw new Refusal(`no story ${contentId} in the canon (canon kind=story)`);
    if (content.state !== "approved" && content.state !== "active") throw new Refusal(`${contentId} is ${content.state}: a person approves a story on the Canon page before it can be started`);
    const plan = JSON.parse(content.data) as Plan;
    const problems = await d.verify(plan);
    if (problems.length) throw new Refusal(`"${content.title}" cannot be started as the game is now:\n${problems.map((p, i) => `${i + 1}. ${p}`).join("\n")}`);
    const story = await d.openStory(player, content.title.slice(0, 60), runBrief(content.title, player, plan, d.speak !== undefined));
    const run: RunState = { story, content: content.id, version: content.version, player, plan, quest: 0, task: 0, state: "running" };
    await save(run);
    await setActive(story, true);
    await d.note(story, "run", `started from ${content.id} (version ${content.version}) for ${player}: ${plan.quests.length} quest(s)`);
    try {
      await inTurn(story, () => startQuest(run));
    } catch (e) {
      await inTurn(story, () => finish(run, "abandoned", `it could not be started: ${says(e)}`));
      throw e;
    }
    return story;
  }

  return {
    /** story action=start: start an approved story for a character; at their next login when they are offline. */
    async start(contentId: string, wanted: string | undefined): Promise<string> {
      const store = await d.store();
      const content = await store.getContent(contentId);
      if (!content || content.kind !== "story") throw new Refusal(`no story ${contentId} in the canon (canon kind=story)`);
      if (content.state !== "approved" && content.state !== "active") throw new Refusal(`${contentId} is ${content.state}: a person approves a story on the Canon page before it can be started`);
      const plan = JSON.parse(content.data) as Plan;
      const player = wanted ?? plan.for;
      if (!player) throw new Refusal("player: the character to start it for (the story names none)");
      for (const id of await active()) {
        const other = await load(id);
        if (other?.state === "running" && other.player === player && other.content === contentId) throw new Refusal(`${player} is already playing "${content.title}" (story ${id})`);
      }
      if (!(await d.online(player))) {
        const problems = await d.verify(plan);
        if (problems.length) throw new Refusal(`"${content.title}" cannot be started as the game is now:\n${problems.map((p, i) => `${i + 1}. ${p}`).join("\n")}`);
        const key = QUEUE(player);
        const queue = new Set<string>(JSON.parse((await store.kvGet(key)) ?? "[]") as string[]);
        queue.add(contentId);
        await store.kvSet(key, JSON.stringify([...queue]));
        return `${player} is not online: "${content.title}" starts when they next log in.`;
      }
      const story = await begin(contentId, player);
      return `"${content.title}" started for ${player} as story ${story}: the first quest is in their journal. The server runs it from here; story action=read story=${story} shows how far they are.`;
    },

    /** story action=restage: put the open step of a story into the game again. */
    async restage(story: string): Promise<string> {
      return inTurn(story, async () => {
        const run = await load(story);
        if (!run) throw new Refusal(`story ${story} is not one the server runs`);
        if (run.state !== "running") throw new Refusal(`story ${story} is ${run.state}`);
        if (!(await d.online(run.player))) throw new Refusal(`${run.player} is not online: the step is placed again by itself when they log in`);
        if (!run.chronicle) {
          await startQuest(run);
          return `the quest "${questOf(run)?.title}" was started again for ${run.player}`;
        }
        const task = Math.max(1, run.task);
        await clear(run, true);
        await open(run, task, true);
        const at = stepOfTask(questOf(run) as PlanQuest, task);
        return `task ${task} of "${questOf(run)?.title}" (${at ? `${at.step.kind}${at.journey ? ", the way there" : ""}: ${at.step.title}` : "?"}) was set up again for ${run.player}`;
      });
    },

    /** Where a story the server runs stands, as lines for a person or an agent. Empty for a story it does not run. */
    async status(story: string): Promise<string[]> {
      const run = await load(story);
      if (!run) return [];
      const quest = questOf(run);
      const at = quest && run.task ? stepOfTask(quest, run.task) : undefined;
      const out = [`RUN BY THE SERVER from ${run.content} (version ${run.version}): ${run.state}`];
      const own = run.plan.quests[run.quest];
      if (run.state === "running" && run.branch !== undefined && own) out.push(`on the branch the player chose at "${own.title}": "${choiceOf(own)?.options[run.branch]?.label ?? "?"}"`);
      const ask = run.staged?.ask;
      const okWindow = at?.step.kind === "message";
      if (run.state === "running" && ask && ask.state !== "answered") {
        if (okWindow) out.push(ask.state === "open" ? "the message is open in a window: the step is done when the player presses OK" : "the player closed the message without pressing OK: it stays the step, and is shown again when they next arrive or speak, and by story action=restage");
        else out.push(ask.state === "open" ? "the question is open in a window" : "the player closed the window without an answer: it is asked again when they next arrive or speak, and by story action=restage");
      }
      if (run.state === "running" && quest) {
        out.push(`quest ${run.quest + 1} of ${run.plan.quests.length} "${quest.title}", journal task ${run.task} of ${questTasks(quest).length}${at ? `: [${at.step.kind}] ${at.step.title}${at.journey ? " (on the way there)" : ""}` : ""}`);
        if (run.waiting) out.push(`WAITING since ${run.waiting.since}: ${waitSentence(run.waiting.zone, run.waiting.why)}. The step is set up when ${run.waiting.zone} is up; nothing is tried until then.`);
        const scene = run.staged?.scene;
        if (scene) out.push(scene.played ? `the scene is played; ${scene.fighters.length} still to defeat` : "the scene is being played");
      }
      return out;
    },

    /** Every run the server knows that is not over, for the pages. */
    async runs(): Promise<RunState[]> {
      const out: RunState[] = [];
      for (const id of await active()) {
        const run = await load(id);
        if (run) out.push(run);
      }
      return out;
    },

    run: load,

    /** Zones came up, went away or were started again (packages/core/zones.ts): the steps on them wait, or are set up. Never throws. */
    async onZones(changes: readonly ZoneChange[]): Promise<void> {
      try {
        const all = changes.some((c) => c.kind === "game_up");
        const names = new Set(changes.flatMap((c) => ("zone" in c ? [c.zone] : [])));
        if (!all && !names.size) return;
        for (const id of await active()) await again(id, all ? {} : { zones: names });
      } catch (e) {
        console.error(`[swg-gamemaster] a story's zone was not looked at: ${says(e)}`);
      }
    },

    /** What the game reported. Never throws. */
    async onEvents(events: readonly AgentEvent[]): Promise<void> {
      for (const ev of events) {
        try {
          if (ev.type === "chronicle" && ev.oid && ev.kind) {
            const story = await (await d.store()).kvGet(RUN_OF(ev.oid));
            if (story) await inTurn(story, () => questEvent(story, ev));
            else if (ev.kind === "task" || ev.kind === "complete") {
              // perhaps a quest that is being written this moment: kept for a minute's worth of events
              early.set(ev.oid, [...(early.get(ev.oid) ?? []), ev].slice(-20));
              if (early.size > 50) early.delete(early.keys().next().value as string);
            }
          } else if (ev.type === "scene" && ev.kind === "heard" && ev.actor && ev.scene && SCENE_ID_VOICED.test(ev.scene) && d.speak) {
            // A player spoke in a scene of a story. Every character in earshot reports the line: one of them answers,
            // the one that is named in it, or else the one the scene's first line belongs to.
            for (const id of await active()) {
              const run = await load(id);
              const scene = run?.staged?.scene;
              if (!run || run.state !== "running" || !scene || scene.id !== ev.scene) continue;
              const at = stepOfTask(run.plan.quests[run.quest] as PlanQuest, run.task);
              if (at?.step.kind !== "scene") break;
              const step = at.step;
              const quest = run.plan.quests[run.quest] as PlanQuest;
              const present = step.cast.filter((c) => (scene.actors[c.id] ?? []).length);
              const said = (ev.text ?? "").toLowerCase();
              const lead = present.find((c) => c.name && said.includes(c.name.toLowerCase())) ?? present.find((c) => step.beats.some((b) => "actor" in b && b.actor === c.id)) ?? present[0];
              if (!lead || scene.actors[lead.id]?.[0] !== ev.actor) break;
              const lines = step.beats.flatMap((b) => ("say" in b && b.actor === lead.id ? [`"${b.say}"`] : []));
              void d
                .speak(ev, {
                  character: lead.name ?? lead.creature.replaceAll("_", " "),
                  about: [
                    `A character in the story "${quest.title}": ${quest.text}`,
                    `This scene, "${step.title}": ${step.text}`,
                    lines.length ? `What you say in this scene: ${lines.join(" ")}` : "",
                    lead.fights ? "When the talking is over you attack the player." : "You do not fight.",
                    "Stay with what this scene is about.",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                  // the service adds what anyone on the planet knows: the setting, its news, the arcs that ended there (#335)
                  world: "",
                  place: `${step.place}, on the planet ${step.planet}`,
                  planet: step.planet,
                })
                .catch(() => undefined);
              break;
            }
          } else if (ev.type === "answer" && ev.id) {
            // The window of a choice, or of a plain message (bridge 8), was answered or closed.
            for (const id of await active()) {
              await inTurn(id, async () => {
                const run = await load(id);
                const ask = run?.staged?.ask;
                if (!run || run.state !== "running" || !ask || ask.id !== ev.id || ask.state === "answered") return;
                const at = stepOfTask(questOf(run) as PlanQuest, run.task);
                if (at?.step.kind === "message" && !at.step.speaker) {
                  // OK completes the step; closing it completes nothing: the message stays the step
                  if (ev.answer !== "yes") {
                    ask.state = "closed";
                    await save(run);
                    await d.note(run.story, "run", `"${at.step.title}": the player closed the message without pressing OK. It stays the step, and is shown again when they next arrive or speak, and by story action=restage`);
                    return;
                  }
                  ask.state = "answered";
                  await save(run);
                  await d.note(run.story, "run", `"${at.step.title}": the player pressed OK`);
                  await advance(run, run.task);
                  return;
                }
                if (at?.step.kind !== "choice") return;
                const option = ev.answer === "choice" && ev.index !== undefined ? at.step.options[ev.index] : undefined;
                if (!option) {
                  ask.state = "closed";
                  await save(run);
                  await d.note(run.story, "run", `"${at.step.title}": the player closed the window without an answer. It is asked again when they next arrive or speak`);
                  return;
                }
                ask.state = "answered";
                run.chose = ev.index;
                await save(run);
                await d.note(run.story, "run", `"${at.step.title}": the player chose "${option.label}"`);
                await advance(run, run.task);
              });
            }
          } else if (ev.type === "scene" && ev.kind === "heard" && ev.who) {
            // The player spoke near one of the game master's characters: a question or a message they closed is shown again.
            const who = ev.who.toLowerCase();
            for (const id of await active()) {
              await inTurn(id, async () => {
                const run = await load(id);
                const ask = run?.staged?.ask;
                if (!run || run.state !== "running" || run.player !== who || ask?.state !== "closed" || Date.parse(d.iso()) - Date.parse(ask.at) < CHOICE_ASK_GAP_MS) return;
                const at = stepOfTask(questOf(run) as PlanQuest, run.task);
                if (at?.step.kind === "choice") await askChoice(run, run.task, at.step).catch(() => undefined);
                else if (at?.step.kind === "message" && !at.step.speaker) await message(run, run.task, at.step, false);
              });
            }
          } else if (ev.type === "scene" && ev.actor && (ev.kind === "defeated" || ev.kind === "expired")) {
            for (const id of await active()) {
              await inTurn(id, async () => {
                const run = await load(id);
                const scene = run?.staged?.scene;
                if (!run || run.state !== "running" || !scene || scene.id !== ev.scene || !scene.fighters.includes(ev.actor as string)) return;
                scene.fighters = scene.fighters.filter((o) => o !== ev.actor);
                if (ev.kind === "defeated") {
                  scene.defeated += 1;
                  scene.fallen = [...(scene.fallen ?? []), ev.actor as string];
                }
                await save(run);
                if (scene.played && !scene.fighters.length) {
                  // all gone: won when any was defeated; left alone too long otherwise, and staged again at the next login
                  if (scene.defeated > 0) await advance(run, run.task);
                  else {
                    run.staged = { task: run.task };
                    await save(run);
                    await d.note(run.story, "run", "the scene's characters left before the fight was fought; it is staged again when the player next logs in");
                  }
                }
              });
            }
          } else if (ev.type === "prop" && ev.oid && (ev.kind === "found" || ev.kind === "expired")) {
            for (const id of await active()) {
              await inTurn(id, async () => {
                const run = await load(id);
                if (!run || run.state !== "running" || run.staged?.prop !== ev.oid) return;
                const at = stepOfTask(questOf(run) as PlanQuest, run.task);
                run.staged = { task: run.task };
                await save(run);
                if (ev.kind === "found" && at?.step.kind === "find" && at.step.thing.letter) await d.narrate(run.player, "box", at.step.thing.letter, at.step.thing.name);
              });
            }
          } else if (ev.type === "login" && ev.player) {
            const player = ev.player.toLowerCase();
            const store = await d.store();
            // 1. stories that were waiting for this player
            const key = QUEUE(player);
            const queue = JSON.parse((await store.kvGet(key)) ?? "[]") as string[];
            if (queue.length) {
              await store.kvSet(key, "[]");
              for (const contentId of queue) {
                try {
                  await begin(contentId, player);
                } catch (e) {
                  console.error(`[swg-gamemaster] a story queued for ${player} could not be started: ${says(e)}`);
                }
              }
            }
            // 2. stories in play: what the open step needs may be gone (a restart, a day away), or was never placed because its zone was not up
            for (const id of await active()) await again(id, { player });
          }
        } catch (e) {
          console.error(`[swg-gamemaster] a story's event was not handled: ${says(e)}`);
        }
      }
    },
  };
}

export type StoryRunner = ReturnType<typeof createStoryRunner>;
