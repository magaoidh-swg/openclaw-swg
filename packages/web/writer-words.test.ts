// What the Writer's panel says of the page it is beside (apps/web/src/lib/writer-words.ts, #481).
import { describe, expect, it } from "vitest";
import { KINDS } from "../../apps/web/src/lib/kinds.ts";
import { formWords } from "../../apps/web/src/lib/writer-words.ts";

describe("what the panel says on a page", () => {
  it("names the form the Writer can fill in, for every kind of lore entry, new and saved", () => {
    for (const kind of Object.keys(KINDS)) {
      const label = KINDS[kind as keyof typeof KINDS].label;
      const fresh = formWords({ kind });
      expect(fresh.label).toBe("This form");
      expect(fresh.about, kind).toContain(`new ${label}, and fills it in.`);
      expect(fresh.welcome, kind).toContain(`new ${label}, and the Writer fills it in.`);
      const saved = formWords({ kind, entry: "an-entry" });
      expect(saved.about, kind).toContain(`the saved ${label},`);
      expect(saved.about, kind).toContain("It changes only what you ask for.");
      expect(saved.welcome, kind).toContain("It changes only what you ask for.");
      expect(fresh.about, kind).not.toContain("only what you ask for");
    }
    expect(formWords({ kind: "arc" }).about).toContain(", a new arc,");
    expect(formWords({ kind: "event" }).about).toContain(", a new server event,");
  });

  it("says a lore entry is saved by the person and a headline published by them, and that the Writer does neither", () => {
    for (const words of [formWords({ kind: "theme" }), formWords({ kind: "story", entry: "rats" })]) {
      expect(words.about).toContain("It saves nothing");
      expect(words.about).toMatch(/then save it yourself\.$/);
      expect(words.welcome).toMatch(/then save it yourself\.$/);
    }
    const news = formWords({ kind: "news" });
    expect(news.about).toContain(", a headline,");
    expect(news.about).toMatch(/It saves nothing: .* then publish it yourself\.$/);
    expect(news.welcome).toMatch(/then publish it yourself\.$/);
  });

  it("reads a kind it does not know as its own name, never as nothing", () => {
    expect(formWords({ kind: "war_report" }).about).toContain(", a new war report,");
  });

  it("promises nothing about the page where there is no form: the Writer is told only what is typed", () => {
    const words = formWords(undefined);
    expect(words.label).toBe("");
    expect(words.welcome).toContain("saves what it writes as a draft");
    expect(words.welcome).toContain("cannot change the game or approve anything");
    expect(words.welcome).not.toMatch(/this page|the page|sees/i);
  });
});
