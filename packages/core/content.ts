/**
 * Content: what people and the AI write about the world for in-game agents to
 * use (the setting, themes, server events, cast, places, templates). The same
 * checks apply whoever writes it: an agent's draft tool, or the web application.
 */
import { ArcProblem, checkAudience, checkOutcomes, checkPhases } from "./arc.js";
import { checkSchedule } from "./schedule.js";
import { checkWhen, WhenProblem, type Window } from "./when.js";
import { checkPlan, PlanProblem } from "./plan.js";
import { located, type Located } from "./located.js";
import { checkPattern, hasPattern } from "./pattern.js";
import { checkHoliday, HolidayProblem } from "./holidays.js";
import { checkHeadline, NewsProblem } from "./news.js";
import { AttendanceProblem, checkAttendance } from "./attendance.js";
import { strayFields, strayRefusal } from "./kind-fields.js";
import { appliesWords, checkScope, namesWho, ScopeProblem, whereLabel, type Scope } from "./scope.js";
import { WORLD_COORDINATE_MAX, WORLD_PLANET } from "./world.js";
import { CONTENT_ID, CONTENT_KINDS, CONTENT_SUMMARY_MAX, CONTENT_TEXT_MAX, CONTENT_TITLE_MAX, isRetired, type Content, type ContentKind, type LiveKind } from "./store.js";

export const CONTENT_DATA_MAX = 8000;
/** A playable story carries every line of its scenes: it may be longer. */
export const STORY_DATA_MAX = 60000;
// How far ahead an approved server event is announced before it starts: when.ts, where its time is read.
export { EVENT_LOOKAHEAD_MS } from "./when.js";

/**
 * What each kind is for, as agents and people are told. A setting and a theme are told by one rule (#482, D5): the
 * summary with every `situation` on its planets, the whole text in `lore` and to a character that answers by itself.
 */
export const CONTENT_KIND_HELP: Readonly<Record<LiveKind, string>> = {
  setting: "what is always true of this server's world: its summary is told with every situation on its planets, its whole text in lore and to a character that answers by itself",
  theme: "a tone or subject that is true now: told only while it is in force (its dates, each year, during an event, with or after an arc, until a fact of the game; no time: always), and then told as a setting is; colours every story",
  event: "something happening to the whole server, with dates",
  cast: "a recurring character: name, voice, what they want and know",
  place: "a named spot with coordinates; data: planet, x, z",
  story: "a complete, playable story: data.quests lists its quests and their steps (message, go, hunt, find, scene); started for a character once approved",
  arc: "a story for the whole server in phases over days or weeks; data.phases lists them",
};

/**
 * Why an entry of a retired kind is not saved, copied or moved out of archived (#482, #529): one sentence,
 * the same everywhere. It names the kind and what to write instead.
 */
export const retiredRefusal = (kind: string): string =>
  `a ${kind.replace(/_/g, " ")} is a retired kind: write a playable story (kind story), or copy an approved one, instead`;

/**
 * Whether the configuration's one line `setting` is told (#482, D1): only while the lore holds no approved setting for
 * everywhere, so that the setting lives in one place. `lore`: the entries of the lore, in any states (only those in
 * canon count). A setting for some planets does not take its place: it says nothing of the rest.
 */
export function configSettingTold(lore: readonly Content[]): boolean {
  return !lore.some((c) => c.kind === "setting" && (c.state === "approved" || c.state === "active") && !c.scope?.planets.length);
}

export class ContentProblem extends Error {
  constructor(
    message: string,
    /** Each problem with the part of a story or an arc it is about (#590); none when the sentence is the whole of it. */
    readonly located: Located[] = [],
  ) {
    super(message);
  }
}

/**
 * A field in `data` that the entry's kind does not have (#494). It is the last thing checkContent asks, and the one
 * refusal that says nothing against the entry's other fields: `without` is the data with those keys left out, so a
 * check that reports (checkDraft) can go on with the rest and hide nothing behind it. Nothing is saved from it.
 */
export class StrayProblem extends ContentProblem {
  constructor(
    message: string,
    readonly without: Record<string, unknown>,
  ) {
    super(message);
  }
}

export type ContentInput = Omit<Content, "state" | "created" | "updated" | "version" | "author">;

function line(value: unknown, what: string, max: number, required = true): string {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ContentProblem(`${what} is required`);
    return "";
  }
  if (typeof value !== "string" || /[\r\n]/.test(value) || value.trim().length > max || !value.trim()) throw new ContentProblem(`${what}: one line of 1 to ${max} characters`);
  return value.trim();
}

function when(value: unknown, what: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const t = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(t)) throw new ContentProblem(`${what}: a date and time such as 2026-12-19T18:00:00Z`);
  return new Date(t).toISOString();
}

/**
 * Check what was sent and put it in the store's shape. `id` is used as given; the caller makes one for new content.
 * `data` holds the fields of the entry's kind and no other (KIND_DATA_FIELDS, kind-fields.ts): a key that is not one is refused by name.
 * `ground`: this game's ground planets, which "who and where" (`raw.scope`) may name; undefined, no planet can be named.
 */
export function checkContent(raw: Record<string, unknown>, id: string, ground?: readonly string[]): ContentInput {
  if (!CONTENT_ID.test(id)) throw new ContentProblem("id: lower-case letters, digits and -, 3 to 60 characters");
  if (typeof raw.kind === "string" && isRetired(raw.kind)) throw new ContentProblem(retiredRefusal(raw.kind));
  if (typeof raw.kind !== "string" || !(CONTENT_KINDS as readonly string[]).includes(raw.kind)) throw new ContentProblem(`kind must be one of ${CONTENT_KINDS.join(", ")}`);
  const kind = raw.kind as LiveKind;
  const title = line(raw.title, "title", CONTENT_TITLE_MAX);
  const summary = line(raw.summary, "summary (one or two sentences an agent can skim)", CONTENT_SUMMARY_MAX);
  if (typeof raw.text !== "string" || !raw.text.trim() || raw.text.trim().length > CONTENT_TEXT_MAX) throw new ContentProblem(`text: the content itself, 1 to ${CONTENT_TEXT_MAX} characters`);
  let data = "{}";
  if (raw.data !== undefined && raw.data !== null && raw.data !== "") {
    const value = typeof raw.data === "string" ? safeParse(raw.data) : raw.data;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ContentProblem("data: an object of structured fields for this kind");
    data = JSON.stringify(value);
    const most = kind === "story" ? STORY_DATA_MAX : CONTENT_DATA_MAX;
    if (data.length > most) throw new ContentProblem(`data is longer than ${most} characters`);
  }
  const starts = when(raw.starts, "starts");
  const ends = when(raw.ends, "ends");
  if (starts && ends && starts > ends) throw new ContentProblem("ends is before starts");
  if (kind === "event" && !starts) throw new ContentProblem("a server event needs starts (when it begins)");
  let scope: Scope | undefined;
  try {
    scope = checkScope(kind, raw.scope, ground);
  } catch (e) {
    if (e instanceof ScopeProblem) throw new ContentProblem(e.message);
    throw e;
  }
  if (kind === "event") {
    try {
      // a game's shipped holiday, started on starts and stopped on ends (holidays.ts)
      const holiday = checkHoliday(JSON.parse(data));
      if (holiday && !ends) throw new ContentProblem("a server event that names a holiday needs ends: the holiday is stopped then");
      // the game starts its holidays on every planet at once: one is never a planet's alone
      if (holiday && scope?.planets.length) throw new ContentProblem('a server event that names a holiday applies everywhere: the game\'s holidays run on every planet. Leave "where it applies" empty');
      // and for every character: a side or levels would be told to agents and held by nothing in the game
      if (holiday && namesWho(scope)) throw new ContentProblem("a server event that names a holiday is for everyone: the game's holidays run for every character. Leave its sides and levels empty");
      // an event that counts attendance (#325): its herald, its rule and the one token every attendee gets
      const attendance = checkAttendance(JSON.parse(data), holiday, ends);
      if (attendance && scope?.planets.length && !scope.planets.includes(attendance.herald.planet ?? "")) throw new ContentProblem(`attendance.herald: the herald stands on ${attendance.herald.planet}, outside where the event applies (${scope.planets.join(", ")})`);
      // the herald counts whoever stands by it, and everyone it counted is paid: the service could not hold a side or levels there
      if (attendance && namesWho(scope)) throw new ContentProblem("a server event that counts attendance is for everyone: its herald counts every character who comes, and each is paid. Leave its sides and levels empty, or take the attendance out");
      // its time, in the words every timed kind shares (when.ts): its dates, and every year. A word it does not take is refused
      checkWhen("event", JSON.parse(data), starts, ends);
    } catch (e) {
      if (e instanceof HolidayProblem || e instanceof AttendanceProblem || e instanceof WhenProblem) throw new ContentProblem(e.message);
      throw e;
    }
  }
  if (kind === "theme") {
    try {
      // its time (#486), in the words every timed kind shares (when.ts): its dates and its schedule. No time: always
      checkWhen("theme", JSON.parse(data), starts, ends);
      // what the news says when it turns: one line each, held to a headline's length
      checkTurnHeadlines(JSON.parse(data));
    } catch (e) {
      if (e instanceof WhenProblem || e instanceof NewsProblem) throw new ContentProblem(e.message);
      throw e;
    }
  }
  if (kind === "arc") {
    try {
      // a pattern has slots where a resource type, its planet and its place will be: it is checked filled with sample values.
      // It runs never, so it has no schedule: each draft it writes gets one, if any, from the person who approves it
      if (hasPattern(JSON.parse(data))) {
        checkPattern(JSON.parse(data));
        if ((JSON.parse(data) as { schedule?: unknown }).schedule !== undefined || starts || ends) throw new ArcProblem("a pattern has no schedule and no dates: it is never started itself. Give its drafts one when you approve them");
      } else {
        const phases = checkPhases(JSON.parse(data));
        checkOutcomes(JSON.parse(data), phases);
        checkSchedule(JSON.parse(data), starts, ends, phases);
        checkAudience(JSON.parse(data));
      }
    } catch (e) {
      if (e instanceof ArcProblem) throw new ContentProblem(e.message, [located(e.message, e.at)]);
      throw e;
    }
  }
  if (kind === "story") {
    try {
      // stored as checked: defaults filled in, numbers as numbers
      data = JSON.stringify(checkPlan(JSON.parse(data)));
    } catch (e) {
      if (e instanceof PlanProblem) throw new ContentProblem(`the story is not complete. ${e.message}`, e.located);
      throw e;
    }
  }
  if (kind === "place") {
    // A place is a spot on a planet: one that is off the map helps nobody.
    const spot = JSON.parse(data) as { planet?: unknown; x?: unknown; z?: unknown };
    const on = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= -WORLD_COORDINATE_MAX && v <= WORLD_COORDINATE_MAX;
    if (typeof spot.planet !== "string" || !WORLD_PLANET.test(spot.planet) || !on(spot.x) || !on(spot.z)) {
      throw new ContentProblem(`a place needs data: planet (such as corellia), and x and z from -${WORLD_COORDINATE_MAX} to ${WORLD_COORDINATE_MAX}, looked up in the game (catalog kind=place)`);
    }
  }
  // A field the kind does not have (#494): nothing reads it, and a mistyped one would read as "not set". Asked last, so
  // that what is wrong with a field the kind does have is said first. A story's own fields are checkPlan's, above.
  if (kind !== "story") {
    const held = JSON.parse(data) as Record<string, unknown>;
    const stray = strayFields(kind, held);
    if (stray.length) throw new StrayProblem(strayRefusal(kind, stray), Object.fromEntries(Object.entries(held).filter(([key]) => !stray.includes(key))));
  }
  return { id, kind, title, summary, text: raw.text.trim(), data, starts, ends, ...(scope ? { scope } : {}) };
}

/** The two lines of a theme's `data.headlines`, as the news would print them; a key that is neither is refused. Throws NewsProblem. */
export function checkTurnHeadlines(data: unknown): { begins?: string; ends?: string } {
  const given = (data as { headlines?: unknown } | null)?.headlines;
  if (given === undefined || given === null) return {};
  if (typeof given !== "object" || Array.isArray(given)) throw new NewsProblem("headlines: {begins, ends}: what the news says when the theme comes into force and when it goes out of it");
  const out: { begins?: string; ends?: string } = {};
  for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
    if (key !== "begins" && key !== "ends") throw new NewsProblem(`headlines.${key.slice(0, 40)}: a theme's headlines are begins and ends`);
    if (value === undefined || value === null || value === "") continue;
    try {
      out[key] = checkHeadline(value);
    } catch (e) {
      throw new NewsProblem(`headlines.${key}: ${e instanceof NewsProblem ? e.message.replace(/^text: /, "") : String(e)}`);
    }
  }
  return out;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ContentProblem("data is not valid JSON");
  }
}

/**
 * One line for an entry. `window`: the window of its dates the line is about (when.ts), for an event that comes
 * back every year, whose own dates are its first year's.
 */
export function formatContentLine(c: Content, window?: Window): string {
  const dates = datesLabel(c, window);
  return `${c.id}  [${c.kind}] ${c.title}${dates}${whereLabel(c)}: ${c.summary}`;
}

/** An entry's dates as a line gives them: " (2026-12-20T18:00Z to 2027-01-06T18:00Z)", with ", every year" when they come back. */
export function datesLabel(c: Pick<Content, "kind" | "starts" | "ends" | "data">, window?: Window): string {
  const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());
  const starts = iso(window?.from) ?? c.starts;
  const ends = window ? iso(window.to) : c.ends;
  if (!starts) return "";
  return ` (${starts.slice(0, 16)}Z${ends ? ` to ${ends.slice(0, 16)}Z` : ""}${(c.kind === "event" || c.kind === "theme") && repeats(c) ? ", every year" : ""})`;
}

/** Whether an entry's schedule says it comes back every year. Unreadable data: no. */
export function repeats(c: Pick<Content, "data">): boolean {
  try {
    return (JSON.parse(c.data || "{}") as { schedule?: { repeat?: unknown } }).schedule?.repeat === "yearly";
  } catch {
    return false;
  }
}

export function formatContentFull(c: Content): string {
  return [
    `${c.id}  [${c.kind}, ${c.state}, version ${c.version}, written by ${c.author}] ${c.title}`,
    c.starts ? `runs ${c.starts}${c.ends ? ` to ${c.ends}` : ""}${(c.kind === "event" || c.kind === "theme") && repeats(c) ? ", and again every year" : ""}` : undefined,
    appliesWords(c),
    c.summary,
    "",
    c.text,
    c.data && c.data !== "{}" ? `\nDATA\n${c.data}` : undefined,
  ]
    .filter((l) => l !== undefined)
    .join("\n");
}
