/**
 * A placed character that answers by itself.
 *
 * A world change of kind `npc` can say `answers`. The game then reports what players say near the
 * character, as it does for one that `listens`; but no agent is woken. This server asks a model for
 * the one line the character says back (the Studio service holds the models and their keys) and has
 * the character say it.
 *
 *   player speaks → the game writes `heard` → the event intake → heard() here
 *     → who the character is (its cast entry), what it knows, what everyone in its galaxy knows (the approved setting and
 *       themes for its planet), what happened here (arcs that ended), what is true now (the arc's phase, the planet's
 *       news as a NewsNet terminal shows it), what was said
 *     → the Studio's model answers one line, or nothing → the character says it
 *
 * The model is given no tools. All it can do is have this one character speak.
 *
 * What a character knows is a list of short facts: a cast entry's detail `knows`, and every line
 * after the first of a world change's `about` (the first line says who it is). What everyone knows and what happened
 * here are read for its planet by rule (packages/core/voice-world.ts). The model is told that what happens on this
 * server it knows only from its own blocks, and to say so in character otherwise. Whether a model keeps to that is
 * tried from the Settings page (the Studio's exam, apps/studio/src/studio/exam.py).
 */
import { phasesOf, type ResourceFacts } from "../../packages/core/arc.js";
import { inForceOf, themesNow } from "../../packages/core/themes.js";
import type { WriteNews } from "../../packages/core/news.js";
import { CANON_STATES, type Store } from "../../packages/core/store.js";
import { everyoneKnows, happenedHere, PAST_KEY, pastOf, type Ended } from "../../packages/core/voice-world.js";
import { ANSWERS_ID, type WorldSpec } from "../../packages/core/world.js";
import { forGameChat, type AgentEvent } from "./bridge.js";

/** How much of a conversation the model is given: the last lines, not older than this. */
export const VOICE_HISTORY_MAX = 12;
export const VOICE_HISTORY_MS = 30 * 60_000;
/** One character answers at most this often in an hour: a ceiling on what a crowd can spend. */
export const VOICE_HOURLY_MAX = 120;
/** What the `unanswered` event of a character that reached that ceiling says. The Now page's warning is found by it. */
export const VOICE_CEILING_TEXT = `it has answered ${VOICE_HOURLY_MAX} times this hour and says no more until the hour is over`;

/** A character that answers by itself and reached its hourly ceiling within the last hour. */
export interface VoiceCeiling {
  /** The world change (or the scene) the character belongs to. */
  scene: string;
  /** Its name, when it is a placed character that is still known. */
  character?: string;
  ts: string;
}

/**
 * The characters that reached their hourly ceiling in the last hour, newest first, one line each.
 * Read from the game log, where the service records it as an `unanswered` event.
 */
export async function voiceCeilings(store: Store, nowMs: number): Promise<VoiceCeiling[]> {
  const since = new Date(nowMs - 3_600_000).toISOString();
  const seen = new Map<string, VoiceCeiling>();
  for (const e of await store.events({ type: "scene", since, limit: 1000 })) {
    if (e.kind !== "unanswered" || !e.scene || seen.has(e.scene) || !e.raw.includes(VOICE_CEILING_TEXT)) continue;
    let character: string | undefined;
    try {
      const held = await store.getWorldChange(e.scene);
      const spec = held ? (JSON.parse(held.spec) as WorldSpec) : undefined;
      character = spec?.name ?? (spec?.cast ? (await store.getContent(spec.cast))?.title : undefined);
    } catch {
      character = undefined;
    }
    seen.set(e.scene, { scene: e.scene, ...(character ? { character } : {}), ts: e.ts });
  }
  return [...seen.values()];
}

/** A line that arrives later than this is not worth saying. */
export const VOICE_TIMEOUT_MS = 25_000;
/** The game's limit for a spoken line. */
const LINE_MAX = 400;
/** How many facts a character is given, and how long one may be: the Studio takes no more. */
export const VOICE_KNOWS_MAX = 20;
export const VOICE_FACT_MAX = 300;

export interface VoiceAsk {
  character: string;
  about: string;
  /** What it knows, one short fact each. Beyond these, and who it is and what is true now, it says it does not know. */
  knows: string[];
  world: string;
  /** What any ordinary person of this galaxy knows where it stands: the approved setting and themes. Empty: none applies. */
  everyone: string;
  /** What happened here: the arcs that ended on its planet lately, one a line. */
  past: string;
  place: string;
  player: string;
  text: string;
  said: Array<{ who: string; text: string }>;
}

export interface VoiceAnswer {
  /** Empty: the character says nothing. */
  line: string;
  seconds: number;
  model: string;
}

export type AskVoice = (ask: VoiceAsk, signal?: AbortSignal) => Promise<VoiceAnswer>;

/** Asks the Studio service (POST <url>, the token both services share). */
export function askOver(url: string, token: string | undefined): AskVoice {
  return async (ask, signal) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(ask),
      signal,
    });
    const body = (await response.json().catch(() => undefined)) as { line?: unknown; seconds?: unknown; model?: unknown; detail?: unknown } | undefined;
    if (!response.ok) throw new Error(typeof body?.detail === "string" ? body.detail : `the Studio service answered ${response.status}`);
    if (typeof body?.line !== "string") throw new Error("the Studio service's answer has no line");
    return { line: body.line, seconds: Number(body.seconds) || 0, model: typeof body.model === "string" ? body.model : "" };
  };
}

export interface VoiceDeps {
  store: () => Promise<Store>;
  now: () => number;
  ask: AskVoice;
  /** The news on a planet as lines of text, newest first; empty when there is none. Unset: the character is told no news. */
  news?: (planet: string | undefined) => Promise<string>;
  /** What the resource report says of a planet's ground and market, as lines, with the types a player named in `asked`. Unset: the character is told nothing of it. */
  resources?: (planet: string, asked: string) => Promise<string[]>;
  /** The resource report's newest reading, for a theme that is out of force when a fact of the game is true (#486). Unset: such a theme is not in force. */
  resourceFacts?: () => Promise<ResourceFacts | undefined>;
  /** Have the character say the line to whoever spoke. Not ok, with why in a person's words, when the game would not say it. */
  say: (actor: string, text: string, player: string) => Promise<{ ok: true } | { ok: false; why: string }>;
}

interface Said {
  t: number;
  who: string;
  text: string;
  /** A line the model wrote that the game would not say (#446): why, in a person's words. Never given to the model as said. */
  unsaid?: string;
}

/** Why the game would not say a character's line, for a person: the bridge's refusal of `actor do=say`. */
export function unsaidWhy(message: string, player: string): string {
  if (/target is not an online player/.test(message)) return `${player} is not online`;
  return `the game refused it: ${message.replace(/^the bridge refused actor:\s*/, "").slice(0, 200)}`;
}

/**
 * The details a cast entry was saved with before a save refused a field its kind does not have (#494), as lines
 * ("owes: a smuggler"): such an entry is still read, so its character still knows them. A save takes no new one;
 * what a character knows is `knows`. The creature and its bearing are not about who it is.
 */
function details(data: string): string {
  try {
    const value = JSON.parse(data) as Record<string, unknown>;
    return Object.entries(value)
      .filter(([key, held]) => key !== "mobile" && key !== "mood" && (typeof held === "string" || typeof held === "number" || typeof held === "boolean"))
      .map(([key, held]) => `${key}: ${String(held)}`)
      .join("\n");
  } catch {
    return "";
  }
}

/** A list of facts as the Studio takes it: each one line, none empty, not too long and not too many. */
export function facts(list: readonly unknown[]): string[] {
  return list
    .filter((fact): fact is string => typeof fact === "string")
    .map((fact) => fact.replace(/^\s*[-*•]\s+/, "").replace(/\s+/g, " ").trim().slice(0, VOICE_FACT_MAX))
    .filter(Boolean)
    .slice(0, VOICE_KNOWS_MAX);
}

/** What a cast entry says its character knows: the detail `knows`, a list of short facts. */
export function knowsOf(data: string): string[] {
  try {
    const held = (JSON.parse(data) as { knows?: unknown }).knows;
    return Array.isArray(held) ? facts(held) : [];
  } catch {
    return [];
  }
}

/** A world change's `about`: its first line says who the character is, and each line after it is one thing it knows. */
export function aboutParts(about: string | undefined): { who: string; knows: string[] } {
  const lines = (about ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return { who: lines[0] ?? "", knows: facts(lines.slice(1)) };
}

/** One spoken line the game takes: one line, printable, not too long. */
export function spoken(line: string): string {
  return forGameChat(line)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LINE_MAX);
}

/** Who a character is, when the caller knows (a character of a story's scene). A placed character's is read from its world change. */
export interface VoicePart {
  character: string;
  about: string;
  /** What it knows. Unset: nothing beyond who it is and what is true now. */
  knows?: string[];
  world: string;
  place: string;
  /** The ground planet it stands on: what everyone knows, the news and what happened here are read for it. */
  planet?: string;
  /**
   * A character of a rehearsed draft (#334): its lines are said as in a run, recorded in the game log as kind
   * `rehearsal` (left out of its counts), and kept in memory for the rehearsal's conversation only: never saved.
   */
  rehearsal?: boolean;
}

export interface Voice {
  /** A `heard` event of a character that answers by itself. Never throws; returns when the answer was said or given up. */
  heard(ev: AgentEvent): Promise<void>;
  /** The same for a character the caller describes: a character of a scene the server runs. The conversation is kept under the event's scene. */
  heardAs(ev: AgentEvent, part: VoicePart): Promise<void>;
  /** What was said with a character lately, oldest first. */
  said(change: string): Promise<Said[]>;
}

/** The game reports a first name in lower case; a model reads and writes names better as they are spelled. */
const named = (who: string) => who.charAt(0).toUpperCase() + who.slice(1);

export function createVoice(d: VoiceDeps): Voice {
  const loaded = new Map<string, Promise<Said[]>>();
  const busy = new Set<string>();
  const waiting = new Map<string, AgentEvent>();
  const answers = new Map<string, number[]>();
  const capped = new Map<string, number>();

  /** A conversation is kept in memory and saved after each line, so a restart of this server does not forget it. */
  function history(change: string): Promise<Said[]> {
    let lines = loaded.get(change);
    if (!lines) {
      lines = (async () => {
        try {
          const saved = await (await d.store()).kvGet(`voice:${change}`);
          const list: unknown = saved ? JSON.parse(saved) : [];
          return Array.isArray(list) ? (list as Said[]).filter((l) => typeof l?.t === "number" && typeof l.who === "string" && typeof l.text === "string") : [];
        } catch {
          return [];
        }
      })();
      loaded.set(change, lines);
    }
    return lines;
  }

  /** `save`: false for a rehearsal (#334): the conversation is held in memory for the rehearsal and never written. */
  async function remember(change: string, who: string, text: string, save = true, unsaid?: string): Promise<void> {
    const lines = await history(change);
    const now = d.now();
    lines.push({ t: now, who, text, ...(unsaid ? { unsaid } : {}) });
    // in place: every caller holds this same list
    const kept = lines.filter((l) => l.t > now - VOICE_HISTORY_MS).slice(-VOICE_HISTORY_MAX * 2);
    lines.length = 0;
    lines.push(...kept);
    if (save) await (await d.store()).kvSet(`voice:${change}`, JSON.stringify(lines)).catch(() => undefined);
  }

  /**
   * The answer is stored with the game's events, so it shows wherever the heard line does. A rehearsal's (#334) is of
   * kind `rehearsal`, with what it would have been: marked so in the game log, and left out of its counts.
   */
  async function record(ev: AgentEvent, kind: "answered" | "unanswered", text: string, rehearsal = false, line?: string): Promise<void> {
    const ts = new Date(d.now()).toISOString();
    const stored = rehearsal ? "rehearsal" : kind;
    // `line`: what the model wrote and the game would not say (#446), kept so a person can read it
    const raw = JSON.stringify({ ts, type: "scene", scene: ev.scene, actor: ev.actor, kind: stored, ...(rehearsal ? { rehearsal: kind } : {}), who: ev.who, text, ...(line ? { line } : {}) });
    await (await d.store()).addEvents([{ ts, type: "scene", player: ev.who?.toLowerCase(), scene: ev.scene, actor: ev.actor, kind: stored, raw }]).catch(() => undefined);
  }

  /** Who a placed character is: its cast entry or its own description, and the arc's phase now. Undefined when it is not one that answers. */
  async function placed(change: string, asked = ""): Promise<VoicePart | undefined> {
    const store = await d.store();
    const held = await store.getWorldChange(change);
    if (!held || held.state !== "applied") return undefined;
    const spec = JSON.parse(held.spec) as WorldSpec;
    if (!spec.answers) return undefined;
    const cast = spec.cast ? await store.getContent(spec.cast) : undefined;
    const character = spec.name ?? cast?.title ?? spec.mobile?.replaceAll("_", " ") ?? "someone";
    const own = aboutParts(spec.about);
    const about = [cast ? [cast.summary, cast.text, details(cast.data)].filter(Boolean).join("\n") : "", own.who].filter(Boolean).join("\n");
    const knows = facts([...(cast ? knowsOf(cast.data) : []), ...own.knows]);
    let world = "";
    if (held.arc) {
      const arc = await store.getContent(held.arc);
      const run = await store.getArcRun(held.arc);
      const phase = arc && run ? phasesOf(arc)[run.phase] : undefined;
      if (arc) world = [`${arc.title}: ${arc.summary}`, phase ? `Now: ${phase.title}. ${phase.text}` : ""].filter(Boolean).join("\n");
    }
    // what anyone near a bazaar terminal can read: the types on this planet, and what is asked for them
    const ground = d.resources && spec.planet ? await d.resources(spec.planet, asked).catch(() => []) : [];
    if (ground.length) world = [world, ground.join("\n")].filter(Boolean).join("\n\n");
    return { character, about, knows, world, place: `on the planet ${spec.planet}`, planet: spec.planet };
  }

  /**
   * What a character on a planet knows like anyone there: what everyone in the galaxy knows (the approved setting and
   * themes in force that apply there), the news (the edition a NewsNet terminal there shows) and what happened here (arcs that
   * ended). Read for each line, so an approval or a headline counts from the next one. Never throws: what cannot be
   * read is left out.
   */
  async function common(planet: string | undefined): Promise<{ everyone: string; past: string; news: string }> {
    const store = await d.store();
    const everyone = await (async () => {
      // the settings, and the themes in force now (themes.ts): one that is off, out of its time or waiting is not known
      const themes = inForceOf(await themesNow(store, d.now(), d.resourceFacts ? await d.resourceFacts().catch(() => undefined) : undefined));
      const lore = [...(await store.listContent({ kind: "setting", states: CANON_STATES })), ...themes];
      return everyoneKnows(lore, planet);
    })().catch(() => "");
    const past = await (async () => {
      const kept = pastOf(await store.kvGet(PAST_KEY));
      if (!kept.count) return "";
      const since = d.now() - kept.days * 86_400_000;
      const ended: Ended[] = [];
      for (const run of await store.listArcRuns(["ended"])) {
        if (!run.ended || Date.parse(run.ended) < since) continue;
        const arc = await store.getContent(run.arc);
        if (arc) ended.push({ arc, run });
      }
      return happenedHere(ended, planet, d.now(), kept).join("\n");
    })().catch(() => "");
    const news = d.news ? await d.news(planet).catch(() => "") : "";
    return { everyone, past, news };
  }

  async function answer(ev: AgentEvent, given?: VoicePart): Promise<void> {
    const change = ev.scene as string;
    const part = given ?? (await placed(change, typeof ev.text === "string" ? ev.text : ""));
    if (!part) return;
    const { character, about } = part;
    const rehearsal = part.rehearsal === true;

    const now = d.now();
    const lately = (answers.get(change) ?? []).filter((t) => t > now - 3_600_000);
    answers.set(change, lately);
    if (lately.length >= VOICE_HOURLY_MAX) {
      if ((capped.get(change) ?? 0) < now - 3_600_000) {
        capped.set(change, now);
        await record(ev, "unanswered", VOICE_CEILING_TEXT);
      }
      return;
    }

    const lines = await history(change);
    // everything said lately but the line being answered (the last one this player said): what came after it too
    const upTo = lines.map((l) => l.who === ev.who && l.text === ev.text).lastIndexOf(true);
    // a line the game would not say was never heard: the model is not told it said it
    const said = lines.filter((l, i) => i !== upTo && !l.unsaid).slice(-VOICE_HISTORY_MAX).map((l) => ({ who: l.who, text: l.text }));

    const { everyone, past, news } = await common(part.planet);
    // what anyone there might have heard: the edition of the planet it stands on, for a placed character and a scene's alike
    const world = [part.world, news ? `The news here lately, which you have heard like anyone else:\n${news}` : ""].filter(Boolean).join("\n\n");

    let reply: VoiceAnswer;
    try {
      reply = await d.ask(
        { character, about: about.slice(0, 6000), knows: facts(part.knows ?? []), world: world.slice(0, 4000), everyone, past: past.slice(0, 1500), place: part.place, player: ev.who as string, text: (ev.text as string).slice(0, 500), said },
        AbortSignal.timeout(VOICE_TIMEOUT_MS),
      );
    } catch (e) {
      await record(ev, "unanswered", `no answer from the model: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`, rehearsal);
      return;
    }
    const line = spoken(reply.line);
    if (!line) {
      await record(ev, "unanswered", "it took the words as not meant for it and said nothing", rehearsal);
      return;
    }
    const by = `(${[reply.model, `${reply.seconds} s`].filter(Boolean).join(", ")})`;
    const told = await d.say(ev.actor as string, line, ev.who as string);
    if (!told.ok) {
      // #446: kept with why, where a person looks (the Game log, the World page), and never said later: a player who
      // comes back hears an answer to what they say then, not a stale one. It does not count towards the hourly ceiling.
      await remember(change, character, line, !rehearsal, told.why);
      await record(ev, "unanswered", `not said: ${told.why}`, rehearsal, `${line} ${by}`);
      return;
    }
    lately.push(d.now());
    await remember(change, character, line, !rehearsal);
    await record(ev, "answered", `${line} ${by}`, rehearsal);
  }

  const heardFor = (given?: VoicePart) =>
    async function heard(ev: AgentEvent): Promise<void> {
      if (ev.type !== "scene" || ev.kind !== "heard" || !ev.scene || !ev.actor || !ev.who || !ev.text?.trim()) return;
      if (!given && !ANSWERS_ID.test(ev.scene)) return;
      const change = ev.scene;
      ev = { ...ev, who: named(ev.who), text: ev.text.trim().slice(0, 500) };
      await remember(change, ev.who as string, ev.text as string, given?.rehearsal !== true);
      // One answer at a time for a character. Of what is said meanwhile, the last line is answered next; the model is given all of it.
      if (busy.has(change)) {
        waiting.set(change, ev);
        return;
      }
      busy.add(change);
      try {
        let next: AgentEvent | undefined = ev;
        while (next) {
          await answer(next, given).catch((e: unknown) => console.error(`[swg-gamemaster] a character's answer failed: ${e instanceof Error ? e.message : String(e)}`));
          next = waiting.get(change);
          waiting.delete(change);
        }
      } finally {
        busy.delete(change);
      }
    };

  return {
    heard: heardFor(),
    heardAs: (ev, part) => heardFor(part)(ev),
    async said(change) {
      const now = d.now();
      return (await history(change)).filter((l) => l.t > now - VOICE_HISTORY_MS);
    },
  };
}

/** Where a model writes the news again: the setting, else the voice's address with /news for /voice. Undefined when neither is there. */
export function newsUrlOf(s: { newsUrl?: string; voiceUrl?: string }): string | undefined {
  if (s.newsUrl) return s.newsUrl;
  return s.voiceUrl && /\/voice\/?$/.test(s.voiceUrl) ? s.voiceUrl.replace(/\/voice\/?$/, "/news") : undefined;
}

/** Asks the Studio service for a rule-made headline in a bulletin's voice (POST <url>, the token both services share). */
export function writeOver(url: string, token: string | undefined): WriteNews {
  return async (ask, signal) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(ask),
      signal: signal ?? AbortSignal.timeout(VOICE_TIMEOUT_MS * 4),
    });
    const body = (await response.json().catch(() => undefined)) as { text?: unknown; model?: unknown; detail?: unknown } | undefined;
    if (!response.ok) throw new Error(typeof body?.detail === "string" ? body.detail : `the Studio service answered ${response.status}`);
    if (typeof body?.text !== "string") throw new Error("the Studio service's answer has no text");
    return { text: body.text, model: typeof body.model === "string" ? body.model : "" };
  };
}
