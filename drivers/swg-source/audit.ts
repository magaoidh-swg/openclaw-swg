/**
 * The audit report (issue #333; packages/core/audit.ts has the rules): read only, for the owner alone.
 *
 *   the tool audit (the developer's) or the Audit page (behind the password, asked again) → report:
 *     the store: what was given and by whom, calls that changed the game, the test list's changes
 *     the game's database, read only: the team's characters by account, and their bazaar listings now
 *     the game's container: its logging configuration, for the "Not covered" list
 *
 * It never writes anything, and never shows an account's id: an account is a short label of its keyed hash.
 */
import { accountKey } from "../../packages/core/attendance.js";
import { accountLabel, AUDIT_DAYS_DEFAULT, AUDIT_DAYS_MAX, notCovered, parseLogging, parseTeam, teamScript, type LoggingFacts, type NotCovered } from "../../packages/core/audit.js";
import { fmt } from "../../packages/core/budget.js";
import type { Store } from "../../packages/core/store.js";
import { changesSomething } from "./changes.js";
import { accountSecret } from "./events.js";
import { Refusal } from "./parse.js";

/** The game's logging configuration, under the game's main folder. */
export const LOCAL_OPTIONS = "exe/linux/localOptions.cfg";
export const LOG_TARGETS = "exe/linux/logServerTargets.cfg";

export interface AuditDeps {
  store: () => Promise<Store>;
  iso: () => string;
  /** Why the game's database cannot be read; undefined when it can. */
  dbUnset: () => string | undefined;
  sqlplus?: (script: string, signal?: AbortSignal) => Promise<{ code: number; out: string }>;
  /** A file under the game's main folder, from the game's container; undefined when it cannot be read. */
  readFile: (relative: string, signal?: AbortSignal) => Promise<string | undefined>;
  /** The test list and the staff characters as they stand now. */
  testCharacters: () => Promise<readonly string[]>;
  staffCharacters: readonly string[];
}

/** What the report holds: the same for the tool and the page. */
export interface AuditReport {
  since: string;
  days: number;
  given: {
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
  notCovered: NotCovered[];
}

const ROWS = 50;

/** Who gave or called: the agent by its name, a person, or the role and the client. */
const whoOf = (r: { role: string; client: string; agentName?: string; agent?: string; person?: string }): string =>
  r.agentName ?? (r.agent ? `agent ${r.agent}` : r.person !== undefined && r.role === "operator" ? `a person (${r.person || "web"})` : `${r.role}${r.client ? ` (${r.client})` : ""}`);

export function createAudit(d: AuditDeps) {
  async function team(store: Store, signal?: AbortSignal): Promise<AuditReport["team"]> {
    const from = [...new Set([...(await d.testCharacters()), ...d.staffCharacters].map((n) => n.trim().toLowerCase()).filter(Boolean))].sort();
    const unset = d.dbUnset();
    if (unset || !d.sqlplus) return { from, accounts: [], listings: [], why: unset ?? "this server has no database container" };
    if (!from.length) return { from, accounts: [], listings: [], why: "the test list and the staff characters are empty: there is nobody to look up" };
    try {
      const r = await d.sqlplus(teamScript(from), signal);
      if (r.code !== 0) return { from, accounts: [], listings: [], why: `the game's database refused (sqlplus exited ${r.code}): ${r.out.trim().slice(0, 200) || "no output"}` };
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
        from,
        accounts: [...byAccount].map(([account, characters]) => ({ account, characters: characters.sort() })).sort((a, b) => a.account.localeCompare(b.account)),
        listings: read.listings.map((l) => ({ seller: nameOf.get(l.seller) ?? `object ${l.seller}`, account: accountOf.get(l.seller) ?? "unknown", item: l.item, buyNow: l.buyNow, minBid: l.minBid })),
      };
    } catch (e) {
      return { from, accounts: [], listings: [], why: e instanceof Error ? e.message : String(e) };
    }
  }

  async function logging(signal?: AbortSignal): Promise<LoggingFacts> {
    const [options, targets] = await Promise.all([d.readFile(LOCAL_OPTIONS, signal).catch(() => undefined), d.readFile(LOG_TARGETS, signal).catch(() => undefined)]);
    const missing = [options === undefined ? LOCAL_OPTIONS : "", targets === undefined ? LOG_TARGETS : ""].filter(Boolean);
    return parseLogging(options, targets, missing.length ? `${missing.join(" and ")} could not be read from the game's container` : undefined);
  }

  return {
    /** The report, from the store, the game's database and its configuration. Read only; never throws for the game's part. */
    async report(days: number = AUDIT_DAYS_DEFAULT, signal?: AbortSignal): Promise<AuditReport> {
      if (!Number.isInteger(days) || days < 1 || days > AUDIT_DAYS_MAX) throw new Refusal(`days: how far back, a whole number from 1 to ${AUDIT_DAYS_MAX}`);
      const store = await d.store();
      const since = new Date(Date.parse(d.iso()) - days * 86_400_000).toISOString();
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
      return {
        since,
        days,
        given: {
          byGiver: [...by].map(([giver, v]) => ({ giver, ...v })).sort((a, b) => b.value - a.value),
          recent: gifts.slice(0, ROWS).map((g) => ({ ts: g.ts, giver: g.source === "tool" ? whoOf(g) : `the service (${g.source})`, player: g.player, what: `${g.kind}${g.name ? ` ${g.name}` : ""} x${g.amount}`, value: g.value, source: g.source, state: g.state })),
        },
        changes: changes.slice(0, ROWS).map((c) => ({ ts: c.ts, who: whoOf(c), tool: c.tool, ...(c.player ? { player: c.player } : {}), result: c.result.split("\n")[0]?.slice(0, 160) ?? "" })),
        testList: tests.slice(0, ROWS).map((c) => ({ ts: c.ts, who: whoOf(c), result: c.result.slice(0, 200) })),
        team: await team(store, signal),
        logging: log,
        notCovered: notCovered(log),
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

/** The report as the tool answers it: plain lines. */
export function auditLines(r: AuditReport): string {
  const out: string[] = [`AUDIT, the last ${r.days} day(s) (since ${r.since.slice(0, 16)}Z). Read only. It names characters and accounts: never paste it into a public place.`];
  out.push("", "WHAT WAS GIVEN, BY WHOM");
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
  out.push("", "NOT COVERED");
  for (const n of r.notCovered) out.push(`- ${n.source}: ${n.what}`);
  return out.join("\n");
}
