// Resources: what the ground and the market hold, planet by planet. The service reads the game's
// own database on a timer (read-only, constant queries) and keeps the readings; this page shows
// the newest one. Counts and prices are of every player together: nobody is named, and a number
// that fewer than three owners stand behind is "a few".
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { daysWords, freshWords, harvesterWords, marketWords, trendOf, type ResourcesView, type ResourceTypeView, type TrendPoint } from "@/lib/resources";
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

function TypeRow({ type, planet, trend }: { type: ResourceTypeView; planet: string; trend: TrendPoint[] | undefined }) {
  const market = marketWords(type.market);
  const rare = type.rare && (type.rare.onePlanet || type.rare.top.length > 0);
  return (
    <TableRow>
      <TableCell className="whitespace-normal align-top">
        <div className="font-medium">{type.name}</div>
        <div className="text-muted-foreground">{type.label}</div>
        <div className="font-mono text-xs text-muted-foreground">{type.class}</div>
      </TableCell>
      <TableCell className="align-top tabular-nums">
        <div>{daysWords(type.daysLeft)}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {type.leaving ? <Badge variant="destructive">leaving</Badge> : null}
          {rare ? (
            <Badge variant="secondary" title={type.rare?.text}>
              rare
            </Badge>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="whitespace-normal align-top text-xs">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {type.attributes.map((a) => (
            <span key={a.name} className={cn("tabular-nums", a.top ? "font-semibold text-foreground" : "text-muted-foreground")} title={a.top ? "In the top tenth of what its class can roll" : undefined}>
              {a.label} {a.value}
            </span>
          ))}
        </div>
        {rare ? <div className="mt-1 text-muted-foreground">Rare: {type.rare?.text}.</div> : null}
      </TableCell>
      <TableCell className="align-top tabular-nums">{harvesterWords(type.harvesters[planet])}</TableCell>
      <TableCell className="whitespace-normal align-top tabular-nums">
        <div>{market.listings}</div>
        {market.prices ? <div className="text-xs text-muted-foreground">{market.prices}</div> : null}
      </TableCell>
      <TableCell className="align-top">{type.market ? <Trend points={trend} /> : null}</TableCell>
    </TableRow>
  );
}

function PlanetCard({ planet, types, view }: { planet: string; types: ResourceTypeView[]; view: ResourcesView }) {
  const leaving = types.filter((t) => t.leaving).length;
  const rare = types.filter((t) => t.rare && (t.rare.onePlanet || t.rare.top.length > 0)).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{planetLabel(planet)}</CardTitle>
        <CardDescription>
          {types.length} live type{types.length === 1 ? "" : "s"}
          {view.classes ? `, ${rare} rare` : ""}, {leaving} about to leave.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type and class</TableHead>
              <TableHead>Days left</TableHead>
              <TableHead>Attributes</TableHead>
              <TableHead>Harvesters here</TableHead>
              <TableHead title="Listings, then the lowest, median and highest asking price for a unit">Asked: lowest · median · highest</TableHead>
              <TableHead>Lowest price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map((t) => (
              <TypeRow key={t.name} type={t} planet={planet} trend={view.trends[t.name]} />
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ResourcesPage() {
  const report = useLoad(() => api.get<ResourcesView>("resources"), []);
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const [planet, setPlanet] = useState("");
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
      hint="What the ground and the market hold: the resource types that are live on each planet, how long each has left, how many harvesters draw on it and what it is offered for. Read from the game's own database, and changed by nobody here."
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
          const planets = planet ? view.planets.filter((p) => p.planet === planet) : view.planets;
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
              {view.planets.length ? (
                <Section title="By planet">
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Planet">
                    <Button size="sm" variant={planet === "" ? "default" : "outline"} onClick={() => setPlanet("")}>
                      All
                    </Button>
                    {view.planets.map((p) => (
                      <Button key={p.planet} size="sm" variant={planet === p.planet ? "default" : "outline"} onClick={() => setPlanet(p.planet)}>
                        {planetLabel(p.planet)} <span className="ml-1 text-xs opacity-70">{p.types.length}</span>
                      </Button>
                    ))}
                  </div>
                  {planets.map((p) => (
                    <PlanetCard key={p.planet} planet={p.planet} types={p.types} view={view} />
                  ))}
                </Section>
              ) : (
                <Empty>{view.read ? "The reading holds no live resource type on any planet." : "The game's database has not been read yet. The first reading is made within a minute of the service starting."}</Empty>
              )}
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
