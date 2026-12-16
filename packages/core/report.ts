/**
 * A player's `/report` as the game writes it (the bridge's `report` event, bridge 3): who reported
 * whom, the reason when they typed one, and the chat lines the game attached. The service opens a
 * support ticket for it (drivers/swg-source/tickets.ts); nothing is done to the reported player
 * without a person. Pure: no I/O.
 *
 * The event, as the game writes it (docs/design/gm-bridge-protocol.md):
 *   {"ts":…,"type":"report","player":"Reporter","oid":"123","scene":"tatooine","reported":"Bob",
 *    "reported_oid":"456","reason":"…","lines":["<time> [<channel>] <from>[ -> <to>]: <text>",…],
 *    "lines_total":7,"lines_left_out":0}
 */

export interface GameReport {
  /** When the game wrote it. */
  at: string;
  /** The reporter's first name, lower case: the ticket is theirs. */
  reporter: string;
  reporterOid: string;
  scene?: string;
  /** The reported player as the game named them. */
  reported: string;
  /** "0" when the game had none. */
  reportedOid: string;
  /** What the reporter typed after a `|`; empty in the usual case. */
  reason: string;
  /** The chat lines the game attached, oldest first. */
  lines: string[];
  linesTotal: number;
  linesLeftOut: number;
}

/** Longest reason kept, and longest chat line: what the game writes, at most. */
export const REPORT_REASON_MAX = 300;
export const REPORT_LINE_MAX = 300;
/** Most lines kept from one report: the game writes at most 2,600 bytes of them. */
export const REPORT_LINES_MAX = 120;

const NAME = /^[A-Za-z][A-Za-z'-]{0,39}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
const oid = (v: unknown): string => (typeof v === "string" || typeof v === "number") && /^-?\d{1,20}$/.test(String(v)) ? String(v) : "0";

/** A character's first name, as a ticket names its player; undefined when it is not a name. */
export function firstName(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  const first = name.trim().split(/\s+/)[0] ?? "";
  return NAME.test(first) ? first.toLowerCase() : undefined;
}

/** The report in a `report` event's line; undefined when it is not one the service can act on. */
export function reportOf(raw: string): GameReport | undefined {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(v) || v.type !== "report") return undefined;
  const reporter = firstName(v.player);
  const reported = typeof v.reported === "string" ? v.reported.trim().slice(0, 60) : "";
  if (!reporter || !firstName(reported)) return undefined;
  const lines = (Array.isArray(v.lines) ? v.lines : [])
    .filter((l): l is string => typeof l === "string" && l.trim() !== "")
    .slice(0, REPORT_LINES_MAX)
    .map((l) => l.slice(0, REPORT_LINE_MAX));
  return {
    at: typeof v.ts === "string" ? v.ts : "",
    reporter,
    reporterOid: oid(v.oid),
    ...(typeof v.scene === "string" && /^[a-z0-9_]{1,40}$/.test(v.scene) ? { scene: v.scene } : {}),
    reported,
    reportedOid: oid(v.reported_oid),
    reason: typeof v.reason === "string" ? v.reason.trim().slice(0, REPORT_REASON_MAX) : "",
    lines,
    linesTotal: Math.max(count(v.lines_total), lines.length),
    linesLeftOut: count(v.lines_left_out),
  };
}

/** One report, however often its line is read: the time, the reporter and whom they reported. */
export function reportKey(r: GameReport): string {
  return `report:${r.at}:${r.reporterOid}:${r.reported.toLowerCase()}`;
}

/** The key of the reporter's open ticket about one player: a second report of the same player adds to it. */
export function reportPairKey(r: GameReport): string {
  return `report-open:${r.reporter}:${firstName(r.reported) ?? r.reported.toLowerCase()}`;
}

/** What the ticket says the player reported, in their words when they typed a reason. */
export function reportWords(r: Pick<GameReport, "reported" | "reason">): string {
  return r.reason ? `Reported ${r.reported}: ${r.reason}` : `Reported ${r.reported}. No reason was typed with the report.`;
}

/** The ticket's entry for the attached chat: one line, and the lines are its data. */
export function reportEntryText(r: GameReport): string {
  const kept = r.lines.length;
  const left = r.linesLeftOut ? `; ${r.linesLeftOut} more were left out by the game` : "";
  return `${r.reporter} reported ${r.reported}${r.scene ? ` on ${r.scene}` : ""}, with ${kept} chat line(s) the game attached${left}.`;
}

/** The question the reporter is asked once, in a window, when they typed no reason: short enough for a tell. */
export function reasonQuestion(reported: string): string {
  return `You reported ${reported}. What happened? A person reads your report with the chat the game attached.`;
}

/** The data kept with the report's entry. */
export interface ReportData {
  reported: string;
  reportedOid: string;
  scene?: string;
  reason: string;
  lines: string[];
  linesTotal: number;
  linesLeftOut: number;
  at: string;
}

export function reportData(r: GameReport): ReportData {
  return { reported: r.reported, reportedOid: r.reportedOid, ...(r.scene ? { scene: r.scene } : {}), reason: r.reason, lines: r.lines, linesTotal: r.linesTotal, linesLeftOut: r.linesLeftOut, at: r.at };
}
