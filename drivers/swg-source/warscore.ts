/**
 * Who holds a war region (issue #499): what the bridge answers `world action=gcw_status`, read as the game said it.
 * The answers are exactly those of docs/design/gm-bridge-protocol.md (`gcw_status`); anything else is surfaced as it
 * came, never guessed at.
 *
 * `imperial` is the Imperial share of the region's raw score in percent, rounded down (the Rebel share is 100 minus it),
 * or `unknown` when both sides together hold under one point: the engine's own read would call that 50, a tie, and
 * this server does not. `points` is both sides together, in the game's points, rounded down.
 *
 * Bridge 10 (`gcwPending=1`) may end either answer with ` pending=<region>:<imperial|rebel>:<points>[,...]`: points a
 * grant on the game server that answered has given and the game has not added to its score yet (about 70 s). It is the
 * bridge's estimate, never part of the score: the score stays the game's as it stands, and the pending points are said
 * beside it. A suffix that is not of that form refuses the whole answer.
 *
 * Pure: no I/O.
 */

export interface RegionScore {
  region: string;
  /** 0 to 100, or undefined when the game holds under one point for the region: no side holds it. */
  imperial?: number;
  points: number;
  /** Points granted on the game server that answered and not counted by the game yet, by side (bridge 10 `pending=`); never in `points`. */
  pending?: Pending;
}

/** Points granted to each side that the game's score does not show yet: an estimate of the bridge's. */
export interface Pending {
  imperial?: number;
  rebel?: number;
}

export type WarScore = { kind: "region"; score: RegionScore } | { kind: "scene"; scene: string; regions: RegionScore[] };

const CATEGORY = "[a-z0-9_]{3,64}";
const SHARE = "(100|[1-9]?[0-9]|unknown)";

const shareOf = (s: string | undefined): number | undefined => (s === undefined || s === "unknown" ? undefined : Number(s));

const PENDING_ENTRY = new RegExp(`^(${CATEGORY}):(imperial|rebel):([1-9][0-9]{0,11})$`);

/**
 * The entries of a ` pending=` suffix, by region: each `<region>:<side>:<points>` with points of at least 1, a side
 * named once a region. Undefined when any entry is not so, or names a region `known` does not hold.
 */
function readPending(list: string, known: ReadonlySet<string>): Map<string, Pending> | undefined {
  const out = new Map<string, Pending>();
  for (const part of list.split(",")) {
    const m = PENDING_ENTRY.exec(part);
    if (!m) return undefined;
    const region = m[1] ?? "";
    const side = m[2] as keyof Pending;
    if (!known.has(region)) return undefined;
    const had = out.get(region) ?? {};
    if (had[side] !== undefined) return undefined;
    out.set(region, { ...had, [side]: Number(m[3]) });
  }
  return out;
}

/** The reply's text after its id. Undefined: not an answer of gcw_status. */
export function readWarScore(text: string): WarScore | undefined {
  const t = text.trim();
  const one = new RegExp(`^region=(${CATEGORY}) imperial=${SHARE} points=([0-9]{1,12})(?: pending=(\\S+))?$`).exec(t);
  if (one) {
    const region = one[1] ?? "";
    const pending = one[4] === undefined ? undefined : readPending(one[4], new Set([region]));
    if (one[4] !== undefined && !pending) return undefined;
    const waiting = pending?.get(region);
    return { kind: "region", score: { region, imperial: shareOf(one[2]), points: Number(one[3]), ...(waiting ? { pending: waiting } : {}) } };
  }
  const many = /^scene=([a-z0-9_]{1,40}) regions=(\S+)(?: pending=(\S+))?$/.exec(t);
  if (!many) return undefined;
  const regions: RegionScore[] = [];
  const row = new RegExp(`^(${CATEGORY}):${SHARE}:([0-9]{1,12})$`);
  for (const part of (many[2] ?? "").split(",")) {
    const m = row.exec(part);
    if (!m) return undefined;
    regions.push({ region: m[1] ?? "", imperial: shareOf(m[2]), points: Number(m[3]) });
  }
  if (many[3] !== undefined) {
    const pending = readPending(many[3], new Set(regions.map((r) => r.region)));
    if (!pending) return undefined;
    for (const r of regions) {
      const waiting = pending.get(r.region);
      if (waiting) r.pending = waiting;
    }
  }
  return { kind: "scene", scene: many[1] ?? "", regions };
}

/** The pending points in words, or "": "; 50 Imperial points granted and not yet counted by the game". */
export function pendingText(p: Pending | undefined): string {
  const parts = [
    ...(p?.imperial ? [`${p.imperial} Imperial point${p.imperial === 1 ? "" : "s"}`] : []),
    ...(p?.rebel ? [`${p.rebel} Rebel point${p.rebel === 1 ? "" : "s"}`] : []),
  ];
  return parts.length ? `; ${parts.join(" and ")} granted and not yet counted by the game (about a minute; not in the figures above)` : "";
}

/** Who holds it, in words: "Imperial 62%, Rebel 38% (1834 points)". */
export function scoreText(r: RegionScore): string {
  if (r.imperial === undefined) return `${r.region}: points are not yet reported. The game also gives this answer when the total is under one point${pendingText(r.pending)}.`;
  const side = r.imperial > 50 ? "the Empire holds it" : r.imperial < 50 ? "the Rebels hold it" : "a tie";
  return `${r.region}: Imperial ${r.imperial}%, Rebel ${100 - r.imperial}% (${side}; ${r.points} point${r.points === 1 ? "" : "s"} in all)${pendingText(r.pending)}`;
}

export function warScoreText(w: WarScore): string {
  if (w.kind === "region") return scoreText(w.score);
  return [`${w.scene}: ${w.regions.length} war region${w.regions.length === 1 ? "" : "s"}`, ...w.regions.map((r) => `- ${scoreText(r)}`)].join("\n");
}
