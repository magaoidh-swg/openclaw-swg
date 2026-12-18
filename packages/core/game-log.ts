/**
 * The game's own customer service and god mode logs, read for the audit report (issue #333). Pure: no I/O;
 * drivers/swg-source/audit.ts reads the files from the game's container.
 *
 * What the game writes, read in swgsource-src (`engine/…`; docs/knowledge/the-game-keeps-no-customer-service-log.md):
 *
 *   - A `[SharedLog]` key `logTarget=file:<path>{<filter>:<filter>…}` makes a process write the lines its filters let
 *     through to `<path>`, relative to the folder the process runs in (`exe/linux`) (sharedLog LogManager.cpp:282-321).
 *     A filter is `c` (the channel), `d` (the text) or `p` (the process), then `+` (keep) or `-` (drop), then `!` (not)
 *     and a piece of text the field contains, or `*` (LogObserver.cpp:50-95): `{c-!CustomerService}` drops every line
 *     whose channel does not contain "CustomerService".
 *   - Each line is `<yyyymmddhhmmss>:<process>:<channel>:<text>` and, when the line carries attached text, `:<attached>`
 *     (FileLogObserver.cpp:87-107), the time in UTC (LogManager.cpp:176-195). A process is `<name>:<pid>` (ServerBase.cpp:42).
 *   - The file rolls over to `<path>-2`, `<path>-3` … at 2,000,000,000 bytes (FileLogObserver.cpp:21, 50-71). The game
 *     rotates nothing else; a `<path>.1` is someone's rotation.
 *
 * The lines that say who did what as an administrator:
 *
 *   - `Avatar:<account> has executed command <command> ><target oid>:<arguments>`: every command of god level above 0
 *     a character runs (CommandQueue.cpp:1376-1392), `doesn't have adequate level for command` and `tried to execute
 *     command … with no client` when refused there; `Avatar:<account> executing command: <text>` for a god's console
 *     command (Client.cpp:978, CommandCppFuncs.cpp:645); `Avatar:<account> denied command …`
 *     (ServerCommandPermissionManager.cpp:83); `CheatChannel:<account> tried to execute a console command but they are
 *     not a god` (Client.cpp:983).
 *   - `Avatar: <account> executed command: (<target oid>) <command>`, with `:<arguments>` when it has some: every
 *     command a god runs while in god mode, whatever its god level (TangibleObject.cpp:3766-3779, forceExecuteCommand),
 *     so an admin command is written twice (this line and the one above) and the client's own requests are written too.
 *   - `<account>` is `Player <name>(<oid>) StationId(<n>[ isGod| isSecure][ isFreeTrial])` (PlayerObject.cpp:4739-4783),
 *     the station id printed unsigned (`%u`), so a negative id of the database is written plus 2^32.
 *   - The god mode channel: `[<account name> : <character> : <oid> : <IP address>] /setGodMode on success.` and the
 *     other outcomes (Client.cpp:2044-2148). The account name and the address never leave this file.
 *   - A script's line: `<sub channel>: <text> (from <oid of the script's object>)` (base_class.java:1746-1749,
 *     ScriptMethodsDebug.cpp:219-281); the admin commands of `script/gm/cmd.java` run on the admin's character.
 *   - Trades and credits: `Trade:<account> received <item> from <account>` (ServerSecureTrade.cpp:498-623),
 *     `Money: … transfer from <account|named account> to <account|named account>, amount <n>, total <n>`
 *     (ServerObject.cpp:4805-4936).
 */

/**
 * The client's own housekeeping (#389): commands the game client sends by itself to fill a window, which change nothing.
 * Each is of god level 0 (no god level in datatables/command/command_table.tab, swgsource-dsrc) and its handler only
 * answers the asking client (swgsource-src CommandCppFuncs.cpp): an object's attributes for a tooltip or the examine
 * window (`commandFuncGetAttributes`, `commandFuncGetAttributesBatch`: a TaskGetAttributes that sends them back),
 * the crafting window's slots and resource weights (`commandFuncRequestDraftSlots`, `…Batch`,
 * `commandFuncRequestResourceWeights`, `…Batch`, `commandFuncRequestManfSchematicSlots`), and the character sheet
 * (`commandFuncRequestCharacterSheetInfo`). A god in god mode writes a line for each (the `executed command:` form
 * above): an inventory open writes a dozen a minute. They are counted, not listed, unless asked for. Only that form is
 * folded, only for these names: an admin command is written in its own form first (`has executed command`), and
 * anything not on this list is shown. A command that opens or moves something (a container, an item) is not on it.
 */
export const CLIENT_HOUSEKEEPING: readonly string[] = [
  "getAttributes",
  "getAttributesBatch",
  "requestDraftSlots",
  "requestDraftSlotsBatch",
  "requestResourceWeights",
  "requestResourceWeightsBatch",
  "requestManfSchematicSlots",
  "requestCharacterSheetInfo",
];
const HOUSEKEEPING = new Set(CLIENT_HOUSEKEEPING.map((c) => c.toLowerCase()));

/** A log line's channel this report reads. */
export type GameLogChannel = "CustomerService" | "GodMode";
export const GAME_LOG_CHANNELS: readonly GameLogChannel[] = ["CustomerService", "GodMode"];

/** The most of one log the report reads, from its newest end: its newest file first, then the rolled-over ones. */
export const LOG_READ_BYTES = 4 * 1024 * 1024;
/** Most rows of the game's log one report shows. */
export const LOG_ROWS_MAX = 200;

// ---------------------------------------------------------------- the configuration

/** The live `[SharedLog]` targets of a cfg file's lines (comments already gone): `logTarget` and `logTarget0`…`logTarget19`. */
export function logTargets(sectionLines: readonly string[]): string[] {
  return sectionLines.map((l) => /^logTarget\d{0,2}\s*=\s*"?([^"]*)"?$/i.exec(l)?.[1]?.trim() ?? "").filter(Boolean);
}

/** Does a target's filter list let a line of this channel through? As LogObserver::isFiltered decides it, on the channel. */
export function passesChannel(filter: string, channel: string): boolean {
  let filtered = false;
  for (const f of filter.split(":")) {
    if (f[0] !== "c" && f[0] !== "d" && f[0] !== "p") continue;
    if (f[1] !== "+" && f[1] !== "-") continue;
    // a filter on the text or the process lets some lines of the channel through and not others: the file holds the channel
    if (f[0] !== "c") continue;
    const negate = f[2] === "!";
    const what = f.slice(negate ? 3 : 2);
    let match = what.startsWith("*") ? true : channel.includes(what);
    if (negate) match = !match;
    if (match) filtered = f[1] === "-";
  }
  return !filtered;
}

/** The file a list of targets writes this channel to: the first `file:` target that lets it through. */
export function fileFor(targets: readonly string[], channel: GameLogChannel): string | undefined {
  for (const t of targets) {
    const m = /^file:([^{]*)(?:\{(.*?)\}?)?$/i.exec(t);
    if (!m?.[1]) continue;
    if (passesChannel(m[2] ?? "", channel)) return m[1].trim();
  }
  return undefined;
}

/** A log file's path as this service reads it: under the game's folder, plain characters, never `..`. */
export function safeLogPath(path: string): boolean {
  return /^[A-Za-z0-9_./-]{1,200}$/.test(path) && !path.split("/").includes("..");
}

// ---------------------------------------------------------------- the files

/**
 * The exec that lists a log and its rolled-over files: `F <bytes> <modified, epoch seconds> <path>` for each, then
 * `END`. The path is an argument, never parsed by the shell. `<path>-2`… are the game's own rollover, `<path>.1`… a
 * rotation by someone else.
 */
export const LOG_FILES_SH =
  'for f in "$1" "$1"-[0-9] "$1"-[0-9][0-9] "$1".[0-9]; do ' +
  'if [ -f "$f" ]; then printf "F %s %s %s\\n" "$(wc -c < "$f" | tr -d " ")" "$(stat -c %Y "$f" 2>/dev/null || echo 0)" "$f"; fi; ' +
  "done; echo END";

export interface LogFile {
  path: string;
  bytes: number;
  /** Modified, epoch seconds. */
  modified: number;
}

/**
 * The files of LOG_FILES_SH's answer, newest first. Throws when the answer was cut short. A path that is not the log's
 * own or one of its rolled-over files is left out.
 */
export function parseLogFiles(out: string, base: string): LogFile[] {
  const lines = out.split("\n").map((l) => l.trim());
  if (!lines.includes("END")) throw new Error("the list of the game's log files was cut short");
  const files: LogFile[] = [];
  for (const line of lines) {
    const m = /^F (\d{1,15}) (\d{1,12}) (.+)$/.exec(line);
    if (!m?.[3]) continue;
    const path = m[3];
    if (path !== base && !(path.startsWith(base) && /^(?:-\d{1,2}|\.\d)$/.test(path.slice(base.length)))) continue;
    files.push({ path, bytes: Number(m[1]), modified: Number(m[2]) });
  }
  const roll = (p: string) => Number(/-(\d{1,2})$/.exec(p.slice(base.length))?.[1] ?? 1);
  // newest first: by time, and for the same second the game's higher rollover number (it writes -2 after the first)
  return files.sort((a, b) => b.modified - a.modified || roll(b.path) - roll(a.path));
}

// ---------------------------------------------------------------- the lines

export interface GameLogLine {
  /** ISO time, UTC. */
  ts: string;
  channel: GameLogChannel;
  text: string;
}

const LINE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2}):(.*?):(CustomerService|GodMode):(.*)$/;

/**
 * The lines of a piece of a log file. `whole`: the piece starts at the file's start; otherwise its first line is cut and
 * left out. A last line with no newline is still being written: left out and counted as `torn`. A line of another
 * channel is skipped; a line that is not the game's format at all is counted as `unreadable`.
 */
export function parseLogChunk(chunk: string, whole: boolean): { lines: GameLogLine[]; torn: boolean; unreadable: number } {
  let text = chunk;
  if (!whole) {
    const nl = text.indexOf("\n");
    text = nl < 0 ? "" : text.slice(nl + 1);
  }
  const end = text.lastIndexOf("\n");
  const torn = end < text.length - 1 && text.length > 0;
  const body = end < 0 ? "" : text.slice(0, end);
  const lines: GameLogLine[] = [];
  let unreadable = 0;
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) continue;
    const m = LINE.exec(line);
    if (!m) {
      if (!/^\d{14}:/.test(line)) unreadable += 1;
      continue;
    }
    const ts = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
    if (Number.isNaN(Date.parse(ts))) {
      unreadable += 1;
      continue;
    }
    lines.push({ ts, channel: m[8] as GameLogChannel, text: m[9] ?? "" });
  }
  return { lines, torn, unreadable };
}

// ---------------------------------------------------------------- the team

/** Who the report looks for: the team's characters by object id, their accounts' station ids, or (no database) first names. */
export interface TeamIndex {
  /** Object id → the name the report shows. */
  byOid: Map<string, string>;
  /** Station ids of the team's accounts, as the database has them and as the game's log prints them (unsigned). */
  stations: Set<string>;
  /** First names, lower case: matched only when the database was not read. */
  firstNames: Set<string>;
}

/** A station id as the game's log prints it: the database's value, unsigned 32 bits. */
export function loggedStation(station: string): string {
  if (!/^-?\d{1,20}$/.test(station)) return station;
  const n = BigInt(station);
  return n < 0n ? String(n + 4294967296n) : String(n);
}

export function teamIndex(characters: ReadonlyArray<{ oid: string; station: string; name: string }>, names: readonly string[]): TeamIndex {
  const byOid = new Map<string, string>();
  const stations = new Set<string>();
  for (const c of characters) {
    byOid.set(c.oid, c.name);
    stations.add(c.station);
    stations.add(loggedStation(c.station));
  }
  return { byOid, stations, firstNames: characters.length ? new Set() : new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean)) };
}

// ---------------------------------------------------------------- what the team did

export type GameLogKind = "command" | "in god mode" | "refused" | "console" | "god mode" | "trade" | "credits" | "script" | "other";

/** One line of the game's log about the team, in words: no account name, no station id, no address. */
export interface GameLogAction {
  ts: string;
  /** The team's character the line is about (who acted, or who received). */
  who: string;
  kind: GameLogKind;
  what: string;
  /** Whom or what it was done to, when the line says. */
  on?: string;
  /** Not on the test list or the staff list: found because the game's log shows them using an admin power. */
  outside?: boolean;
  /** The client's own request for what a window shows (CLIENT_HOUSEKEEPING), written because its character was in god mode. */
  housekeeping?: boolean;
}

/** A character as the game's log describes an account (PlayerObject::getAccountDescription). */
const ACCOUNT = /Player (.+?)\((\d{1,20})\) StationId\((\d{1,20})([^)]*)\)/g;
const ACCOUNT_ONE = new RegExp(ACCOUNT.source);
const GOD = /^\[(.*?) : (.*?) : (\d{1,20}) : (.*?)\] (.*)$/;
/** An admin command as the command queue writes it, and every command of a god in god mode as forceExecuteCommand does. */
const QUEUED = /^Avatar:(.*?) has executed command ([^\s:]+) >(-?\d{1,20})(?::(.*))?$/;
const FORCED = /^Avatar: ?(.*?) executed command: \((-?\d{1,20})\) ([^\s:]+)(?::(.*))?$/;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

interface Actor {
  name: string;
  oid: string;
  station?: string;
}

/** The characters a line names: its account descriptions, `CharacterId <oid>`, the god mode prefix, and a script's `(from <oid>)`. */
function actorsOf(line: GameLogLine): Actor[] {
  if (line.channel === "GodMode") {
    const g = GOD.exec(line.text);
    return g?.[3] ? [{ name: g[2] ?? "", oid: g[3] }] : [];
  }
  const out: Actor[] = [...line.text.matchAll(ACCOUNT)].map((m) => ({ name: m[1] ?? "", oid: m[2] ?? "", station: m[3] ?? "" }));
  for (const m of line.text.matchAll(/CharacterId (\d{1,20})/g)) out.push({ name: "", oid: m[1] ?? "" });
  const from = / \(from (\d{1,20})\)$/.exec(line.text)?.[1];
  if (from) out.push({ name: "", oid: from });
  return out;
}

const firstName = (name: string) => (name.trim().split(/\s+/)[0] ?? "").toLowerCase();

/** Is this character the team's (by object id, by account, or, with no database, by first name)? */
function isTeam(a: Actor, team: TeamIndex): boolean {
  return team.byOid.has(a.oid) || (a.station !== undefined && team.stations.has(a.station)) || (a.name !== "" && team.firstNames.has(firstName(a.name)));
}

/**
 * The characters a set of lines shows using an admin power: an admin command run, a god's console command, god mode
 * turned on. They are the team as much as the lists are, whatever list they are on.
 */
export function godsOf(lines: readonly GameLogLine[]): Map<string, string> {
  const gods = new Map<string, string>();
  for (const l of lines) {
    if (l.channel === "GodMode") {
      const g = GOD.exec(l.text);
      if (g?.[3] && /^\/setGodMode on success/.test(g[5] ?? "")) gods.set(g[3], g[2] ?? "");
      continue;
    }
    const a = /^Avatar:(.*?) (?:has executed command |executing command: )/.exec(l.text)?.[1];
    const m = a ? ACCOUNT_ONE.exec(a) : null;
    if (m?.[2]) gods.set(m[2], m[1] ?? "");
  }
  return gods;
}

/** The name the report shows for a character of a line. */
function shown(a: Actor, team: TeamIndex): string {
  return team.byOid.get(a.oid) ?? (a.name ? firstName(a.name) : `object ${a.oid}`);
}

/** A target object id in words: the team's name, nobody, or the object. */
function targetOf(oid: string, team: TeamIndex, gods: Map<string, string>): string | undefined {
  if (!oid || oid === "0") return undefined;
  return team.byOid.get(oid) ?? (gods.has(oid) ? firstName(gods.get(oid) ?? "") : `object ${oid}`);
}

/**
 * A line's text without what names an account: each account description becomes its character's name, the station
 * ids and addresses go, an object is its name and template.
 */
export function cleanText(text: string, team: TeamIndex): string {
  return text
    .replace(ACCOUNT, (_m, name: string, oid: string) => team.byOid.get(oid) ?? firstName(name))
    .replace(/NonPlayerObject (.*?)\((\d{1,20})\) (\S+)/g, (_m, name: string, _oid: string, template: string) => `${name.trim() || "an object"} (${template})`)
    .replace(/Non-Player (.*?)\((\d{1,20})\) (\S+)/g, (_m, name: string) => name.trim() || "a creature")
    .replace(/Account \S+ CharacterId (\d{1,20})/g, (_m, oid: string) => team.byOid.get(oid) ?? `character ${oid}`)
    // Every other form the game prints an account's station id in, whoever the account is (#416). The id goes; a number
    // of a form not listed here stays only when it is not a station id of the team (below).
    // The Chronicles (pgc_quests.java:2133): player=(<oid>,<name>,<station id>), the id signed as the database holds it.
    .replace(/player=\((\d{1,20}),([^,()]*),(-?\d{1,20})\)/g, (_m, oid: string, name: string) => `player=${team.byOid.get(oid) ?? (firstName(name) || `character ${oid}`)}`)
    // station id (N), station_id (N), stationId N, station ID N (permanent_structure.java:964, CentralServer.cpp:1709, LoginServerConnection.cpp:254)
    .replace(/\bstation[ _]?id\b\s*[(:=]?\s*\(?-?\d{1,20}[^)\s,]*\)?/gi, "")
    // for account N, SUID N (CharacterCreationTracker.cpp:75, TransferServerConnection.cpp:78)
    .replace(/\b(account|suid)\s+-?\d{1,20}\b/gi, "$1 (account)")
    // a transfer's [<station id>, <name>, ...] (GameServerConnection.cpp:409) and a structure's admin list |N|N| (permanent_structure.java:973)
    .replace(/\[-?\d{1,20}, /g, "[(account), ")
    .replace(/\|-?\d{1,20}(?=\|)/g, "|(account)")
    .replace(IPV4, "(address)")
    .replace(/-?\b\d{1,20}\b/g, (n) => (team.stations.has(n) ? "(account)" : n))
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 300);
}

/**
 * What a line says the team did, or undefined when it is not about the team. `gods`: the characters the same read shows
 * using an admin power (godsOf), counted as the team.
 */
export function teamAction(line: GameLogLine, team: TeamIndex, gods: Map<string, string> = new Map()): GameLogAction | undefined {
  const actors = actorsOf(line);
  const ours = (a: Actor) => isTeam(a, team) || gods.has(a.oid);
  const mine = actors.find(ours);
  if (!mine) return undefined;
  const outside = !actors.some((a) => isTeam(a, team));
  const base = (who: Actor, kind: GameLogKind, what: string, on?: string): GameLogAction => ({
    ts: line.ts,
    who: shown(who, team),
    kind,
    what,
    ...(on ? { on } : {}),
    ...(outside ? { outside: true } : {}),
  });

  if (line.channel === "GodMode") {
    const g = GOD.exec(line.text);
    const rest = g?.[5] ?? "";
    const on = /^\/setGodMode on success/.test(rest);
    const off = /^\/setGodMode off success/.test(rest);
    const why = /failed because (.*?)\.?$/.exec(rest)?.[1];
    return base(mine, "god mode", on ? "god mode on" : off ? "god mode off" : `god mode refused${why ? `: ${cleanText(why, team)}` : ""}`);
  }

  const t = line.text;
  // the target is an object id (NetworkId::getValueString); the arguments follow it after ":" (FileLogObserver.cpp:102-106)
  const avatar = QUEUED.exec(t);
  if (avatar) {
    const args = cleanText(avatar[4] ?? "", team);
    return base(mine, "command", `/${avatar[2]}${args ? ` ${args}` : ""}`, targetOf(avatar[3] ?? "", team, gods));
  }
  // every command of a god in god mode, written again by forceExecuteCommand; the client's own requests among them
  const forced = FORCED.exec(t);
  if (forced) {
    const args = cleanText(forced[4] ?? "", team);
    const command = forced[3] ?? "";
    return { ...base(mine, "in god mode", `/${command}${args ? ` ${args}` : ""}`, targetOf(forced[2] ?? "", team, gods)), ...(HOUSEKEEPING.has(command.toLowerCase()) ? { housekeeping: true } : {}) };
  }
  const console = /^Avatar:(.*?) executing command: (.*)$/.exec(t);
  if (console) return base(mine, "console", cleanText(console[2] ?? "", team));
  const refused = /^Avatar:(.*?) (doesn't have adequate level for command|tried to execute command) (\S+) >(-?\d{1,20})/.exec(t);
  if (refused) return base(mine, "refused", `/${refused[3]}: ${refused[2]?.startsWith("doesn't") ? "its god level is too low" : "no client"}`, targetOf(refused[4] ?? "", team, gods));
  const denied = /^Avatar:(.*?) denied command (.*?) because (.*)$/.exec(t);
  if (denied) return base(mine, "refused", `${cleanText(denied[2] ?? "", team)}: ${cleanText(denied[3] ?? "", team)}`);
  if (/^CheatChannel:/.test(t)) return base(mine, "refused", "a console command, not being a god");
  if (/^Trade:/.test(t)) {
    // the receiver first, the giver last: the line names the team's character either way
    return base(mine, "trade", cleanText(t.replace(/^Trade:/, ""), team));
  }
  if (/^Money:/.test(t)) return base(mine, "credits", cleanText(t.replace(/^Money:\s*/, ""), team));
  const script = /^([A-Za-z_][\w ]{0,40}): (.*) \(from (\d{1,20})\)$/.exec(t);
  if (script) {
    const by = actors.find((a) => a.oid === script[3] && ours(a)) ?? mine;
    return base(by, "script", `${script[1]}: ${cleanText(script[2] ?? "", team)}`);
  }
  return base(mine, "other", cleanText(t, team));
}

/** A log's read, as the report shows it. */
export interface GameLogRead {
  /** The files read, newest first: the path under the game's folder, its size, and how much of its end was read. */
  files: Array<{ path: string; bytes: number; read: number }>;
  /** The team's lines in the period, newest first, at most LOG_ROWS_MAX. */
  actions: GameLogAction[];
  /** Lines of the two channels in the period, the team's or not. */
  lines: number;
  /** Of them, the team's (more than `actions` holds when cut). */
  team: number;
  /** A half-written last line was left out. */
  torn: boolean;
  /** Lines that were not the game's format. */
  unreadable: number;
  /** The oldest line of the files read, when the read reached the start of the oldest file: the log starts there. */
  starts?: string;
  /** The read stopped at LOG_READ_BYTES before it reached the period's start: the oldest time it reached. */
  reached?: string;
  /** The client's own requests of the team's characters in god mode (CLIENT_HOUSEKEEPING): not in `actions`. */
  housekeeping: Housekeeping;
}

/** The client's housekeeping of a read: how many, by character and command, and the lines, newest first. */
export interface Housekeeping {
  count: number;
  by: Array<{ who: string; count: number; commands: Record<string, number> }>;
  /** At most LOG_ROWS_MAX, newest first. */
  actions: GameLogAction[];
}

/** Put the housekeeping of several reads together (both logs may be read apart). */
export function joinHousekeeping(parts: readonly Housekeeping[]): Housekeeping {
  const by = new Map<string, { who: string; count: number; commands: Record<string, number> }>();
  for (const h of parts) {
    for (const b of h.by) {
      const row = by.get(b.who) ?? { who: b.who, count: 0, commands: {} };
      row.count += b.count;
      for (const [c, n] of Object.entries(b.commands)) row.commands[c] = (row.commands[c] ?? 0) + n;
      by.set(b.who, row);
    }
  }
  return {
    count: parts.reduce((n, h) => n + h.count, 0),
    by: [...by.values()].sort((a, b) => b.count - a.count || a.who.localeCompare(b.who)),
    actions: parts.flatMap((h) => h.actions).sort(newestFirst).slice(0, LOG_ROWS_MAX),
  };
}

const newestFirst = (a: { ts: string }, b: { ts: string }) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0);

/**
 * The lines that write again an admin command the command queue wrote (#389): forceExecuteCommand's line of the same
 * character, command, target and arguments, within a second. Paired one to one, so a command run twice is shown twice.
 */
export function echoes(lines: readonly GameLogLine[]): Set<number> {
  const keyOf = (oidOf: string, command: string, target: string, args: string) => `${oidOf}|${command.toLowerCase()}|${target}|${args}`;
  const oid = (account: string) => ACCOUNT_ONE.exec(account)?.[2] ?? "";
  const queued = new Map<string, number[]>();
  lines.forEach((l, i) => {
    const q = l.channel === "CustomerService" ? QUEUED.exec(l.text) : null;
    if (!q) return;
    const k = keyOf(oid(q[1] ?? ""), q[2] ?? "", q[3] ?? "", q[4] ?? "");
    queued.set(k, [...(queued.get(k) ?? []), Date.parse(l.ts)]);
  });
  const out = new Set<number>();
  lines.forEach((l, i) => {
    const f = l.channel === "CustomerService" ? FORCED.exec(l.text) : null;
    if (!f) return;
    const times = queued.get(keyOf(oid(f[1] ?? ""), f[3] ?? "", f[2] ?? "", f[4] ?? ""));
    const at = times?.findIndex((t) => Math.abs(t - Date.parse(l.ts)) <= 1000) ?? -1;
    if (times && at >= 0) {
      times.splice(at, 1);
      out.add(i);
    }
  });
  return out;
}

/**
 * The team's lines of what was read, in the period. `chunks`: each file's piece, newest file first: the file's size, and
 * how many bytes of its end were asked for (all of it when `read` is its size or more). `bounded`: the byte limit stopped
 * the read before an older file or the start of one.
 */
export function readGameLog(
  chunks: ReadonlyArray<{ path: string; bytes: number; read: number; text: string }>,
  team: TeamIndex,
  since: string,
  bounded: boolean,
): GameLogRead {
  const all: GameLogLine[] = [];
  let torn = false;
  let unreadable = 0;
  for (const c of chunks) {
    const r = parseLogChunk(c.text, c.read >= c.bytes);
    torn ||= r.torn;
    unreadable += r.unreadable;
    all.push(...r.lines);
  }
  const oldest = all.reduce<string | undefined>((o, l) => (o === undefined || l.ts < o ? l.ts : o), undefined);
  const inPeriod = all.filter((l) => l.ts >= since);
  const gods = godsOf(inPeriod);
  // an admin command written twice is shown once: the command queue's line, which is written first
  const echoed = echoes(inPeriod);
  const listed = inPeriod
    .filter((_l, i) => !echoed.has(i))
    .map((l) => teamAction(l, team, gods))
    .filter((a): a is GameLogAction => a !== undefined)
    .sort(newestFirst);
  const actions = listed.filter((a) => !a.housekeeping);
  const kept = listed.filter((a) => a.housekeeping);
  const by = new Map<string, { who: string; count: number; commands: Record<string, number> }>();
  for (const a of kept) {
    const row = by.get(a.who) ?? { who: a.who, count: 0, commands: {} };
    const command = /^\/(\S+)/.exec(a.what)?.[1] ?? a.what;
    row.count += 1;
    row.commands[command] = (row.commands[command] ?? 0) + 1;
    by.set(a.who, row);
  }
  const housekeeping = joinHousekeeping([{ count: kept.length, by: [...by.values()], actions: kept }]);
  const reachedStart = !bounded;
  return {
    files: chunks.map((c) => ({ path: c.path, bytes: c.bytes, read: Math.min(c.bytes, c.read) })),
    actions: actions.slice(0, LOG_ROWS_MAX),
    lines: inPeriod.length,
    team: actions.length,
    torn,
    unreadable,
    housekeeping,
    ...(reachedStart && oldest !== undefined && oldest > since ? { starts: oldest } : {}),
    ...(!reachedStart && oldest !== undefined && oldest > since ? { reached: oldest } : {}),
  };
}
