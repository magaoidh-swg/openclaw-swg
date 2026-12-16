/**
 * Conditions: the kinds of requirement an arc's schedule can hold, each checked against the facts
 * of one moment and said in a sentence for people and agents.
 *
 * A condition is met, not met, or unknown. **Unknown is never taken for true**: an arc waits rather
 * than start on a guess (zones follow the same rule). The clock gathers the facts; this file only
 * reads them, so the same answer is given to the clock, the arc's page and the roadmap.
 *
 * No I/O here.
 */

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Outcome words a following arc may name for an arc that did not end after its last phase. */
export const SPECIAL_OUTCOMES = ["expired", "cancelled"] as const;

/** The most days left a resource condition may name: a type lives 7 to 21 days. */
export const RESOURCE_DAYS_MAX = 21;

/** What the resource report's newest reading says of one type: its planets and days left. `null`: the reading does not have it (it is gone). */
export type ResourceFact = { name: string; planets: readonly string[]; daysLeft: number } | null;

/** How another arc's run stands, as a condition reads it. */
export interface RunFact {
  state: "running" | "suspended" | "ended" | "cancelled";
  started: string;
  ended?: string;
  endCause?: string;
  outcome?: string;
}

/** The facts of one moment. */
export interface Facts {
  now: number;
  /** Every arc's run, by the arc's id. An arc that never started has none. */
  runs: ReadonlyMap<string, RunFact>;
  /** The events of the canon in force now. */
  eventsInForce: ReadonlySet<string>;
  /** How many characters are online; undefined when it is not known. */
  online?: number;
  /** Since when a timed condition has held, by its key (`players`, `hold`). */
  since?: Readonly<Record<string, number>>;
  /** Titles for sentences, by id; the id is said when one is missing. */
  titles?: ReadonlyMap<string, string>;
  /** The run of the arc being judged, when it has one. */
  self?: RunFact;
  /** A resource type by its name, from the resource report's newest reading (#172). Undefined, or no function: there is no reading. */
  resource?: (type: string) => ResourceFact | undefined;
  /** When that reading was made (ISO), for the sentence that says why something moved. */
  resourceRead?: string;
}

export type Condition =
  | { kind: "not_before"; at: string }
  | { kind: "start_by"; at: string }
  | { kind: "players"; min?: number; max?: number; minutes: number }
  | { kind: "follows"; arcs: readonly string[]; outcomes?: readonly string[]; afterDays?: number }
  | { kind: "not_with"; arcs: readonly string[] }
  | { kind: "during"; event: string }
  | { kind: "end_by"; at: string }
  | { kind: "max_days"; days: number }
  | { kind: "ends_with_event"; event: string }
  | { kind: "hold"; playersBelow: number; minutes: number }
  // a resource type is gone (from a planet, or from every planet), or, with days, has that many days left or fewer (#172)
  | { kind: "resource"; type: string; planet?: string; days?: number };

export type Verdict = { met: true } | { met: false; why: string } | { met: "unknown"; why: string };

const title = (f: Pick<Facts, "titles">, id: string) => f.titles?.get(id) ?? id;
const either = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A date as the sentences say it: the instant in UTC, to the minute. */
export const dateWords = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** How long a timed condition has held, in minutes; 0 when it has not. */
function heldFor(f: Facts, key: string): number {
  const since = f.since?.[key];
  return since === undefined ? 0 : Math.max(0, (f.now - since) / MINUTE);
}

/** The count of players is inside min and max: the timed part aside. Undefined when nobody knows. */
export function playersInRange(c: { min?: number; max?: number }, online: number | undefined): boolean | undefined {
  if (online === undefined) return undefined;
  return (c.min === undefined || online >= c.min) && (c.max === undefined || online <= c.max);
}

/** Does a followed arc's run give what this follower names? undefined while it has not ended. */
export function followMatch(run: RunFact | undefined, outcomes: readonly string[] | undefined): boolean | undefined {
  if (!run || run.state === "running" || run.state === "suspended") return undefined;
  const named = outcomes ?? [];
  if (run.state === "cancelled" || run.endCause === "cancelled" || run.endCause === "out_of_canon") return named.includes("cancelled");
  if (run.endCause === "expired" || run.endCause === "event") return named.includes("expired");
  const real = named.filter((o) => !(SPECIAL_OUTCOMES as readonly string[]).includes(o));
  return real.length ? run.outcome !== undefined && real.includes(run.outcome) : true;
}

/** How a followed arc ended, in a few words: "ended with Anchorhead fell", "was cancelled". */
function endedWords(run: RunFact): string {
  if (run.state === "cancelled" || run.endCause === "cancelled") return "was cancelled";
  if (run.endCause === "out_of_canon") return "was taken out of the canon";
  if (run.endCause === "expired" || run.endCause === "event") return "expired";
  return run.outcome ? `ended with ${run.outcome}` : "ended";
}

/** Check one condition against the facts. */
export function check(c: Condition, f: Facts): Verdict {
  switch (c.kind) {
    case "not_before":
      return f.now >= Date.parse(c.at) ? { met: true } : { met: false, why: `not before ${dateWords(c.at)}` };
    case "start_by":
      return f.now <= Date.parse(c.at) ? { met: true } : { met: false, why: `its start by date (${dateWords(c.at)}) has passed` };
    case "players": {
      const inRange = playersInRange(c, f.online);
      if (inRange === undefined) return { met: "unknown", why: "it is not known who is online" };
      if (!inRange) return { met: false, why: `${plural(f.online ?? 0, "character")} online, and it needs ${rangeWords(c)}` };
      const held = heldFor(f, "players");
      return held >= c.minutes ? { met: true } : { met: false, why: `${rangeWords(c)} online for ${plural(c.minutes, "minute")}: so far for ${plural(Math.floor(held), "minute")}` };
    }
    case "follows": {
      const runs = c.arcs.map((a) => ({ arc: a, run: f.runs.get(a) }));
      const matched = runs.filter((r) => followMatch(r.run, c.outcomes) === true);
      if (!matched.length) {
        const open = runs.filter((r) => followMatch(r.run, c.outcomes) === undefined);
        if (open.length) return { met: false, why: `${either(open.map((r) => title(f, r.arc)))} has not ended` };
        return { met: false, why: runs.map((r) => `${title(f, r.arc)} ${r.run ? endedWords(r.run) : "never started"}`).join("; ") };
      }
      if (!c.afterDays) return { met: true };
      // the earliest the delay is over, of the arcs that gave what is named
      const ready = Math.min(...matched.map((r) => Date.parse(r.run?.ended ?? "") + (c.afterDays ?? 0) * DAY).filter((t) => !Number.isNaN(t)));
      return f.now >= ready ? { met: true } : { met: false, why: `${plural(c.afterDays, "day")} after ${either(matched.map((r) => title(f, r.arc)))} ended: from ${dateWords(new Date(ready).toISOString())}` };
    }
    case "not_with": {
      const running = c.arcs.filter((a) => {
        const s = f.runs.get(a)?.state;
        return s === "running" || s === "suspended";
      });
      return running.length ? { met: false, why: `${either(running.map((a) => title(f, a)))} is running` } : { met: true };
    }
    case "during":
    case "ends_with_event":
      return f.eventsInForce.has(c.event) ? { met: true } : { met: false, why: `the event ${title(f, c.event)} is not in force` };
    case "end_by":
      return f.now < Date.parse(c.at) ? { met: true } : { met: false, why: `its end by date (${dateWords(c.at)}) has passed` };
    case "max_days": {
      // counted in calendar days from the start, pauses included: it is about the calendar, not the story's clock
      const started = f.self ? Date.parse(f.self.started) : Number.NaN;
      if (Number.isNaN(started)) return { met: true };
      return f.now < started + c.days * DAY ? { met: true } : { met: false, why: `it has run its ${plural(c.days, "day")} at most` };
    }
    case "hold": {
      if (f.online === undefined) return { met: "unknown", why: "it is not known who is online" };
      if (f.online >= c.playersBelow) return { met: true };
      const held = heldFor(f, "hold");
      return held >= c.minutes ? { met: false, why: `fewer than ${plural(c.playersBelow, "character")} online for ${plural(c.minutes, "minute")}` } : { met: true };
    }
    case "resource": {
      const fact = f.resource?.(c.type);
      if (fact === undefined) return { met: "unknown", why: "the resource report has no reading" };
      const live = fact !== null && (!c.planet || fact.planets.includes(c.planet));
      // a type that is gone has fewer days left than any
      if (!live || (c.days !== undefined && fact.daysLeft <= c.days)) return { met: true };
      return { met: false, why: `${fact.name} is live${c.planet ? ` on ${c.planet}` : ` on ${fact.planets.join(", ")}`}, with about ${Math.round(fact.daysLeft * 10) / 10} days left` };
    }
  }
}

/** "at least 3", "at most 20", "3 to 20". */
function rangeWords(c: { min?: number; max?: number }): string {
  if (c.min !== undefined && c.max !== undefined) return `${c.min} to ${c.max} characters`;
  if (c.min !== undefined) return `at least ${plural(c.min, "character")}`;
  return `at most ${plural(c.max ?? 0, "character")}`;
}

/** A condition in a sentence, for people and agents. */
export function sentence(c: Condition, f: Pick<Facts, "titles"> = {}): string {
  switch (c.kind) {
    case "not_before":
      return `not before ${dateWords(c.at)}`;
    case "start_by":
      return `started by ${dateWords(c.at)}, or it is missed`;
    case "players":
      return `${rangeWords(c)} online, for ${plural(c.minutes, "minute")}`;
    case "follows": {
      const named = c.outcomes?.length ? ` with ${either([...c.outcomes])}` : "";
      return `after ${either(c.arcs.map((a) => title(f, a)))} ended${named}${c.afterDays ? `, and ${plural(c.afterDays, "day")} more` : ""}`;
    }
    case "not_with":
      return `not while ${either(c.arcs.map((a) => title(f, a)))} runs`;
    case "during":
      return `while the event ${title(f, c.event)} is in force`;
    case "end_by":
      return `it expires at ${dateWords(c.at)}`;
    case "max_days":
      return `it expires ${plural(c.days, "day")} after it started`;
    case "ends_with_event":
      return `it expires when the event ${title(f, c.event)} ends`;
    case "hold":
      return `it stands still while fewer than ${plural(c.playersBelow, "character")} are online for ${plural(c.minutes, "minute")}`;
    case "resource":
      return c.days === undefined ? `${c.type} is gone${c.planet ? ` from ${c.planet}` : ""}` : `${c.type} has ${plural(c.days, "day")} left${c.planet ? ` on ${c.planet}` : ""} or fewer`;
  }
}
