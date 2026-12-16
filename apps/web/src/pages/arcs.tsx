// Arcs: a story for the whole server in phases. The arc is written and approved in the canon;
// here it is started, watched, counted, advanced, suspended and cancelled. Every action is the
// nge_arc tool, run as the operator.
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Empty, Loading, Page, Section, StateBadge } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, type ArcView } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { cn } from "@/lib/utils";
import { ActionsOff, act, useTools } from "@/pages/operate";

const stateOf = (a: ArcView) => (a.run ? a.run.state : a.arc.state === "approved" ? "ready to start" : a.arc.state);

export function ArcsPage() {
  const arcs = useLoad(() => api.get<ArcView[]>("arcs"), []);
  return (
    <Page
      title="Arcs"
      hint="A story for the whole server, in phases, over days or weeks. While an arc runs, every in-game agent is told what its current phase says."
      actions={
        <Button asChild>
          <Link to="/canon/new?kind=arc">Write an arc</Link>
        </Button>
      }
    >
      <Loading of={arcs}>
        {(rows) =>
          rows.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {rows.map((a) => (
                <Link key={a.arc.id} to={`/arcs/${a.arc.id}`} className="rounded-lg border p-4 transition-colors hover:bg-muted/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{a.arc.title}</span>
                    <StateBadge state={stateOf(a)} />
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{a.arc.summary}</p>
                  <p className="mt-2 text-sm">{a.run ? a.standing : `${a.phases.length} phase(s): ${a.phases.map((p) => p.title).join(" → ")}`}</p>
                </Link>
              ))}
            </div>
          ) : (
            <Empty>No arcs yet. Write one, or ask the authoring AI in the Studio for one, then approve it in the Canon.</Empty>
          )
        }
      </Loading>
    </Page>
  );
}

/** "ends after 7 day(s), or at 30 raiders defeated", or "ends when it is advanced". */
const endsBy = (p: ArcView["phases"][number]) => {
  const by = [p.days ? `after ${p.days} day(s)` : undefined, p.count ? `at ${p.count} ${p.counts}` : undefined].filter(Boolean);
  return `ends ${by.length ? by.join(", or ") : "when it is advanced"}`;
};

export function ArcPage() {
  const { id = "" } = useParams();
  const detail = useLoad(() => api.get<ArcView>(`arcs/${id}`), [id]);
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(false);
  const [text, setText] = useState("");
  const [n, setN] = useState("1");
  const run = async (args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await act("nge_arc", { ...args, arc: id }, done);
    setBusy(false);
    // The owner's yes is for one action: it is asked again for the next.
    setOwner(false);
    if (r && !r.isError) {
      setText("");
      detail.reload();
    }
  };
  return (
    <Loading of={detail}>
      {(a) => {
        const live = a.run?.state === "running" || a.run?.state === "suspended";
        const phase = a.run ? a.phases[a.run.phase] : undefined;
        return (
          <Page
            title={
              <span className="inline-flex flex-wrap items-center gap-2">
                {a.arc.title} <StateBadge state={stateOf(a)} />
              </span>
            }
            hint={
              <>
                <Link to="/arcs">All arcs</Link> · <Link to={`/canon/${a.arc.id}`}>edit in the canon</Link> · <span className="font-mono text-xs">{a.arc.id}</span>
                {a.run ? ` · started ${when(a.run.started)}` : ""}
              </>
            }
          >
            <p className="text-sm">{a.arc.summary}</p>
            {a.run ? <p className="text-sm font-medium">{a.standing}</p> : null}

            <Section title="Phases">
              <div className="flex flex-col gap-2">
                {a.phases.map((p, i) => {
                  const now = live && a.run?.phase === i;
                  const past = a.run !== undefined && (a.run.phase > i || a.run.state === "ended");
                  return (
                    <div key={i} className={cn("rounded-lg border p-3", now && "border-primary bg-primary/5", past && "opacity-60")}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={now ? "default" : "secondary"}>{i + 1}</Badge>
                        <span className="font-medium">{p.title}</span>
                        {now ? <Badge>{a.run?.state === "suspended" ? "suspended" : "now"}</Badge> : past ? <Badge variant="outline">over</Badge> : null}
                        <span className="text-sm text-muted-foreground">{endsBy(p)}</span>
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-wrap">{p.text}</p>
                      {now && p.count ? (
                        <div className="mt-2">
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.round(((a.run?.count ?? 0) / p.count) * 100))}%` }} />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {a.run?.count ?? 0} of {p.count} {p.counts}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {a.phases.length ? null : <Empty>This arc has no phases yet. Add them in the canon.</Empty>}
              </div>
            </Section>

            <Section title="What you can do">
              {!tools ? null : !tools.actions ? (
                <ActionsOff />
              ) : !a.run ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Start the arc</CardTitle>
                    <CardDescription>
                      {a.arc.state === "approved" || a.arc.state === "active"
                        ? "It begins with phase 1, and every in-game agent is told. An arc runs once."
                        : `It is ${a.arc.state}: approve it in the canon first.`}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} />I am the owner and I want this arc to start now
                    </label>
                    <Button disabled={busy || !owner || !(a.arc.state === "approved" || a.arc.state === "active")} onClick={() => run({ action: "start", confirmed_by_owner: true }, "The arc has started")}>
                      Start
                    </Button>
                  </CardContent>
                </Card>
              ) : !live ? (
                <p className="text-sm text-muted-foreground">
                  The arc is {a.run.state}
                  {a.run.ended ? ` (${when(a.run.ended)})` : ""}. To tell this story again, write a new arc.
                </p>
              ) : (
                <Card>
                  <CardContent className="flex flex-col gap-3">
                    <Input aria-label="Reason or note" placeholder="What happened, or why (needed to advance; optional otherwise)" value={text} onChange={(e) => setText(e.target.value)} />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" disabled={busy || !text.trim()} onClick={() => run({ action: "note", text: text.trim() }, "Noted")}>
                        Add to the log
                      </Button>
                      {a.run.state === "running" ? (
                        <>
                          <Button size="sm" disabled={busy || !text.trim()} onClick={() => run({ action: "advance", text: text.trim() }, a.run && a.run.phase + 1 >= a.phases.length ? "The arc has ended" : "The next phase has begun")}>
                            {a.run.phase + 1 >= a.phases.length ? "End the arc" : "Advance to the next phase"}
                          </Button>
                          {phase?.count ? (
                            <span className="inline-flex items-center gap-2">
                              <Input aria-label="How many to count" className="w-20" type="number" min={1} max={1000} value={n} onChange={(e) => setN(e.target.value)} />
                              <Button size="sm" variant="outline" disabled={busy || !(Number(n) >= 1)} onClick={() => run({ action: "count", n: Math.floor(Number(n)), ...(text.trim() ? { text: text.trim() } : {}) }, "Counted")}>
                                Count {phase.counts}
                              </Button>
                            </span>
                          ) : null}
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: "suspend", ...(text.trim() ? { text: text.trim() } : {}) }, "Suspended")}>
                            Suspend
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" disabled={busy} onClick={() => run({ action: "resume" }, "The arc runs again")}>
                          Resume
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} />I am the owner and I want this arc cancelled
                      </label>
                      <Button size="sm" variant="destructive" disabled={busy || !owner} onClick={() => run({ action: "cancel", confirmed_by_owner: true, ...(text.trim() ? { text: text.trim() } : {}) }, "The arc was cancelled")}>
                        Cancel the arc
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </Section>

            <Section title="Premise">
              <Card>
                <CardContent className="text-sm whitespace-pre-wrap">{a.arc.text}</CardContent>
              </Card>
            </Section>

            <Section title={`Log (${a.log?.length ?? 0})`}>
              {a.log?.length ? (
                <Card>
                  <CardContent className="flex flex-col divide-y">
                    {[...a.log].reverse().map((l, i) => (
                      <div key={`${l.ts}-${i}`} className="grid gap-1 py-2 text-sm md:grid-cols-[11rem_6rem_1fr] md:gap-3">
                        <span className="text-muted-foreground tabular-nums" title={l.ts}>
                          {when(l.ts)} <span className="text-xs">({ago(l.ts)})</span>
                        </span>
                        <span>
                          <Badge variant="secondary">{l.kind}</Badge>
                        </span>
                        <span className="whitespace-pre-wrap">{l.text}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : (
                <Empty>Nothing has happened yet.</Empty>
              )}
            </Section>
          </Page>
        );
      }}
    </Loading>
  );
}
