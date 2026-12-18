// The one table every list uses (issue #429): a text filter, a select for each column with few
// values, headers that sort, pages of 25, 50 or 100 rows, and all of it kept in the address so a
// link opens the same view. The rules are in apps/web/src/lib/table.ts, tested without React;
// this file only draws them. `DataTable` is a table; `DataList` gives the same controls to a list
// that is drawn as cards.
import { ArrowDownIcon, ArrowUpIcon, ChevronsLeftIcon, ChevronsRightIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ariaSort, change, narrowed, nextSort, optionsOf, PAGE_SIZES, pageOf, rangeWords, readState, viewOf, writeState, type SortDirection, type SortValue, type TableFilter, type TableSpec, type TableState, type TableView } from "@/lib/table";
import { cn } from "@/lib/utils";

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
  value: (row: T) => SortValue;
  first?: SortDirection;
}

interface Shared<T> {
  rows: readonly T[];
  rowKey: (row: T) => string | number;
  /** A select for each: a column with few values. */
  filters?: readonly TableFilter<T>[];
  /** What the text filter looks in; with `find`, its placeholder: an example of what to type. */
  text?: (row: T) => string;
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

function useTable<T>(rows: readonly T[], spec: TableSpec<T>, o: { inner: boolean; rowKey: (row: T) => string | number; show?: string | number }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [own, setOwn] = useState<TableState>(() => readState(new URLSearchParams(), spec));
  const state = o.inner ? own : readState(params, spec);
  const set = (next: TableState, replace = false) => {
    if (o.inner) setOwn(next);
    else setParams(writeState(params, next, spec), { replace });
  };
  /** The address that opens a state: a pager's step is a link to it. */
  const href = (next: TableState) => (o.inner ? undefined : `?${writeState(params, next, spec)}`);
  // A link to one row opens the page it is on, once for each row linked to.
  const shown = useRef<string | number | undefined>(undefined);
  useEffect(() => {
    if (o.inner || o.show === undefined || shown.current === o.show || !rows.length) return;
    shown.current = o.show;
    const page = pageOf(rows, spec, state, (row) => o.rowKey(row) === o.show);
    // the address keeps the `#row` it came with: the page scrolls to it once the row is drawn
    if (page !== undefined && page !== state.page) void navigate({ search: `?${writeState(params, change(state, { page }), spec)}`, hash }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.show, rows.length]);
  return { state, set, href, view: viewOf(rows, spec, state) };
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

function Controls<T>({ rows, spec, state, set, find, before, sorts }: { rows: readonly T[]; spec: TableSpec<T>; state: TableState; set: (next: TableState, replace?: boolean) => void; find?: string; before?: ReactNode; sorts?: readonly ListSort<T>[] }) {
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
            {optionsOf(rows, f, state.filters[f.id]).map((opt) => (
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

/** The controls, what the page draws for the rows, and the pager: what a table and a list of cards share. */
function Frame<T>({ p, spec, sorts, children }: { p: Shared<T>; spec: TableSpec<T>; sorts?: readonly ListSort<T>[]; children: (view: TableView<T>, state: TableState, set: (next: TableState) => void) => ReactNode }) {
  const inner = p.inner ?? false;
  const { state, set, href, view } = useTable(p.rows, spec, { inner, rowKey: p.rowKey, ...(p.show !== undefined ? { show: p.show } : {}) });
  // inside a record, a list that fits on one page is only its rows
  const bare = inner && view.total <= PAGE_SIZES[0] && !narrowed(state);
  return (
    <div className={cn("flex flex-col gap-2", p.className)}>
      {bare && !p.before ? null : <Controls rows={p.rows} spec={bare ? {} : spec} state={state} set={set} before={p.before} {...(p.find ? { find: p.find } : {})} {...(sorts && !bare ? { sorts } : {})} />}
      {view.total === 0 ? (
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
        children(view, state, set)
      )}
      {bare || view.total === 0 ? null : <Pager view={view} state={state} set={set} href={href} note={p.note} />}
    </div>
  );
}

const specOf = <T,>(p: Shared<T>, sorts: readonly { id: string; value: (row: T) => SortValue; first?: SortDirection }[]): TableSpec<T> => ({
  sorts,
  ...(p.filters ? { filters: p.filters } : {}),
  ...(p.text ? { text: p.text } : {}),
  ...(p.size ? { size: p.size } : {}),
  ...(p.sort ? { sort: p.sort } : {}),
  ...(p.prefix ? { prefix: p.prefix } : {}),
});

/**
 * A list as a table. `columns` draw the cells; `row` draws a whole `<TableRow>` instead, for a row
 * that keeps a state of its own (one that is edited in place).
 */
export function DataTable<T>(p: Shared<T> & { columns: readonly Column<T>[]; row?: (row: T) => ReactNode; rowClassName?: (row: T) => string | undefined }) {
  const spec = specOf(
    p,
    p.columns.flatMap((c) => (c.sort ? [{ id: c.id, value: c.sort, ...(c.first ? { first: c.first } : {}) }] : [])),
  );
  return (
    <Frame p={p} spec={spec}>
      {(view, state, set) => (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {p.columns.map((c) => {
                  const sorted = ariaSort(state, c.id);
                  return c.sort ? (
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

/** A list that is drawn as cards, with the table's controls: `children` draws the rows of the page. */
export function DataList<T>(p: Shared<T> & { sorts?: readonly ListSort<T>[]; children: (rows: T[]) => ReactNode }) {
  return (
    <Frame p={p} spec={specOf(p, p.sorts ?? [])} {...(p.sorts ? { sorts: p.sorts } : {})}>
      {(view) => p.children(view.rows)}
    </Frame>
  );
}
