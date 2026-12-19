import { describe, expect, it } from "vitest";
import { planAlone, SUPPORT_ALONE, warpTo, type PlanFacts } from "./support-alone.ts";

const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({
  mode: "support",
  asker: "kira",
  asked: true,
  name: "Support",
  player: "kira",
  calls: [{ tool: "player", args: { player: "kira", action: "heal" } }],
  today: [],
  itemsGiven: [],
  placeKnown: () => true,
  ...over,
});
const why = (f: PlanFacts) => {
  const d = planAlone(f);
  return d.ok ? "ok" : d.why;
};

describe("a support plan that runs without a person (#144, slice 6)", () => {
  it("runs alone for the sender's own plan of listed calls", () => {
    expect(why(facts())).toBe("ok");
    const all = [
      { tool: "player", args: { player: "kira", action: "warp", scene: "naboo", x: 1, z: 2 } },
      { tool: "player", args: { player: "kira", action: "revive" } },
      { tool: "player", args: { player: "kira", action: "unfreeze" } },
      { tool: "player", args: { player: "kira", action: "waypoint" } },
      { tool: "quest", args: { player: "kira", action: "grant", name: "q" } },
      { tool: "quest", args: { player: "kira", action: "clear", name: "q" } },
      { tool: "chronicle", args: { player: "kira", action: "advance" } },
      { tool: "grant", args: { player: "kira", kind: "static_item", name: "item_quest_datapad" } },
    ];
    expect(why(facts({ calls: all }))).toBe("ok");
  });

  it("waits outside a turn, for another player's ticket, and while paused", () => {
    expect(why(facts({ asker: undefined }))).toContain("only in a turn of a name answered here");
    expect(why(facts({ player: "tobin" }))).toBe("the ticket is tobin's, and the turn was started by kira");
    // a turn the game started about kira is hers, but nobody asked (#510)
    expect(why(facts({ asked: false }))).toBe("the turn was started by the game about kira, not by a tell of theirs: a plan runs without a person only when the player asked");
    expect(why(facts({ pause: { by: "operator", at: "2026-12-17T00:00:00Z", why: "checking" } }))).toContain("autonomy is paused (by operator, 2026-12-17T00:00:00Z: checking)");
  });

  it("waits for a call off the list: completing a quest, a kill, credits, more than one item", () => {
    expect(why(facts({ calls: [{ tool: "quest", args: { player: "kira", action: "complete" } }] }))).toBe("call 1: quest action=complete is not on the list (completing a quest pays its rewards)");
    expect(why(facts({ calls: [{ tool: "player", args: { player: "kira", action: "kill" } }] }))).toBe("call 1: player action=kill is not on the list");
    expect(why(facts({ calls: [{ tool: "grant", args: { player: "kira", kind: "template", name: "object/x.iff" } }] }))).toContain("not on the list");
    expect(why(facts({ calls: [{ tool: "grant", args: { player: "kira", kind: "static_item", name: "a", count: 2 } }] }))).toContain("one at a time");
    const two = { tool: "grant", args: { player: "kira", kind: "static_item", name: "a" } };
    expect(why(facts({ calls: [two, { ...two, args: { ...two.args, name: "b" } }] }))).toBe("a plan gives back at most one quest item without a person");
    expect(why(facts({ calls: [{ tool: "lots", args: { player: "kira", delta: 1 } }] }))).toBe("call 1: lots is not on the list");
  });

  it("a warp goes to a known place; one that cannot be told waits", () => {
    const warp = { tool: "player", args: { player: "kira", action: "warp", scene: "naboo", x: -4870, z: 4120 } };
    expect(why(facts({ calls: [warp], placeKnown: () => false }))).toContain("not a place the catalog knows");
    expect(why(facts({ calls: [warp], placeKnown: () => undefined }))).toContain("could not be read");
    expect(warpTo(warp, [{ planet: "naboo", x: -4871, z: 4121 }])).toBe(true);
    expect(warpTo(warp, [{ planet: "naboo", x: -4860, z: 4120 }])).toBe(false);
    expect(warpTo(warp, [{ planet: "tatooine", x: -4870, z: 4120 }])).toBe(false);
    expect(warpTo({ tool: "player", args: { action: "warp" } }, [{ planet: "naboo", x: 0, z: 0 }])).toBe(false);
  });

  it("the same quest item once in 30 days, 3 plans a player and 30 a name in a day", () => {
    const item = { tool: "grant", args: { player: "kira", kind: "static_item", name: "item_quest_datapad" } };
    expect(why(facts({ calls: [item], itemsGiven: ["item_quest_datapad"] }))).toContain(`kira was given item_quest_datapad in the last ${SUPPORT_ALONE.itemDays} days`);
    expect(why(facts({ today: [{ player: "kira", name: "Support" }, { player: "kira" }] }))).toBe("ok");
    expect(why(facts({ today: Array.from({ length: 3 }, () => ({ player: "kira" })) }))).toContain("3 of 3 plans for kira ran without a person today");
    const many = Array.from({ length: 30 }, (_, i) => ({ player: `p${i}`, name: "Support" }));
    expect(why(facts({ today: many }))).toContain("30 of 30 plans under the name Support");
    expect(why(facts({ today: many, name: "Helpdesk" }))).toBe("ok");
  });
});
