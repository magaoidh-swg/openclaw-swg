// What a list tells the Writer of itself (#481, step 2), as components/data-table.tsx reports it through useTell: its
// counts, its chosen selects and its sort, and what is typed in its filter. The rules of what is told of it are
// lib/page-context.ts. Tested in packages/web/page-context.test.ts.
import type { ListReport } from "./page-context";
import type { TableFilter, TableSpec, TableState, TableView } from "./table";

/** A list as it stands: its state (from the address), the answer it shows, and what it knows of that answer. */
export interface ListNow<T> {
  /** A list inside a record: it tells nothing. */
  inner: boolean;
  state: TableState;
  view: TableView<T> | undefined;
  /** A select's own choices, without the one the address asks for. */
  known: (f: TableFilter<T>) => ReadonlySet<string>;
  /** Whether `view` is a successful answer to `state`: a list the service pages is not while it asks again or failed. */
  current: boolean;
}

/**
 * The report of a list, or none. Only an answer to the state the list has now is told, and a select's value only
 * when it is one of that select's own choices: the address can hold any text, and a link someone else made sets it.
 */
export function reportOf<T>(spec: TableSpec<T>, list: ListNow<T>): ListReport | undefined {
  const { inner, state, view, known, current } = list;
  if (inner || !view || !current) return undefined;
  const filters = (spec.filters ?? []).flatMap((f) => {
    const value = state.filters[f.id];
    return value && known(f).has(value) ? [{ label: f.label, word: f.word?.(value) ?? value }] : [];
  });
  const sort = state.sort ? `${state.sort.by}, ${state.sort.dir === "desc" ? "descending" : "ascending"}` : undefined;
  const { from, to, matched, total, page, pages } = view;
  return { name: spec.prefix?.replace(/\.$/, "") || "list", view: { from, to, matched, total, page, pages }, filters, ...(sort ? { sort } : {}), typed: state.q };
}

/** Whether a list the service pages shows the answer to what its address asks now: the ask it answered, without `at`. */
export function answers(asked: string | undefined, now: string): boolean {
  if (asked === undefined) return false;
  const answered = new URLSearchParams(asked);
  answered.delete("at");
  return answered.toString() === new URLSearchParams(now).toString();
}
