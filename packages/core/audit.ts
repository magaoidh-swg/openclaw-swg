/**
 * The audit report (issue #333): what the service itself knows about what was given and changed, and what it cannot
 * see. For the owner alone: the tool `audit` is the developer's, and the Audit page asks for the password again.
 *
 *   the store → what was given, by whom (agents and people); calls that changed the game; changes to the test list
 *   the game's database, read only (teamScript) → the team's characters by account, and their bazaar listings now
 *   the game's logging configuration, read from the game's container (parseLogging) → what the game itself records,
 *     and the "Not covered" list: each of the game's logs that is off, and the admin commands that log nothing
 *
 * The team is the test list and the staff characters this service is configured with, and every character of their
 * accounts. An account is shown as a short label made from its keyed hash (attendance.ts `accountKey`), never its id.
 * The game's admin table names accounts by their login name, which the game's database does not hold: an admin
 * account none of whose characters is on either list is not found, and the report says so.
 *
 * Pure: no I/O. drivers/swg-source/audit.ts does the reading.
 */

import { STATION_ID } from "./attendance.ts";

/** Most characters and listings one report reads. */
export const AUDIT_ROWS_MAX = 200;
export const AUDIT_DAYS_DEFAULT = 30;
export const AUDIT_DAYS_MAX = 90;

/** A character's name as the database query takes it: letters and - only, so nothing else reaches the query. */
const SAFE_NAME = /^[a-z][a-z-]{1,39}$/;

/** An account's label: stable, short, and not its id. */
export const accountLabel = (hash: string): string => `account ${hash.slice(0, 6)}`;

/**
 * The sqlplus script for the team: every character of the accounts these characters belong to (T rows: object id,
 * station id, name), and their listings on the bazaar now (L rows: seller's object id, item, buy-now price, minimum
 * bid, active flags), read only, ending with a line that says the answer is whole. Names that are not plain letters are
 * left out.
 */
export function teamScript(names: readonly string[]): string {
  const safe = [...new Set(names.map((n) => n.trim().toLowerCase()).filter((n) => SAFE_NAME.test(n)))];
  const team = safe.length ? `select p2.station_id from players p2 where lower(p2.uc_character_name) in (${safe.map((n) => `'${n}'`).join(", ")})` : "select null from dual";
  return [
    "set heading off feedback off pagesize 0 linesize 400 trimspool on trimout on tab off verify off",
    "whenever sqlerror exit 1",
    "set transaction read only;",
    `select 'T|' || to_char(p.character_object) || '|' || to_char(p.station_id) || '|' || lower(p.uc_character_name) from players p where p.station_id in (${team}) and rownum <= ${AUDIT_ROWS_MAX};`,
    `select 'L|' || to_char(a.owner_id) || '|' || replace(replace(substr(a.item_name, 1, 80), chr(10), ' '), '|', ' ') || '|' || to_char(a.buy_now_price) || '|' || to_char(a.min_bid) || '|' || to_char(a.active) from market_auctions a where a.owner_id in (select p.character_object from players p where p.station_id in (${team})) and rownum <= ${AUDIT_ROWS_MAX};`,
    "select 'E|' from dual;",
    "rollback;",
    "exit",
    "",
  ].join("\n");
}

export interface TeamRead {
  characters: Array<{ oid: string; station: string; name: string }>;
  listings: Array<{ seller: string; item: string; buyNow: number; minBid: number; active: number }>;
}

const TEAM_ROW = new RegExp(`^T\\|([1-9][0-9]{0,18})\\|(${STATION_ID})\\|([a-z][a-z'-]{0,39})$`);

/**
 * The rows of teamScript. Throws when the answer was cut short, and when a character row of it could not be read (an
 * empty team is never shown for one the game did answer); the message never quotes the answer (it holds station ids).
 */
export function parseTeam(out: string): TeamRead {
  const read: TeamRead = { characters: [], listings: [] };
  let whole = false;
  let rows = 0;
  for (const line of out.split("\n").map((l) => l.trim())) {
    if (line === "E|") whole = true;
    if (line.startsWith("T|")) rows += 1;
    const t = TEAM_ROW.exec(line);
    if (t?.[1] && t[2] && t[3]) read.characters.push({ oid: t[1], station: t[2], name: t[3] });
    const l = /^L\|([1-9][0-9]{0,18})\|([^|]*)\|(-?[0-9]{0,12})\|(-?[0-9]{0,12})\|(-?[0-9]{0,12})$/.exec(line);
    if (l?.[1]) read.listings.push({ seller: l[1], item: (l[2] ?? "").trim(), buyNow: Number(l[3] || 0), minBid: Number(l[4] || 0), active: Number(l[5] || 0) });
  }
  if (!whole) throw new Error(`the answer about the team's characters was cut short (${read.characters.length} character(s), ${read.listings.length} listing(s) read, no end line)`);
  if (read.characters.length < rows) throw new Error(`${rows - read.characters.length} of ${rows} character row(s) of the game's answer about the team could not be read (an object id, a station id or a name the service does not take)`);
  return read;
}

// ---------------------------------------------------------------- the game's logs

/** on: the game writes it to a file; off: it does not; unknown: the configuration could not be read. */
export type LogState = "on" | "off" | "unknown";

export interface LoggingFacts {
  /** The game's processes send their log to the LogServer (`[SharedLog] logTarget=net:…` in localOptions.cfg). */
  toLogServer: LogState;
  /** The LogServer writes the customer service channel to a file (logServerTargets.cfg). */
  customerService: LogState;
  /** The LogServer writes the god mode channel to a file. */
  godMode: LogState;
  /** Why a state is unknown. */
  why?: string;
}

/** The live lines of a cfg file: without comments, trimmed. */
const liveLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s*[#;].*$/, "").trim())
    .filter(Boolean);

/** The lines of one [section] of a cfg file. */
function section(text: string, name: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of liveLines(text)) {
    const head = /^\[([^\]]+)\]$/.exec(line);
    if (head) {
      inside = head[1]?.trim().toLowerCase() === name.toLowerCase();
      continue;
    }
    if (inside) out.push(line);
  }
  return out;
}

/**
 * What the game's own configuration says it records. `localOptions` is the game's `exe/linux/localOptions.cfg` (the
 * deployment splices its custom files into it at each start), `targets` its `exe/linux/logServerTargets.cfg`; either
 * undefined when it could not be read.
 */
export function parseLogging(localOptions: string | undefined, targets: string | undefined, why?: string): LoggingFacts {
  const toLogServer: LogState = localOptions === undefined ? "unknown" : section(localOptions, "SharedLog").some((l) => /^logTarget\s*=\s*net:/i.test(l)) ? "on" : "off";
  const fileFor = (channel: string): LogState => {
    if (targets === undefined) return "unknown";
    const lines = liveLines(targets);
    return lines.some((l) => /file:/i.test(l) && new RegExp(`!${channel}\\b`).test(l)) ? "on" : "off";
  };
  const customerService = fileFor("CustomerService");
  const godMode = fileFor("GodMode");
  // a channel written to a file reaches it only when the game's processes send to the LogServer
  const reach = (s: LogState): LogState => (s === "on" && toLogServer !== "on" ? toLogServer : s);
  return { toLogServer, customerService: reach(customerService), godMode: reach(godMode), ...(why ? { why } : {}) };
}

/** What a "Not covered" line says. */
export interface NotCovered {
  source: string;
  state: LogState | "never";
  what: string;
}

/**
 * The script admin commands that write no customer service line even when that log is on (dsrc
 * `script/gm/cmd.java`, issue #333's research). Each one's use is seen only as a console line of a god-mode client, if
 * at all.
 */
export const UNLOGGED_COMMANDS: ReadonlyArray<{ command: string; does: string }> = [
  { command: "/grantSkill", does: "gives a skill" },
  { command: "/setExperience", does: "sets experience" },
  { command: "/grantBadge", does: "gives a badge" },
  { command: "/credits", does: "gives credits (the engine command it queues: whether that logs is unverified)" },
  { command: "the resource creators", does: "make resources" },
  { command: "/setFaction", does: "changes a faction" },
  { command: "/setName", does: "renames a character" },
];

/** The "Not covered" list: each of the game's records that is off or not known, and what the game never records. */
export function notCovered(log: LoggingFacts): NotCovered[] {
  const words = (s: LogState, on: string, off: string, what: string): NotCovered => ({
    source: what,
    state: s,
    what: s === "on" ? on : s === "off" ? off : `not known: ${log.why ?? "the game's logging configuration could not be read"}`,
  });
  const out: NotCovered[] = [
    words(log.customerService, "the game writes it to a file; this report does not read that file yet", "off: admin commands that create or give something, trades, credits from the game's named accounts, bank and bazaar moves are not recorded anywhere", "The game's customer service log"),
    words(log.godMode, "the game writes it to a file; this report does not read that file yet", "off: turning god mode on and off is not recorded", "The game's god mode log"),
  ];
  out.push({ source: "Admin commands that log nothing even when the customer service log is on", state: "never", what: UNLOGGED_COMMANDS.map((c) => `${c.command} (${c.does})`).join("; ") });
  out.push({ source: "Admin accounts with no character on the test list or the staff list", state: "never", what: "the game's admin table names accounts by their login name, which the game's database does not hold: their characters are not found" });
  out.push({ source: "Changes made straight in the game's database, or by code in the game", state: "never", what: "the game records neither; this service records its own sql and eval calls in the activity log" });
  out.push({ source: "Bazaar sales and bids before now", state: "never", what: "the game's database keeps the listings as they are now, not their history" });
  return out;
}
