// The news from the resource report (issue #171): which changes between two readings are news,
// how each is worded, that nobody is named, that each is written once, and two to an edition.
import { describe, expect, it } from "vitest";
import { edition, EDITION_RESOURCES_MAX } from "./news.ts";
import { postResourceNews, planetName, RESOURCE_NEWS_PER_READING, resourceHeadlines } from "./resource-news.ts";
import { answer, DISTRIBUTION_TAB, GAME_TIME, LOWPET, madeUpGame, OXAXIS, QUADRENE, TREE_TAB, VENDU, type MadeUpGame } from "./resources.fixture.ts";
import { parseClasses, parseReading, typeViews, voiceLines } from "./resources.ts";
import { openStore, type Headline } from "./store.ts";

const AT = "2026-12-16T12:00:00.000Z";
const LATER = "2026-12-23T12:00:00.000Z";
const DAY = 86_400;
const classes = parseClasses(TREE_TAB, DISTRIBUTION_TAB);
const read = (game: MadeUpGame, at = AT) => parseReading(answer(game), at);
/** Seven days of the game's clock later: Oxaxis and Lowpet are gone, Quadrene has come to Tatooine, Vendu has sellers. */
const weekLater = (): MadeUpGame => ({ ...madeUpGame(), gameTime: GAME_TIME + 7 * DAY, types: [VENDU, QUADRENE], harvesters: [], market: [[VENDU.id, "4", "2", "2.5", "3"]] });

describe("headlines from two readings", () => {
  it("a first reading is not news, nor one the game did not save before", () => {
    expect(resourceHeadlines(undefined, read(madeUpGame()), classes)).toEqual([]);
    expect(resourceHeadlines(read(madeUpGame()), { ...read(weekLater(), LATER), stands: true }, classes)).toEqual([]);
  });

  it("a type players worked is gone, with what of its class came on that planet; one nobody worked or sold is not news", () => {
    const made = resourceHeadlines(read(madeUpGame()), read(weekLater(), LATER), classes);
    expect(made.map((h) => `${h.kind} ${h.planet}: ${h.text}`)).toEqual([
      // Oxaxis had harvesters and listings; Lowpet had neither, and is not news
      "ended naboo: Oxaxis, a Kammris Iron, is gone from Naboo. Nothing has taken its place yet.",
      "ended tatooine: Oxaxis, a Kammris Iron, is gone from Tatooine. Quadrene has taken its place.",
      "arrived tatooine: Quadrene, a Kammris Iron of rare quality, has been found on Tatooine.",
    ]);
    expect(made.every((h) => h.key.startsWith("resource:") && h.days <= 3)).toBe(true);
    expect(made.map((h) => h.type)).not.toContain(LOWPET.name);
  });

  it("a type of rare quality that comes within two days of its end, once", () => {
    const soon = (gameTime: number): MadeUpGame => ({ ...madeUpGame(), gameTime });
    // Oxaxis ends 6.5 days after GAME_TIME: within two days at +5 days, not at +4
    const made = resourceHeadlines(read(soon(GAME_TIME + 4 * DAY)), read(soon(GAME_TIME + 5 * DAY), LATER), classes);
    expect(made.filter((h) => h.kind === "leaving").map((h) => h.text)).toEqual(["Oxaxis, a Kammris Iron of rare quality, leaves Naboo within two days.", "Oxaxis, a Kammris Iron of rare quality, leaves Tatooine within two days."]);
    // already within two days before: not again
    expect(resourceHeadlines(read(soon(GAME_TIME + 5 * DAY)), read(soon(GAME_TIME + 5.5 * DAY), LATER), classes).filter((h) => h.kind === "leaving")).toEqual([]);
  });

  it("a lowest asking price that moved by more than a third is news for a day, on the type's planets", () => {
    const before = read(weekLater(), LATER);
    const after = read({ ...weekLater(), market: [[VENDU.id, "4", "4", "4.5", "6"]] }, "2026-12-23T12:15:00.000Z");
    expect(resourceHeadlines(before, after, classes)).toEqual([
      { kind: "price", text: "Vendu, a Nabooian Fiberplast, is offered from 4 credits a unit, up from 2.", planet: "naboo", type: "Vendu", key: `resource:${VENDU.id}:price:2026-12-23:naboo`, days: 1 },
    ]);
    // a third or less is not news
    expect(resourceHeadlines(before, read({ ...weekLater(), market: [[VENDU.id, "4", "2.5", "3", "3"]] }, "2026-12-23T12:15:00.000Z"), classes)).toEqual([]);
  });

  it("names nobody: the report holds no owner and no seller, and only what three or more stand behind has a number", () => {
    const made = resourceHeadlines(read(madeUpGame()), read(weekLater(), LATER), classes);
    for (const h of made) expect(h.text).not.toMatch(/harvester|seller|owner|vendor/i);
    // a few sellers: no price, so no price headline
    const few = read({ ...weekLater(), market: [[VENDU.id, "", "", "", ""]] }, "2026-12-23T12:15:00.000Z");
    expect(resourceHeadlines(read(weekLater(), LATER), few, classes)).toEqual([]);
  });

  it("writes a few at most from one reading", () => {
    expect(RESOURCE_NEWS_PER_READING).toBe(4);
    expect(planetName("yavin4")).toBe("Yavin 4");
  });
});

describe("in the store and in an edition", () => {
  it("each fact is written once, for a short time; an edition carries two of them at most, and the stories' news first", async () => {
    const store = await openStore({});
    const made = resourceHeadlines(read(madeUpGame()), read(weekLater(), LATER), classes);
    expect(await postResourceNews(store, made, LATER)).toBe(3);
    expect(await postResourceNews(store, made, LATER)).toBe(0);
    const all = await store.listNews();
    expect(all.map((h) => `${h.sourceKind} ${h.sourceId} ${h.planet} ${h.expires}`).sort()).toEqual([
      "resources Oxaxis naboo 2026-12-26T12:00:00.000Z",
      "resources Oxaxis tatooine 2026-12-26T12:00:00.000Z",
      "resources Quadrene tatooine 2026-12-26T12:00:00.000Z",
    ]);

    const row = (id: string, created: string, over: Partial<Headline> = {}): Headline => ({ id, created, updated: created, text: id, planet: "tatooine", sourceKind: "resources", sourceId: "x", key: id, state: "published", expires: "2027-01-01T00:00:00.000Z", ...over });
    const list = [row("r1", "2026-12-23T12:04:00.000Z"), row("r2", "2026-12-23T12:03:00.000Z"), row("r3", "2026-12-23T12:02:00.000Z"), row("arc", "2026-12-23T12:01:00.000Z", { sourceKind: "arc" })];
    expect(EDITION_RESOURCES_MAX).toBe(2);
    expect(edition(list, "tatooine", Date.parse(LATER)).map((h) => h.id)).toEqual(["r1", "r2", "arc"]);
    await store.close();
  });
});

describe("what a character that answers is told", () => {
  it("the types a player named, those of rare quality, those that leave soon and the most on offer, with asking prices", () => {
    const views = typeViews(read(madeUpGame()), classes);
    expect(voiceLines(views, "naboo")).toEqual([
      "Oxaxis, a Kammris Iron: of rare quality (quality), about 7 days left; on offer from 4 to 9.50 credits a unit (6 lots, middle price 5.25).",
      "Lowpet, a Polymer: leaves within 2 days; nobody is selling it.",
    ]);
    // a player who names a type or its class hears of it first; a few sellers: no price
    expect(voiceLines(views, "naboo", "What is Nabooian fiberplast going for?")[0]).toBe("Vendu, a Nabooian Fiberplast: about 12 days left; a few lots on offer, prices not known.");
    expect(voiceLines(views, "lok", "")).toEqual(["Lowpet, a Polymer: leaves within 2 days; nobody is selling it."]);
    expect(voiceLines(views, "corellia")).toEqual([]);
    for (const line of voiceLines(views, "naboo", "Oxaxis Vendu Lowpet")) expect(line).not.toMatch(/harvester|seller|owner|vendor/i);
    expect(OXAXIS.name).toBe("Oxaxis");
  });
});
