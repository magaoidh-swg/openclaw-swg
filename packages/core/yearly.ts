/**
 * A year of arcs (issue #191, slice 7): an arc approved with "repeats yearly" gets next year's copy,
 * written by rule when it has ended, expired or been missed. The copy is a draft: a person reads,
 * approves and arms it, as any other. It is written once for each arc. No I/O here; the clock
 * (arc-clock.ts, `yearlyDrafts`) reads and writes.
 */
import type { Content } from "./store.js";

/**
 * The same moment so many years on, in UTC, counted from the moment itself and not year by year: 29 February
 * becomes 28 February in a year that has none, and is 29 February again four years on.
 */
export function yearsOn(ms: number, years: number): number {
  const d = new Date(ms);
  const year = d.getUTCFullYear() + years;
  const month = d.getUTCMonth();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), last);
  return Date.UTC(year, month, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

/** The same moment a year on, in UTC: 29 February becomes 28 February. Undefined stays undefined. */
export function yearOn(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return undefined;
  return new Date(yearsOn(t, 1)).toISOString();
}

/** The key under which the clock keeps the id of an arc's next-year copy, so it is written once. */
export const yearlyKey = (arc: string) => `arc.yearly.${arc}`;
/** Set when the copy under `yearlyKey` was archived before it ran: a person said no to that year (issue #305). */
export const yearlyDeclinedKey = (arc: string) => `arc.yearly.declined.${arc}`;

/**
 * Next year's draft of a yearly arc: the same words, phases and rules, its dates a year on, and
 * the arcs it follows or must not run with replaced by their own next-year copies where those
 * were written (`copies`: last year's id to the copy's). Without a copy, an arc is named as it
 * was: the Roadmap page shows what that means, and a person edits it.
 */
export function nextYear(arc: Pick<Content, "title" | "summary" | "text" | "data" | "author" | "starts" | "ends" | "scope">, copies: ReadonlyMap<string, string>): Pick<Content, "title" | "summary" | "text" | "data" | "author" | "starts" | "ends" | "scope"> {
  let data: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(arc.data || "{}");
    if (typeof v === "object" && v !== null && !Array.isArray(v)) data = v as Record<string, unknown>;
  } catch {
    data = {};
  }
  const mapped = (id: unknown) => (typeof id === "string" ? (copies.get(id) ?? id) : id);
  const schedule = typeof data.schedule === "object" && data.schedule !== null ? { ...(data.schedule as Record<string, unknown>) } : undefined;
  if (schedule) {
    if (typeof schedule.startBy === "string") schedule.startBy = yearOn(schedule.startBy);
    if (Array.isArray(schedule.follows)) {
      schedule.follows = schedule.follows.map((f: unknown) => {
        if (typeof f !== "object" || f === null) return f;
        const one = f as Record<string, unknown>;
        return { ...one, arc: Array.isArray(one.arc) ? one.arc.map(mapped) : mapped(one.arc) };
      });
    }
    if (Array.isArray(schedule.notWith)) schedule.notWith = schedule.notWith.map(mapped);
  }
  const next = { ...data, ...(schedule ? { schedule } : {}) };
  return {
    title: arc.title,
    summary: arc.summary,
    text: arc.text,
    data: JSON.stringify(next),
    author: arc.author,
    starts: yearOn(arc.starts),
    ends: yearOn(arc.ends),
    ...(arc.scope ? { scope: arc.scope } : {}),
  };
}
