// The rules of the one table every list uses (apps/web/src/lib/table.ts): what the address says
// about a list, which rows that leaves, in which order, and which are on the page.
import { describe, expect, it } from "vitest";
import { ariaSort, arrange, askOf, change, narrowed, nextSort, optionsOf, PAGE_SIZES, pageOf, rangeWords, readState, servedOptions, servedView, viewOf, writeState, type TableSpec } from "../../apps/web/src/lib/table.ts";
import { activityAddress, scopeOf, SERVED } from "../../apps/web/src/lib/served.ts";
import { harvesterOrder, marksOf, priceOrder } from "../../apps/web/src/lib/resources.ts";

interface Row {
  name: string;
  planet: string;
  days?: number;
  marks: string[];
}

const ROWS: Row[] = [
  { name: "Aabe", planet: "tatooine", days: 9, marks: ["rare"] },
  { name: "Bolo", planet: "naboo", days: 2, marks: ["rare", "leaving"] },
  { name: "Cird", planet: "naboo", marks: [] },
  { name: "Dulo", planet: "tatooine", days: 2, marks: [] },
  { name: "aabe 10", planet: "corellia", days: 30, marks: [] },
];

const SPEC: TableSpec<Row> = {
  text: (r) => `${r.name} ${r.planet}`,
  filters: [
    { id: "planet", label: "Planet", value: (r) => r.planet, word: (p) => p.charAt(0).toUpperCase() + p.slice(1) },
    { id: "mark", label: "Marked", value: (r) => r.marks },
  ],
  sorts: [
    { id: "name", value: (r) => r.name },
    { id: "days", value: (r) => r.days, first: "desc" },
  ],
};

const read = (address: string, spec: TableSpec<Row> = SPEC) => readState(new URLSearchParams(address), spec);
const names = (rows: Row[]) => rows.map((r) => r.name);

describe("the list's state in the address", () => {
  it("is 25 rows on page 1, in the order the rows came, when the address says nothing", () => {
    expect(PAGE_SIZES).toEqual([25, 50, 100]);
    expect(read("")).toEqual({ q: "", filters: {}, page: 1, size: 25 });
  });

  it("reads the text, the choices, the sort, the page and the size", () => {
    expect(read("q=bol&planet=naboo&sort=-days&page=3&size=50")).toEqual({ q: "bol", filters: { planet: "naboo" }, sort: { by: "days", dir: "desc" }, page: 3, size: 50 });
    expect(read("sort=name").sort).toEqual({ by: "name", dir: "asc" });
  });

  it("takes what it should not hold as absent", () => {
    // a size nobody offers, a page that is no page, a column that does not sort, a filter that was not declared
    const s = read("size=7&page=-2&sort=planet&colour=red");
    expect(s).toEqual({ q: "", filters: {}, page: 1, size: 25 });
    expect(read("page=1.5").page).toBe(1);
    // a list with no text filter reads none
    expect(readState(new URLSearchParams("q=x"), { filters: [] }).q).toBe("");
  });

  it("writes nothing that is the default, and keeps the page's other parameters", () => {
    const s = read("days=30&q=bol&planet=naboo&sort=-days&page=3&size=50");
    expect(writeState(new URLSearchParams("days=30"), s, SPEC).toString()).toBe("days=30&q=bol&planet=naboo&sort=-days&page=3&size=50");
    expect(writeState(new URLSearchParams("days=30&q=old&page=4&planet=naboo"), read(""), SPEC).toString()).toBe("days=30");
    // a text of spaces is no text
    expect(writeState(new URLSearchParams(), { ...read(""), q: "  " }, SPEC).toString()).toBe("");
  });

  it("opens the same view from the address it wrote", () => {
    const s = read("q=a b&mark=rare&sort=name&page=2&size=100");
    expect(readState(writeState(new URLSearchParams(), s, SPEC), SPEC)).toEqual(s);
  });

  it("keeps a second table's state under its own names", () => {
    const notes: TableSpec<Row> = { ...SPEC, prefix: "notes." };
    const address = writeState(new URLSearchParams("page=2"), { ...read(""), q: "kira", page: 3 }, notes);
    expect(address.toString()).toBe("page=2&notes.q=kira&notes.page=3");
    expect(readState(address, notes).page).toBe(3);
    expect(readState(address, SPEC).page).toBe(2);
    expect(readState(address, SPEC).q).toBe("");
  });

  it("has a default order that the address does not repeat", () => {
    const spec: TableSpec<Row> = { ...SPEC, sort: { by: "days", dir: "asc" }, size: 50 };
    expect(read("", spec).sort).toEqual({ by: "days", dir: "asc" });
    expect(read("", spec).size).toBe(50);
    expect(writeState(new URLSearchParams(), read("", spec), spec).toString()).toBe("");
    expect(writeState(new URLSearchParams(), { ...read("", spec), sort: { by: "days", dir: "desc" }, size: 25 }, spec).toString()).toBe("sort=-days&size=25");
  });
});

describe("a change to the list", () => {
  it("starts again at page 1, unless it is a step to another page", () => {
    const s = read("page=4");
    expect(change(s, { q: "x" }).page).toBe(1);
    expect(change(s, { size: 100 }).page).toBe(1);
    expect(change(s, { filters: { planet: "naboo" } }).page).toBe(1);
    expect(change(s, { page: 5 }).page).toBe(5);
  });

  it("sorts by a header in its first direction, then the other", () => {
    let s = nextSort(SPEC, read("page=3"), "days");
    expect(s.sort).toEqual({ by: "days", dir: "desc" });
    expect(s.page).toBe(1);
    expect(ariaSort(s, "days")).toBe("descending");
    expect(ariaSort(s, "name")).toBe("none");
    s = nextSort(SPEC, s, "days");
    expect(ariaSort(s, "days")).toBe("ascending");
    s = nextSort(SPEC, s, "name");
    expect(s.sort).toEqual({ by: "name", dir: "asc" });
    // a column that does not sort changes nothing
    expect(nextSort(SPEC, s, "planet")).toBe(s);
  });

  it("knows whether a person narrowed it", () => {
    expect(narrowed(read(""))).toBe(false);
    expect(narrowed(read("sort=name&page=2&size=50"))).toBe(false);
    expect(narrowed(read("q=a"))).toBe(true);
    expect(narrowed(read("q=%20"))).toBe(false);
    expect(narrowed(read("mark=rare"))).toBe(true);
  });
});

describe("the rows a state leaves", () => {
  it("keeps the order they came in when nobody chose one", () => {
    expect(names(arrange(ROWS, SPEC, read("")))).toEqual(["Aabe", "Bolo", "Cird", "Dulo", "aabe 10"]);
  });

  it("filters by every word typed, whatever its case", () => {
    expect(names(arrange(ROWS, SPEC, read("q=NABOO")))).toEqual(["Bolo", "Cird"]);
    expect(names(arrange(ROWS, SPEC, read("q=naboo  bol")))).toEqual(["Bolo"]);
    expect(names(arrange(ROWS, SPEC, read("q=nothing")))).toEqual([]);
  });

  it("filters by a select's choice, also where a row has several values", () => {
    expect(names(arrange(ROWS, SPEC, read("planet=tatooine")))).toEqual(["Aabe", "Dulo"]);
    expect(names(arrange(ROWS, SPEC, read("mark=leaving")))).toEqual(["Bolo"]);
    expect(names(arrange(ROWS, SPEC, read("mark=rare&planet=tatooine")))).toEqual(["Aabe"]);
    // a value no row has leaves none: a link to what is gone shows that it is gone
    expect(arrange(ROWS, SPEC, read("planet=hoth"))).toEqual([]);
  });

  it("sorts numbers as numbers, with a row that has none last in either direction", () => {
    expect(names(arrange(ROWS, SPEC, read("sort=days")))).toEqual(["Bolo", "Dulo", "Aabe", "aabe 10", "Cird"]);
    expect(names(arrange(ROWS, SPEC, read("sort=-days")))).toEqual(["aabe 10", "Aabe", "Bolo", "Dulo", "Cird"]);
  });

  it("sorts words without regard to case, and a number inside a word as a number", () => {
    const rows = [...ROWS, { name: "aabe 9", planet: "naboo", marks: [] }];
    expect(names(arrange(rows, SPEC, read("sort=name")))).toEqual(["Aabe", "aabe 9", "aabe 10", "Bolo", "Cird", "Dulo"]);
  });

  it("does not change the rows it was given", () => {
    const before = names(ROWS);
    arrange(ROWS, SPEC, read("sort=-days"));
    expect(names(ROWS)).toEqual(before);
  });
});

describe("a select's choices", () => {
  it("are the values the rows have, by their word, with how many rows have each", () => {
    expect(optionsOf(ROWS, SPEC.filters![0]!)).toEqual([
      { value: "corellia", word: "Corellia", count: 1 },
      { value: "naboo", word: "Naboo", count: 2 },
      { value: "tatooine", word: "Tatooine", count: 2 },
    ]);
    expect(optionsOf(ROWS, SPEC.filters![1]!)).toEqual([
      { value: "leaving", word: "leaving", count: 1 },
      { value: "rare", word: "rare", count: 2 },
    ]);
  });

  it("keep a chosen value that no row has, with 0", () => {
    expect(optionsOf(ROWS, SPEC.filters![0]!, "hoth")[1]).toEqual({ value: "hoth", word: "Hoth", count: 0 });
  });
});

describe("the page", () => {
  const many = Array.from({ length: 312 }, (_, i) => ({ name: `r${i + 1}`, planet: i % 2 ? "naboo" : "tatooine", days: i, marks: [] }));

  it("is 25 rows, with where it stands among them", () => {
    const v = viewOf(many, SPEC, read("page=2"));
    expect(v.rows).toHaveLength(25);
    expect(v.rows[0]?.name).toBe("r26");
    expect(v).toMatchObject({ total: 312, matched: 312, page: 2, pages: 13, from: 26, to: 50 });
    expect(rangeWords(v)).toBe("26–50 of 312");
  });

  it("ends with what is left", () => {
    const v = viewOf(many, SPEC, read("page=13"));
    expect(v.rows).toHaveLength(12);
    expect(rangeWords(v)).toBe("301–312 of 312");
  });

  it("is brought back inside what there is: a link to page 40 of a list that became shorter opens its last page", () => {
    expect(viewOf(many, SPEC, read("page=40")).page).toBe(13);
    expect(viewOf(many, SPEC, read("page=40&size=100")).page).toBe(4);
  });

  it("counts what a filter leaves, and says how many there are in all", () => {
    const v = viewOf(many, SPEC, read("planet=naboo&size=100&page=2"));
    expect(v).toMatchObject({ total: 312, matched: 156, pages: 2, from: 101, to: 156 });
    expect(rangeWords(v)).toBe("101–156 of 156 (312 in all)");
  });

  it("of nothing is one empty page", () => {
    expect(viewOf([], SPEC, read("page=3"))).toEqual({ rows: [], total: 0, matched: 0, page: 1, pages: 1, from: 0, to: 0 });
    expect(rangeWords(viewOf([], SPEC, read("")))).toBe("0 of 0");
    expect(rangeWords(viewOf(many, SPEC, read("q=nothing")))).toBe("0 of 0 (312 in all)");
    expect(rangeWords({ from: 1, to: 25, matched: 1200, total: 1200 })).toBe("1–25 of 1,200");
  });

  it("of one row is found for a link to that row, in the state's filters and order", () => {
    expect(pageOf(many, SPEC, read(""), (r) => r.name === "r60")).toBe(3);
    expect(pageOf(many, SPEC, read("sort=-days"), (r) => r.name === "r312")).toBe(1);
    expect(pageOf(many, SPEC, read("size=100"), (r) => r.name === "r101")).toBe(2);
    // r60 is on naboo: the filter leaves it out
    expect(pageOf(many, SPEC, read("planet=tatooine"), (r) => r.name === "r60")).toBeUndefined();
  });
});

describe("a list the service pages (#455)", () => {
  // as the table makes it for Activity: the sorts and selects of its route, a text the service looks for
  const CALLS: TableSpec<{ n: number }> = { text: true, sorts: SERVED.calls.sorts.map((id) => ({ id })), filters: SERVED.calls.filters.map((id) => ({ id, label: id })) };
  const state = (address: string) => readState(new URLSearchParams(address), CALLS);

  it("asks the service for what the address says: the page as offset and limit, the text, the sort, each select", () => {
    expect(askOf(state(""), CALLS)).toEqual({ offset: "0", limit: "25" });
    expect(askOf(state("page=3&size=50"), CALLS)).toEqual({ offset: "100", limit: "50" });
    expect(askOf(state("q=%20grant%20kira%20&sort=-took&who=a-12345678&result=failed&page=2"), CALLS)).toEqual({ offset: "25", limit: "25", q: "grant kira", sort: "-took", who: "a-12345678", result: "failed" });
    expect(askOf(state("sort=tool"), CALLS)).toMatchObject({ sort: "tool" });
  });

  it("asks for nothing the list does not offer: another page's parameter, a sort the route cannot do", () => {
    expect(askOf(state("player=kira&kind=scene&sort=-result&size=7"), CALLS)).toEqual({ offset: "0", limit: "25" });
    // a list with no text filter sends none
    expect(askOf(readState(new URLSearchParams("q=x"), { sorts: [{ id: "when" }] }), { sorts: [{ id: "when" }] })).toEqual({ offset: "0", limit: "25" });
  });

  it("keeps the same address as a list read whole, so a link opens the same view either way", () => {
    const next = change(state("q=grant&page=4"), { filters: { tool: "grant" } });
    expect(writeState(new URLSearchParams("player=kira&q=grant&page=4"), next, CALLS).toString()).toBe("player=kira&q=grant&tool=grant");
    expect(nextSort(CALLS, state(""), "took").sort).toEqual({ by: "took", dir: "asc" });
  });

  it("shows the page the service gave, where it stands, and both counts", () => {
    const rows = Array.from({ length: 25 }, (_, n) => ({ n }));
    expect(servedView(rows, { offset: 50, matched: 312, total: 1200 }, 25)).toMatchObject({ page: 3, pages: 13, from: 51, to: 75, matched: 312, total: 1200 });
    expect(rangeWords(servedView(rows, { offset: 50, matched: 312, total: 1200 }, 25))).toBe("51–75 of 312 (1,200 in all)");
    // asked past the end, the service gave the last page: that is the page shown
    expect(servedView(rows.slice(0, 10), { offset: 300, matched: 310, total: 310 }, 100)).toMatchObject({ page: 4, pages: 4, from: 301, to: 310 });
    expect(servedView([], { offset: 0, matched: 0, total: 40 }, 25)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, matched: 0, total: 40 });
    expect(servedView([], { offset: 0, matched: 0, total: 0 }, 25)).toMatchObject({ rows: [], total: 0 });
  });

  it("draws a select from the service's count: by word, the service's word first, and a value chosen that the record has not stays", () => {
    const who = { word: (v: string) => (v === "operator" ? "a person here" : v) };
    const choices = [
      { value: "operator", count: 9 },
      { value: "a-12345678", count: 4, word: "Support" },
    ];
    expect(servedOptions(choices, who)).toEqual([
      { value: "operator", word: "a person here", count: 9 },
      { value: "a-12345678", word: "Support", count: 4 },
    ]);
    expect(servedOptions(choices, who, "narrator").map((o) => [o.value, o.count])).toContainEqual(["narrator", 0]);
    expect(servedOptions(undefined, who)).toEqual([]);
  });

  it("filters and sorts nothing in the browser for such a list: its rows are the service's page", () => {
    const rows = [{ n: 2 }, { n: 1 }];
    expect(arrange(rows, CALLS, state("q=zzz&tool=grant&sort=took"))).toEqual(rows);
    expect(optionsOf(rows, { id: "tool", label: "Tool" })).toEqual([]);
  });

  it("asks within the page's own parameters, and opens an address from before as it is asked for now", () => {
    expect(scopeOf(new URLSearchParams("player=kira&page=3&q=x&story="), ["player", "story"])).toBe("player=kira");
    expect(scopeOf(new URLSearchParams("q=x"), ["player"])).toBe("");
    expect(activityAddress(new URLSearchParams("player=kira&q=x"))).toBeUndefined();
    expect(activityAddress(new URLSearchParams("agent=a-12345678&errors=1&player=kira"))?.toString()).toBe("player=kira&who=a-12345678&result=failed");
    // what the address already says wins
    expect(activityAddress(new URLSearchParams("agent=a-12345678&who=operator"))?.toString()).toBe("who=operator");
  });
});

describe("what the Resources table sorts and filters by", () => {
  it("orders harvesters: none, a few, then the counts", () => {
    expect([14, undefined, "a few" as const, 3].map(harvesterOrder).sort((a, b) => a - b)).toEqual([0, 1, 3, 14]);
  });

  it("orders by the lowest asking price, and has none where no price is shown", () => {
    expect(priceOrder({ lots: 6, low: 4, median: 5, high: 9 })).toBe(4);
    expect(priceOrder({ lots: "a few", low: 4 })).toBeUndefined();
    expect(priceOrder(undefined)).toBeUndefined();
  });

  it("marks a type rare or leaving", () => {
    expect(marksOf({ leaving: true, rare: { onePlanet: true, top: [], text: "" } })).toEqual(["rare", "leaving"]);
    expect(marksOf({ leaving: false, rare: { onePlanet: false, top: [], text: "" } })).toEqual([]);
    expect(marksOf({ leaving: false })).toEqual([]);
  });
});
