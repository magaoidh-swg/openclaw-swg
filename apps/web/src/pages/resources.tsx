// Resources: what the ground and the market hold, planet by planet. The service reads the game's
// own database on a timer (read-only, constant queries) and keeps the readings; this page shows
// the newest one. Counts and prices are of every player together: nobody is named, and a number
// that fewer than three owners stand behind is "a few".
import { useState } from "react";
import { toast } from "sonner";
import { DataTable, type Column } from "@/components/data-table";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { daysWords, freshWords, harvesterOrder, harvesterWords, marketWords, marksOf, priceOrder, trendOf, type ResourcesView, type ResourceTypeView, type TrendPoint } from "@/lib/resources";
import type { TableFilter } from "@/lib/table";
import { cn } from "@/lib/utils";
import { planetLabel } from "@/lib/words";
import { ActionsOff, act, useTools } from "@/pages/operate";

/** The lowest asking price over the readings kept, as a small line with its words. */
function Trend({ points }: { points: TrendPoint[] | undefined }) {
  const trend = points ? trendOf(points) : undefined;
  if (!trend) return <span className="text-xs text-muted-foreground">no trend yet</span>;
  return (
    <span className="inline-flex items-center gap-2" title={`Lowest asking price: ${trend.words}`}>
      <svg width="72" height="18" viewBox="0 0 72 18" role="img" aria-label={`Lowest asking price: ${trend.words}`} className={cn(trend.direction === "up" ? "text-amber-600 dark:text-amber-400" : trend.direction === "down" ? "text-sky-600 dark:text-sky-400" : "text-muted-foreground")}>
        <polyline points={trend.line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <span className="text-xs text-muted-foreground">{trend.direction}</span>
    </span>
  );
}

/** One live type on one planet: a type that is on three planets is three rows, each with that planet's harvesters. */
interface Row {
  planet: string;
  type: ResourceTypeView;
}

const isRare = (t: ResourceTypeView) => Boolean(t.rare && (t.rare.onePlanet || t.rare.top.length > 0));

const COLUMNS: Column<Row>[] = [
  {
    id: "type",
    head: "Type and class",
    sort: (r) => r.type.name,
    className: "whitespace-normal",
    cell: ({ type }) => (
      <>
        <div className="font-medium">{type.name}</div>
        <div className="text-muted-foreground">{type.label}</div>
        <div className="font-mono text-xs text-muted-foreground">{type.class}</div>
      </>
    ),
  },
  { id: "planet", head: "Planet", sort: (r) => planetLabel(r.planet), cell: (r) => planetLabel(r.planet) },
  {
    id: "days",
    head: "Days left",
    sort: (r) => r.type.daysLeft,
    className: "tabular-nums",
    cell: ({ type }) => (
      <>
        <div>{daysWords(type.daysLeft)}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {type.leaving ? <Badge variant="destructive">leaving</Badge> : null}
          {isRare(type) ? (
            <Badge variant="secondary" title={type.rare?.text}>
              rare
            </Badge>
          ) : null}
        </div>
      </>
    ),
  },
  {
    id: "attributes",
    head: "Attributes",
    className: "whitespace-normal text-xs",
    cell: ({ type }) => (
      <>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {type.attributes.map((a) => (
            <span key={a.name} className={cn("tabular-nums", a.top ? "font-semibold text-foreground" : "text-muted-foreground")} title={a.top ? "In the top tenth of what its class can roll" : undefined}>
              {a.label} {a.value}
            </span>
          ))}
        </div>
        {isRare(type) ? <div className="mt-1 text-muted-foreground">Rare: {type.rare?.text}.</div> : null}
      </>
    ),
  },
  { id: "harvesters", head: "Harvesters", sort: (r) => harvesterOrder(r.type.harvesters[r.planet]), first: "desc", className: "tabular-nums", cell: (r) => harvesterWords(r.type.harvesters[r.planet]) },
  {
    id: "price",
    head: "Asked: lowest · median · highest",
    title: "Listings, then the lowest, median and highest asking price for a unit. Sorted by the lowest.",
    sort: (r) => priceOrder(r.type.market),
    className: "whitespace-normal tabular-nums",
    cell: ({ type }) => {
      const market = marketWords(type.market);
      return (
        <>
          <div>{market.listings}</div>
          {market.prices ? <div className="text-xs text-muted-foreground">{market.prices}</div> : null}
        </>
      );
    },
  },
];

const FILTERS: TableFilter<Row>[] = [
  { id: "planet", label: "Planet", value: (r) => r.planet, word: planetLabel },
  { id: "class", label: "Class", value: (r) => r.type.label },
  { id: "mark", label: "Marked", value: (r) => marksOf(r.type) },
];

export function ResourcesPage() {
  const report = useLoad(() => api.get<ResourcesView>("resources"), []);
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const readAgain = async () => {
    setBusy(true);
    // The same tool an agent calls, run as the operator. Its first line says what was read, or that the report is too fresh to read again.
    const r = await act("resources", { action: "refresh" });
    setBusy(false);
    if (r && !r.isError) {
      toast.success(r.text.split("\n")[0] ?? "Read again");
      report.reload();
    }
  };
  return (
    <Page
      title="Resources"
      hint="The resource types that are live on each planet, read from the game's own database."
      actions={
        tools?.actions && report.data?.on ? (
          <Button variant="outline" disabled={busy} onClick={readAgain}>
            {busy ? "Reading…" : "Read again"}
          </Button>
        ) : null
      }
    >
      <Loading of={report}>
        {(view) => {
          if (!view.on) return <Empty>The resource report is off on this server: {view.why ?? "the game's database cannot be read"}. Nothing else depends on it.</Empty>;
          const rows: Row[] = view.planets.flatMap((p) => p.types.map((type) => ({ planet: p.planet, type })));
          const columns: Column<Row>[] = [...COLUMNS, { id: "trend", head: "Lowest price", cell: ({ type }) => (type.market ? <Trend points={view.trends[type.name]} /> : null) }];
          return (
            <>
              <Section title="When it was read">
                <Card>
                  <CardContent className="flex flex-col gap-1 pt-6 text-sm">
                    <p>
                      {freshWords(view, Date.now())}
                      {view.read ? <span className="text-muted-foreground"> ({when(view.read)})</span> : null}
                    </p>
                    <p className="text-muted-foreground">
                      Days left are an estimate. A type ends on a moment of the game&apos;s own clock, which is known here as of the game&apos;s last save and stands still while the game is down. Harvesting does not use a type up.
                    </p>
                    {view.why ? <p className="text-destructive">The last try to read again failed: {view.why}</p> : null}
                    {view.classes === false ? <p className="text-muted-foreground">The game&apos;s resource tables could not be read, so classes are shown as the database names them and nothing is marked rare.</p> : null}
                  </CardContent>
                </Card>
                {tools && !tools.actions ? <ActionsOff /> : null}
              </Section>
              <Section title="Live types">
                <DataTable
                  rows={rows}
                  rowKey={(r) => `${r.planet}/${r.type.name}`}
                  columns={columns}
                  filters={FILTERS}
                  text={(r) => `${r.type.name} ${r.type.label} ${r.type.class} ${planetLabel(r.planet)}`}
                  find="Type or class, e.g. copper"
                  empty={view.read ? "The reading holds no live resource type on any planet." : "The game's database has not been read yet. The first reading is made within a minute of the service starting."}
                />
              </Section>
              <Section title="What changed in the last week">
                {view.changes.length ? (
                  <Card>
                    <CardContent className="flex flex-col gap-1 pt-6 text-sm">
                      {view.changes.map((c, n) => (
                        <div key={n} className="flex flex-wrap gap-x-3">
                          <span className="text-muted-foreground tabular-nums">{when(c.ts)}</span>
                          <span>{c.text}</span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ) : (
                  <Empty>Nothing yet. A change is seen by comparing two readings: a type arrived, a type ended and what followed it, a lowest asking price that moved by more than a third.</Empty>
                )}
              </Section>
              <Section title="How to read it">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Counts of everyone, names of no one</CardTitle>
                    <CardDescription>
                      Harvesters and listings are counted across all players. A count that fewer than three different owners stand behind is shown as &quot;a few&quot;, and then no price is shown either: the number never leaves the game&apos;s database. Prices are asking prices for one
                      unit, across the whole galaxy; the game keeps no record of what anything sold for, so the trend is drawn from this application&apos;s own readings, which are kept for 30 days. Rare means an attribute in the top tenth of what the class can roll, or a class
                      that exists on one planet only.
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Section>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
