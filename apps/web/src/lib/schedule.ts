// The "When it runs" fields of an arc on the Server lore page, and the time of a theme (#486), without React:
// reading the schedule out of an entry's structured fields and writing a change back, with nothing empty
// kept. One schedule: each kind takes its own words of it (packages/core/when.ts). No imports, so it is
// tested as it is (packages/web/schedule-form.test.ts).

export interface FollowForm {
  arc: string[];
  outcomes?: string[];
  afterDays?: number;
}

export interface ScheduleForm {
  startBy?: string;
  maxDays?: number;
  players?: { min?: number; max?: number; minutes?: number };
  follows?: FollowForm[];
  notWith?: string[];
  during?: string;
  endsWithEvent?: boolean;
  hold?: { playersBelow?: number; minutes?: number };
  repeat?: "yearly";
  /** A theme: in force while this arc runs. */
  with?: string;
  /** A theme: out of force when this fact of the game is true: a resource type gone (from a planet), or with so few days left; or a side holds a war region (#499). */
  until?: { kind?: "resource" | "war"; type?: string; planet?: string; days?: number; region?: string; side?: "imperial" | "rebel"; share?: number };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The schedule an arc's fields hold now: what the service keeps, as the form edits it. */
export function readSchedule(data: string): ScheduleForm {
  try {
    const value: unknown = JSON.parse(data || "{}");
    const s = isRecord(value) && isRecord(value.schedule) ? value.schedule : {};
    const follows = Array.isArray(s.follows)
      ? s.follows.filter(isRecord).map((f) => ({ ...f, arc: (Array.isArray(f.arc) ? f.arc : [f.arc]).filter((a): a is string => typeof a === "string") }) as FollowForm)
      : undefined;
    return { ...(s as ScheduleForm), ...(follows ? { follows } : {}) };
  } catch {
    return {};
  }
}

/** Drop what is empty: undefined, "", false, an empty list, an object left with nothing in it. */
export function tidySchedule(s: ScheduleForm): ScheduleForm {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(s)) {
    if (value === undefined || value === "" || value === false || value === null) continue;
    if (Array.isArray(value)) {
      const list = key === "follows" ? (value as FollowForm[]).filter((f) => f.arc.length).map((f) => tidyFollow(f)) : value.filter((x) => x !== "");
      if (list.length) out[key] = list;
      continue;
    }
    if (isRecord(value)) {
      const inner = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== "" && v !== null));
      if (Object.keys(inner).length) out[key] = inner;
      continue;
    }
    out[key] = value;
  }
  // a minutes alone is not a requirement
  if (isRecord(out.players) && out.players.min === undefined && out.players.max === undefined) delete out.players;
  if (isRecord(out.hold) && out.hold.playersBelow === undefined) delete out.hold;
  if (!out.during) delete out.endsWithEvent;
  // a fact of the game is a resource type, or a war region (#499): without one there is no fact, and only its own kind's fields stay
  if (isRecord(out.until)) {
    const u = out.until;
    if (u.kind === "war") {
      if (typeof u.region !== "string" || !u.region.trim()) delete out.until;
      else out.until = { kind: "war", region: u.region, side: u.side === "rebel" ? "rebel" : "imperial", ...(typeof u.share === "number" ? { share: u.share } : {}) };
    } else if (typeof u.type !== "string" || !u.type.trim()) delete out.until;
    else out.until = { kind: "resource", type: u.type, ...(u.planet ? { planet: u.planet } : {}), ...(u.days !== undefined ? { days: u.days } : {}) };
  }
  return out as ScheduleForm;
}

function tidyFollow(f: FollowForm): FollowForm {
  return { arc: f.arc, ...(f.outcomes?.length ? { outcomes: f.outcomes } : {}), ...(f.afterDays ? { afterDays: f.afterDays } : {}) };
}

/** The arc's fields with this schedule in them; no schedule at all when nothing is left of it. */
export function writeSchedule(data: string, s: ScheduleForm): string {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(data || "{}");
    if (isRecord(parsed)) value = parsed;
  } catch {
    value = {};
  }
  const { schedule: _old, ...rest } = value;
  const tidy = tidySchedule(s);
  return JSON.stringify(Object.keys(tidy).length ? { ...rest, schedule: tidy } : rest);
}

/** The outcomes a follower may name for an arc: its own, then the two ways of ending that are not one. */
export function followChoices(outcomes: ReadonlyArray<{ id: string; label: string }>): Array<{ id: string; label: string }> {
  return [...outcomes, { id: "expired", label: "it expired" }, { id: "cancelled", label: "it was cancelled" }];
}
