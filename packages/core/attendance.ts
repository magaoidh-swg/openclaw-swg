/**
 * An event's attendance (issue #325): an event of the lore that asks for it places a herald, counts who was there by
 * its rule, and when it ends pays every account that attended the same token, once.
 *
 *   the event's data.attendance → checkAttendance (here) → the herald, a character that listens (world.ts), placed while
 *     the event is in force → its scene events near / left / heard, and each logout → presence intervals in the store
 *   → the account of each character, read once from the game's database (accountScript, read only), kept as a keyed hash
 *   → at the end: payees (here), one character for each account that attended → one payout each (arc = the event's id)
 *
 * The herald's near and left are the game's: `gm.gm_actor` makes a 16 m trigger volume and writes `near` on entering it
 * and `left` on leaving it, for players only. `heard` is speech the game delivers, 50 m for ordinary speech, not that
 * volume (docs/knowledge/ordinary-speech-is-heard-at-50-m.md).
 * The defaults are the research's on issue #325 (owner's question 4, recommended): ten minutes within reach, or the
 * herald's word said once.
 *
 * Pure: no I/O. drivers/swg-source/events.ts does the rest.
 */
import { createHmac } from "node:crypto";
import type { Holiday } from "./holidays.js";
import { HOLIDAYS } from "./holidays.js";
import type { Attendance } from "./store.js";
import { EVENT_TOKENS, gearTokenOf, tokenOf, type TokenKind } from "./tokens.js";
import { checkWorldSpec, WorldProblem, type WorldSpec } from "./world.js";

/** How far `near` and `left` reach, in metres: `NEAR_RANGE` of gm_actor.java. Not how far speech is heard (50 m for ordinary speech). */
export const HERALD_REACH_M = 16;
/** The default rule: this many minutes within reach of the herald. */
export const ATTENDANCE_MINUTES_DEFAULT = 10;
export const ATTENDANCE_MINUTES_MAX = 240;
export const ATTENDANCE_WORD = /^[A-Za-z][A-Za-z'-]{1,29}$/;
/** Most of one token an attendee is paid: the bridge's grant makes at most 50 objects in one call. */
export const EVENT_REWARD_COUNT_MAX = 50;
/** Most characters looked up in one read of the game's database. */
export const ACCOUNT_LOOKUP_MAX = 200;
/** A herald's world change id: `wh-` and eight characters. Its heard events wake no agent (wake.ts). */
export const HERALD_ID = /^wh-[a-z0-9]{8}$/;

export class AttendanceProblem extends Error {}

/**
 * The key an event's run, its attendance rows, its herald's world change and its payouts are kept under. An event
 * with one window: its own id, as always. An event that comes back every year (#495) has a run for each window, so
 * the key is its id and the year its window began in (`the-fete@2027`): last year's count stays as it was, and an
 * account is paid once a year. `@` is in no entry's id, so the two never meet.
 */
export const runKey = (event: string, yearly: boolean, windowFrom: number | undefined): string => (yearly && windowFrom !== undefined ? `${event}@${new Date(windowFrom).getUTCFullYear()}` : event);
/** The event a run's key belongs to, and the year of its window when the event comes back every year. */
export const eventOfRun = (key: string): string => key.split("@")[0] ?? key;
export const yearOfRun = (key: string): number | undefined => (/@([0-9]{4})$/.exec(key) ? Number(/@([0-9]{4})$/.exec(key)?.[1]) : undefined);

/** What an event pays every attendee: one of the game's tokens, the same for all. */
export interface EventReward {
  kind: TokenKind;
  name: string;
  count: number;
}

/** An event's attendance as its data holds it, checked. */
export interface AttendanceSpec {
  /** The herald: one character that listens and cannot be fought, placed while the event is in force. */
  herald: WorldSpec;
  /** Present for this many minutes within reach of the herald. */
  minutes: number;
  /** Or present by saying this word within the herald's earshot, once. */
  word?: string;
  reward: EventReward;
}

/** The rule an event's run fixed when it opened. */
export interface AttendanceRule {
  minutes: number;
  word?: string;
}

const objectOf = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** The reward, checked: one of the game's tokens or a gear token (refused or warned of by the ruleset: rewardVerdict). */
export function checkReward(raw: unknown, holiday: Holiday | undefined): EventReward {
  const r = objectOf(raw);
  const list = EVENT_TOKENS.map((t) => `${t.kind} ${t.name} (${t.label})`).join("; ");
  if (!r) throw new AttendanceProblem(`attendance.reward: {kind, name, count}, one of the game's tokens: ${list}`);
  const kind = r.kind;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (kind !== "badge" && kind !== "static_item") throw new AttendanceProblem(`attendance.reward kind: badge or static_item, naming one of the game's tokens: ${list}`);
  const token = tokenOf(kind, name);
  const gear = gearTokenOf(kind, name);
  if (!token && !gear) throw new AttendanceProblem(`attendance.reward: ${kind} ${name || "(no name)"} is not one of the game's tokens an event pays. One of: ${list}`);
  const rawCount = r.count === undefined || r.count === null || r.count === "" ? 1 : typeof r.count === "string" && /^\d+$/.test(r.count.trim()) ? Number(r.count) : r.count;
  if (typeof rawCount !== "number" || !Number.isInteger(rawCount) || rawCount < 1 || rawCount > EVENT_REWARD_COUNT_MAX) throw new AttendanceProblem(`attendance.reward count: how many each attendee gets, from 1 to ${EVENT_REWARD_COUNT_MAX}`);
  if (kind === "badge" && rawCount !== 1) throw new AttendanceProblem("attendance.reward count: a badge is held once, so its count is 1");
  if (token?.holiday && token.holiday !== holiday) {
    throw new AttendanceProblem(`attendance.reward: ${token.label} is ${HOLIDAYS[token.holiday]}'s currency, paid only while it runs. Name that holiday on the event (data.holiday = ${token.holiday}), or choose a badge`);
  }
  return { kind, name, count: rawCount };
}

/**
 * An event's attendance, checked; undefined when the event asks for none. An event that asks for it needs an end:
 * that is when it closes and pays.
 */
export function checkAttendance(data: unknown, holiday: Holiday | undefined, ends: string | undefined): AttendanceSpec | undefined {
  const raw = objectOf(data)?.attendance;
  if (raw === undefined || raw === null || raw === "") return undefined;
  const a = objectOf(raw);
  if (!a) throw new AttendanceProblem("attendance: {herald, minutes, word, reward}");
  for (const key of Object.keys(a)) if (!["herald", "minutes", "word", "reward"].includes(key)) throw new AttendanceProblem(`attendance.${key} is not a field of attendance: it has herald, minutes, word and reward`);
  if (!ends) throw new AttendanceProblem("an event that counts attendance needs ends: it closes and pays then");
  const h = objectOf(a.herald);
  if (!h) throw new AttendanceProblem("attendance.herald: {planet, x, z, mobile, name}: the character who counts who came, placed at the event's place");
  for (const key of Object.keys(h)) if (!["planet", "x", "z", "mobile", "cast", "name", "yaw", "mood", "onMap"].includes(key)) throw new AttendanceProblem(`attendance.herald.${key}: a herald has planet, x, z, mobile (or cast), name, yaw, mood and onMap; it always listens and cannot be fought`);
  let herald: WorldSpec;
  try {
    herald = checkWorldSpec({ ...h, kind: "npc", listens: true, attackable: false }, "attendance.herald");
  } catch (e) {
    if (e instanceof WorldProblem) throw new AttendanceProblem(e.message);
    throw e;
  }
  const minutesRaw = a.minutes === undefined || a.minutes === null || a.minutes === "" ? ATTENDANCE_MINUTES_DEFAULT : typeof a.minutes === "string" && /^\d+$/.test(a.minutes.trim()) ? Number(a.minutes) : a.minutes;
  if (typeof minutesRaw !== "number" || !Number.isInteger(minutesRaw) || minutesRaw < 1 || minutesRaw > ATTENDANCE_MINUTES_MAX) throw new AttendanceProblem(`attendance.minutes: how long within ${HERALD_REACH_M} m of the herald counts as present, from 1 to ${ATTENDANCE_MINUTES_MAX} (${ATTENDANCE_MINUTES_DEFAULT} by default)`);
  let word: string | undefined;
  if (a.word !== undefined && a.word !== null && a.word !== "") {
    if (typeof a.word !== "string" || !ATTENDANCE_WORD.test(a.word.trim())) throw new AttendanceProblem("attendance.word: one word of 2 to 30 letters a player says to the herald to be counted present, such as present");
    word = a.word.trim().toLowerCase();
  }
  return { herald, minutes: minutesRaw, ...(word ? { word } : {}), reward: checkReward(a.reward, holiday) };
}

/** The ruleset's word on a reward: a gear token is refused under Official, and warned of under the others. */
export function rewardVerdict(reward: Pick<EventReward, "kind" | "name">, ruleset: string): { refused?: string; warning?: string } {
  const gear = gearTokenOf(reward.kind, reward.name);
  if (!gear) return {};
  const why = `${reward.name} buys ${gear.buys} from the game's vendors: a reward that is power, not a keepsake`;
  return ruleset === "official" ? { refused: `${why}, so this server's ruleset (Official) refuses it as an event's reward. Choose a live-event badge, or a holiday's currency while its holiday runs` } : { warning: `${why}. Allowed by this server's ruleset; Official would refuse it` };
}

/** A reward as a person reads it: "1 × Live event badge (community)". */
export function rewardWords(r: EventReward): string {
  const label = tokenOf(r.kind, r.name)?.label ?? r.name;
  return `${r.count} × ${label}`;
}

// ---------------------------------------------------------------- presence

const ms = (iso: string | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** Seconds within reach up to `at`: the presences that closed, and the one still open. */
export function presentSeconds(a: Pick<Attendance, "seconds" | "since">, at: string): number {
  const open = a.since ? Math.max(0, (ms(at) - ms(a.since)) / 1000) : 0;
  return a.seconds + (Number.isFinite(open) ? open : 0);
}

/** Whether this character was present by the rule, up to `at`. */
export const attended = (a: Pick<Attendance, "seconds" | "since" | "said">, rule: AttendanceRule, at: string): boolean => (rule.word !== undefined && a.said) || presentSeconds(a, at) >= rule.minutes * 60;

/** The row with its open presence closed at `at` (never before it began). */
export function closePresence(a: Attendance, at: string): Attendance {
  if (!a.since) return a;
  const end = Math.max(ms(a.since), ms(at));
  const { since: _, ...rest } = a;
  return { ...rest, seconds: a.seconds + Math.max(0, (end - ms(a.since)) / 1000), last: new Date(end).toISOString() };
}

/** Whether a player's line said the herald's word, as a word of its own and in any case. */
export function saysWord(text: string | undefined, word: string | undefined): boolean {
  if (!text || !word) return false;
  return text
    .toLowerCase()
    .split(/[^a-z'-]+/)
    .includes(word.toLowerCase());
}

/**
 * Who is paid when an event closes: for each account, the one character of it that attended (the one longest within
 * reach, then the first seen), unless that account was already paid. `waiting`: characters that attended whose
 * account is not known yet; nothing is paid while any is.
 */
export function payees(rows: readonly Attendance[], rule: AttendanceRule, at: string): { pay: Attendance[]; waiting: Attendance[]; sameAccount: number } {
  const came = rows.filter((a) => attended(a, rule, at));
  const waiting = came.filter((a) => !a.account);
  const done = new Set(rows.filter((a) => a.paid && a.account).map((a) => a.account as string));
  const best = new Map<string, Attendance>();
  for (const a of came) {
    if (!a.account || done.has(a.account)) continue;
    const other = best.get(a.account);
    if (!other || presentSeconds(a, at) > presentSeconds(other, at) || (presentSeconds(a, at) === presentSeconds(other, at) && a.first < other.first)) best.set(a.account, a);
  }
  const sameAccount = came.filter((a) => a.account).length - new Set(came.flatMap((a) => (a.account ? [a.account] : []))).size;
  return { pay: [...best.values()], waiting, sameAccount };
}

// ---------------------------------------------------------------- accounts

/**
 * The account as the store keeps it: a keyed hash of the game's station id, so that two characters of one account are
 * told apart from two of different accounts and the id itself is never kept. The key is the service's own (events.ts).
 */
export const accountKey = (key: string, stationId: string): string => createHmac("sha256", key).update(`station:${stationId}`).digest("hex").slice(0, 24);

const OID = /^[1-9][0-9]{0,18}$/;

/**
 * A station id (an account) as the game's table `players` gives it: any integer. The game keeps it signed, and a live
 * server's are negative (#354): a pattern that took only digits dropped every row and paid nobody. Read it with this,
 * never with a pattern of its own.
 */
export const STATION_ID = "-?[0-9]{1,20}";

/**
 * The sqlplus script that reads the account of each of these characters from the game's own table `players`, read
 * only, ending with a line that says the answer is whole. Object ids that are not numbers are left out.
 */
export function accountScript(oids: readonly string[]): string {
  const ids = [...new Set(oids.filter((o) => OID.test(o)))].slice(0, ACCOUNT_LOOKUP_MAX);
  return [
    "set heading off feedback off pagesize 0 linesize 200 trimspool on trimout on tab off verify off",
    "whenever sqlerror exit 1",
    "set transaction read only;",
    ...(ids.length ? [`select 'A|' || to_char(p.character_object) || '|' || to_char(p.station_id) from players p where p.character_object in (${ids.join(", ")});`] : []),
    "select 'E|' from dual;",
    "rollback;",
    "exit",
    "",
  ].join("\n");
}

const ACCOUNT_ROW = new RegExp(`^A\\|([1-9][0-9]{0,18})\\|(${STATION_ID})$`);

/**
 * The rows of accountScript: each character's station id, by its object id. Throws when the answer was cut short, and
 * when a row of it could not be read: a character the game did answer for is never called unknown to its database.
 */
export function parseAccounts(out: string): Map<string, string> {
  const found = new Map<string, string>();
  let whole = false;
  let rows = 0;
  for (const line of out.split("\n").map((l) => l.trim())) {
    if (line === "E|") whole = true;
    if (!line.startsWith("A|")) continue;
    rows += 1;
    const m = ACCOUNT_ROW.exec(line);
    if (m?.[1] && m[2]) found.set(m[1], m[2]);
  }
  // the answer itself is never quoted: it holds the station ids
  if (!whole) throw new Error(`the answer about characters' accounts was cut short (${found.size} row(s) read, no end line)`);
  if (found.size < rows) throw new Error(`${rows - found.size} of ${rows} row(s) of the game's answer about characters' accounts could not be read (an object id or a station id that is not a whole number)`);
  return found;
}

/** A herald's world change id. */
export function heraldId(random: () => number = Math.random): string {
  let out = "wh-";
  for (let i = 0; i < 8; i++) out += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36)];
  return out;
}
