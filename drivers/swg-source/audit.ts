/**
 * The audit report (issue #333; packages/core/audit.ts and game-log.ts have the rules): read only, for the owner alone.
 *
 *   the tool audit (the developer's) or the Audit page (behind the password, asked again) → report:
 *     the store: what was given and by whom, calls that changed the game, the test list's changes
 *     the game's database, read only: the team's characters by account, and their bazaar listings now
 *     the game's container: its logging configuration, and, for each of its two logs that is on, the newest part of the
 *       log's files: what the team did as administrators (commands, god mode), and its trades and credits
 *     → "Not covered": what none of it reaches
 *
 * It never writes anything, and never shows an account's id or name, or an address: an account is a short label of
 * its keyed hash, and a line of the game's log is shown with its character's name only.
 */
import { accountKey } from "../../packages/core/attendance.js";
import { accountLabel, AUDIT_DAYS_DEFAULT, AUDIT_DAYS_MAX, LOG_LINES_TO_ADD, notCovered, parseLogging, parseTeam, teamScript, type LoggingFacts, type LogReadOutcome, type NotCovered, type TeamRead } from "../../packages/core/audit.js";
import { fmt } from "../../packages/core/budget.js";
import { joinHousekeeping, LOG_READ_BYTES, LOG_ROWS_MAX, parseLogChunk, readGameLog, safeLogPath, teamIndex, type GameLogAction, type Housekeeping, type LogFile, type TeamIndex } from "../../packages/core/game-log.js";
import type { BudgetGiftAmounts, Store } from "../../packages/core/store.js";
import { changesSomething } from "./changes.js";
import { accountSecret } from "./events.js";
import { Refusal } from "./parse.js";

/** The game's logging configuration, under the game's main folder. */
export const LOCAL_OPTIONS = "exe/linux/localOptions.cfg";
export const LOG_TARGETS = "exe/linux/logServerTargets.cfg";
/** The folder the game's processes run in: a log target's relative path is from here. */
export const GAME_DIR = "exe/linux";

export interface AuditDeps {
  store: () => Promise<Store>;
  iso: () => string;
  /** Why the game's database cannot be read; undefined when it can. */
  dbUnset: () => string | undefined;
  sqlplus?: (script: string, signal?: AbortSignal) => Promise<{ code: number; out: string }>;
  /** A file under the game's main folder, from the game's container; undefined when it cannot be read. */
  readFile: (relative: string, signal?: AbortSignal) => Promise<string | undefined>;
  /** A log file and its rolled-over files under the game's main folder, newest first; a sentence when they cannot be listed. */
  logFiles: (relative: string, signal?: AbortSignal) => Promise<LogFile[] | string>;
  /** The last `bytes` of a file under the game's main folder; undefined when it cannot be read. */
  logTail: (relative: string, bytes: number, signal?: AbortSignal) => Promise<string | undefined>;
  /** The test list and the staff characters as they stand now. */
  testCharacters: () => Promise<readonly string[]>;
  staffCharacters: readonly string[];
}

/** What the report holds: the same for the tool and the page. */
export interface AuditReport {
  since: string;
  days: number;
  given: {
    budget: BudgetGiftAmounts;
    byGiver: Array<{ giver: string; gifts: number; value: number }>;
    recent: Array<{ ts: string; giver: string; player: string; what: string; value: number; source: string; state: string }>;
  };
  changes: Array<{ ts: string; who: string; tool: string; player?: string; result: string }>;
  testList: Array<{ ts: string; who: string; result: string }>;
  team: {
    /** The names the team is found from. */
    from: string[];
    accounts: Array<{ account: string; characters: string[] }>;
    listings: Array<{ seller: string; account: string; item: string; buyNow: number; minBid: number }>;
    /** Why the game's database could not be read. */
    why?: string;
  };
  logging: LoggingFacts;
  /** What the game's own logs say the team did, in the period (game-log.ts). */
  gameLog: GameLogView;
  notCovered: NotCovered[];
}

export interface GameLogView {
  /** Each log file read: which log, its path under the game's exe/linux folder, its size and how much of its end was read. */
  files: Array<{ log: string; path: string; bytes: number; read: number }>;
  /** The team's lines, newest first, at most LOG_ROWS_MAX. */
  actions: GameLogAction[];
  /** Lines of the two logs in the period, and how many of them are the team's. */
  lines: number;
  team: number;
  /** How a line was matched to the team: by the characters and accounts read from the game's database, or by first name. */
  matched: "account" | "name";
  /** Why nothing of the game's logs is shown: both off, not known, or not read. */
  why?: string;
  /** Why one log that is on could not be read. */
  problems: string[];
  /**
   * The client's own requests of the team's characters in god mode (#389), counted by character and command and not in
   * `actions`. Their lines are given only when asked for (`housekeeping`); otherwise `actions` is empty.
   */
  housekeeping: Housekeeping;
}

const ROWS = 50;

/** Who gave or called: the agent by its name, a person, or the role and the client. */
const whoOf = (r: { role: string; client: string; agentName?: string; agent?: string; person?: string }): string =>
  r.agentName ?? (r.agent ? `agent ${r.agent}` : r.person !== undefined && r.role === "operator" ? `a person (${r.person || "web"})` : `${r.role}${r.client ? ` (${r.client})` : ""}`);

const LOG_NAMES = { customerService: "the customer service log", godMode: "the god mode log" } as const;

export function createAudit(d: AuditDeps) {
  async function team(store: Store, signal?: AbortSignal): Promise<{ view: AuditReport["team"]; read?: TeamRead }> {
    const from = [...new Set([...(await d.testCharacters()), ...d.staffCharacters].map((n) => n.trim().toLowerCase()).filter(Boolean))].sort();
    const unset = d.dbUnset();
    if (unset || !d.sqlplus) return { view: { from, accounts: [], listings: [], why: unset ?? "this server has no database container" } };
    if (!from.length) return { view: { from, accounts: [], listings: [], why: "the test list and the staff characters are empty: there is nobody to look up" } };
    try {
      const r = await d.sqlplus(teamScript(from), signal);
      if (r.code !== 0) return { view: { from, accounts: [], listings: [], why: `the game's database refused (sqlplus exited ${r.code}): ${r.out.trim().slice(0, 200) || "no output"}` } };
      const read = parseTeam(r.out);
      const key = await accountSecret(store);
      const label = (station: string) => accountLabel(accountKey(key, station));
      const byAccount = new Map<string, string[]>();
      const accountOf = new Map<string, string>();
      for (const c of read.characters) {
        const a = label(c.station);
        byAccount.set(a, [...(byAccount.get(a) ?? []), c.name]);
        accountOf.set(c.oid, a);
      }
      const nameOf = new Map(read.characters.map((c) => [c.oid, c.name]));
      return {
        read,
        view: {
          from,
          accounts: [...byAccount].map(([account, characters]) => ({ account, characters: characters.sort() })).sort((a, b) => a.account.localeCompare(b.account)),
          listings: read.listings.map((l) => ({ seller: nameOf.get(l.seller) ?? `object ${l.seller}`, account: accountOf.get(l.seller) ?? "unknown", item: l.item, buyNow: l.buyNow, minBid: l.minBid })),
        },
      };
    } catch (e) {
      return { view: { from, accounts: [], listings: [], why: e instanceof Error ? e.message : String(e) } };
    }
  }

  async function logging(signal?: AbortSignal): Promise<LoggingFacts> {
    const [options, targets] = await Promise.all([d.readFile(LOCAL_OPTIONS, signal).catch(() => undefined), d.readFile(LOG_TARGETS, signal).catch(() => undefined)]);
    const missing = [options === undefined ? LOCAL_OPTIONS : "", targets === undefined ? LOG_TARGETS : ""].filter(Boolean);
    return parseLogging(options, targets, missing.length ? `${missing.join(" and ")} could not be read from the game's container` : undefined);
  }

  /**
   * One log file, read from its newest end: the file, then its rolled-over files, newest first, until LOG_READ_BYTES are
   * read or a file starts before the period. Read only (`tail -c`), never the whole of a large file.
   */
  async function readLog(path: string, index: TeamIndex, since: string, signal?: AbortSignal): Promise<LogReadOutcome & { files?: Array<{ path: string; bytes: number; read: number }> }> {
    if (!safeLogPath(path)) return { why: `its file ${JSON.stringify(path.slice(0, 80))} is not a path this report reads (letters, digits and . _ - / only, never ..)` };
    const relative = path.startsWith("/") ? path : `${GAME_DIR}/${path}`;
    const listed = await d.logFiles(relative, signal).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    if (typeof listed === "string") return { why: listed };
    if (!listed.length) return { why: `the game has not written ${path}: the game writes it from its first start after the line was added to its configuration` };
    let budget = LOG_READ_BYTES;
    let bounded = false;
    const chunks: Array<{ path: string; bytes: number; read: number; text: string }> = [];
    for (const f of listed) {
      if (budget <= 0) {
        bounded = true;
        break;
      }
      const n = Math.min(f.bytes, budget);
      const text = n === 0 ? "" : await d.logTail(f.path, n, signal);
      if (text === undefined) return { why: `${f.path} could not be read from the game's container` };
      chunks.push({ path: f.path, bytes: f.bytes, read: n, text });
      budget -= n;
      if (n < f.bytes) {
        bounded = true;
        break;
      }
      // the whole file was read: when it starts before the period, the older files hold nothing of it
      const first = parseLogChunk(text, true).lines[0];
      if (first && first.ts < since) break;
    }
    const read = readGameLog(chunks, index, since, bounded);
    const shown = (p: string) => (p.startsWith(`${GAME_DIR}/`) ? p.slice(GAME_DIR.length + 1) : p);
    return { read, files: read.files.map((f) => ({ ...f, path: shown(f.path) })) };
  }

  /** The game's two logs: each that is on is read once (both may be one file), and their team's lines put together. */
  async function gameLog(log: LoggingFacts, index: TeamIndex, matched: GameLogView["matched"], since: string, shown: boolean, signal?: AbortSignal): Promise<{ view: GameLogView; reads: { customerService?: LogReadOutcome; godMode?: LogReadOutcome } }> {
    const empty = { files: [], actions: [], lines: 0, team: 0, matched, problems: [], housekeeping: joinHousekeeping([]) };
    const on = (["customerService", "godMode"] as const).filter((k) => log[k] === "on" && log.files?.[k]);
    if (!on.length) {
      const why =
        log.customerService === "unknown" || log.godMode === "unknown"
          ? `whether the game writes its logs is not known: ${log.why ?? "its logging configuration could not be read"}`
          : "the game writes neither its customer service log nor its god mode log";
      return { view: { ...empty, why }, reads: {} };
    }
    const byPath = new Map<string, Array<"customerService" | "godMode">>();
    for (const k of on) {
      const p = log.files?.[k] ?? "";
      byPath.set(p, [...(byPath.get(p) ?? []), k]);
    }
    const reads: { customerService?: LogReadOutcome; godMode?: LogReadOutcome } = {};
    const view: GameLogView = { ...empty, files: [], actions: [], problems: [] };
    const kept: Housekeeping[] = [];
    for (const [path, keys] of byPath) {
      const r = await readLog(path, index, since, signal);
      for (const k of keys) reads[k] = r.read ? { read: r.read } : { why: r.why ?? "not read" };
      const names = keys.map((k) => LOG_NAMES[k]).join(" and ");
      if (!r.read) {
        view.problems.push(`${names}: ${r.why ?? "not read"}`);
        continue;
      }
      for (const f of r.files ?? []) view.files.push({ log: names, ...f });
      view.actions.push(...r.read.actions);
      kept.push(r.read.housekeeping);
      view.lines += r.read.lines;
      view.team += r.read.team;
    }
    view.actions = view.actions.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0)).slice(0, LOG_ROWS_MAX);
    const housekeeping = joinHousekeeping(kept);
    view.housekeeping = shown ? housekeeping : { ...housekeeping, actions: [] };
    return { view, reads };
  }

  return {
    /**
     * The report, from the store, the game's database, its configuration and its logs. Read only; never throws for the
     * game's part. `housekeeping`: give the lines of the client's own requests too, not only their count (#389).
     */
    async report(days: number = AUDIT_DAYS_DEFAULT, signal?: AbortSignal, o: { housekeeping?: boolean } = {}): Promise<AuditReport> {
      if (!Number.isInteger(days) || days < 1 || days > AUDIT_DAYS_MAX) throw new Refusal(`days: how far back, a whole number from 1 to ${AUDIT_DAYS_MAX}`);
      const store = await d.store();
      const now = d.iso();
      const since = new Date(Date.parse(now) - days * 86_400_000).toISOString();
      const budget = await store.budgetGiftAmounts({ since }, now);
      const gifts = (await store.gifts({ since })).filter((g) => g.state !== "dropped");
      const by = new Map<string, { gifts: number; value: number }>();
      for (const g of gifts) {
        const who = g.source === "tool" ? whoOf(g) : g.source === "quest" ? "the service (a quest's reward)" : g.source === "arc" ? "the service (an arc's payout)" : "the service (an event's attendance)";
        const row = by.get(who) ?? { gifts: 0, value: 0 };
        by.set(who, { gifts: row.gifts + 1, value: row.value + g.value });
      }
      const calls = await store.calls({ since, limit: 2000 });
      const changes = calls.filter((c) => !c.isError && c.tool !== "test_list" && changesSomething(c.tool, safeArgs(c.args)));
      const tests = calls.filter((c) => c.tool === "test_list");
      const log = await logging(signal);
      const theTeam = await team(store, signal);
      const index = teamIndex(theTeam.read?.characters ?? [], theTeam.view.from);
      const game = await gameLog(log, index, theTeam.read ? "account" : "name", since, o.housekeeping === true, signal);
      return {
        since,
        days,
        given: {
          budget,
          byGiver: [...by].map(([giver, v]) => ({ giver, ...v })).sort((a, b) => b.value - a.value),
          recent: gifts.slice(0, ROWS).map((g) => ({ ts: g.ts, giver: g.source === "tool" ? whoOf(g) : `the service (${g.source})`, player: g.player, what: `${g.kind}${g.name ? ` ${g.name}` : ""} x${g.amount}`, value: g.value, source: g.source, state: g.state })),
        },
        changes: changes.slice(0, ROWS).map((c) => ({ ts: c.ts, who: whoOf(c), tool: c.tool, ...(c.player ? { player: c.player } : {}), result: c.result.split("\n")[0]?.slice(0, 160) ?? "" })),
        testList: tests.slice(0, ROWS).map((c) => ({ ts: c.ts, who: whoOf(c), result: c.result.slice(0, 200) })),
        team: theTeam.view,
        logging: log,
        gameLog: game.view,
        notCovered: notCovered(log, game.reads),
      };
    },
  };
}

function safeArgs(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const KB = (n: number) => (n >= 1024 * 1024 ? `${Math.round((n / 1024 / 1024) * 10) / 10} MB` : `${Math.ceil(n / 1024)} KB`);

/** One line of the game's log about the team, in words. */
export function gameLogLine(a: GameLogAction): string {
  return `${a.ts.slice(0, 16).replace("T", " ")}Z ${a.who}${a.outside ? " (not on the lists: seen using an admin power)" : ""}: ${a.kind}: ${a.what}${a.on ? `, target ${a.on}` : ""}`;
}

/** The report as the tool answers it: plain lines. */
export function auditLines(r: AuditReport): string {
  const out: string[] = [`AUDIT, the last ${r.days} day(s) (since ${r.since.slice(0, 16)}Z). Read only. It names characters and accounts: never paste it into a public place.`];
  const { spent, given, promised, reserved } = r.given.budget;
  out.push("", "WHAT WAS GIVEN, BY WHOM");
  out.push(`${fmt(spent)} credits' worth counted (${fmt(given)} given, ${fmt(promised)} promised, ${fmt(reserved)} reserved for story starts).`);
  if (!r.given.byGiver.length) out.push("nothing");
  for (const g of r.given.byGiver) out.push(`- ${g.giver}: ${g.gifts} gift(s), ${fmt(g.value)} credits' worth`);
  for (const g of r.given.recent.slice(0, 20)) out.push(`  ${g.ts.slice(0, 16)}Z ${g.giver} gave ${g.player} ${g.what} (${fmt(g.value)}, ${g.state})`);
  out.push("", "CALLS THAT CHANGED THE GAME");
  if (!r.changes.length) out.push("none");
  for (const c of r.changes) out.push(`- ${c.ts.slice(0, 16)}Z ${c.who}: ${c.tool}${c.player ? ` on ${c.player}` : ""}: ${c.result}`);
  out.push("", "THE TEST LIST'S CHANGES");
  if (!r.testList.length) out.push("none");
  for (const t of r.testList) out.push(`- ${t.ts.slice(0, 16)}Z ${t.who}: ${t.result}`);
  out.push("", `THE TEAM (from the test list and the staff characters: ${r.team.from.join(", ") || "none"})`);
  if (r.team.why) out.push(`not read: ${r.team.why}`);
  for (const a of r.team.accounts) out.push(`- ${a.account}: ${a.characters.join(", ")}`);
  out.push("", "THE TEAM'S BAZAAR LISTINGS NOW");
  if (!r.team.why && !r.team.listings.length) out.push("none");
  for (const l of r.team.listings) out.push(`- ${l.seller} (${l.account}): ${l.item || "(no name)"}, buy now ${fmt(l.buyNow)}, minimum bid ${fmt(l.minBid)}`);
  const g = r.gameLog;
  out.push("", "THE GAME'S OWN LOGS: WHAT THE TEAM DID (admin commands, god mode, trades, credits)");
  if (g.why) out.push(`not read: ${g.why}`);
  if (r.logging.customerService === "off" && r.logging.godMode === "off") out.push(`To turn them on, add these lines to the game's ${LOCAL_OPTIONS} (on a deployment that adds a custom folder's .cfg files to it, a .cfg file there) and restart the game with nobody online: ${LOG_LINES_TO_ADD.join(" ")}`);
  for (const p of g.problems) out.push(`not read: ${p}`);
  if (g.files.length) {
    out.push(`read: ${g.files.map((f) => `${f.path} (${f.read >= f.bytes ? `all ${KB(f.bytes)}` : `the newest ${KB(f.read)} of ${KB(f.bytes)}`})`).join(", ")}; ${fmt(g.team)} of ${fmt(g.lines)} line(s) in the period are the team's (matched ${g.matched === "account" ? "by character and account" : "by first name: the game's database was not read"})`);
    if (!g.actions.length) out.push("none");
    for (const a of g.actions) out.push(`- ${gameLogLine(a)}`);
    if (g.team > g.actions.length) out.push(`(the newest ${g.actions.length} of ${fmt(g.team)})`);
    const h = g.housekeeping;
    if (h.count) {
      out.push(
        `${fmt(h.count)} client housekeeping command(s) not shown above: the game client's own requests for what a window shows (an item's attributes, a crafting window's slots), written because the character was in god mode; they change nothing (${h.by.map((b) => `${b.who} ${fmt(b.count)}: ${Object.entries(b.commands).sort(([c1, n1], [c2, n2]) => n2 - n1 || c1.localeCompare(c2)).map(([c, n]) => `${c} ${fmt(n)}`).join(", ")}`).join("; ")}).${h.actions.length ? "" : " housekeeping=true lists them."}`,
      );
      for (const a of h.actions) out.push(`  ${gameLogLine(a)}`);
      if (h.actions.length && h.count > h.actions.length) out.push(`  (the newest ${h.actions.length} of ${fmt(h.count)})`);
    }
  }
  out.push("", "NOT COVERED");
  for (const n of r.notCovered) out.push(`- ${n.source}: ${n.what}`);
  return out.join("\n");
}
