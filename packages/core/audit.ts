/**
 * The audit report (issue #333): what the service itself knows about what was given and changed, and what it cannot
 * see. For the owner alone: the tool `audit` is the developer's, and the Audit page asks for the password again.
 *
 *   the store → what was given, by whom (agents and people); calls that changed the game; changes to the test list
 *   the game's database, read only (teamScript) → the team's characters by account, and their bazaar listings now
 *   the game's logging configuration, read from the game's container (parseLogging) → whether the game writes its
 *     customer service and god mode logs, and to which file; game-log.ts reads the team's lines of each that is on
 *   → the "Not covered" list (notCovered): each log that is off or not read, where a log's files start, and what the
 *     game never records
 *
 * The team is the test list and the staff characters this service is configured with, and every character of their
 * accounts. An account is shown as a short label made from its keyed hash (attendance.ts `accountKey`), never its id.
 * The game's admin table names accounts by their login name, which the game's database does not hold: an admin
 * account none of whose characters is on either list is not found, and the report says so.
 *
 * Pure: no I/O. drivers/swg-source/audit.ts does the reading.
 */

import { STATION_ID } from "./attendance.ts";
import { fileFor, LOG_READ_BYTES, logTargets, type GameLogChannel, type GameLogRead } from "./game-log.ts";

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

/**
 * What turns both logs on: these lines in the game's `exe/linux/localOptions.cfg` (on a deployment that splices a
 * custom folder into it, a `.cfg` file of that folder), and a restart of the game. Every process then writes the two
 * channels itself (no LogServer, no new image); the `logs` folder must exist and be writable, or no process starts
 * (FileLogObserver.cpp:69). The Audit page shows the same lines (apps/web/src/lib/audit.ts, held equal by a test).
 */
export const LOG_LINES_TO_ADD: readonly string[] = ["[SharedLog]", "logTarget=file:logs/customerService.log{c-!CustomerService}", "logTarget=file:logs/godMode.log{c-!GodMode}"];

/** on: the game writes it to a file; off: it does not; unknown: the configuration could not be read. */
export type LogState = "on" | "off" | "unknown";

export interface LoggingFacts {
  /** The game's processes send their log to the LogServer (`[SharedLog] logTarget=net:…` in localOptions.cfg). */
  toLogServer: LogState;
  /**
   * The customer service channel is written to a file: by every process itself (a `file:` target in localOptions.cfg),
   * or by the LogServer (one in logServerTargets.cfg, with the net target above).
   */
  customerService: LogState;
  /** The god mode channel is written to a file, the same two ways. */
  godMode: LogState;
  /** The file each log that is on is written to, as its target names it: relative to the game's `exe/linux` folder. */
  files?: { customerService?: string; godMode?: string };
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
 *
 * Every process of the game reads localOptions.cfg (`servercommon.cfg` includes it), the LogServer too; only the
 * LogServer reads logServerTargets.cfg (`taskmanager.rc`). So a channel lands in a file in one of two ways: a `file:`
 * target in localOptions.cfg, which each process writes itself; or a `file:` target in logServerTargets.cfg, written by
 * the LogServer from what the processes send it through a `net:` target in localOptions.cfg (the LogServer never sends
 * to itself: SetupSharedLog.cpp:70-72). game-log.ts reads the targets' filters as the game does.
 */
export function parseLogging(localOptions: string | undefined, targets: string | undefined, why?: string): LoggingFacts {
  const direct = localOptions === undefined ? [] : logTargets(section(localOptions, "SharedLog"));
  const served = targets === undefined ? [] : logTargets(section(targets, "SharedLog"));
  const toLogServer: LogState = localOptions === undefined ? "unknown" : direct.some((t) => /^net:/i.test(t)) ? "on" : "off";
  const files: { customerService?: string; godMode?: string } = {};
  const state = (channel: GameLogChannel, key: "customerService" | "godMode"): LogState => {
    const own = fileFor(direct, channel);
    const byServer = toLogServer === "on" ? fileFor(served, channel) : undefined;
    const file = own ?? byServer;
    if (file) {
      files[key] = file;
      return "on";
    }
    // a file target in logServerTargets.cfg reaches nothing while the processes do not send to the LogServer
    return localOptions === undefined || (targets === undefined && toLogServer === "on") ? "unknown" : "off";
  };
  const customerService = state("CustomerService", "customerService");
  const godMode = state("GodMode", "godMode");
  return { toLogServer, customerService, godMode, ...(Object.keys(files).length ? { files } : {}), ...(why ? { why } : {}) };
}

/** What a "Not covered" line says. */
export interface NotCovered {
  source: string;
  state: LogState | "never";
  what: string;
}

/**
 * The admin commands whose script writes no line of its own about what it did (dsrc `script/gm/cmd.java`). The engine
 * still writes each one's use, with its target and arguments, to the customer service log: every command of god level
 * above 0 (CommandQueue.cpp:1376-1392), and these are level 40 (`command_table.tab`, column godLevel). So with that log
 * on, their use is recorded and what they gave is not.
 */
export const COMMANDS_WITHOUT_RESULT: ReadonlyArray<{ command: string; does: string }> = [
  { command: "/grantSkill", does: "gives a skill" },
  { command: "/setExperience", does: "sets experience" },
  { command: "/grantBadge", does: "gives a badge" },
  { command: "/credits", does: "gives credits" },
  { command: "the resource creators", does: "make resources" },
  { command: "/setFaction", does: "changes a faction" },
  { command: "/setName", does: "renames a character" },
];

/** What the report read of one of the game's logs that is on: what it found, or why it could not read it. */
export interface LogReadOutcome {
  read?: GameLogRead;
  why?: string;
}

const MB = (n: number) => `${Math.round((n / 1024 / 1024) * 10) / 10} MB`;
const minute = (ts: string) => `${ts.slice(0, 16).replace("T", " ")}Z`;

/**
 * The "Not covered" list: each of the game's records that is off, not known or not read; for a log that is on and read,
 * only what it does not reach (before its files start, beyond what was read); and what the game never records.
 */
export function notCovered(log: LoggingFacts, reads: { customerService?: LogReadOutcome; godMode?: LogReadOutcome } = {}): NotCovered[] {
  const unknown = `not known: ${log.why ?? "the game's logging configuration could not be read"}`;
  const out: NotCovered[] = [];
  const logRows = (state: LogState, source: string, off: string, outcome: LogReadOutcome | undefined) => {
    if (state === "off") return void out.push({ source, state, what: off });
    if (state === "unknown") return void out.push({ source, state, what: unknown });
    if (!outcome?.read) return void out.push({ source, state: "unknown", what: `on, but not read: ${outcome?.why ?? "this report could not read it"}` });
    const r = outcome.read;
    if (r.reached) out.push({ source: `${source}, before ${minute(r.reached)}`, state: "unknown", what: `only the newest ${MB(LOG_READ_BYTES)} of it is read: older lines of the period are not shown` });
    if (r.starts) out.push({ source: `${source}, before ${minute(r.starts)}`, state: "never", what: "its files start there: the log was turned on then, or older lines were rotated away or lost when the game's container was made again (its logs folder is not on a volume)" });
  };
  logRows(log.customerService, "The game's customer service log", "off: admin commands and their targets, trades, credits from the game's named accounts, bank and bazaar moves are not recorded anywhere", reads.customerService);
  logRows(log.godMode, "The game's god mode log", "off: turning god mode on and off is not recorded", reads.godMode);
  const csRead = log.customerService === "on" && reads.customerService?.read !== undefined;
  const anyRead = csRead || (log.godMode === "on" && reads.godMode?.read !== undefined);
  out.push({
    source: "What an admin command did, beyond its name, target and arguments",
    state: "never",
    what: `the customer service log has every admin command a character runs, with its target and arguments; what it then gave is written only by some (/createStaticItem, /editBankAccount, /revokeSkill, /gmWeapon, the quest tools), not by ${COMMANDS_WITHOUT_RESULT.map((c) => `${c.command} (${c.does})`).join("; ")}`,
  });
  out.push(
    anyRead
      ? { source: "Admin accounts with no character on the test list or the staff list that used no admin power in the period", state: "never", what: "the game's admin table names accounts by their login name, which the game's database does not hold: such an account is found only when the game's log shows it using an admin power" }
      : { source: "Admin accounts with no character on the test list or the staff list", state: "never", what: "the game's admin table names accounts by their login name, which the game's database does not hold: their characters are not found" },
  );
  out.push({ source: "Changes made straight in the game's database, by code in the game, or through the game's server console", state: "never", what: "the game records none of them; this service records its own sql, eval and bridge calls in the activity log" });
  if (!csRead) out.push({ source: "Bazaar sales and bids before now", state: "never", what: "the game's database keeps the listings as they are now, not their history" });
  return out;
}
