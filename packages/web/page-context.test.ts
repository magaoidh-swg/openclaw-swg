// What a page tells the Writer (apps/web/src/lib/page-context.ts, #481 step 2): every page of the menu declares
// itself, an address finds its page and its entry, a list says its filter and counts, and nothing secret is told.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAV, RECORDS } from "../../apps/web/src/lib/nav.ts";
import {
  ABOUT_MAX,
  FACTS_MAX,
  FACT_VALUE_MAX,
  HIDDEN,
  PAGES,
  entryFact,
  formFact,
  listFact,
  menuPages,
  pageAt,
  pageOf,
  told,
  unkeyed,
  type Fact,
} from "../../apps/web/src/lib/page-context.ts";

const LIST: Fact = listFact("list", { from: 1, to: 25, matched: 40, total: 312, page: 1, pages: 2 }, [{ label: "Planet", word: "Naboo" }], "date, descending", "spice");

describe("the registry of pages", () => {
  it("has a declaration for every page and every tab of the menu, and none for a page that is not there", () => {
    const menu = [...NAV.flatMap((g) => g.items.map((i) => i.to)), ...RECORDS.map((t) => t.to)];
    for (const to of menu) expect(PAGES[to], `${to} declares itself in lib/page-context.ts`).toBeDefined();
    expect(Object.keys(PAGES).sort()).toEqual([...new Set(menu)].sort());
    expect(menuPages().map((p) => p.to).sort()).toEqual([...new Set(menu)].sort());
  });

  it("declares a page with entries with what an entry is called, and offers tools only where a form is", () => {
    for (const [to, page] of Object.entries(PAGES)) {
      expect(page.shows.includes("entry"), to).toBe(Boolean(page.entry));
      if (page.tools?.length) expect(page.shows, to).toContain("form");
    }
  });

  it("declares every tool a form of the page offers, and no other", () => {
    const form = readFileSync(new URL("../../apps/web/src/lib/form-tools.ts", import.meta.url), "utf8");
    const arc = readFileSync(new URL("../../apps/web/src/lib/arc-tools.ts", import.meta.url), "utf8");
    const studio = readFileSync(new URL("../../apps/studio/src/studio/forms.py", import.meta.url), "utf8");
    expect(form).toContain('name: "set_fields"');
    for (const tool of PAGES["/lore"]?.tools ?? []) {
      expect(studio, `${tool} is a form tool the Studio takes`).toContain(`"${tool}"`);
      if (!["set_fields", "set_story", "suggest_field"].includes(tool)) expect(arc).toContain(`"${tool}"`);
    }
    expect(PAGES["/news"]?.tools).toEqual(["set_fields"]);
  });

  it("marks the pages that can show a key or a password", () => {
    const secret = Object.entries(PAGES)
      .filter(([, p]) => p.secrets)
      .map(([to]) => to)
      .sort();
    expect(secret).toEqual(["/audit", "/connect", "/settings"]);
  });
});

describe("an address", () => {
  it("finds its page, its group and the rest of the address", () => {
    expect(pageAt("/")?.item.label).toBe("Home");
    expect(pageAt("/stories/s-12")).toMatchObject({ group: "In the game", rest: "s-12" });
    expect(pageAt("/stories/s-12")?.item.to).toBe("/stories");
    expect(pageAt("/usage")).toMatchObject({ group: "Records", rest: "" });
    expect(pageAt("/storiesx")).toBeUndefined();
    expect(pageAt("/setup")).toBeUndefined();
  });

  it("names an entry, or a new one", () => {
    const lore = PAGES["/lore"] ?? { shows: [] };
    expect(entryFact("theme-spice", lore)?.value).toBe("the lore entry theme-spice");
    expect(entryFact("new", lore)?.value).toBe("a new lore entry");
    expect(entryFact("Kai%20Tor", PAGES["/characters"] ?? { shows: [] })?.value).toBe("the character Kai Tor");
    expect(entryFact("", lore)).toBeUndefined();
    expect(entryFact("x", PAGES["/rules"] ?? { shows: [] })).toBeUndefined();
  });
});

describe("what a request tells", () => {
  it("names the page, its group, what it is for and what it shows", () => {
    const page = pageOf("/stories", [LIST]);
    expect(page).toEqual({
      address: "/stories",
      name: "Stories",
      group: "In the game",
      about: NAV.flatMap((g) => g.items).find((i) => i.to === "/stories")?.about,
      shows: [{ part: "list", name: "list", value: 'rows 1–25 of 40 (312 in all), page 1 of 2; filtered by Planet = Naboo; sorted by date, descending; typed in its filter: "spice"' }],
      tools: [],
    });
  });

  it("tells an entry's page and its form, and the tools the page declared of those the form offers", () => {
    const page = pageOf("/lore/theme-spice", [], { kind: "theme", entry: "theme-spice" }, ["set_fields", "draft"]);
    expect(page?.shows).toEqual([
      { part: "entry", name: "entry", value: "the lore entry theme-spice" },
      { part: "form", name: "form", value: "a form is open: the lore entry theme-spice, of kind theme" },
    ]);
    expect(page?.tools).toEqual(["set_fields"]);
    expect(formFact({ kind: "news" })?.value).toBe("a form is open: a headline of the news");
  });

  it("tells nothing for an address that is not a page of the menu", () => {
    expect(pageOf("/setup", [LIST])).toBeUndefined();
    expect(pageOf("/tools/lore", [LIST])).toBeUndefined();
  });

  it("tells only the parts a page declared", () => {
    expect(pageOf("/author", [LIST])?.shows).toEqual([]);
    expect(pageOf("/rules", [LIST, { part: "form", name: "form", value: "x" }])?.shows.map((s) => s.part)).toEqual(["list"]);
  });

  it("is bounded", () => {
    const many = Array.from({ length: FACTS_MAX + 5 }, (_, i) => ({ ...LIST, name: `list ${i}`, value: "y".repeat(FACT_VALUE_MAX * 2) }));
    const page = pageOf("/activity", many);
    expect(page?.shows).toHaveLength(FACTS_MAX);
    for (const fact of page?.shows ?? []) expect(fact.value.length).toBeLessThanOrEqual(FACT_VALUE_MAX);
    expect(page?.about.length).toBeLessThanOrEqual(ABOUT_MAX);
  });
});

describe("nothing secret is told", () => {
  const key = "swgm_Q2xhdWRlIGRvZXMgbm90IGtub3cgdGhpcw0a7Zx9";
  const provider = "sk-ant-api03-AbCdEf0123456789xyz";

  it("hides whatever is shaped like a key, on any page", () => {
    expect(unkeyed(`the key ${key} and ${provider}`)).toBe(`the key ${HIDDEN} and ${HIDDEN}`);
    expect(unkeyed("Qz9xLmN0aGlzaXNhbG9uZ0tleTEyMw")).toBe(HIDDEN);
    // an entry's id, a planet, a date and a sentence are not keys
    for (const plain of ["theme-spice-shortage-on-tatooine-2027", "2027-01-08T18:00:00Z", "rows 1–25 of 40", "a3f1c2d4e5f60718293a4b5c6d7e8f90"]) expect(unkeyed(plain)).toBe(plain);
    const typed = pageOf("/activity", [{ ...LIST, typed: key }]);
    expect(JSON.stringify(typed)).not.toContain(key);
    expect(pageOf(`/characters/${key}`, [])?.address).not.toContain(key);
  });

  it("never tells a fact named like a secret", () => {
    const facts: Fact[] = ["API key", "password", "token", "secret", "keys", "Developer key", "session cookie", "credentials"].map((name) => ({ part: "list", name, value: "anything" }));
    expect(told(facts, { shows: ["list"] })).toEqual([]);
    expect(told([{ part: "list", name: "holidays", value: "Started with its key = on" }], { shows: ["list"] })).toHaveLength(1);
  });

  it("on Settings, Connect and the Audit tells nothing typed: only counts and choices", () => {
    for (const to of ["/settings", "/connect", "/audit"]) {
      const page = pageOf(to, [{ ...LIST, typed: "my password is hunter2" }]);
      expect(page?.shows).toHaveLength(1);
      expect(JSON.stringify(page)).not.toContain("hunter2");
      expect(page?.shows[0]?.value).toContain("rows 1–25 of 40");
    }
  });

  it("is said to the Studio by a part of the page only through a list, an entry or a form", () => {
    // the Settings page's key field and the key a Connect page shows once are no part a page reports
    for (const page of ["settings", "connect"]) {
      const source = readFileSync(new URL(`../../apps/web/src/pages/${page}.tsx`, import.meta.url), "utf8");
      expect(source, `${page}.tsx reports nothing of its own to the Writer`).not.toContain("useTell");
    }
  });
});
