// The rules of the one table every list uses (issue #429), without React: what the address says
// about a list (its text filter, its select filters, its sort, its page), which rows that leaves,
// in which order, and which of them are on the page. No imports, so it is tested as it is
// (packages/web/table.test.ts). The component is apps/web/src/components/data-table.tsx.
//
// A list works in one of two ways. Read whole, the browser filters, sorts and pages its rows
// (`viewOf`). A record that grows with the game's traffic is paged by the service (issue #455): the
// address holds the same state, `askOf` turns it into what the route is asked, and the route's
// answer is one page with its counts (`servedView`). Such a list offers only the sorts and selects
// its route takes (apps/web/src/lib/served.ts), so a filter always looks at the whole record.

/** The page sizes a person can choose. The first is the default. */
export const PAGE_SIZES = [25, 50, 100] as const;

export type SortDirection = "asc" | "desc";

/** What a row is sorted by. A row with none (undefined, null, not a number) is last in either direction. */
export type SortValue = number | string | null | undefined;

/** A way to sort the list: a column's header, or an entry of a list's "Sort" select. */
export interface TableSort<T> {
  id: string;
  /** What a row sorts by. A list the service pages has none: the service sorts. */
  value?: (row: T) => SortValue;
  /** The direction of the first click: numbers that matter when large start `desc`. Default `asc`. */
  first?: SortDirection;
}

/** A select filter, for a column with few values. Its options are the values the rows have. */
export interface TableFilter<T> {
  /** Its name in the address. Not `q`, `sort`, `page` or `size`. */
  id: string;
  /** What the select is called: "Planet". */
  label: string;
  /** The row's value, or its values when it has several; none leaves the row out of every choice. A list the service pages has none: its choices come from the service. */
  value?: (row: T) => string | readonly string[] | undefined;
  /** A value as a person reads it. Default: the value. */
  word?: (value: string) => string;
}

export interface TableSpec<T> {
  sorts?: readonly TableSort<T>[];
  filters?: readonly TableFilter<T>[];
  /** What the text filter looks in; `true` for a list the service pages, which looks itself. Without it there is no text filter. */
  text?: ((row: T) => string) | true;
  /** Rows a page. Default 25. */
  size?: number;
  /** The order when nobody chose one. Without it: the order the rows came in. */
  sort?: { by: string; dir: SortDirection };
  /** Put before each name in the address, for a second table on one page: "notes.". */
  prefix?: string;
}

export interface TableState {
  q: string;
  /** Filter id to the chosen value. A filter nobody chose is not in it. */
  filters: Record<string, string>;
  sort?: { by: string; dir: SortDirection };
  /** From 1. May be past the end: `viewOf` brings it back. */
  page: number;
  size: number;
}

const sizeOf = (spec: Pick<TableSpec<never>, "size">): number => spec.size ?? PAGE_SIZES[0];

const key = (spec: Pick<TableSpec<never>, "prefix">, name: string): string => `${spec.prefix ?? ""}${name}`;

/** What the address says about the list. Anything it should not hold (a size nobody offers, a column that does not sort) is as if absent. */
export function readState<T>(params: URLSearchParams, spec: TableSpec<T>): TableState {
  const size = Number(params.get(key(spec, "size")));
  const page = Number(params.get(key(spec, "page")));
  const sort = params.get(key(spec, "sort")) ?? "";
  const by = sort.startsWith("-") ? sort.slice(1) : sort;
  const filters: Record<string, string> = {};
  for (const f of spec.filters ?? []) {
    const value = params.get(key(spec, f.id));
    if (value) filters[f.id] = value;
  }
  const chosen = (spec.sorts ?? []).some((s) => s.id === by) ? { by, dir: sort.startsWith("-") ? ("desc" as const) : ("asc" as const) } : spec.sort;
  return {
    q: spec.text ? (params.get(key(spec, "q")) ?? "") : "",
    filters,
    ...(chosen ? { sort: chosen } : {}),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : sizeOf(spec),
  };
}

/** The address for a state: every other parameter kept, and nothing written that is the default. */
export function writeState<T>(params: URLSearchParams, state: TableState, spec: TableSpec<T>): URLSearchParams {
  const next = new URLSearchParams(params);
  const put = (name: string, value: string | undefined) => {
    if (value) next.set(key(spec, name), value);
    else next.delete(key(spec, name));
  };
  put("q", state.q.trim() ? state.q : undefined);
  for (const f of spec.filters ?? []) put(f.id, state.filters[f.id]);
  const sort = state.sort && !(spec.sort && spec.sort.by === state.sort.by && spec.sort.dir === state.sort.dir) ? state.sort : undefined;
  put("sort", sort ? `${sort.dir === "desc" ? "-" : ""}${sort.by}` : undefined);
  put("page", state.page > 1 ? String(state.page) : undefined);
  put("size", state.size !== sizeOf(spec) ? String(state.size) : undefined);
  return next;
}

/** A change to the state. Anything but a step to another page starts again at page 1: the rows are other rows. */
export function change(state: TableState, patch: Partial<TableState>): TableState {
  return { ...state, ...patch, page: patch.page ?? 1 };
}

/** The state after a click on a sortable header: its first direction, then the other, and so on. */
export function nextSort<T>(spec: TableSpec<T>, state: TableState, id: string): TableState {
  const sort = (spec.sorts ?? []).find((s) => s.id === id);
  if (!sort) return state;
  const first = sort.first ?? "asc";
  const dir: SortDirection = state.sort?.by === id ? (state.sort.dir === "asc" ? "desc" : "asc") : first;
  return change(state, { sort: { by: id, dir } });
}

/** `aria-sort` of a column's header. */
export function ariaSort(state: TableState, id: string): "ascending" | "descending" | "none" {
  return state.sort?.by === id ? (state.sort.dir === "asc" ? "ascending" : "descending") : "none";
}

/** Whether a person has narrowed the list: a text or a choice in a select. */
export const narrowed = (state: TableState): boolean => state.q.trim() !== "" || Object.keys(state.filters).length > 0;

const valuesOf = <T>(f: TableFilter<T>, row: T): readonly string[] => {
  const v = f.value?.(row);
  return v === undefined ? [] : typeof v === "string" ? [v] : v;
};

const none = (v: SortValue): v is null | undefined => v === undefined || v === null || (typeof v === "number" && Number.isNaN(v));

const compare = (a: SortValue, b: SortValue, dir: SortDirection): number => {
  if (none(a) || none(b)) return none(a) ? (none(b) ? 0 : 1) : -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
  return dir === "asc" ? order : -order;
};

/** The rows the filters leave, in the chosen order. Rows that sort alike keep the order they came in. */
export function arrange<T>(rows: readonly T[], spec: TableSpec<T>, state: TableState): T[] {
  const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  const chosen = (spec.filters ?? []).filter((f) => f.value && state.filters[f.id] !== undefined);
  const look = typeof spec.text === "function" ? spec.text : undefined;
  const left = rows.filter((row) => {
    if (!chosen.every((f) => valuesOf(f, row).includes(state.filters[f.id] as string))) return false;
    if (!words.length || !look) return true;
    const text = look(row).toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const sort = state.sort && (spec.sorts ?? []).find((s) => s.id === state.sort?.by);
  const value = sort?.value;
  if (!value || !state.sort) return left;
  const dir = state.sort.dir;
  return left
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => compare(a.v, b.v, dir) || a.i - b.i)
    .map((x) => x.row);
}

export interface FilterOption {
  value: string;
  word: string;
  /** How many of all the rows have it. */
  count: number;
}

/** A select's choices: each value the rows have, by its word, with how many rows have it. A value chosen that no row has stays a choice, with 0. */
export function optionsOf<T>(rows: readonly T[], filter: TableFilter<T>, chosen?: string): FilterOption[] {
  const counts = new Map<string, number>();
  for (const row of rows) for (const v of new Set(valuesOf(filter, row))) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  if (chosen && !counts.has(chosen)) counts.set(chosen, 0);
  return [...counts]
    .map(([value, count]) => ({ value, word: filter.word?.(value) ?? value, count }))
    .sort((a, b) => a.word.localeCompare(b.word, "en", { numeric: true, sensitivity: "base" }));
}

export interface TableView<T> {
  /** The rows of this page. */
  rows: T[];
  /** Every row there is, before any filter. */
  total: number;
  /** The rows the filters leave. */
  matched: number;
  /** The page shown, from 1: the state's, brought back inside what there is. */
  page: number;
  pages: number;
  /** The first and last row of the page, counted from 1 among the matched; 0 when there is none. */
  from: number;
  to: number;
}

/** What the table shows for a state. */
export function viewOf<T>(rows: readonly T[], spec: TableSpec<T>, state: TableState): TableView<T> {
  const all = arrange(rows, spec, state);
  const pages = Math.max(1, Math.ceil(all.length / state.size));
  const page = Math.min(Math.max(1, state.page), pages);
  const start = (page - 1) * state.size;
  const shown = all.slice(start, start + state.size);
  return { rows: shown, total: rows.length, matched: all.length, page, pages, from: shown.length ? start + 1 : 0, to: start + shown.length };
}

/** The page a row is on in the state's filters and order; undefined when the filters leave it out. For a link to one row. */
export function pageOf<T>(rows: readonly T[], spec: TableSpec<T>, state: TableState, is: (row: T) => boolean): number | undefined {
  const at = arrange(rows, spec, state).findIndex(is);
  return at < 0 ? undefined : Math.floor(at / state.size) + 1;
}

const n = (x: number) => x.toLocaleString("en-US");

/** "26–50 of 312", and how many there are in all when a filter left some out. */
export function rangeWords(view: Pick<TableView<unknown>, "from" | "to" | "matched" | "total">): string {
  const range = view.matched ? `${n(view.from)}–${n(view.to)} of ${n(view.matched)}` : "0 of 0";
  return view.matched < view.total ? `${range} (${n(view.total)} in all)` : range;
}

/** One page as the service answers it (`Paged` in packages/core/store.ts): where its rows start, how many rows the filters leave, how many there are without them. */
export interface Served {
  offset: number;
  matched: number;
  total: number;
}

/** A choice of a select as the service counts it over the whole record; `word` when the service knows one (an agent's name). */
export interface ServedChoice {
  value: string;
  count: number;
  word?: string;
}

/**
 * What the service is asked for a state: `offset` and `limit` for the page, `q` for the text, `sort` as the address
 * writes it ("-took"), and each select by its id. The route checks every one of them.
 */
export function askOf<T>(state: TableState, spec: TableSpec<T>): Record<string, string> {
  const ask: Record<string, string> = { offset: String((Math.max(1, state.page) - 1) * state.size), limit: String(state.size) };
  if (spec.text && state.q.trim()) ask.q = state.q.trim();
  if (state.sort && (spec.sorts ?? []).some((s) => s.id === state.sort?.by)) ask.sort = `${state.sort.dir === "desc" ? "-" : ""}${state.sort.by}`;
  for (const f of spec.filters ?? []) {
    const value = state.filters[f.id];
    if (value) ask[f.id] = value;
  }
  return ask;
}

/** What the table shows of a page the service gave. The page is the one the rows are from: asked past the end, the service gives the last. */
export function servedView<T>(rows: readonly T[], served: Served, size: number): TableView<T> {
  const pages = Math.max(1, Math.ceil(served.matched / size));
  const page = Math.min(pages, Math.floor(served.offset / size) + 1);
  return { rows: [...rows], total: served.total, matched: served.matched, page, pages, from: rows.length ? served.offset + 1 : 0, to: served.offset + rows.length };
}

/** A select's choices from the service's count. As `optionsOf`: by word, and a value chosen that the record has not stays a choice, with 0. */
export function servedOptions<T>(choices: readonly ServedChoice[] | undefined, filter: Pick<TableFilter<T>, "word">, chosen?: string): FilterOption[] {
  const all = [...(choices ?? [])];
  if (chosen && !all.some((c) => c.value === chosen)) all.push({ value: chosen, count: 0 });
  return all
    .map((c) => ({ value: c.value, word: c.word ?? filter.word?.(c.value) ?? c.value, count: c.count }))
    .sort((a, b) => a.word.localeCompare(b.word, "en", { numeric: true, sensitivity: "base" }));
}
