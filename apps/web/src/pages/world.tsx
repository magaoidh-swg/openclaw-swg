// World: what the game master has put into the world for everyone. Characters kept at a place,
// objects, pushes on a region's war score. An arc's phase lists them; one can be placed by hand
// from the Tools page (nge_world). Here they are watched, looked at again, and taken out.
import { useState } from "react";
import { Link } from "react-router";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type WorldChange } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { ActionsOff, act, useTools } from "@/pages/operate";

const STATE: Record<WorldChange["state"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  applied: { label: "in the game", variant: "default" },
  wanted: { label: "waiting to be placed", variant: "secondary" },
  failed: { label: "not placed", variant: "destructive" },
  removed: { label: "taken out", variant: "outline" },
};

/** One change's state, as a badge. */
export const WorldBadge = ({ state }: { state: WorldChange["state"] }) => <Badge variant={STATE[state].variant}>{STATE[state].label}</Badge>;

export function WorldTable({ rows, onRemove, busy }: { rows: WorldChange[]; onRemove?: (c: WorldChange) => void; busy?: boolean }) {
  if (!rows.length) return <Empty>Nothing.</Empty>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>State</TableHead>
          <TableHead>What and where</TableHead>
          <TableHead>Belongs to</TableHead>
          <TableHead>Last change</TableHead>
          {onRemove ? <TableHead /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.id}>
            <TableCell>
              <WorldBadge state={c.state} />
            </TableCell>
            <TableCell className="whitespace-normal">
              <div>{c.text}</div>
              {c.said?.length ? (
                <div className="mt-1 flex flex-col gap-0.5 border-l-2 pl-2 text-xs text-muted-foreground" aria-label="Said lately">
                  {c.said.map((line, n) => (
                    <div key={n}>
                      <span className="font-medium text-foreground">{line.who}:</span> {line.text}
                    </div>
                  ))}
                </div>
              ) : null}
              {c.result && c.state !== "removed" && c.result !== "placed" ? <div className="text-xs text-muted-foreground">{c.result}</div> : null}
              <div className="font-mono text-xs text-muted-foreground">{c.id}</div>
            </TableCell>
            <TableCell>
              {c.arc ? (
                <Link to={`/arcs/${c.arc}`}>
                  {c.arc}, phase {(c.phase ?? 0) + 1}
                </Link>
              ) : (
                <span className="text-muted-foreground">placed by hand</span>
              )}
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums" title={c.updated}>
              {when(c.updated)} <span className="text-xs">({ago(c.updated)})</span>
            </TableCell>
            {onRemove ? (
              <TableCell>
                {!c.arc && c.state !== "removed" ? (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => onRemove(c)}>
                    Take out
                  </Button>
                ) : null}
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function WorldPage() {
  const now = useLoad(() => api.get<WorldChange[]>("world"), []);
  const past = useLoad(() => api.get<WorldChange[]>("world?all=1"), []);
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(false);
  const run = async (args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await act("nge_world", args, done);
    setBusy(false);
    setOwner(false);
    if (r && !r.isError) {
      now.reload();
      past.reload();
    }
  };
  return (
    <Page
      title="World"
      hint="What the game master has put into the world for every player: characters kept at a place, objects, pushes on a region's war score. The game keeps none of the characters and objects over a restart; they are put back from here."
      actions={
        tools?.actions ? (
          <Button variant="outline" disabled={busy} onClick={() => run({ action: "sync" }, "Looked: the game holds what it should")}>
            Look now
          </Button>
        ) : null
      }
    >
      <Section title="In the world now">
        <Loading of={now}>
          {(rows) =>
            rows.length ? (
              <Card>
                <CardContent className="flex flex-col gap-3">
                  <WorldTable rows={rows} busy={busy || !owner} onRemove={tools?.actions ? (c) => run({ action: "remove", change: c.id, confirmed_by_owner: true }, "Taken out") : undefined} />
                  {tools?.actions && rows.some((c) => !c.arc) ? (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} />I am the owner and I want a hand-placed change taken out
                    </label>
                  ) : null}
                </CardContent>
              </Card>
            ) : (
              <Empty>Nothing is changed in the world. A phase of an arc can list changes, and one can be placed by hand with nge_world on the Tools page.</Empty>
            )
          }
        </Loading>
        {tools && !tools.actions ? <ActionsOff /> : null}
      </Section>
      <Section title="How it works">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Placed, watched, put back, taken out</CardTitle>
            <CardDescription>
              Every minute the service asks the game whether each thing is still there. What a restart took is placed again. A patrol&apos;s defeated characters come back by themselves. When a phase ends, what it put there leaves; a war score push is given back as the same points
              for the other side.
            </CardDescription>
          </CardHeader>
        </Card>
      </Section>
      <Section title="Taken out again">
        <Loading of={past}>{(rows) => <WorldTable rows={rows.filter((c) => c.state === "removed").slice(-30).reverse()} />}</Loading>
      </Section>
    </Page>
  );
}
