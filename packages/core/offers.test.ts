import { describe, expect, it } from "vitest";
import { checkPhases } from "./arc.ts";
import { CHRONICLES_MAX, decide, OFFER_PURPOSE, OFFER_REST_MS, OFFER_REST_NO_MS, offerPurpose, offerWindow, restAfter, type OfferFacts } from "./offers.ts";
import { everyQuest, pathIndex, type Plan } from "./plan.ts";
import { checkWorldSpec, OFFERS_ID, worldIdFor, worldText } from "./world.ts";

const now = Date.parse("2026-12-19T12:00:00Z");
const fine: OfferFacts = { window: false, now, open: 0, finished: false, over: [], chronicles: 1 };

describe("whether a character offers its story (#500)", () => {
  it("offers when every check passes", () => {
    expect(decide(fine, "kira")).toEqual({ offer: true });
    expect(decide({ ...fine, who: { is: "in" }, chronicles: CHRONICLES_MAX - 1, restUntil: now - 1 }, "kira")).toEqual({ offer: true });
  });

  it("gives the first reason that holds, one for each check", () => {
    const why = (f: Partial<OfferFacts>) => {
      const v = decide({ ...fine, ...f }, "kira");
      return v.offer ? "" : v.why;
    };
    expect(why({ window: true })).toBe("a window of this server is open for kira already");
    expect(why({ restUntil: now + 30_000 })).toBe("kira rests from offers for 30 s more");
    expect(why({ running: "the-lost-crate-ab12" })).toBe("kira is playing a story the server runs (the-lost-crate-ab12): one at a time");
    expect(why({ open: 5 })).toBe("kira has 5 open story records, the most there may be (5)");
    expect(why({ finished: true })).toBe("kira finished this story in this phase already: it counts once");
    expect(why({ who: { is: "out", why: "is imperial, not side rebel" } })).toBe("kira is imperial, not side rebel");
    expect(why({ who: { is: "unknown", missing: "side" } })).toBe("the game could not say kira's side, and the arc is not for everyone");
    expect(why({ held: "it stages a fight that others nearby can join, and the rule lets nobody ask for it" })).toBe("it stages a fight that others nearby can join, and the rule lets nobody ask for it");
    expect(why({ over: ["over the character's day"] })).toBe("its rewards are over for kira: over the character's day");
    expect(why({ chronicles: undefined })).toBe("the game could not say how many quests kira has in their journal");
    expect(why({ chronicles: 4 })).toBe("kira has 4 of the game's 4 quests in their journal");
    // in order: an open window is said before a running story
    expect(why({ window: true, running: "x" })).toMatch(/window/);
  });

  it("writes the window from the approved words only, within the game's limits", () => {
    const w = offerWindow("The Lost Crate", { title: "A Crate", text: "Dravis lost a crate." }, 2);
    expect(w).toEqual({ title: "The Lost Crate", text: "A Crate: Dravis lost a crate. It goes in your journal (you have 2 of 4 quests there). Will you take it?" });
    const long = offerWindow("x".repeat(80), { title: "A Crate", text: "y".repeat(2000) }, 0);
    expect(long.title).toHaveLength(60);
    expect(long.text).toHaveLength(1000);
    expect(long.text).toMatch(/… It goes in your journal/);
  });

  it("finds a quest of the plan, or a branch of it, where everyQuest lists it: what an acceptance reserved for it", () => {
    const step = { kind: "go", title: "Go", text: "Go.", planet: "naboo", x: 1, z: 2, place: "There" };
    const choice = { kind: "choice", title: "Which", text: "Which way?", question: "Which way?", options: [{ label: "Left", steps: [step] }, { label: "Stay", steps: [] }, { label: "Right", steps: [step] }] };
    const plan = { quests: [{ title: "One", text: "t", steps: [choice], rewards: [] }, { title: "Two", text: "t", steps: [step], rewards: [] }] } as unknown as Plan;
    const all = everyQuest(plan).map((q) => q.title);
    expect(all).toHaveLength(4);
    expect([pathIndex(plan, 0), pathIndex(plan, 0, 0), pathIndex(plan, 0, 2), pathIndex(plan, 1)]).toEqual([0, 1, 2, 3]);
    expect(pathIndex(plan, 0, 1)).toBe(-1);
    expect(pathIndex(plan, 2)).toBe(-1);
  });

  it("rests longer after a No", () => {
    expect(restAfter("no")).toBe(OFFER_REST_NO_MS);
    expect(restAfter("closed")).toBe(OFFER_REST_MS);
    expect(restAfter("no_answer")).toBe(OFFER_REST_MS);
    expect(OFFER_PURPOSE.exec(offerPurpose("wo-abcd1234", "the-lost-crate"))?.slice(1)).toEqual(["wo-abcd1234", "the-lost-crate"]);
  });
});

describe("a world change that offers a story (#500)", () => {
  const npc = { kind: "npc", mobile: "noble", name: "Dravis", planet: "naboo", x: 1, z: 2 };
  it("takes a story and a word on one character, and refuses what does not fit", () => {
    const spec = checkWorldSpec({ ...npc, offers: { story: " the-lost-crate ", word: "Crate" } });
    expect(spec.offers).toEqual({ story: "the-lost-crate", word: "Crate" });
    expect(worldText(spec)).toContain('offers the story the-lost-crate to whoever says "Crate"');
    expect(worldIdFor(spec, () => 0)).toBe("wo-aaaaaaaa");
    expect(worldIdFor({ ...spec, answers: true }, () => 0)).toBe("wv-aaaaaaaa");
    expect(OFFERS_ID.test("wo-aaaaaaaa") && OFFERS_ID.test("wv-aaaaaaaa") && !OFFERS_ID.test("w-aaaaaaaa")).toBe(true);
    // with answers: allowed (the window answers the word, the character the rest)
    expect(checkWorldSpec({ ...npc, answers: true, about: "A dock worker.", offers: { story: "the-lost-crate", word: "Crate" } }).offers).toBeDefined();
    const bad = (more: Record<string, unknown>) => () => checkWorldSpec({ ...npc, ...more });
    expect(bad({ offers: { story: "the-lost-crate", word: "two words" } })).toThrow(/offers word: one word/);
    expect(bad({ offers: { story: "No Such", word: "Crate" } })).toThrow(/offers story: the id of a playable story/);
    expect(bad({ offers: { story: "the-lost-crate", word: "Crate", pay: 1 } })).toThrow(/offers: pay is not a field of it/);
    expect(bad({ offers: "the-lost-crate" })).toThrow(/offers: \{story, word\}/);
    expect(bad({ offers: { story: "the-lost-crate", word: "Crate" }, attackable: true })).toThrow(/cannot also be attackable/);
    expect(bad({ offers: { story: "the-lost-crate", word: "Crate" }, count: 2 })).toThrow(/is one character/);
    expect(bad({ offers: { story: "the-lost-crate", word: "Crate" }, listens: true })).toThrow(/offers .* or listens .*, not both/);
    expect(() => checkWorldSpec({ kind: "object", template: "object/tangible/crate.iff", planet: "naboo", x: 1, z: 2, offers: { story: "the-lost-crate", word: "Crate" } })).toThrow(/offers is for kind npc/);
  });

  it("is a phase's, for a story the phase names", () => {
    const world = [{ ...npc, offers: { story: "the-lost-crate", word: "Crate" } }];
    expect(checkPhases({ phases: [{ title: "One", text: "t", stories: ["the-lost-crate"], world }] })[0]?.world?.[0]?.offers?.story).toBe("the-lost-crate");
    expect(() => checkPhases({ phases: [{ title: "One", text: "t", world }] })).toThrow(/phase 1 world 1 offers the story the-lost-crate, which the phase does not name/);
  });
});
