// Is a point a place to stand: the reply of the game's checker read into facts, what the facts mean, and what is done with a point.
import { describe, expect, it } from "vitest";
import { checkEvalCode } from "../../drivers/swg-source/eval.ts";
import { decidePlace, direction, placeCautions, draftProblem, judgePlace, parsePlaceReply, PLACE_BATCH, PLACE_EVAL_BODY, PLACE_MOVE_MAX, PLACE_SIGHT_SHARED_MS, placeProblems, placeSentence, pointQuery, pointsArg, sharedToAskAgain, sightStrip, unchecked, type PlaceVerdict } from "./placecheck.ts";

const OPEN = "p|-4895.0|4106.0|h=12.3|w=0|d=?|r=0.4|c=6|n=0|b=";
const WALL = "p|-4900.0|4100.0|h=12.0|w=0|d=?|r=0.2|c=511|n=2|b=naboo/palace_theed:40.5:60.0";
const HALL = "p|-5200.0|4150.0|h=9.0|w=0|d=?|r=0.1|c=448|n=3|b=naboo/cantina_naboo:2.0:18.0";
const LAKE = "p|100.0|100.0|h=-3.0|w=1|d=1.4|r=0.6|c=0|n=0|b=";
const CLIFF = "p|7.0|9.0|h=80.0|w=0|d=?|r=4.2|c=0|n=0|b=";

const reply = (...lines: string[]) => parsePlaceReply([`scene=naboo n=${lines.filter((l) => l.startsWith("p|")).length}`, ...lines, ""].join("\n"));
const verdict = (...lines: string[]): PlaceVerdict => judgePlace(reply(...lines).answers[0]!);

describe("the checker's reply", () => {
  it("is read into facts, with the good point the game offers for a bad one", () => {
    const read = reply(OPEN, WALL, "s|-4903.0|4100.0|h=12.0|w=0|d=?|r=0.2|c=14|n=0|b=", LAKE, "s|none", CLIFF, "s|late");
    expect(read.planet).toBe("naboo");
    expect(read.answers.map((a) => a.facts.x)).toEqual([-4895, -4900, 100, 7]);
    expect(read.answers[0]).toEqual({ facts: { x: -4895, z: 4106, height: 12.3, water: false, rise: 0.4, cover: 6, objects: 0 } });
    expect(read.answers[1]?.facts.building).toEqual({ name: "naboo/palace_theed", distance: 40.5, radius: 60 });
    expect(read.answers[1]?.near).toMatchObject({ x: -4903, z: 4100, cover: 14 });
    expect(read.answers[2]).toMatchObject({ facts: { water: true, depth: 1.4 }, near: "none" });
    expect(read.answers[3]?.near).toBe("late");
  });

  it("is not taken for one when it is something else, and survives a line the game cut", () => {
    expect(() => parsePlaceReply("accepted")).toThrow(/not an answer about places/);
    expect(() => parsePlaceReply("exception: java.lang.NoSuchMethodError")).toThrow(/not an answer about places/);
    expect(reply(OPEN, "p|-49 ...(cut)").answers).toHaveLength(1);
    // a question the game could not answer is left out, not guessed
    expect(reply("p|1.0|2.0|h=?|w=?|d=?|r=?|c=?|n=?|b=").answers[0]).toEqual({ facts: { x: 1, z: 2 } });
  });

  it("a search that is a point is told from one that is words", () => {
    expect(pointQuery("naboo -4860 4160")).toEqual({ planet: "naboo", x: -4860, z: 4160 });
    expect(pointQuery(" Naboo, -4860.4, 4160 ")).toEqual({ planet: "naboo", x: -4860, z: 4160 });
    expect(["cantina mos eisley", "naboo", "naboo 12", "naboo 12 99999", "12 13 14"].map(pointQuery)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("asks for points as x,z pairs", () => {
    expect(pointsArg([{ x: -4900, z: 4100 }, { x: 3, z: -7 }])).toBe("-4900,4100;3,-7");
    expect(PLACE_BATCH).toBeGreaterThan(1);
  });
});

describe("what the facts mean", () => {
  it("open ground is a place to stand", () => {
    expect(verdict(OPEN)).toEqual({ state: "ok", x: -4895, z: 4106, height: 12.3, unknown: [] });
    expect(placeSentence(verdict(OPEN))).toBe("a player can stand here");
    // beside a wall, with open ground on one side, is still a place to stand
    expect(verdict("p|1.0|2.0|h=1.0|w=0|d=?|r=0.1|c=499|n=4|b=naboo/palace_theed:44.0:60.0").state).toBe("ok");
    // shallow water is
    expect(verdict("p|1.0|2.0|h=1.0|w=1|d=0.2|r=0.1|c=0|n=0|b=").state).toBe("ok");
  });

  it("water, a steep slope, the inside of a building and solid things all around are not", () => {
    expect(placeProblems(reply(LAKE).answers[0]!.facts)).toEqual(["under water (1.4 m deep)"]);
    expect(placeProblems(reply(CLIFF).answers[0]!.facts)).toEqual(["on a steep slope (the ground changes by 4.2 m within 3 m)"]);
    expect(placeProblems(reply(HALL).answers[0]!.facts)[0]).toMatch(/^inside a building \(naboo\/cantina_naboo: 2 m from its centre, and its bounds reach 18 m; an estimate/);
    expect(placeProblems(reply(WALL).answers[0]!.facts)[0]).toMatch(/^inside or against something solid \(at naboo\/palace_theed; .* an estimate/);
    // solid on every side, but no object's bounds reach the point: nothing it could be inside of
    expect(placeProblems(reply("p|1.0|2.0|h=1.0|w=0|d=?|r=0.1|c=511|n=0|b=").answers[0]!.facts)).toEqual([]);
    // below the water table with no depth known is taken as water
    expect(placeProblems(reply("p|1.0|2.0|h=1.0|w=1|d=?|r=0.1|c=0|n=0|b=").answers[0]!.facts)).toEqual(["under water"]);
  });

  it("says what the game could not answer, and calls a point with no answers unchecked", () => {
    expect(placeSentence(verdict("p|1.0|2.0|h=1.0|w=0|d=?|r=0.1|c=?|n=?|b="))).toBe("a player can stand here (the game could not say: buildings and objects)");
    expect(verdict("p|1.0|2.0|h=?|w=?|d=?|r=?|c=?|n=?|b=")).toEqual({ state: "unchecked", x: 1, z: 2, why: "the game answered none of the questions about this point" });
  });

  it("names the nearest good point by distance and direction, and judges it by the same rule", () => {
    const moved = verdict(WALL, "s|-4903.0|4100.0|h=12.0|w=0|d=?|r=0.2|c=14|n=0|b=");
    expect(moved).toMatchObject({ state: "bad", near: { x: -4903, z: 4100, metres: 3, direction: "west" }, searched: true });
    expect(placeSentence(moved)).toMatch(/^inside or against something solid .*; nearest good point 3 m west: x -4903, z 4100$/);
    // a point the game offers that is itself bad is not passed on
    expect(verdict(WALL, `s|${LAKE.slice(2)}`)).toMatchObject({ state: "bad", searched: true });
    expect(verdict(WALL, `s|${LAKE.slice(2)}`)).not.toHaveProperty("near");
    expect(placeSentence(verdict(LAKE, "s|none"))).toBe("under water (1.4 m deep); no good point within 40 m");
    expect(placeSentence(verdict(LAKE, "s|late"))).toMatch(/the game had no time to look/);
    expect([direction(0, 5), direction(5, 5), direction(5, 0), direction(3, -3), direction(0, -1), direction(-2, -2), direction(-9, 0), direction(-1, 1)]).toEqual(["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]);
  });
});

describe("replies of a live game (Naboo, Theed; the depth was still '?' for a point not under water)", () => {
  const LIVE = [
    "scene=naboo n=6",
    "p|-4894.0|4110.0|h=6.0|w=0|d=?|r=0.0|c=0|n=0|b=",
    "p|-4888.0|4108.0|h=6.0|w=0|d=?|r=0.0|c=0|n=0|b=",
    "p|-4884.0|4112.0|h=6.0|w=0|d=?|r=0.0|c=0|n=0|b=",
    "p|-5152.0|4293.0|h=6.0|w=0|d=?|r=0.0|c=316|n=2|b=naboo/cantina_naboo:51.6:73.4",
    "p|-4898.0|4101.0|h=6.0|w=0|d=?|r=0.0|c=0|n=0|b=",
    "p|-4700.0|4300.0|h=-32.2|w=0|d=?|r=14.5|c=0|n=3|b=naboo/hangar_naboo_theed:113.2:149.3",
    "s|-4711.0|4289.0|h=6.0|w=0|d=?|r=1.3|c=28|n=1|b=naboo/hangar_naboo_theed:98.1:149.3",
    "",
  ].join("\n");
  const live = parsePlaceReply(LIVE).answers.map(judgePlace);

  it("the open plaza, and where the test character stood, are places to stand", () => {
    expect(live[0]).toEqual({ state: "ok", x: -4894, z: 4110, height: 6, unknown: [] });
    expect(live[4]).toMatchObject({ state: "ok", x: -4898, z: 4101 });
  });

  it("the two points believed to be inside the palace wall read like the plaza: this check does not catch them", () => {
    // no collision and no building in reach: the wall there is not an object the game can be asked about, or the
    // points were never in it. Kept as a test so nobody claims the case is covered.
    expect(live[1]).toEqual({ state: "ok", x: -4888, z: 4108, height: 6, unknown: [] });
    expect(live[2]).toEqual({ state: "ok", x: -4884, z: 4112, height: 6, unknown: [] });
  });

  it("a building's own point on the planet's map, where players are sent, passes", () => {
    // 51.6 m from the cantina's centre with bounds of 73.4 m, and solid on five of nine samples: beside it, not in it
    expect(live[3]).toMatchObject({ state: "ok", x: -5152, z: 4293, height: 6, unknown: [] });
    // within the cantina's bounds: good by the check, and said not to be proof of the walls (#238)
    expect(placeSentence(live[3]!)).toMatch(/^a player can stand here; but it is within the bounds of .*cannot see every wall of a building/);
  });

  it("a point below the edge of the city's platform is too steep, and the good point 16 m away is offered, not taken", () => {
    expect(live[5]).toMatchObject({ state: "bad", reasons: ["on a steep slope (the ground changes by 14.5 m within 3 m)"], near: { x: -4711, z: 4289, metres: 16, direction: "south-west" } });
    const decided = decidePlace(live[5]!, "naboo");
    expect(decided.action).toBe("refused");
    expect(decided.text).toContain("The nearest good point the game found is 16 m south-west, further than the 15 m a place is moved by itself: use x -4711, z 4289");
  });

  it("a depth that was not asked for reads the same as one the game could not give", () => {
    expect(parsePlaceReply("scene=naboo n=1\np|1.0|2.0|h=6.0|w=0|d=-|r=0.0|c=0|n=0|b=\n").answers[0]).toEqual({ facts: { x: 1, z: 2, height: 6, water: false, rise: 0, cover: 0, objects: 0 } });
  });
});

describe("what is done with a point", () => {
  it("a good point is used, and one that could not be checked is used with a note", () => {
    expect(decidePlace(verdict(OPEN), "naboo")).toEqual({ action: "ok", x: -4895, z: 4106, text: "" });
    expect(decidePlace(unchecked(5, 6, "no game server runs dantooine now"), "dantooine")).toEqual({ action: "unchecked", x: 5, z: 6, text: "place not checked: no game server runs dantooine now" });
    expect(placeSentence(unchecked(5, 6, "no game server runs dantooine now"))).toBe("not checked: no game server runs dantooine now");
  });

  it(`a bad point is moved to the good one within ${PLACE_MOVE_MAX} m, and the text says from where, to where and why`, () => {
    const moved = decidePlace(verdict(WALL, "s|-4903.0|4100.0|h=12.0|w=0|d=?|r=0.2|c=14|n=0|b="), "naboo");
    expect(moved).toMatchObject({ action: "moved", x: -4903, z: 4100, from: { x: -4900, z: 4100 } });
    expect(moved.text).toMatch(/^moved from -4900, 4100 to -4903, 4100 \(3 m west\) because -4900, 4100 on naboo is inside or against something solid/);
  });

  it("a bad point with no good one near enough is refused, with the reason and what to use instead", () => {
    const far = decidePlace(verdict(HALL, "s|-5219.0|4169.0|h=9.0|w=0|d=?|r=0.1|c=0|n=0|b="), "naboo");
    expect(far.action).toBe("refused");
    expect(far.text).toMatch(/^-5200, 4150 on naboo is inside a building \(naboo\/cantina_naboo.*\)\. The nearest good point the game found is 27 m north-west, further than the 15 m a place is moved by itself: use x -5219, z 4169$/);
    expect(decidePlace(verdict(LAKE, "s|none")).text).toBe("100, 100 is under water (1.4 m deep). The game found no good point within 40 m: pick another place (the planets' maps, or a point beside a character who stands in the open)");
    expect(decidePlace(verdict(LAKE, "s|late")).action).toBe("refused");
  });

  it("a draft is never moved: its problem names the place and the point to use", () => {
    expect(draftProblem('the place of the scene "Pell at the cantina" (The cantina)', "naboo", verdict(WALL, "s|-4903.0|4100.0|h=12.0|w=0|d=?|r=0.2|c=14|n=0|b="))).toMatch(
      /^the place of the scene "Pell at the cantina" \(The cantina\) is at naboo -4900, 4100, which is inside or against something solid .*\. Use x -4903, z 4100 instead \(3 m west\), which the game finds good\.$/,
    );
    expect(draftProblem("x", "naboo", verdict(OPEN))).toBeUndefined();
    expect(draftProblem("x", "naboo", unchecked(1, 2, "no console"))).toBeUndefined();
  });
});

describe("the method body run in the game", () => {
  it("only reads, fits the rules of eval mode=read, and carries the thresholds this side judges by", () => {
    expect(() => checkEvalCode(PLACE_EVAL_BODY, "read")).not.toThrow();
    for (const native of ["getHeightAtLocation(", "isBelowWater(", "getWaterTableHeight(", "getCoverAtLocation(", "getNonCreaturesInRange(", "getObjectCollisionRadius(", "getGameObjectType(", "getTemplateName(", "getLocation(", "getCurrentSceneName("]) expect(PLACE_EVAL_BODY).toContain(native);
    // the natives that sound right and are not: one always says yes, one always says no
    expect(PLACE_EVAL_BODY).not.toMatch(/isValidLocation|getCollidesWithObject|getValidLocation/);
    expect(PLACE_EVAL_BODY).toContain("{ 3f, 6f, 9f, 12f, 15f, 20f, 30f, 40f }");
    expect(PLACE_EVAL_BODY).toContain('"\\n"');
    expect(PLACE_EVAL_BODY).toContain('args.getString("pts")');
  });
});

describe("the line of sight from an anchor (issue #138)", () => {
  it("is read from v=, and a point its anchor cannot see is bad; with no anchor nothing is said of it", () => {
    const reply = ["scene=naboo n=3", "p|-4886.0|4100.0|h=12.0|w=0|d=-|r=0.2|c=0|n=0|b=|v=0", "s|none", "p|-4890.0|4104.0|h=12.0|w=0|d=-|r=0.2|c=0|n=0|b=|v=1", "p|-4894.0|4100.0|h=12.0|w=0|d=-|r=0.2|c=0|n=0|b=|v=-"].join("\n");
    const [hidden, seen, none] = parsePlaceReply(reply).answers;
    expect(hidden?.facts.sight).toBe(false);
    expect(seen?.facts.sight).toBe(true);
    expect(none?.facts.sight).toBeUndefined();
    expect(placeProblems(hidden?.facts ?? { x: 0, z: 0 })).toEqual(["out of sight of the one it is beside: something solid stands between them, so it may be inside a wall or behind one"]);
    expect(judgePlace(seen as never).state).toBe("ok");
    expect(judgePlace(none as never).state).toBe("ok");
  });

  it("is asked by the body only of an anchor that exists and is in the world, with canSee to a point at a standing player's height", () => {
    expect(PLACE_EVAL_BODY).toContain('args.getString("anchor")');
    expect(PLACE_EVAL_BODY).toContain("if (isIdValid(o) && exists(o) && isInWorld(o)) anchor = o;");
    expect(PLACE_EVAL_BODY).toContain("canSee(anchor, new location(px, (Float.isNaN(h) ? 0f : h) + 1.5f, pz, scene))");
    expect(PLACE_EVAL_BODY).toContain("|| v == 0;");
  });
});

describe("what the line of sight cannot see (#238)", () => {
  it("a good point within a building's bounds says the check cannot see every wall; one outside them does not", () => {
    const near = { x: 1, z: 2, height: 5, water: false, rise: 0.2, cover: 0, objects: 1, building: { name: "starport", distance: 30, radius: 40 }, sight: true };
    expect(placeCautions(near)).toEqual(["it is within the bounds of starport, and the game's check cannot see every wall of a building: prefer a good spot or a point beside a character there, and look in game"]);
    expect(placeCautions({ ...near, building: { name: "starport", distance: 50, radius: 40 } })).toEqual([]);
    expect(placeCautions({ ...near, building: undefined })).toEqual([]);
    const v = judgePlace({ facts: near });
    expect(v).toMatchObject({ state: "ok", cautions: [expect.stringContaining("cannot see every wall")] });
    expect(placeSentence(v)).toMatch(/^a player can stand here; but it is within the bounds of starport/);
  });
});

describe("what the bridge says of its own line of sight, from bridge 6 (#238)", () => {
  const sixReply = ["scene=naboo n=3", "p|-4894.0|4100.0|h=12.0|w=0|d=-|r=0.2|c=0|n=1|b=starport_naboo:40.0:60.0|v=@", "p|-4893.0|4103.0|h=12.0|w=0|d=-|r=0.2|c=0|n=0|b=|v=~", "s|none", "p|-4890.0|4104.0|h=12.0|w=0|d=-|r=0.2|c=0|n=0|b=|v=1"].join("\n");

  it("reads @ and ~ only when the game reports bridge 6: an older reply keeps its old meaning, no answer about sight", () => {
    const [inside, shared, seen] = parsePlaceReply(sixReply, { sightMarks: true }).answers;
    expect(inside?.facts).toMatchObject({ sightNot: "building" });
    expect(inside?.facts.sight).toBeUndefined();
    expect(shared?.facts).toMatchObject({ sightNot: "shared" });
    expect(shared?.facts.sight).toBeUndefined();
    expect(seen?.facts.sight).toBe(true);
    expect(seen?.facts.sightNot).toBeUndefined();
    for (const a of parsePlaceReply(sixReply).answers) expect(a.facts.sightNot).toBeUndefined();
  });

  it("a point within a building's bounds carries the caution, and a shared answer says the sight was not checked", () => {
    const [inside, shared] = parsePlaceReply(sixReply, { sightMarks: true }).answers;
    const a = judgePlace(inside!);
    expect(a).toMatchObject({ state: "ok", cautions: [expect.stringContaining("within the bounds of starport_naboo, where the game asks its line of sight as if it were open ground")] });
    expect(placeSentence(a)).toMatch(/^a player can stand here; but it is within the bounds of starport_naboo/);
    // the bridge called it bad (its engine said 0) and offered nothing: an answer it shared is not counted either way
    const b = judgePlace(shared!);
    expect(b).toMatchObject({ state: "ok", notChecked: [expect.stringContaining("whether it is in sight")] });
    expect(placeSentence(b)).toBe("a player can stand here; not checked: whether it is in sight (the game gave this point the answer of a point asked just before it: ask again in a few seconds)");
    expect(placeCautions({ x: 1, z: 1, sightNot: "building" })).toEqual([expect.stringContaining("within the bounds of a building")]);
  });

  it("the x strip is rounded toward zero, as the engine does, and shared points are asked again only when they are too many", () => {
    expect([12, 4, 0, -3, -5, -7, -4887, -4890].map(sightStrip)).toEqual([10, 0, 0, 0, -5, -5, -4885, -4890]);
    const pts = (...xs: number[]) => xs.map((x) => ({ x, z: 0 }));
    // two of sixteen: said to be not checked, no waiting
    expect(sharedToAskAgain(pts(1, 2), 16, true)).toEqual([]);
    // eleven of sixteen: asked again, one for each strip
    expect(sharedToAskAgain(pts(-4886, -4887, -4890, -4893, -4882, -4884, -4898, -4896, -4890, -4893, -4890), 16, true).map((p) => p.x)).toEqual([-4886, -4890, -4882, -4898]);
    // after the first time, whatever is still shared
    expect(sharedToAskAgain(pts(1), 16, false)).toEqual([{ x: 1, z: 0 }]);
    expect(sharedToAskAgain([], 16, false)).toEqual([]);
    expect(PLACE_SIGHT_SHARED_MS).toBe(3000);
  });
});
