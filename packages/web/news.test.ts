// The News page's rules (apps/web/src/lib/news.ts): what it says about the NewsNet terminals and
// about a model that writes the news, and which headlines wait for a person.
import { describe, expect, it } from "vitest";
import { modelWords, terminalWords, waitingOf, writtenBy } from "../../apps/web/src/lib/news.ts";
import { newsFrom } from "../core/news.ts";
import { NEWS_SOURCES } from "../core/store.ts";

type Row = { id: string; created: string; updated: string; text: string; planet: string; sourceKind: string; sourceId: string; state: string; expires: string; live: boolean; byModel?: boolean };
const h = (id: string, created: string, over: Partial<Row> = {}): Row => ({ id, created, updated: created, text: id, planet: "", sourceKind: "arc", sourceId: "a", state: "published", expires: "2027-01-01T00:00:00.000Z", live: true, ...over });

describe("news action=read names a headline's source as the News page does (#447)", () => {
  it("with the page's own words for every source, a model's rewrite included", () => {
    for (const sourceKind of NEWS_SOURCES) {
      for (const model of [false, true]) {
        if (model && (sourceKind === "operator" || sourceKind === "agent")) continue; // a model rewrites only what a rule made
        const from = newsFrom({ sourceKind, sourceId: "aseukav", key: model ? "k:model" : "k" });
        expect(from.startsWith(writtenBy({ sourceKind, byModel: model })), `${sourceKind}${model ? " by a model" : ""}: ${from}`).toBe(true);
      }
    }
  });

  it("calls a rule-made resource headline what it is, never an agent's", () => {
    expect(newsFrom({ sourceKind: "resources", sourceId: "Aseukav", key: "resources:aseukav:end" })).toBe("made by rule from the resource report, about Aseukav");
    expect(newsFrom({ sourceKind: "agent", sourceId: "", key: "" })).toBe("written by an agent");
    expect(newsFrom({ sourceKind: "arc", sourceId: "the-raids-a1b2", key: "the-raids-a1b2:1:start" })).toBe("made by rule from the arc the-raids-a1b2");
    expect(newsFrom({ sourceKind: "arc", sourceId: "the-raids-a1b2", key: "the-raids-a1b2:1:start:model" })).toBe("written again by a model, from the rule-made headline of the arc the-raids-a1b2");
  });
});

describe("the News page", () => {
  it("says whether this game's terminals show the editions, from what its bridge said", () => {
    expect(terminalWords(undefined)).toMatch(/^The game is not up/);
    expect(terminalWords({ bridge: 9, hello: true, news: true })).toMatch(/^This game's NewsNet terminals show each planet's edition under Read Headline\. With no news/);
    expect(terminalWords({ bridge: 0, hello: false, news: false })).toMatch(/game's own war headline, not the editions: the game runs bridge 0 \(no hello\), and the editions need bridge 9/);
    expect(terminalWords({ bridge: 8, hello: true, news: false })).toContain("the game runs bridge 8, and the editions need bridge 9");
  });

  it("says what the switch of a model that writes the news does, on and off", () => {
    expect(modelWords({ since: "2026-12-16T12:00:00.000Z" })).toMatch(/^On\..*waits below until you publish it.*nothing a model writes reaches players unread/);
    expect(modelWords({ since: null })).toMatch(/^Off\. Headlines are written by rule only/);
  });

  it("lists what waits for a person, oldest first, and says who wrote each headline", () => {
    const list = [h("a", "2026-12-16T12:00:00.000Z", { state: "waiting", byModel: true }), h("b", "2026-12-16T11:00:00.000Z"), h("c", "2026-12-16T10:00:00.000Z", { state: "waiting", byModel: true })];
    expect(waitingOf(list).map((x) => x.id)).toEqual(["c", "a"]);
    expect(writtenBy({ sourceKind: "arc", byModel: true })).toBe("written again by a model, from the rule-made headline of");
    expect(writtenBy({ sourceKind: "operator" })).toBe("written here by a person");
    expect(writtenBy({ sourceKind: "agent" })).toBe("written by an agent");
    expect(writtenBy({ sourceKind: "resources" })).toBe("made by rule from the resource report, about");
  });
});
