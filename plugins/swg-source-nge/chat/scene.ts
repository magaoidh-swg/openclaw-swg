// What a scene's actors sense, delivered to the agent as channel messages.
//
// MCP is pull-only: when an agent's turn ends, nothing tells it that a player has just answered
// its actor aloud. The bridge writes those moments to the events file; this turns the ones a
// player caused into a message from that player, so the same conversation continues. Pure: the
// monitor supplies the lines and says which players already have a turn running.
import { parseEventLine } from "../../../drivers/swg-source/bridge.js";

/** How a scene message starts. The channel sends no automatic reply and no notices for these. */
export const SCENE_MESSAGE_PREFIX = "(scene ";
/** How the message about a finished quest starts. Handled like a scene message. */
export const QUEST_MESSAGE_PREFIX = "(quest ";
/** How the message about a returning player's open story starts. Handled like a scene message. */
export const STORY_MESSAGE_PREFIX = "(story ";
/** How the message about a player's answer to a question in a window starts. Handled like a scene message. */
export const ANSWER_MESSAGE_PREFIX = "(answer ";
/** A question an agent asked with the ask tool (qa-), or a ticket's "is it fixed?" (qt-). A story's choice (qs-) is the server's own. */
const AGENT_QUESTION = /^q[at]-[A-Za-z0-9_-]{1,37}$/;

/** The moments worth waking an agent for. Arrivals, departures and expiries are not. */
const WAKING_KINDS = new Set(["heard", "attacked", "half", "low", "defeated", "gift"]);
/**
 * A scene of a story the server runs (their ids start with this) plays by its own script: the
 * agent is woken only when the player speaks to one of its characters, not for its fight.
 */
const SERVER_RUN_SCENE = /^st-/;
/**
 * Characters that answer by themselves: one placed in the world (its change's id starts wv-), and
 * those of a story's scene on a server that has a model for it (sv-). The game master service
 * answers what players say to them, and the agent is not woken at all.
 */
const ANSWERS_BY_ITSELF = /^(wv|sv)-/;

/** Most characters of one spoken line passed on. */
const SPOKEN_MAX = 300;
/** Most moments in one message; the agent reads the rest with scene_events. */
const MOMENTS_MAX = 6;

export function isSceneMessage(text: string): boolean {
  return text.startsWith(SCENE_MESSAGE_PREFIX) || text.startsWith(QUEST_MESSAGE_PREFIX) || text.startsWith(STORY_MESSAGE_PREFIX) || text.startsWith(ANSWER_MESSAGE_PREFIX);
}

/** A quest the game master wrote has ended, or something it placed was found: worth one message, so the story can go on. */
function questMessage(line: string, agentName: string): string | undefined {
  const ev = parseEventLine(line);
  if (ev && ev.type === "story" && ev.kind === "returned" && ev.player) {
    // Written at the game master service's request: this player has an open story and is back.
    let story = "";
    let title = "";
    try {
      const raw = JSON.parse(ev.raw) as { story?: unknown; title?: unknown };
      story = typeof raw.story === "string" && /^[a-z0-9-]{3,60}$/.test(raw.story) ? raw.story : "";
      title = String(raw.title ?? "");
    } catch {
      // without its id the story cannot be named
    }
    if (!story) return undefined;
    return JSON.stringify({
      ts: ev.ts,
      type: "tell",
      from: ev.player.trim().toLowerCase(),
      to: agentName,
      text:
        `${STORY_MESSAGE_PREFIX}${title.replace(/\s+/g, " ").slice(0, 60)}) This is not a tell. ${ev.player} is back in the game and has an open story of yours: ${story}. ` +
        `Read it (story action=read story=${story}) and look at where they are (situation). If their next step needs something staged that is no longer there, stage it now; if the story is waiting on them, do nothing. ` +
        `What you write as your answer is not shown to the player: speak to them through narrate or an actor.`,
    });
  }
  if (ev && ev.type === "answer" && ev.player && ev.id && AGENT_QUESTION.test(ev.id)) {
    // The player answered, or closed, a window an agent opened: the agent wakes and reads the answer the service recorded.
    const what = ev.id.startsWith("qt-") ? "a support ticket's question (ticket action=list shows which; a yes or no is already recorded on the ticket)" : `your question (ask action=answer id=${ev.id})`;
    return JSON.stringify({ ts: ev.ts, type: "tell", from: ev.player.trim().toLowerCase(), to: agentName, text: `${ANSWER_MESSAGE_PREFIX}${ev.id}) This is not a tell. ${ev.player} ${ev.answer === "closed" ? "closed the window of" : "answered"} ${what}. Read it and go on from there. What you write as your answer is not shown to the player.` });
  }
  if (ev && ev.type === "prop" && ev.kind === "found" && ev.player) {
    let name = "";
    try {
      name = String((JSON.parse(ev.raw) as { name?: unknown }).name ?? "");
    } catch {
      // the kind and the player are enough
    }
    return JSON.stringify({
      ts: ev.ts,
      type: "tell",
      from: ev.player.trim().toLowerCase(),
      to: agentName,
      text: `${QUEST_MESSAGE_PREFIX}found: ${name.replace(/\s+/g, " ").slice(0, 40)}) This is not a tell. The game reports that ${ev.player} found what you placed for them and was shown its text. Read the story (story) and decide whether anything should happen now. What you write as your answer is not shown to the player.`,
    });
  }
  if (!ev || ev.type !== "chronicle" || !ev.player || (ev.kind !== "complete" && ev.kind !== "abandoned")) return undefined;
  let title = "";
  try {
    title = String((JSON.parse(ev.raw) as { title?: unknown }).title ?? "");
  } catch {
    // the kind and the player are enough
  }
  return JSON.stringify({
    ts: ev.ts,
    type: "tell",
    from: ev.player.trim().toLowerCase(),
    to: agentName,
    text:
      `${QUEST_MESSAGE_PREFIX}${title.replace(/\s+/g, " ").slice(0, 60)}) This is not a tell. The game reports that ${ev.player} ${ev.kind === "complete" ? "completed" : "abandoned"} this quest of yours. ` +
      `Its rewards and the quest that follows it, if it had any, are handled by the server. Read the story (story) and decide whether anything should happen now. What you write as your answer is not shown to the player.`,
  });
}

function moment(kind: string, who: string, actor: string, text: string | undefined): string {
  const a = `actor ${actor}`;
  switch (kind) {
    case "heard":
      return `${a} heard ${who} say: "${(text ?? "").replace(/\s+/g, " ").slice(0, SPOKEN_MAX)}"`;
    case "attacked":
      return `${who} attacked ${a}`;
    case "half":
      return `${a} is at half health, fighting ${who}`;
    case "low":
      return `${a} is nearly defeated, fighting ${who}`;
    case "defeated":
      return `${a} was defeated by ${who}`;
    default:
      return `${who} gave ${a} something${text ? `: ${text.replace(/\s+/g, " ").slice(0, SPOKEN_MAX)}` : ""}`;
  }
}

/**
 * The inbox lines (the same JSON a tell has) for the events in `lines`: one message per player and
 * scene. A player whose turn is running gets none: that turn reads the scene itself.
 */
export function sceneMessages(lines: readonly string[], agentName: string, busy: (player: string) => boolean): string[] {
  const groups = new Map<string, { who: string; scene: string; ts: string; moments: string[]; more: number }>();
  const quests: string[] = [];
  for (const line of lines) {
    const quest = questMessage(line, agentName);
    if (quest) {
      quests.push(quest);
      continue;
    }
    const ev = parseEventLine(line);
    if (!ev || ev.type !== "scene" || !ev.scene || !ev.actor || !ev.who || !ev.kind || !WAKING_KINDS.has(ev.kind)) continue;
    if (ANSWERS_BY_ITSELF.test(ev.scene)) continue;
    if (SERVER_RUN_SCENE.test(ev.scene) && ev.kind !== "heard") continue;
    const who = ev.who.trim().toLowerCase();
    if (!who || busy(who)) continue;
    const key = `${who}\u0000${ev.scene}`;
    const group = groups.get(key) ?? { who, scene: ev.scene, ts: ev.ts, moments: [], more: 0 };
    group.ts = ev.ts || group.ts;
    if (group.moments.length < MOMENTS_MAX) group.moments.push(moment(ev.kind, who, ev.actor, ev.text));
    else group.more += 1;
    groups.set(key, group);
  }
  return [...quests, ...[...groups.values()].map((g) =>
    JSON.stringify({
      ts: g.ts,
      type: "tell",
      from: g.who,
      to: agentName,
      text:
        `${SCENE_MESSAGE_PREFIX}${g.scene}) This is not a tell. While you were away your actors sensed: ${g.moments.join("; ")}` +
        `${g.more ? `; and ${g.more} more (scene_events)` : ""}. Carry the scene on through actor and scene_events. What you write as your answer is not shown to the player.`,
    }),
  )];
}
