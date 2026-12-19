// The Arcs pages' rules about outcomes, without React: how an arc ended in words, what its last
// phase gives by rule, and a typed id for a new outcome. No imports, so it is tested as it is
// (packages/web/arcs.test.ts).

export interface Outcome {
  id: string;
  label: string;
}

/** How a run ended, in words for a person. */
export const END_CAUSE_WORDS: Record<string, string> = {
  last_phase: "after its last phase",
  expired: "when its time ran out",
  event: "when its event ended",
  cancelled: "cancelled",
  out_of_canon: "when it was taken out of the lore",
};

/** "Ended after its last phase: Anchorhead held", or undefined while it has not ended. */
export function endedWords(run: { state: string; endCause?: string; outcome?: string } | undefined, outcomes: readonly Outcome[]): string | undefined {
  if (!run || (run.state !== "ended" && run.state !== "cancelled")) return undefined;
  const how = END_CAUSE_WORDS[run.endCause ?? (run.state === "cancelled" ? "cancelled" : "")] ?? "";
  const label = run.outcome ? (outcomes.find((o) => o.id === run.outcome)?.label ?? run.outcome) : undefined;
  return `${run.state === "cancelled" ? "Cancelled" : `Ended${how ? ` ${how}` : ""}`}${label ? `: ${label}` : ""}`;
}

/** An arc's place on the roadmap, in a word for its badge. */
export const PLACE_WORDS: Record<string, string> = {
  scheduled: "scheduled",
  waiting: "waiting",
  started: "started by its schedule",
  missed: "missed",
};

/**
 * What a person reads about an arc's place on the roadmap: a sentence from its state and the line
 * the clock stored. Undefined for an arc that is not on it.
 */
export function placeWords(place: string | undefined, row: { status: string; armedBy?: string } | undefined): string | undefined {
  if (!place || !row) return undefined;
  const by = row.armedBy ? `, put there by ${row.armedBy}` : "";
  switch (place) {
    case "scheduled":
      return `On the roadmap${by}: its window has not opened yet (${row.status}). This application starts it by itself when everything it needs is true.`;
    case "waiting":
      return `On the roadmap${by}, waiting: ${row.status}. The service starts it by itself the minute everything it needs is true.`;
    case "missed":
      return `Missed: ${row.status}. An arc runs once: to tell it again, write it again as a new draft.`;
    case "started":
      return `It left the roadmap when it started (${row.status}).`;
    default:
      return undefined;
  }
}

/** What the last phase gives by rule: "on its count: Anchorhead held; when its days run out: Anchorhead fell". */
export function byRuleWords(phase: { onCount?: string; onTime?: string } | undefined, outcomes: readonly Outcome[]): string | undefined {
  if (!phase) return undefined;
  const label = (id: string) => outcomes.find((o) => o.id === id)?.label ?? id;
  const parts = [phase.onCount ? `on its count: ${label(phase.onCount)}` : undefined, phase.onTime ? `when its days run out: ${label(phase.onTime)}` : undefined].filter((x): x is string => !!x);
  return parts.length ? parts.join("; ") : undefined;
}

/** An outcome's id from its words, as the lore editor suggests it: "Anchorhead held" -> "anchorhead-held". */
export function outcomeId(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// ---------------------------------------------------------------- a phase's until, and patterns (#172)

/** A phase's until: the resource type is gone (from a planet, or from every one), or has days left or fewer. */
export interface Until {
  kind: "resource";
  type: string;
  planet?: string;
  days?: number;
}

/** A phase's or a theme's until on the war (#499): a side holds a war region, by more than half or by a least share. */
export interface WarUntil {
  kind: "war";
  region: string;
  side: "imperial" | "rebel";
  share?: number;
}

/**
 * The war until a phase's fields make: none without a region. The share is kept as typed, never moved into its range:
 * the form says what is wrong with one outside 51 to 100 (lib/arc-form.ts, warRuleProblems) and holds Save.
 */
export function warUntilFrom(region: string | undefined, side: "imperial" | "rebel" | undefined, share: number | undefined): WarUntil | undefined {
  const r = region?.trim();
  if (!r) return undefined;
  const out: WarUntil = { kind: "war", region: r, side: side ?? "imperial" };
  if (share !== undefined && Number.isFinite(share)) out.share = share;
  return out;
}

/** Any until, in the words the service uses (packages/core/conditions.ts, sentence): "the Empire holds Tatooine Bestine (gcw_region_tatooine_9)". `region` words a region's id. */
export function untilWords(u: Until | WarUntil | { kind?: string; type?: string; planet?: string; days?: number; region?: string; side?: string; share?: number } | undefined, region: (name: string) => string = (n) => n): string | undefined {
  if (!u) return undefined;
  if (u.kind === "war") {
    if (!u.region) return undefined;
    const who = u.side === "rebel" ? "the Rebels hold" : "the Empire holds";
    return u.share !== undefined ? `${who} at least ${u.share}% of ${region(u.region)}` : `${who} ${region(u.region)}`;
  }
  if (!("type" in u) || !u.type) return undefined;
  return `${u.type} ${u.days !== undefined ? `has ${u.days} day(s) left or fewer` : "is gone"}${u.planet ? ` on ${u.planet}` : ""}`;
}

/** The until a phase's fields make: none without a type; days only for "has days left". */
export function untilFrom(type: string, how: "gone" | "days", days: number | undefined, planet: string): Until | undefined {
  const t = type.trim();
  if (!t) return undefined;
  const out: Until = { kind: "resource", type: t };
  if (planet.trim()) out.planet = planet.trim().toLowerCase();
  if (how === "days") out.days = days && days >= 1 ? Math.min(21, Math.round(days)) : 2;
  return out;
}

/** What the last phase gives by rule, with its until: "when its fact is true: The vein ran dry". */
export function factWords(phase: { onFact?: string } | undefined, outcomes: readonly Outcome[]): string | undefined {
  if (!phase?.onFact) return undefined;
  return `when its fact is true: ${outcomes.find((o) => o.id === phase.onFact)?.label ?? phase.onFact}`;
}

/** An arc pattern's fields as the lore editor holds them. */
export interface Pattern {
  classes: string[];
  planet?: string;
  rare?: boolean;
  minDays?: number;
}

/** The pattern a person typed: classes as a list of the game's class names, the rest left out when empty. */
export function patternFrom(classes: string, planet: string, rare: boolean, minDays: number | undefined): Pattern {
  const out: Pattern = { classes: [...new Set(classes.split(/[\s,]+/).map((c) => c.trim().toLowerCase()).filter(Boolean))] };
  if (planet.trim()) out.planet = planet.trim().toLowerCase();
  if (rare) out.rare = true;
  if (minDays !== undefined && minDays >= 1) out.minDays = Math.min(21, Math.round(minDays));
  return out;
}

/** The slots a pattern's words and fields may hold, and what fills each. */
export const PATTERN_SLOTS: ReadonlyArray<[slot: string, means: string]> = [
  ["{type}", "the new type's name, such as Oxaxis"],
  ["{class}", "its class as players call it, such as Kammris Iron"],
  ["{planet}", "the planet it is on"],
  ["{x}", "x of its richest point"],
  ["{z}", "z of its richest point"],
  ["{density}", "how rich that point is, such as 91 %"],
];

/** Is this world change placed at the type's richest point (a pattern's planet, x and z slots)? */
export const atRichest = (w: { planet?: unknown; x?: unknown; z?: unknown }): boolean => w.planet === "{planet}" && w.x === "{x}" && w.z === "{z}";

/** A world change set to the type's richest point, or back to a place to pick. */
export function setRichest<W extends { planet?: unknown; x?: unknown; z?: unknown }>(w: W, on: boolean): W {
  const { planet: _p, x: _x, z: _z, ...rest } = w;
  return (on ? { ...rest, planet: "{planet}", x: "{x}", z: "{z}" } : rest) as W;
}
