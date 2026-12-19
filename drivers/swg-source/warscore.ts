/**
 * Who holds a war region (issue #499): what the bridge answers `world action=gcw_status`, read as the game said it.
 * The answers are exactly those of docs/design/gm-bridge-protocol.md (`gcw_status`); anything else is surfaced as it
 * came, never guessed at.
 *
 * `imperial` is the Imperial share of the region's raw score in percent, rounded down (the Rebel share is 100 minus it),
 * or `unknown` when both sides together hold under one point: the engine's own read would call that 50, a tie, and
 * this server does not. `points` is both sides together, in the game's points, rounded down.
 *
 * Pure: no I/O.
 */

export interface RegionScore {
  region: string;
  /** 0 to 100, or undefined when the game holds under one point for the region: no side holds it. */
  imperial?: number;
  points: number;
}

export type WarScore = { kind: "region"; score: RegionScore } | { kind: "scene"; scene: string; regions: RegionScore[] };

const CATEGORY = "[a-z0-9_]{3,64}";
const SHARE = "(100|[1-9]?[0-9]|unknown)";

const shareOf = (s: string | undefined): number | undefined => (s === undefined || s === "unknown" ? undefined : Number(s));

/** The reply's text after its id. Undefined: not an answer of gcw_status. */
export function readWarScore(text: string): WarScore | undefined {
  const t = text.trim();
  const one = new RegExp(`^region=(${CATEGORY}) imperial=${SHARE} points=([0-9]{1,12})$`).exec(t);
  if (one) return { kind: "region", score: { region: one[1] ?? "", imperial: shareOf(one[2]), points: Number(one[3]) } };
  const many = /^scene=([a-z0-9_]{1,40}) regions=(\S+)$/.exec(t);
  if (!many) return undefined;
  const regions: RegionScore[] = [];
  const row = new RegExp(`^(${CATEGORY}):${SHARE}:([0-9]{1,12})$`);
  for (const part of (many[2] ?? "").split(",")) {
    const m = row.exec(part);
    if (!m) return undefined;
    regions.push({ region: m[1] ?? "", imperial: shareOf(m[2]), points: Number(m[3]) });
  }
  return { kind: "scene", scene: many[1] ?? "", regions };
}

/** Who holds it, in words: "Imperial 62%, Rebel 38% (1834 points)". */
export function scoreText(r: RegionScore): string {
  if (r.imperial === undefined) return `${r.region}: points are not yet reported. The game also gives this answer when the total is under one point.`;
  const side = r.imperial > 50 ? "the Empire holds it" : r.imperial < 50 ? "the Rebels hold it" : "a tie";
  return `${r.region}: Imperial ${r.imperial}%, Rebel ${100 - r.imperial}% (${side}; ${r.points} point${r.points === 1 ? "" : "s"} in all)`;
}

export function warScoreText(w: WarScore): string {
  if (w.kind === "region") return scoreText(w.score);
  return [`${w.scene}: ${w.regions.length} war region${w.regions.length === 1 ? "" : "s"}`, ...w.regions.map((r) => `- ${scoreText(r)}`)].join("\n");
}
