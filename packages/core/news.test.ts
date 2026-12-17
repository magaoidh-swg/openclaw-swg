// The news: a headline from a fact, who is named and who is described, and an edition for a planet.
import { describe, expect, it } from "vitest";
import {
  addedNumbers,
  arcPlanet,
  byModel,
  checkDays,
  checkHeadline,
  checkPlanet,
  edition,
  EDITION_TEXT_MAX,
  editionText,
  editionTitle,
  expiresFrom,
  firstName,
  headlineFrom,
  NEWS_ID,
  NEWS_TEXT_MAX,
  newsId,
  newsModelSince,
  newsNames,
  newsPeople,
  newsPlanets,
  passedHalf,
  postNews,
  professionWord,
  publishWaiting,
  REWRITE_TRIES,
  REWRITES_AT_ONCE,
  rewriteNews,
  sentence,
  setNewsModel,
  toRewrite,
  whoText,
} from "./news.ts";
import { openStore, type Headline } from "./store.ts";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

function headline(n: number, over: Partial<Headline> = {}): Headline {
  const created = iso(NOW - n * HOUR);
  return { id: `n-0000000${n}`, created, updated: created, text: `Headline ${n}.`, planet: "", sourceKind: "operator", sourceId: "", key: "", state: "published", expires: iso(NOW + 24 * HOUR), ...over };
}

describe("a headline's text, planet and days", () => {
  it("is one line of up to 200 characters", () => {
    expect(checkHeadline("  The fair opens\n in Theed.  ")).toBe("The fair opens in Theed.");
    expect(() => checkHeadline("")).toThrow(/1 to 200 characters/);
    expect(() => checkHeadline("x".repeat(201))).toThrow(/this is 201/);
    expect(() => checkHeadline(7)).toThrow(/the headline/);
    expect(checkHeadline("x".repeat(NEWS_TEXT_MAX))).toHaveLength(200);
  });

  it("is for a planet or for everywhere", () => {
    expect(checkPlanet(undefined)).toBe("");
    expect(checkPlanet("Everywhere")).toBe("");
    expect(checkPlanet(" Naboo ")).toBe("naboo");
    expect(checkPlanet("yavin4")).toBe("yavin4");
    expect(() => checkPlanet("the moon!")).toThrow(/a planet's name/);
    expect(() => checkPlanet("space_naboo")).toThrow(/a planet's name/);
  });

  it("is news for seven days unless it says otherwise", () => {
    expect(checkDays(undefined)).toBe(7);
    expect(checkDays("3")).toBe(3);
    expect(() => checkDays(0)).toThrow(/from 1 to 60/);
    expect(() => checkDays(61)).toThrow(/from 1 to 60/);
    expect(expiresFrom("2026-12-16T12:00:00.000Z")).toBe("2026-12-23T12:00:00.000Z");
    expect(expiresFrom("2026-12-16T12:00:00.000Z", 1)).toBe("2026-12-17T12:00:00.000Z");
    expect(newsId(() => 0.5)).toMatch(NEWS_ID);
  });
});

describe("who the news names", () => {
  const kira = { name: "kira", profession: "smuggler" };
  const tobin = { name: "tobin", profession: "pilot" };
  const vess = { name: "vess" };

  it("names a character by first name, with a capital letter", () => {
    expect(firstName("kira")).toBe("Kira");
    expect(firstName("kira sunrider")).toBe("Kira");
    expect(whoText([kira], true)).toBe("Kira");
    expect(whoText([kira, tobin], true)).toBe("Kira and Tobin");
    expect(whoText([kira, tobin, vess], true)).toBe("Kira, Tobin and Vess");
    expect(whoText([kira, tobin, vess, { name: "dravis" }, { name: "pell" }], true)).toBe("Kira, Tobin and 3 others");
    expect(whoText([kira, { name: "Kira" }], true)).toBe("Kira");
    expect(whoText([], true)).toBe("");
  });

  it("describes them when names are off: by profession, or as a traveller", () => {
    expect(whoText([kira], false)).toBe("a smuggler");
    expect(whoText([tobin, { name: "pell", profession: "pilot" }], false)).toBe("two pilots");
    expect(whoText([kira, tobin, { name: "pell", profession: "pilot" }], false)).toBe("a smuggler and two pilots");
    expect(whoText([vess], false)).toBe("a traveller");
    expect(whoText([{ name: "a", profession: "entertainer" }], false)).toBe("an entertainer");
    expect(whoText([{ name: "a", profession: "spy" }, { name: "b", profession: "spy" }], false)).toBe("two spies");
    expect(whoText([kira, tobin, vess, { name: "d", profession: "medic" }, { name: "e", profession: "officer" }], false)).toBe("five travellers");
  });

  it("knows the game's professions by their skill templates", () => {
    expect(professionWord("smuggler_1a")).toBe("smuggler");
    expect(professionWord("bounty_hunter_2b")).toBe("bounty hunter");
    expect(professionWord("trader_0c")).toBe("trader");
    expect(professionWord("something_else")).toBeUndefined();
    expect(professionWord(undefined)).toBeUndefined();
  });

  it("asks what a character is only when names are off", async () => {
    let asked = 0;
    const profession = async (player: string) => {
      asked += 1;
      if (player === "tobin") throw new Error("offline");
      return "smuggler";
    };
    expect(await newsPeople(["kira"], { names: true, profession })).toEqual([{ name: "kira" }]);
    expect(asked).toBe(0);
    expect(await newsPeople(["kira", "tobin"], { names: false, profession })).toEqual([{ name: "kira", profession: "smuggler" }, { name: "tobin" }]);
    expect(await newsPeople(["kira"], undefined)).toEqual([{ name: "kira" }]);
  });
});

describe("a headline made by rule", () => {
  const arc = { arc: "the-smuggler-war-k3f9", title: "The Smuggler War" };

  it("an arc starts", () => {
    expect(headlineFrom({ what: "arc_started", ...arc, phase: "The raids." }, true)).toEqual({ text: "The Smuggler War has begun: The raids.", sourceKind: "arc", sourceId: arc.arc, key: `${arc.arc}:0:start` });
  });

  it("a phase ends: the outcome that was given, who took part, and what comes next", () => {
    const who = [{ name: "kira", profession: "smuggler" }, { name: "tobin" }];
    const ended = { what: "phase_ended", ...arc, index: 1, phase: "The paymaster", why: { by: "outcome", text: "dravis was caught at the cantina" }, next: "Aftermath", who } as const;
    expect(headlineFrom(ended, true)).toEqual({ text: "Dravis was caught at the cantina. Kira and Tobin took part. Next in The Smuggler War: Aftermath.", sourceKind: "arc", sourceId: arc.arc, key: `${arc.arc}:1:end` });
    expect(headlineFrom(ended, false).text).toBe("Dravis was caught at the cantina. A smuggler and a traveller took part. Next in The Smuggler War: Aftermath.");
    expect(headlineFrom({ ...ended, next: undefined, who: [] }, true).text).toBe("Dravis was caught at the cantina. The Smuggler War is over.");
    expect(headlineFrom({ ...ended, why: { by: "count", count: 30, counts: "raider camps cleared" }, phase: "The raids", who: [] }, true).text).toBe("The raids: all 30 raider camps cleared. Next in The Smuggler War: Aftermath.");
    expect(headlineFrom({ ...ended, why: { by: "time" }, phase: "Rumours", who: [] }, true).text).toBe("Rumours is over. Next in The Smuggler War: Aftermath.");
    // the last phase of an arc that names outcomes: the news says which
    expect(headlineFrom({ ...ended, next: undefined, outcome: "Anchorhead held.", why: { by: "count", count: 30, counts: "raiders defeated" }, phase: "The raids", who: [] }, true).text).toBe("The raids: all 30 raiders defeated. The Smuggler War ended: Anchorhead held.");
  });

  it("stays within 200 characters: who took part goes first, then the outcome is cut", () => {
    const long = { what: "phase_ended", ...arc, index: 0, phase: "The raids", why: { by: "outcome", text: "x".repeat(150) }, next: "Aftermath", who: [{ name: "kira" }] } as const;
    const text = headlineFrom(long, true).text;
    expect(text.length).toBeLessThanOrEqual(NEWS_TEXT_MAX);
    expect(text).not.toContain("Kira");
    expect(text.endsWith("Next in The Smuggler War: Aftermath.")).toBe(true);
    const longer = headlineFrom({ ...long, why: { by: "outcome", text: "y".repeat(600) } }, true).text;
    expect(longer.length).toBeLessThanOrEqual(NEWS_TEXT_MAX);
    expect(longer).toMatch(/^Yy+… Next in The Smuggler War: Aftermath\.$/);
  });

  it("a count passes half, once, and not when it reaches its end", () => {
    expect(headlineFrom({ what: "count_half", ...arc, index: 0, count: 16, of: 30, counts: "raiders defeated by anyone" }, true)).toMatchObject({ text: "The Smuggler War: 16 of 30 raiders defeated by anyone.", key: `${arc.arc}:0:half` });
    expect(passedHalf(10, 15, 30)).toBe(true);
    expect(passedHalf(14, 16, 30)).toBe(true);
    expect(passedHalf(15, 16, 30)).toBe(false);
    expect(passedHalf(0, 14, 30)).toBe(false);
    expect(passedHalf(14, 30, 30)).toBe(false);
    expect(passedHalf(0, 1, 1)).toBe(false);
  });

  it("a playable story is finished by a character", () => {
    expect(headlineFrom({ what: "story_done", story: "what-pell-owes-k3f9", title: "What Pell Owes", who: { name: "kira", profession: "smuggler" } }, true)).toEqual({ text: 'Kira finished "What Pell Owes".', sourceKind: "story", sourceId: "what-pell-owes-k3f9", key: "story:what-pell-owes-k3f9:done" });
    expect(headlineFrom({ what: "story_done", story: "s-0000", title: "What Pell Owes", who: { name: "kira", profession: "smuggler" } }, false).text).toBe('A smuggler finished "What Pell Owes".');
    expect(headlineFrom({ what: "story_done", story: "s-0000", title: "What Pell Owes", who: { name: "kira" } }, false).text).toBe('A traveller finished "What Pell Owes".');
  });

  it("writes a sentence from what an author gave", () => {
    expect(sentence("the fair opens")).toBe("The fair opens.");
    expect(sentence("Who paid them?")).toBe("Who paid them?");
    expect(sentence("  ")).toBe("");
  });

  it("an arc is news on the one planet all its world changes are on, else everywhere", () => {
    const npc = (planet: string) => ({ kind: "npc" as const, mobile: "thug", planet, x: 0, z: 0 });
    expect(arcPlanet([{ title: "A", text: "x" }])).toBe("");
    expect(arcPlanet([{ title: "A", text: "x", world: [npc("naboo")] }, { title: "B", text: "y", world: [npc("naboo"), { kind: "gcw", side: "rebel", points: 100, region: "gcw_region_naboo_3" }] }])).toBe("naboo");
    expect(arcPlanet([{ title: "A", text: "x", world: [npc("naboo")] }, { title: "B", text: "y", world: [npc("tatooine")] }])).toBe("");
  });

  it("an arc that applies on one planet is that planet's news; on several or everywhere, by its world changes (#197)", () => {
    const npc = (planet: string) => ({ kind: "npc" as const, mobile: "thug", planet, x: 0, z: 0 });
    expect(arcPlanet([{ title: "A", text: "x" }], { planets: ["rori"] })).toBe("rori");
    expect(arcPlanet([{ title: "A", text: "x", world: [npc("naboo")] }], { planets: ["naboo", "rori"] })).toBe("naboo");
    expect(arcPlanet([{ title: "A", text: "x" }], { planets: ["naboo", "rori"] })).toBe("");
    expect(arcPlanet([{ title: "A", text: "x", world: [npc("naboo")] }], undefined)).toBe("naboo");
  });
});

describe("an edition", () => {
  it("is the newest six that are published and still news, the planet's own mixed with those for everywhere", () => {
    const all = [
      headline(1, { planet: "naboo" }),
      headline(2),
      headline(3, { planet: "tatooine" }),
      headline(4, { planet: "naboo", state: "removed" }),
      headline(5, { planet: "naboo", expires: iso(NOW - 1) }),
      headline(6, { state: "waiting" }),
      headline(7, { planet: "naboo" }),
      headline(8),
      headline(9),
      headline(10, { planet: "naboo" }),
      headline(11),
      headline(12),
    ];
    expect(edition(all, "naboo", NOW).map((h) => h.text)).toEqual(["Headline 1.", "Headline 2.", "Headline 7.", "Headline 8.", "Headline 9.", "Headline 10."]);
    expect(edition(all, "tatooine", NOW).map((h) => h.text)).toEqual(["Headline 2.", "Headline 3.", "Headline 8.", "Headline 9.", "Headline 11.", "Headline 12."]);
    expect(edition(all, undefined, NOW).map((h) => h.text)).toEqual(["Headline 2.", "Headline 8.", "Headline 9.", "Headline 11.", "Headline 12."]);
    expect(edition(all, "naboo", NOW + 25 * HOUR)).toEqual([]);
    expect(newsPlanets(all, NOW)).toEqual(["naboo", "tatooine"]);
  });

  it("as text is under 900 characters: the oldest are left out", () => {
    const six = Array.from({ length: 6 }, (_, i) => headline(i + 1, { text: `${i + 1} ${"x".repeat(190)}` }));
    const text = editionText(six);
    expect(text.length).toBeLessThan(EDITION_TEXT_MAX);
    expect(text.split("\n").map((l) => l[0])).toEqual(["1", "2", "3", "4"]);
    expect(editionText([headline(1), headline(2)], undefined, "\n\n")).toBe("Headline 1.\n\nHeadline 2.");
    expect(editionText([])).toBe("");
    expect(editionTitle("naboo")).toBe("Naboo NewsNet");
    expect(editionTitle("yavin4")).toBe("Yavin 4 NewsNet");
    expect(editionTitle(undefined)).toBe("NewsNet");
  });
});

describe("the news in the store", () => {
  it("a rule-made headline is written once, even after it was removed; names follow the page's switch, else the configuration", async () => {
    const store = await openStore({});
    const made = headlineFrom({ what: "arc_started", arc: "an-arc-0000", title: "The Harvest Fair", phase: "Tents on the plaza" }, true);
    expect(await postNews(store, made, "naboo", iso(NOW))).toBe(true);
    expect(await postNews(store, made, "naboo", iso(NOW + 1000))).toBe(false);
    const [h] = await store.listNews();
    expect(h).toMatchObject({ text: "The Harvest Fair has begun: Tents on the plaza.", planet: "naboo", sourceKind: "arc", sourceId: "an-arc-0000", state: "published", expires: iso(NOW + 7 * 24 * HOUR) });
    await store.updateNews(h?.id ?? "", { state: "removed" }, iso(NOW + 2000));
    expect(await store.listNews()).toEqual([]);
    expect(await store.listNews({ states: ["removed"] })).toHaveLength(1);
    expect(await postNews(store, made, "naboo", iso(NOW + 3000))).toBe(false);
    expect((await store.heads()).news).toBe(iso(NOW + 2000));

    expect(await newsNames(store, true)).toBe(true);
    expect(await newsNames(store, false)).toBe(false);
    await store.kvSet("news:names", "off");
    expect(await newsNames(store, true)).toBe(false);
    await store.close();
  });
});

describe("a model's voice", () => {
  const rule = (n: number, over: Partial<Headline> = {}) => headline(n, { sourceKind: "arc", sourceId: "an-arc-0000", key: `an-arc-0000:${n}:end`, ...over });

  it("is off until a person turns it on, and then only news written since is given to it", async () => {
    const store = await openStore({});
    expect(await newsModelSince(store)).toBeUndefined();
    await setNewsModel(store, true, iso(NOW));
    expect(await newsModelSince(store)).toBe(iso(NOW));
    // turned on again: it keeps the first time
    await setNewsModel(store, true, iso(NOW + HOUR));
    expect(await newsModelSince(store)).toBe(iso(NOW));
    await setNewsModel(store, false, iso(NOW + HOUR));
    expect(await newsModelSince(store)).toBeUndefined();
    await store.close();
  });

  it("is given the rule-made headlines that are news, oldest first, a few at a time, each once and tried a few times", () => {
    const since = iso(NOW - 10 * HOUR);
    const all = [
      rule(1),
      rule(2),
      rule(3),
      rule(4),
      rule(5),
      // older than the switch
      rule(11),
      // a person's, an agent's: not the rules'
      headline(6, { sourceKind: "operator" }),
      headline(7, { sourceKind: "agent" }),
      // no longer news, removed
      rule(8, { expires: iso(NOW - 1) }),
      rule(9, { state: "removed" }),
      // already rewritten, even when a person removed what the model wrote
      rule(10, { key: "an-arc-0000:10:end" }),
      headline(12, { sourceKind: "arc", key: "an-arc-0000:10:end:model", state: "removed" }),
    ];
    expect(toRewrite(all, since, new Map(), NOW).map((h) => h.id)).toEqual(["n-00000005", "n-00000004", "n-00000003"]);
    expect(REWRITES_AT_ONCE).toBe(3);
    const tried = new Map([["an-arc-0000:5:end", REWRITE_TRIES]]);
    expect(toRewrite(all, since, tried, NOW).map((h) => h.id)).toEqual(["n-00000004", "n-00000003", "n-00000002"]);
    expect(byModel({ key: "an-arc-0000:10:end:model" })).toBe(true);
    expect(byModel({ key: "an-arc-0000:10:end" })).toBe(false);
  });

  it("may change the words, never a number", () => {
    expect(addedNumbers("All 30 raider camps cleared!", ["The raids: all 30 raider camps cleared."])).toEqual([]);
    expect(addedNumbers("300 raiders beaten in 2 days", ["The raids: all 30 raider camps cleared."])).toEqual(["300", "2"]);
  });

  it("keeps what the model wrote as a headline that waits; a person publishes it in the place of the rule-made one", async () => {
    const store = await openStore({});
    await store.addNews({ id: "n-rule0000", text: "The raids: all 30 raider camps cleared. Next in The Smuggler War: Aftermath.", planet: "tatooine", sourceKind: "arc", sourceId: "an-arc-0000", key: "an-arc-0000:0:end", expires: iso(NOW + 24 * HOUR) }, iso(NOW));
    const [r] = await store.listNews();
    const asked: unknown[] = [];
    const write = (text: string) => async (ask: unknown) => {
      asked.push(ask);
      return { text, model: "test" };
    };
    const facts = ["The story told across the server: The Smuggler War"];
    // the same words, nothing, a number it was not given: nothing is kept
    expect(await rewriteNews(store, r as Headline, facts, write(r?.text ?? ""), iso(NOW))).toBe("same");
    expect(await rewriteNews(store, r as Headline, facts, write("   "), iso(NOW))).toBe("nothing");
    expect(await rewriteNews(store, r as Headline, facts, write("x".repeat(201)), iso(NOW))).toBe("nothing");
    expect(await rewriteNews(store, r as Headline, facts, write("Thirty camps down: 31 smugglers in irons."), iso(NOW))).toBe("added a number");
    expect(asked[0]).toEqual({ headline: r?.text, place: "tatooine", facts });
    expect(await store.listNews({ states: ["waiting"] })).toEqual([]);

    expect(await rewriteNews(store, r as Headline, facts, write("All 30 raider camps cleared! The Smuggler War turns to its aftermath."), iso(NOW + 1000))).toBe("kept");
    expect(await rewriteNews(store, r as Headline, facts, write("Again."), iso(NOW + 2000))).toBe("already");
    const [w] = await store.listNews({ states: ["waiting"] });
    expect(w).toMatchObject({ text: "All 30 raider camps cleared! The Smuggler War turns to its aftermath.", planet: "tatooine", sourceKind: "arc", sourceId: "an-arc-0000", key: "an-arc-0000:0:end:model", expires: iso(NOW + 24 * HOUR) });
    // waiting: in no edition
    expect(edition(await store.listNews(), "tatooine", NOW).map((h) => h.id)).toEqual(["n-rule0000"]);

    await expect(publishWaiting(store, "n-rule0000", iso(NOW))).rejects.toThrow(/only a headline that waits/);
    expect(await publishWaiting(store, w?.id ?? "", iso(NOW + 3000))).toMatchObject({ state: "published" });
    expect((await store.getNews("n-rule0000"))?.state).toBe("removed");
    expect(edition(await store.listNews(), "tatooine", NOW + 4000).map((h) => h.text)).toEqual(["All 30 raider camps cleared! The Smuggler War turns to its aftermath."]);
    await store.close();
  });
});
