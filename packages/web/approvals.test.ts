// The Human approvals page's rules (apps/web/src/lib/approvals.ts): how the service's lists are grouped and headed.
// What the lists hold is the service's (packages/core/held.ts, tests/held.test.ts); the page writes none of it.
import { describe, expect, it } from "vitest";
import { HOW_IT_WORKS, runsGroups, WAITS_KINDS, WAITS_WORDS, waitsGroups } from "../../apps/web/src/lib/approvals.ts";
import { CORE_HELD, HELD_KINDS, waitsView } from "../core/held.ts";

describe("the Human approvals page", () => {
  it("knows exactly the kinds the service declares, each with a heading", () => {
    expect([...WAITS_KINDS]).toEqual([...HELD_KINDS]);
    for (const kind of WAITS_KINDS) expect(WAITS_WORDS[kind].length).toBeGreaterThan(5);
  });

  it("groups what waits under its heading, in the service's order, and leaves out a group with nothing", () => {
    const view = waitsView(CORE_HELD, [], { tools: ["grant"], numbers: { creditsCap: 10_000, bulkCount: 5, characterDay: 100_000, agentDay: 300_000, arc: 500_000 }, changes: () => true });
    const groups = waitsGroups(view.waits);
    expect(groups.map((g) => g.title)).toEqual(["From every agent", "Only while a setting says so"]);
    expect(groups[0]?.items[0]).toBe("A grant of more than 10,000 credits at once");
    expect(groups.flatMap((g) => g.items)).toEqual(view.waits.map((w) => w.what));
    expect(waitsGroups([])).toEqual([]);
    // a kind a newer service sends is still listed
    expect(waitsGroups([{ what: "Something new", kind: "later" as "held" }])).toEqual([{ kind: "held", title: "From every agent", items: ["Something new"] }]);
  });

  it("sets what only reads apart from a change that runs", () => {
    expect(
      runsGroups([
        { what: "Reading a character", reads: true },
        { what: "A tell to a player", reads: false },
      ]),
    ).toEqual([
      { title: "Under every policy", items: ["Reading a character"] },
      { title: 'Unless its agent is set to "every change waits"', items: ["A tell to a player"] },
    ]);
    expect(runsGroups([{ what: "A tell to a player", reads: false }]).map((g) => g.items)).toEqual([["A tell to a player"]]);
    expect(runsGroups([])).toEqual([]);
  });

  it("says how an approval goes in four short steps", () => {
    expect(HOW_IT_WORKS).toHaveLength(4);
    for (const step of HOW_IT_WORKS) expect(step.length).toBeLessThan(110);
  });
});
