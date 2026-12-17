// What a phase pays by level on the arc form (apps/web/src/lib/payout.ts), held to the service's own rule (issue #268).
import { describe, expect, it } from "vitest";
import { payoutAt as webPayoutAt, payoutPreview, type TableRow } from "../../apps/web/src/lib/payout.ts";
import { LEVEL_MAX, payoutAt, rewardTable } from "../core/budget.ts";

const TABLE: TableRow[] = Array.from({ length: LEVEL_MAX }, (_, i) => {
  const t = rewardTable(i + 1);
  return { level: t.level, credits: t.credits, xp: t.xp };
});

describe("a phase's payout by level on the arc form", () => {
  it("pays what the service pays, at every level", () => {
    const rewards = [{ kind: "credits", count: 12_000 }, { kind: "xp", name: "quest_combat", count: 30_000 }, { kind: "credits", count: 500 }, { kind: "static_item", name: "item_stimpack_a_02_01", count: 2 }];
    for (const row of TABLE) expect(webPayoutAt(rewards, row)).toEqual(payoutAt(rewards, rewardTable(row.level)).pay);
  });

  it("shows the lowest and the highest level, and which is cut", () => {
    const preview = payoutPreview([{ kind: "credits", count: 20_000 }, { kind: "static_item", name: "item_stimpack_a_02_01" }], TABLE);
    expect(preview).toEqual([
      { level: 1, text: "960 credits, item_stimpack_a_02_01", cut: true },
      { level: 90, text: "20,000 credits, item_stimpack_a_02_01", cut: false },
    ]);
    expect(payoutPreview([{ kind: "xp", name: "quest_combat", count: 100 }], TABLE).map((p) => p.cut)).toEqual([false, false]);
    expect(payoutPreview([{ kind: "static_item", name: "item_x" }], TABLE)).toEqual([]);
    expect(payoutPreview([{ kind: "credits", count: 5 }], [])).toEqual([]);
  });
});
