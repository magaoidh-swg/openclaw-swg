// A theme's time on the Server lore page (#486), without React: its two headlines, and what its time will do in one
// sentence under it. The time itself is the schedule every timed kind shares (lib/schedule.ts reads and writes
// it); a theme takes these words of it: every year, during an event, with an arc, after an arc, until a fact of
// the game (packages/core/when.ts, WHEN_WORDS). The service decides on save; this says it while a person types.
// Tested in packages/web/theme-time.test.ts.
import { CONTENT_FORM } from "./content-form.generated";
import { isRecord } from "./schema";
import { readSchedule, type ScheduleForm } from "./schedule";

/** The two lines the news prints when a theme turns. */
export type HeadlineKey = "begins" | "ends";

/** How long a headline may be: the news' own limit. */
export const HEADLINE_MAX: number = CONTENT_FORM.schema.theme.headlines.properties.begins.maxLength;

/** A theme's headlines as its fields hold them; an empty one is not there. */
export function headlinesOf(data: string): Partial<Record<HeadlineKey, string>> {
  try {
    const value: unknown = JSON.parse(data || "{}");
    const held = isRecord(value) && isRecord(value.headlines) ? value.headlines : {};
    return Object.fromEntries((["begins", "ends"] as const).flatMap((k) => (typeof held[k] === "string" && held[k] ? [[k, held[k]]] : [])));
  } catch {
    return {};
  }
}

/** The details with one headline set; an empty one is taken out, and no headlines at all when none is left. */
export function headlineSet(details: Record<string, unknown>, which: HeadlineKey, text: string): Record<string, unknown> {
  const { headlines, ...rest } = details;
  const held = isRecord(headlines) ? { ...headlines } : {};
  if (text) held[which] = text;
  else delete held[which];
  return Object.keys(held).length ? { ...rest, headlines: held } : rest;
}

const dayMonth = (local: string): string => new Date(local).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
const moment = (local: string): string => new Date(local).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const listed = (xs: readonly string[]): string => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Whether a theme's fields say anything of its time: its dates or a word of its schedule. */
export function hasTime(draft: { data: string; starts: string; ends: string }): boolean {
  return Boolean(draft.starts || draft.ends || Object.keys(readSchedule(draft.data)).length);
}

/**
 * What a theme's time will do, in one sentence under it: "No time: always in force…", "In force each year from 20
 * December to 6 January…". `titles`: the names of the events and arcs it names, by their ids, where the page has them.
 * The dates are the browser's, as the form shows them.
 */
export function themeTimeLine(draft: { data: string; starts: string; ends: string }, titles: ReadonlyMap<string, string> = new Map()): string {
  if (!hasTime(draft)) return "No time: always in force, as a setting is, while it is approved and switched on. Give it dates, a season, an event, an arc or a fact of the game, and it is told only then.";
  const s: ScheduleForm = readSchedule(draft.data);
  const title = (id: string) => titles.get(id) ?? id;
  const parts: string[] = [];
  if (s.repeat === "yearly" && draft.starts && draft.ends) parts.push(`each year from ${dayMonth(draft.starts)} to ${dayMonth(draft.ends)}, first in ${new Date(draft.starts).getFullYear()}; it comes back by itself and is never ended`);
  else if (draft.starts && draft.ends) parts.push(`from ${moment(draft.starts)} until ${moment(draft.ends)}; then this application ends it`);
  else if (draft.starts) parts.push(`from ${moment(draft.starts)}, with no end`);
  else if (draft.ends) parts.push(`until ${moment(draft.ends)}; then this application ends it`);
  if (s.during) parts.push(`while the event ${title(s.during)} is in force`);
  if (s.with) parts.push(`while the arc ${title(s.with)} runs`);
  for (const f of s.follows ?? []) if (f.arc.length) parts.push(`after ${listed(f.arc.map(title))} ended${f.outcomes?.length ? ` with ${f.outcomes.join(" or ")}` : ""}${f.afterDays ? `, ${f.afterDays} day${f.afterDays === 1 ? "" : "s"} later` : ""}${s.maxDays ? `, for ${s.maxDays} day${s.maxDays === 1 ? "" : "s"}` : ""}`);
  if (s.until?.kind === "war" && s.until.region) parts.push(`until ${s.until.side === "rebel" ? "the Rebels hold" : "the Empire holds"} ${s.until.share ? `at least ${s.until.share}% of ` : ""}${s.until.region}`);
  else if (s.until?.type) parts.push(`until ${s.until.type} ${s.until.days ? `has ${s.until.days} day${s.until.days === 1 ? "" : "s"} left or fewer` : "is gone"}${s.until.planet ? ` on ${s.until.planet}` : ""}`);
  return `In force ${parts.join(", and ")}. All of it at once; told to agents only then, and seven days before as coming.`;
}
