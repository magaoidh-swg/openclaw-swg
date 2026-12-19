// The one table every list uses (issue #429): a text filter, a select for each column with few
// values, headers that sort, pages of 25, 50 or 100 rows, and all of it kept in the address so a
// link opens the same view. The rules are in apps/web/src/lib/table.ts, tested without React;
// this file only draws them. `DataTable` is a table; `DataList` gives the same controls to a list
// that is drawn as cards. A list is given its `rows`, read whole, or `serve`: then the service pages,
// filters and sorts it (issue #455), and the table asks it for the page the address says.
import { ArrowDownIcon, ArrowUpIcon, ChevronsLeftIcon, ChevronsRightIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLoad } from "@/lib/live";
import type { Serve } from "@/lib/serve";
import { ariaSort, askOf, change, narrowed, nextSort, optionsOf, PAGE_SIZES, pageOf, rangeWords, readState, servedOptions, servedView, viewOf, writeState, type FilterOption, type SortDirection, type SortValue, type TableFilter, type TableSpec, type TableState, type TableView } from "@/lib/table";
import { cn } from "@/lib/utils";
import { listFact, type Fact } from "@/lib/page-context";
import { useTell } from "@/lib/page-told";

/** A column of a `DataTable`. */
export interface Column<T> {
  /** Its name in the address when it sorts. */
  id: string;
  head: ReactNode;
  cell: (row: T) => ReactNode;
  /** What the column sorts by; without it the header is not a button. */
  sort?: (row: T) => SortValue;
  /** The direction of the first click. Default ascending. */
  first?: SortDirection;
  /** For the cells, and for the header. */
  className?: string;
  headClassName?: string;
  title?: string;
}

/** An entry of a `DataList`'s "Sort" select: `label` for its first direction, `reverse` for the other. */
export interface ListSort<T> {
  id: string;
  label: string;
  reverse?: string;
  /** What a row sorts by; a list the service pages needs none. */
  value?: (row: T) => SortValue;
  first?: SortDirection;
}

interface Shared<T> {
  /** The whole list, which the browser filters, sorts and pages. Not with `serve`. */
  rows?: readonly T[];
  /** The service pages the list instead: `text` is then `true`, and a filter needs no `value`. */
  serve?: Serve<T>;
  rowKey: (row: T) => string | number;
  /** A select for each: a column with few values. */
  filters?: readonly TableFilter<T>[];
  /** What the text filter looks in (`true`: the service looks); with `find`, its placeholder: an example of what to type. */
  text?: ((row: T) => string) | true;
  find?: string;
  /** Rows a page before a person chooses: 25. */
  size?: number;
  sort?: { by: string; dir: SortDirection };
  /** Before each name in the address, for a second table on one page. */
  prefix?: string;
  /** A table inside another record (a character's calls): its state is not in the address, and it shows no controls while everything fits on one page. */
  inner?: boolean;
  /** What stands in the table's place when there are no rows at all. */
  empty: ReactNode;
  /** The page's own controls, which ask the service (a name, a state): drawn first in the same row. */
  before?: ReactNode;
  /** Beside the count: what the list leaves out, e.g. "the newest 500". */
  note?: ReactNode;
  /** The key of a row a link points at: its page is opened. */
  show?: string | number;
  className?: string;
}

const ALL = "__all";

/** What the service is asked: what is typed once the typing pauses, anything else (a step of the pager, a select) at once. */
function useAsked(ask: string, typed: string): string {
  const [last, setLast] = useState({ ask, typed });
  useEffect(() => {
    if (ask === last.ask) return;
    const timer = setTimeout(() => setLast({ ask, typed }), typed === last.typed ? 0 : 250);
    return () => clearTimeout(timer);
  }, [ask, typed, last]);
  return last.ask;
}

/** What a list shows and how its state changes, whichever way it works. */
interface Shown<T> {
  inner: boolean;
  state: TableState;
  set: (next: TableState, replace?: boolean) => void;
  href: (next: TableState) => string | undefined;
  /** Undefined until the service has answered. */
  view: TableView<T> | undefined;
  options: (f: TableFilter<T>) => FilterOption[];
  error?: string;
  reload: () => void;
}

/** The list's state: in the address, or the table's own inside another record. */
function useListState<T>(spec: TableSpec<T>, inner: boolean) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [own, setOwn] = useState<TableState>(() => readState(new URLSearchParams(), spec));
  const state = inner ? own : readState(params, spec);
  const set = (next: TableState, replace = false) => {
    if (inner) setOwn(next);
    else setParams(writeState(params, next, spec), { replace });
  };
  /** The address that opens a state: a pager's step is a link to it. */
  const href = (next: TableState) => (inner ? undefined : `?${writeState(params, next, spec)}`);
  /** Open the page a linked row is on. The address keeps the `#row` it came with: the page scrolls to it once the row is drawn. */
  const open = (page: number) => {
    if (page !== state.page) void navigate({ search: `?${writeState(params, change(state, { page }), spec)}`, hash }, { replace: true });
  };
  return { state, set, href, open };
}

/** A list read whole: the browser filters, sorts and pages its rows. */
function useRows<T>(p: Shared<T>, spec: TableSpec<T>): Shown<T> {
  const inner = p.inner ?? false;
  const rows = p.rows ?? [];
  const { state, set, href, open } = useListState(spec, inner);
  // A link to one row opens the page it is on, once for each row linked to.
  const shown = useRef<string | number | undefined>(undefined);
  useEffect(() => {
    if (inner || p.show === undefined || shown.current === p.show || !rows.length) return;
    shown.current = p.show;
    const page = pageOf(rows, spec, state, (row) => p.rowKey(row) === p.show);
    if (page !== undefined) open(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.show, rows.length]);
  return { inner, state, set, href, view: viewOf(rows, spec, state), options: (f) => optionsOf(rows, f, state.filters[f.id]), reload: () => undefined };
}

/** A list the service pages: it is asked for what the address says, and its answer is the page. */
function useServed<T>(p: Shared<T>, serve: Serve<T>, spec: TableSpec<T>): Shown<T> {
  const { state, set, href, open } = useListState(spec, false);
  // A row a link points at is asked for by its number (`at`) until the service has said which page it is on.
  const [linked, setLinked] = useState(p.show);
  const [locate, setLocate] = useState(p.show);
  if (linked !== p.show) {
    setLinked(p.show);
    setLocate(p.show);
  }
  const asked = useAsked(new URLSearchParams({ ...askOf(state, spec), ...(locate !== undefined ? { at: String(locate) } : {}) }).toString(), state.q);
  const page = useLoad(async () => {
    const answer = await serve.page(new URLSearchParams(asked));
    if (new URLSearchParams(asked).has("at")) setLocate(undefined);
    return { asked, answer };
  }, [serve.scope, serve.again, asked]);
  const choices = useLoad(async () => (serve.choices ? await serve.choices() : undefined), [serve.scope, serve.again, serve.choices !== undefined]);
  useEffect(() => {
    if (page.data && new URLSearchParams(page.data.asked).has("at")) open(Math.floor(page.data.answer.offset / state.size) + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.data]);
  const answer = page.data?.answer;
  return {
    inner: false,
    state,
    set,
    href,
    view: answer ? servedView(answer.rows, answer, state.size) : undefined,
    options: (f) => servedOptions(choices.data?.[f.id], f, state.filters[f.id]),
    ...(page.error ? { error: page.error } : {}),
    reload: page.reload,
  };
}

/** The text filter: what is typed is kept here and written to the address as it is typed, without a step in the browser's history for each letter. */
function TextFilter({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);
  return (
    <Input
      type="search"
      className="w-64"
      aria-label="Filter the list"
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        sent.current = e.target.value.trim() ? e.target.value : "";
        onChange(e.target.value);
      }}
    />
  );
}

function Controls<T>({ options, spec, state, set, find, before, sorts }: { options: (f: TableFilter<T>) => FilterOption[]; spec: TableSpec<T>; state: TableState; set: (next: TableState, replace?: boolean) => void; find?: string; before?: ReactNode; sorts?: readonly ListSort<T>[] }) {
  const filters = spec.filters ?? [];
  if (!before && !spec.text && !filters.length && !sorts?.length) return null;
  const sorted = state.sort ? `${state.sort.dir === "desc" ? "-" : ""}${state.sort.by}` : "";
  const entries = (sorts ?? []).flatMap((s) => {
    const first = s.first ?? "asc";
    return [{ value: `${first === "desc" ? "-" : ""}${s.id}`, label: s.label }, ...(s.reverse ? [{ value: `${first === "desc" ? "" : "-"}${s.id}`, label: s.reverse }] : [])];
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {before}
      {spec.text ? <TextFilter value={state.q} placeholder={find ?? "Filter"} onChange={(q) => set(change(state, { q }), true)} /> : null}
      {filters.map((f) => (
        <Select
          key={f.id}
          value={state.filters[f.id] ?? ALL}
          onValueChange={(v) => {
            const next = { ...state.filters };
            if (v === ALL) delete next[f.id];
            else next[f.id] = v;
            set(change(state, { filters: next }));
          }}
        >
          <SelectTrigger className="max-w-64" aria-label={f.label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{f.label}: all</SelectItem>
            {options(f).map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.word} <span className="text-muted-foreground tabular-nums">{opt.count}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {entries.length > 1 ? (
        <Select
          value={sorted}
          onValueChange={(v) => {
            const by = v.startsWith("-") ? v.slice(1) : v;
            set(change(state, { sort: { by, dir: v.startsWith("-") ? "desc" : "asc" } }));
          }}
        >
          <SelectTrigger aria-label="Sort">
            <SelectValue placeholder="Sort" />
          </SelectTrigger>
          <SelectContent>
            {entries.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {e.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {narrowed(state) ? (
        <Button variant="ghost" size="sm" onClick={() => set(change(state, { q: "", filters: {} }))}>
          <XIcon data-icon="inline-start" />
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}

/** One step of the pager. In the address it is a link to that page; inside a record, a button. */
function Step({ to, label, state, set, href, children, kind }: { to: number | undefined; label: string; state: TableState; set: (next: TableState) => void; href: (next: TableState) => string | undefined; children?: ReactNode; kind?: "previous" | "next" }) {
  const next = to === undefined ? undefined : change(state, { page: to });
  const address = next ? href(next) : undefined;
  const off = next === undefined;
  const go = (e: MouseEvent) => {
    // a click with a key held or another button is the browser's: a new tab opens the same view
    if (!next || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    set(next);
  };
  if (!off && address === undefined) {
    return (
      <Button variant="ghost" size={kind ? "default" : "icon"} aria-label={label} onClick={() => next && set(next)}>
        {children ?? label}
      </Button>
    );
  }
  const shared = { "aria-label": label, "aria-disabled": off || undefined, tabIndex: off ? -1 : undefined, className: off ? "pointer-events-none opacity-50" : undefined, href: address, onClick: go };
  if (kind === "previous") return <PaginationPrevious {...shared} />;
  if (kind === "next") return <PaginationNext {...shared} />;
  return <PaginationLink {...shared}>{children}</PaginationLink>;
}

function Pager<T>({ view, state, set, href, note }: { view: TableView<T>; state: TableState; set: (next: TableState) => void; href: (next: TableState) => string | undefined; note?: ReactNode }) {
  const step = { state, set, href };
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted-foreground">
      <span className="tabular-nums" role="status">
        {rangeWords(view)}
        {note ? <span>. {note}</span> : null}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={String(state.size)} onValueChange={(v) => set(change(state, { size: Number(v) }))}>
          <SelectTrigger size="sm" aria-label="Rows a page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((s) => (
              <SelectItem key={s} value={String(s)}>
                {s} a page
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Pagination className="mx-0 w-auto" aria-label="Pages">
          <PaginationContent>
            <PaginationItem>
              <Step {...step} to={view.page > 1 ? 1 : undefined} label="First page">
                <ChevronsLeftIcon />
              </Step>
            </PaginationItem>
            <PaginationItem>
              <Step {...step} to={view.page > 1 ? view.page - 1 : undefined} label="Previous page" kind="previous" />
            </PaginationItem>
            <PaginationItem>
              <span className="px-2 tabular-nums" aria-current="page">
                Page {view.page} of {view.pages}
              </span>
            </PaginationItem>
            <PaginationItem>
              <Step {...step} to={view.page < view.pages ? view.page + 1 : undefined} label="Next page" kind="next" />
            </PaginationItem>
            <PaginationItem>
              <Step {...step} to={view.page < view.pages ? view.pages : undefined} label="Last page">
                <ChevronsRightIcon />
              </Step>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    </div>
  );
}

const NoRows = ({ children }: { children: ReactNode }) => <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{children}</div>;

type Draw<T> = (view: TableView<T>, state: TableState, set: (next: TableState) => void, reload: () => void) => ReactNode;

interface FrameProps<T> {
  p: Shared<T>;
  spec: TableSpec<T>;
  sorts?: readonly ListSort<T>[];
  children: Draw<T>;
}

/** The controls, what the page draws for the rows, and the pager: what a table and a list of cards share. */
function Frame<T>(f: FrameProps<T>) {
  return f.p.serve ? <ServedFrame {...f} serve={f.p.serve} /> : <RowsFrame {...f} />;
}

function RowsFrame<T>(f: FrameProps<T>) {
  return <Shell {...f} shown={useRows(f.p, f.spec)} />;
}

function ServedFrame<T>({ serve, ...f }: FrameProps<T> & { serve: Serve<T> }) {
  return <Shell {...f} shown={useServed(f.p, serve, f.spec)} />;
}

/** What a list tells the Writer of itself (lib/page-context.ts): its counts, its chosen selects and sort, what is typed. A list inside a record tells nothing. */
function factOf<T>(spec: TableSpec<T>, state: TableState, view: TableView<T> | undefined, inner: boolean): Fact | undefined {
  if (inner || !view) return undefined;
  const chosen = (spec.filters ?? []).flatMap((f) => {
    const value = state.filters[f.id];
    return value ? [{ label: f.label, word: f.word?.(value) ?? value }] : [];
  });
  const sort = state.sort ? `${state.sort.by}, ${state.sort.dir === "desc" ? "descending" : "ascending"}` : undefined;
  return listFact(spec.prefix?.replace(/\.$/, "") || "list", view, chosen, sort, state.q);
}

function Shell<T>({ p, spec, sorts, children, shown }: FrameProps<T> & { shown: Shown<T> }) {
  const { inner, state, set, href, view, options, error, reload } = shown;
  useTell(factOf(spec, state, view, inner));
  // inside a record, a list that fits on one page is only its rows
  const bare = inner && view !== undefined && view.total <= PAGE_SIZES[0] && !narrowed(state);
  return (
    <div className={cn("flex flex-col gap-2", p.className)}>
      {bare && !p.before ? null : <Controls options={options} spec={bare ? {} : spec} state={state} set={set} before={p.before} {...(p.find ? { find: p.find } : {})} {...(sorts && !bare ? { sorts } : {})} />}
      {error ? (
        // never the rows of an earlier answer under a request the service refused: they would be taken for the answer
        <p className="text-sm text-destructive" role="alert">
          Could not load: {error}
        </p>
      ) : !view ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : view.total === 0 ? (
        <NoRows>{p.empty}</NoRows>
      ) : view.matched === 0 ? (
        <NoRows>
          <div className="flex flex-wrap items-center gap-3">
            <span>Nothing matches.</span>
            <Button variant="outline" size="sm" onClick={() => set(change(state, { q: "", filters: {} }))}>
              Clear filters
            </Button>
          </div>
        </NoRows>
      ) : (
        children(view, state, set, reload)
      )}
      {bare || error || !view || view.total === 0 ? null : <Pager view={view} state={state} set={set} href={href} note={p.note} />}
    </div>
  );
}

/** What a list offers: read whole, everything it was given; paged by the service, the sorts and selects its route takes and no others. */
const specOf = <T,>(p: Shared<T>, sorts: readonly { id: string; value?: (row: T) => SortValue; first?: SortDirection }[]): TableSpec<T> => {
  const list = p.serve?.list;
  const filters = list ? (p.filters ?? []).filter((f) => list.filters.includes(f.id)) : p.filters;
  return {
    sorts: list ? sorts.filter((s) => list.sorts.includes(s.id)) : sorts,
    ...(filters?.length ? { filters } : {}),
    ...(p.text ? { text: p.text } : {}),
    ...(p.size ? { size: p.size } : {}),
    ...(p.sort ? { sort: p.sort } : {}),
    ...(p.prefix ? { prefix: p.prefix } : {}),
  };
};

/**
 * A list as a table. `columns` draw the cells; `row` draws a whole `<TableRow>` instead, for a row
 * that keeps a state of its own (one that is edited in place).
 */
export function DataTable<T>(p: Shared<T> & { columns: readonly Column<T>[]; row?: (row: T) => ReactNode; rowClassName?: (row: T) => string | undefined }) {
  const spec = specOf(
    p,
    p.columns.flatMap((c) => (c.sort ? [{ id: c.id, value: c.sort, ...(c.first ? { first: c.first } : {}) }] : [])),
  );
  const sortable = new Set((spec.sorts ?? []).map((sort) => sort.id));
  return (
    <Frame p={p} spec={spec}>
      {(view, state, set) => (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {p.columns.map((c) => {
                  const sorted = ariaSort(state, c.id);
                  return c.sort && sortable.has(c.id) ? (
                    <TableHead key={c.id} aria-sort={sorted} className={c.headClassName} title={c.title}>
                      <button type="button" className="-mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => set(nextSort(spec, state, c.id))}>
                        {c.head}
                        {sorted === "ascending" ? <ArrowUpIcon className="size-3.5" /> : sorted === "descending" ? <ArrowDownIcon className="size-3.5" /> : <ChevronsUpDownIcon className="size-3.5 text-muted-foreground" />}
                      </button>
                    </TableHead>
                  ) : (
                    <TableHead key={c.id} className={c.headClassName} title={c.title}>
                      {c.head}
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.rows.map((row) =>
                p.row ? (
                  <Fragment key={p.rowKey(row)}>{p.row(row)}</Fragment>
                ) : (
                  <TableRow key={p.rowKey(row)} className={cn("align-top", p.rowClassName?.(row))}>
                    {p.columns.map((c) => (
                      <TableCell key={c.id} className={c.className}>
                        {c.cell(row)}
                      </TableCell>
                    ))}
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </Frame>
  );
}

/** A list that is drawn as cards, with the table's controls: `children` draws the rows of the page; `reload` reads a served list again after an action. */
export function DataList<T>(p: Shared<T> & { sorts?: readonly ListSort<T>[]; children: (rows: T[], reload: () => void) => ReactNode }) {
  const sorts = p.serve ? p.sorts?.filter((sort) => p.serve?.list.sorts.includes(sort.id)) : p.sorts;
  return (
    <Frame p={p} spec={specOf(p, sorts ?? [])} {...(sorts ? { sorts } : {})}>
      {(view, _state, _set, reload) => p.children(view.rows, reload)}
    </Frame>
  );
}
