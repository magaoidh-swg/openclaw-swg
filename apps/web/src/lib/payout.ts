// What a phase of an arc really pays a character, by level (issue #268), without React: the service cuts a phase's
// credits and experience to the reward table for each character's level (packages/core/budget.ts, payoutAt), and the
// arc form shows what a low-level and a top-level participant receive. No imports, so it is tested as it is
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
