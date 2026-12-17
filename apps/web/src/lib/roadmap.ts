// The Roadmap page's rules, without React (packages/web/roadmap.test.ts): where a bar sits on the
// year, what each kind of bar means in words, and the dates a person types into "Change the dates".

/** What the page needs of a bar (packages/core/roadmap.ts, Bar). */
export interface BarLike {
  kind: "ran" | "running" | "scheduled" | "estimated" | "draft" | "missed" | "unplanned";
  from?: number;
  to?: number;
  estimatedFrom?: number;
  window?: { from?: number; to?: number };
}

/** What each kind of bar means, as the legend says it. */
export const KIND_WORDS: Readonly<Record<BarLike["kind"], string>> = {
  ran: "ran: from its start to its end",
  running: "running: solid to now, estimated after",
  scheduled: "on the roadmap, with a date",
  estimated: "estimated: it follows an arc that has not ended",
  draft: "a draft: not approved, never started by the schedule",
  missed: "missed: its window closed",
  unplanned: "approved, not on the roadmap",
};

const yearStart = (year: number) => Date.UTC(year, 0, 1);
const yearEnd = (year: number) => Date.UTC(year + 1, 0, 1);

/** Where a moment sits on a year, from 0 to 100 (percent), clamped to the year. */
export function at(t: number, year: number): number {
  const p = ((t - yearStart(year)) / (yearEnd(year) - yearStart(year))) * 100;
  return Math.max(0, Math.min(100, p));
}

/**
 * A bar's place on the year, in percent: where it starts, how wide it is, and where its estimated
 * part begins. Undefined when it has no date. An open end is drawn to the year's end, faded.
 */
export function placeOn(b: BarLike, year: number): { left: number; width: number; estimatedAt?: number; open: boolean } | undefined {
  const from = b.from ?? b.window?.from;
  if (from === undefined) return undefined;
  const open = b.to === undefined;
  const to = b.to ?? b.window?.to ?? yearEnd(year);
  const left = at(from, year);
  const width = Math.max(0.6, at(to, year) - left);
  const estimatedAt = b.estimatedFrom !== undefined && b.estimatedFrom < to ? Math.max(0, at(b.estimatedFrom, year) - left) : undefined;
  return { left, width, open, ...(estimatedAt !== undefined ? { estimatedAt } : {}) };
}

/** A date as the list shows it: "12 Apr 2027". */
export function dayWords(t: number | undefined): string {
  if (t === undefined) return "no date";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "12 Apr – 3 May 2027", "from 12 Apr 2027", "no date". */
export function spanWords(b: BarLike): string {
  const from = b.from ?? b.window?.from;
  if (from === undefined) return "no date";
  const to = b.to ?? b.window?.to;
  return to === undefined ? `from ${dayWords(from)}, open-ended` : `${dayWords(from)} – ${dayWords(to)}`;
}

/** A date field's value (yyyy-mm-dd) as the ISO time the content keeps (midnight UTC); empty stays empty. */
export function fieldToIso(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  const ms = Date.parse(`${t}T00:00:00.000Z`);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** An ISO time as a date field's value (yyyy-mm-dd); undefined gives an empty field. */
export const isoToField = (iso: string | undefined): string => (iso ? iso.slice(0, 10) : "");

/** Why dates typed into "Change the dates" cannot be saved; undefined when they can. The service checks them again. */
export function datesProblem(notBefore: string, startBy: string, endBy: string): string | undefined {
  const [a, b, c] = [fieldToIso(notBefore), fieldToIso(startBy), fieldToIso(endBy)];
  if (notBefore.trim() && !a) return "Not before is not a date.";
  if (startBy.trim() && !b) return "Start by is not a date.";
  if (endBy.trim() && !c) return "End by is not a date.";
  if (a && b && b < a) return "Start by comes before not before.";
  if (a && c && c <= a) return "End by comes before not before.";
  if (b && c && c <= b) return "End by comes before start by.";
  return undefined;
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
