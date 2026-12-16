// Good spots (issue #138): a world change a person saw working in game, kept as a canon place, and
// the canon's places offered to agents with the good spots first.
import { describe, expect, it } from "vitest";
import { canonPlaceLines, placeOf, spotFrom } from "./spots.ts";
import type { Content, WorldChange } from "./store.ts";

const NOW = "2026-12-16T12:00:00.000Z";
const change = (over: Partial<WorldChange> = {}): WorldChange =>
  ({ id: "wv-tent0001", key: "wv-tent0001", kind: "object", spec: JSON.stringify({ kind: "object", template: "object/static/structure/general/camp_tent_s01.iff", name: "The fair tent", planet: "naboo", x: -4890.4, z: 4104 }), state: "applied", objects: "[]", created: NOW, updated: NOW, ...over }) as WorldChange;
const content = (id: string, title: string, data: unknown, over: Partial<Content> = {}): Content => ({ id, kind: "place", title, summary: "", text: "", data: JSON.stringify(data), state: "approved", author: "human", created: NOW, updated: NOW, version: 1, ...over }) as Content;

describe("a good spot", () => {
  it("is made from a world change that is in the game now, with its point and where it came from", () => {
    const spot = spotFrom(change(), NOW, "  By the fair  tent ");
    expect(spot).toMatchObject({ kind: "place", title: "By the fair tent" });
    expect(spot.summary).toMatch(/^A good spot on naboo: .*placed here and seen in game\.$/);
    expect(JSON.parse(spot.data)).toEqual({ planet: "naboo", x: -4890, z: 4104, seen: { at: NOW, from: "wv-tent0001", what: 'object/static/structure/general/camp_tent_s01.iff "The fair tent" on naboo at -4890 4104' } });
    expect(spotFrom(change(), NOW).title).toBe("Where The fair tent stood");
  });

  it("is refused for what is not in the game, and for a push on a war score", () => {
    expect(() => spotFrom(change({ state: "wanted" }), NOW)).toThrow(/only something that is in the game now/);
    expect(() => spotFrom(change({ state: "removed" }), NOW)).toThrow(/only something that is in the game now/);
    const gcw = change({ kind: "gcw", spec: JSON.stringify({ kind: "gcw", side: "imperial", points: 100, planet: "naboo", x: 1, z: 2 }) });
    expect(() => spotFrom(gcw, NOW)).toThrow(/a push on a war score is not a place/);
  });
});

describe("the canon's places, for an agent", () => {
  it("match a search, approved only, good spots first", () => {
    const places = [
      content("plaza-0001", "Theed palace plaza", { planet: "naboo", x: -4860, z: 4160 }),
      content("tent-0001", "By the fair tent", { planet: "naboo", x: -4890, z: 4104, seen: { at: NOW, from: "wv-tent0001", what: "a tent" } }),
      content("draft-0001", "A draft place", { planet: "naboo", x: 1, z: 1 }, { state: "draft" }),
      content("well-0001", "The well", { planet: "tatooine", x: 3470, z: -4850 }),
    ];
    expect(canonPlaceLines(places, "naboo")).toEqual(["[canon place] By the fair tent: naboo -4890 4104 (a good spot: seen in game, kept 2026-12-16)  (tent-0001)", "[canon place] Theed palace plaza: naboo -4860 4160  (plaza-0001)"]);
    expect(canonPlaceLines(places, "well")).toEqual(["[canon place] The well: tatooine 3470 -4850  (well-0001)"]);
    expect(canonPlaceLines(places, "cantina")).toEqual([]);
    expect(placeOf(content("x", "x", { planet: "naboo" }))).toBeUndefined();
  });
});
