// What a phase of an arc really pays a character, by level (issue #268), without React: the service cuts a phase's
// credits and experience to the reward table for each character's level (packages/core/budget.ts, payoutAt), and the
// arc form shows what a participant of each level receives. No imports, so it is tested as it is
// (packages/web/payout.test.ts, against the service's own rule).

/** One line of the reward table, as the data API gives it (/api/reward-table). */
export interface TableRow {
  level: number;
  credits: number;
  xp: number;
}

export interface Reward {
  kind: string;
  name?: string;
  count?: number;
}

/** The rewards a character of this table line is paid: credits and experience cut to the line, in the order written. */
export function payoutAt<R extends Reward>(rewards: readonly R[], row: TableRow): R[] {
  const room: Record<string, number> = { credits: row.credits, xp: row.xp };
  const out: R[] = [];
  for (const r of rewards) {
    if (r.kind !== "credits" && r.kind !== "xp") {
      out.push(r);
      continue;
    }
    const give = Math.min(r.count ?? 1, room[r.kind] ?? 0);
    room[r.kind] = (room[r.kind] ?? 0) - give;
    if (give > 0) out.push({ ...r, count: give });
  }
  return out;
}

const n = (x: number) => Math.round(x).toLocaleString("en-US");

/** A reward in a few words: "1,335 credits", "1,040 quest_combat experience", "item_stimpack_a_02_01". */
function words(r: Reward): string {
  if (r.kind === "credits") return `${n(r.count ?? 1)} credits`;
  if (r.kind === "xp") return `${n(r.count ?? 1)} ${r.name ?? ""} experience`.replace(/ {2}/, " ");
  return `${r.kind === "buff" ? "the buff " : ""}${r.name ?? "?"}${r.count && r.count > 1 ? ` x${r.count}` : ""}`;
}

/**
 * What the lowest and the highest level would be paid, one line each, for a phase that pays credits or experience;
 * none when it pays neither (objects are paid as written at every level). `cut`: the table took something off.
 */
export function payoutPreview(rewards: readonly Reward[], table: readonly TableRow[]): Array<{ level: number; text: string; cut: boolean }> {
  if (!rewards.some((r) => (r.kind === "credits" || r.kind === "xp") && (r.count ?? 0) > 0) || !table.length) return [];
  const sorted = [...table].sort((a, b) => a.level - b.level);
  const ends = [sorted[0], sorted[sorted.length - 1]].filter((row): row is TableRow => row !== undefined);
  return ends.map((row) => {
    const pay = payoutAt(rewards, row);
    const sum = (list: readonly Reward[], kind: string) => list.filter((r) => r.kind === kind).reduce((s, r) => s + (r.count ?? 1), 0);
    const cut = sum(pay, "credits") < sum(rewards, "credits") || sum(pay, "xp") < sum(rewards, "xp");
    return { level: row.level, text: pay.length ? pay.map(words).join(", ") : "nothing", cut };
  });
}

/** One line of the picture across levels: what a character of this level is paid of the credits and experience written. */
export interface LevelPay {
  level: number;
  credits: number;
  xp: number;
  /** The table took something off at this level. */
  cut: boolean;
  /** The lowest level from which everything written is paid: the cap stops cutting here. */
  full?: boolean;
}

/**
 * The whole picture of a phase's credits and experience across levels: the first level, every tenth, the last, and
 * the exact level from which nothing is cut any more (the table dips once, at level 20, so that is the level after the
 * last one that is cut). `asked` is what was written; `fullFrom` is undefined when even the last level is cut. None
 * when the phase pays neither credits nor experience.
 */
export function payoutLevels(rewards: readonly Reward[], table: readonly TableRow[]): { asked: { credits: number; xp: number }; fullFrom?: number; rows: LevelPay[] } | undefined {
  const sum = (list: readonly Reward[], kind: string) => list.filter((r) => r.kind === kind).reduce((s, r) => s + (r.count ?? 1), 0);
  const asked = { credits: sum(rewards, "credits"), xp: sum(rewards, "xp") };
  if ((!asked.credits && !asked.xp) || !table.length) return undefined;
  const sorted = [...table].sort((a, b) => a.level - b.level);
  const all = sorted.map((row): LevelPay => {
    const pay = payoutAt(rewards, row);
    const credits = sum(pay, "credits");
    const xp = sum(pay, "xp");
    return { level: row.level, credits, xp, cut: credits < asked.credits || xp < asked.xp };
  });
  const lastCut = all.map((r) => r.cut).lastIndexOf(true);
  const full = all[lastCut + 1];
  const first = all[0]?.level ?? 1;
  const last = all[all.length - 1]?.level ?? first;
  const rows = all.filter((r) => r.level === first || r.level === last || r.level % 10 === 0 || r.level === full?.level).map((r) => (r.level === full?.level && lastCut >= 0 ? { ...r, full: true } : r));
  return { asked, ...(full ? { fullFrom: full.level } : {}), rows };
}

/**
 * What one character who takes part is counted as against the arc's budget, in credits' worth: the service's own sum
 * (packages/core/budget.ts, creditValue). `tokens`: the items the service counts at a worth of their own, by name.
 */
export function creditsWorth(rewards: readonly Reward[], tokens: Readonly<Record<string, number>> = {}): number {
  return rewards.reduce((s, r) => {
    const count = r.count ?? 1;
    const token = r.kind === "static_item" && r.name ? tokens[r.name] : undefined;
    if (token !== undefined) return s + token * Math.round(count);
    if (r.kind === "credits") return s + Math.round(count);
    if (r.kind === "xp") return s + Math.ceil(count / 10);
    if (r.kind === "buff") return s + 100;
    return s + 1000 * Math.round(count);
  }, 0);
}
