// Approvals: the calls of agents that wait for a person. A risky action (a large grant, a change to a
// protected character, a broadcast to a planet, starting an arc, a change to the world, stopping the
// server) is not run when an agent asks for it: the service keeps it, and it runs when someone here
// says yes, with exactly the arguments shown. A support ticket's plan is one approval for all its calls:
// approving it runs nothing by itself; the ticket's agent then makes those calls, and no others.
import { useAgain } from "@/components/password-again";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Arguments, PlanCalls, Verified } from "@/components/plan";
import { Code, Empty, Expand, Loading, Page, PlayerLink, Section, Who } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Approval, type ApprovalList } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { argSummary } from "@/lib/readable";
import { useHas } from "@/lib/server";
import { roleWord } from "@/lib/team";
import type { Feature } from "@/lib/features";

/** What else always waits, as far as this server has it: news, arcs and world changes are not on every server. */
const heldExamples = (there: (f: Feature) => boolean): string =>
  [there("news") ? "a broadcast, a headline, the login message" : "", there("arcs") ? "starting or cancelling an arc, the stop switch" : "", there("world") ? "a change to the world outside a running arc's phase" : ""]
    .filter(Boolean)
    .map((s) => `${s}, `)
    .join("");
import { ActionsOff, useTools } from "@/pages/operate";
import { FeedbackBox } from "@/components/feedback";

const STATE: Record<Approval["state"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  waiting: { label: "waiting", variant: "secondary" },
  approved: { label: "running", variant: "secondary" },
  done: { label: "approved, done", variant: "default" },
  failed: { label: "approved, failed", variant: "destructive" },
  refused: { label: "refused", variant: "outline" },
  expired: { label: "expired", variant: "outline" },
};

/** How many calls wait for a person: the number beside the page's name. */
export function useWaitingApprovals(): number {
  return useLoad(() => api.approvals("waiting"), []).data?.approvals.length ?? 0;
}

/** A sentence's end, when the text has none. */
const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** Who asked: the agent by its name, the role, and the client's name when it gave one. */
const Asker = ({ a }: { a: Approval }) => (
  <span className="inline-flex flex-wrap items-center gap-1">
    <Who of={a} />
    {a.agentWithdrawn ? <Badge variant="destructive">agent withdrawn</Badge> : null}
  </span>
);

function Waiting({ a, label, labels, actions, onDecided }: { a: Approval; label?: string; labels: Map<string, string | undefined>; actions: boolean; onDecided: () => void }) {
  const [busy, setBusy] = useState<"approve" | "refuse">();
  const [why, setWhy] = useState("");
  // a grant by hand the ruleset held asks for the password again when it is approved (#323)
  const again = useAgain();
  const decide = async (what: "approve" | "refuse") => {
    setBusy(what);
    try {
      const done = what === "approve" ? await again((password) => api.approve(a.id, password)) : await api.refuse(a.id, why.trim() || undefined);
      if (done.state === "done" && a.ticket !== undefined) toast.success(`The plan of ticket ${a.ticket} is approved. The agent makes its calls, one at a time.`);
      else if (done.state === "done") toast.success(`Approval ${a.id} ran: ${(done.result ?? "").split("\n")[0]}`);
      else if (done.state === "failed") toast.error(`Approval ${a.id} was run, and the call failed: ${(done.result ?? "").replace(/^error: /, "").split("\n")[0]}`);
      else toast.success(`Approval ${a.id} refused. It will not run.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(undefined);
    onDecided();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="tabular-nums">Approval {a.id}</span>
          {a.ticket !== undefined ? (
            <Link className="font-normal underline-offset-4 hover:underline" to={`/tickets/${a.ticket}`}>
              The plan of ticket {a.ticket}
            </Link>
          ) : (
            <>
              <Link className="font-normal underline-offset-4 hover:underline" to={`/tools/${a.tool}`} title={a.tool}>
                {label ?? a.tool}
              </Link>
              <span className="font-mono text-xs font-normal text-muted-foreground">{a.tool}</span>
            </>
          )}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            Asked by <Asker a={a} />
          </span>
          <span title={a.created}>{ago(a.created)}</span>
          <span title={a.expires}>waits until {when(a.expires)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm">
          <span className="font-medium">Why it needs you:</span> {ended(a.reason)}
        </p>
        {a.plan ? (
          <>
            <div className="text-sm">
              <p className="font-medium">
                <PlayerLink player={a.plan.ticket.player} /> says:
              </p>
              <p className="whitespace-pre-wrap">{a.plan.ticket.words}</p>
            </div>
            <div className="text-sm">
              <p className="font-medium">What the agent verified by reading:</p>
              <Verified entries={a.plan.verified} empty="Nothing was recorded as verified." />
            </div>
            <div className="text-sm">
              <p className="font-medium">
                What it proposes, as {a.plan.calls.length} call{a.plan.calls.length === 1 ? "" : "s"}, made in this order and not otherwise:
              </p>
            </div>
            <PlanCalls calls={a.plan.calls} labels={labels} />
          </>
        ) : a.ticket !== undefined ? (
          <p className="text-sm text-muted-foreground">The ticket of this plan cannot be read.</p>
        ) : (
          <Arguments args={a.args} />
        )}
        {a.agentWithdrawn ? (
          <p className="text-sm text-destructive" role="alert">
            The token of {a.agentName ?? "the agent that asked"} was withdrawn {when(a.agentWithdrawn)}. A withdrawn agent does nothing more, so this cannot be approved: refuse it, or it expires by itself.
          </p>
        ) : null}
        {actions ? (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button size="sm" disabled={busy !== undefined || a.agentWithdrawn !== undefined} onClick={() => decide("approve")}>
              {a.ticket !== undefined ? (busy === "approve" ? "Approving…" : "Approve the plan") : busy === "approve" ? "Running…" : "Approve and run it"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== undefined} onClick={() => decide("refuse")}>
              Refuse
            </Button>
            <Input className="w-full md:w-80" aria-label="Why it is refused" placeholder="Why it is refused (the agent reads this)" maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Decided({ rows, labels, unasked = false }: { rows: Approval[]; labels: Map<string, string | undefined>; unasked?: boolean }) {
  if (!rows.length) return <Empty>{unasked ? "Nothing has run without asking. When an agent may act alone (Agents page), what it did shows here." : "Nothing has been decided yet."}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>No.</TableHead>
            <TableHead>How it ended</TableHead>
            <TableHead>{unasked ? "Made by" : "Asked by"}</TableHead>
            <TableHead>{unasked ? "Let through by" : "Decided by"}</TableHead>
            <TableHead>When</TableHead>
            <TableHead className="w-1/2">What</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id} className="align-top">
              <TableCell className="tabular-nums">{a.id}</TableCell>
              <TableCell>
                {/* a plan's approval runs nothing: "done" means it was approved */}
                <Badge variant={STATE[a.state].variant}>{a.how === "autonomy" ? (a.state === "done" ? "done" : "failed") : a.ticket !== undefined && a.state === "done" ? "approved" : STATE[a.state].label}</Badge>
              </TableCell>
              <TableCell>
                <Asker a={a} />
              </TableCell>
              <TableCell>{a.how === "autonomy" ? `${roleWord(a.role)}, acting alone` : a.decidedBy === "operator" ? "a person here" : (a.decidedBy ?? <span className="text-muted-foreground">nobody</span>)}</TableCell>
              <TableCell className="text-muted-foreground tabular-nums whitespace-nowrap" title={a.decidedAt ?? a.updated}>
                {when(a.decidedAt ?? a.updated)}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Expand
                  summary={
                    <span>
                      {a.ticket !== undefined ? (
                        <span className="text-foreground">
                          The plan of ticket {a.ticket}
                          {a.plan ? ` for ${a.plan.ticket.player}: ${a.plan.calls.length} call${a.plan.calls.length === 1 ? "" : "s"}` : ""}
                        </span>
                      ) : (
                        <>
                          <span className="text-foreground">{labels.get(a.tool) ?? a.tool}</span> <span className="break-all">{argSummary(a.args)}</span>
                        </>
                      )}
                    </span>
                  }
                >
                  <p className="text-sm">
                    <span className="font-medium">{a.how === "autonomy" ? "What would have made it wait:" : "Why it needed a person:"}</span> {ended(a.reason)}
                  </p>
                  {a.plan ? (
                    <>
                      <p className="text-sm">
                        <Link className="text-primary underline-offset-4 hover:underline" to={`/tickets/${a.ticket}`}>
                          Ticket {a.ticket}
                        </Link>{" "}
                        shows what was verified and what was done.
                      </p>
                      <PlanCalls calls={a.plan.calls} labels={labels} />
                    </>
                  ) : (
                    <Arguments args={a.args} />
                  )}
                  {a.result ? <Code>{a.result}</Code> : null}
                  <FeedbackBox kind="approval" subject={String(a.id)} unasked={a.how === "autonomy"} />
                </Expand>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ApprovalsPage() {
  const there = useHas();
  const waiting = useLoad(() => api.approvals("waiting"), []);
  const decided = useLoad(() => api.approvals("decided"), []);
  const unasked = useLoad(() => api.approvals("unasked"), []);
  const tools = useTools();
  const labels = new Map((tools?.tools ?? []).map((t) => [t.name, t.label]));
  const reload = () => {
    waiting.reload();
    decided.reload();
    unasked.reload();
  };
  return (
    <Page
      title="Approvals"
      hint="What an agent asked for that waits for a person. Nothing here has been done: an approved call runs at once with exactly the arguments shown, a refused one never runs, and one nobody decides expires."
    >
      <Section title="Waiting for you">
        <Loading of={waiting}>
          {(list: ApprovalList) =>
            list.approvals.length ? (
              <div className="flex flex-col gap-3">
                {/* the oldest first: it has waited longest */}
                {[...list.approvals].reverse().map((a) => (
                  <Waiting key={a.id} a={a} label={labels.get(a.tool)} labels={labels} actions={list.actions} onDecided={reload} />
                ))}
                {list.actions ? null : <ActionsOff />}
              </div>
            ) : (
              <Empty>Nothing is waiting. When an agent asks for something risky, it shows here and the agent is told to wait.</Empty>
            )
          }
        </Loading>
      </Section>
      <Section title="How it works">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">An agent cannot say yes for you</CardTitle>
            <CardDescription>
              What touches the economy, a protected character or everyone always waits here when an agent asks for it, even when the agent may act alone: a large grant, a change to a protected character, {heldExamples(there)}stopping or restarting the server, and code run in the game. The agent is told the approval&apos;s number and tells the player that a person is being asked.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
            {there("tickets") ? <p>A support ticket&apos;s plan waits as one approval for all its calls. Approving it runs nothing by itself: the agent then makes exactly those calls.</p> : null}
            <p>What you do yourself in this application runs at once and is listed below as decided by a person, except a grant to a character who is not on the test list while the ruleset holds a grant by hand (Rules): that waits here too, and approving it asks for the password again (unless this web application is declared private).</p>
          </CardContent>
        </Card>
      </Section>
      <Section title="Decided">
        <Loading of={decided}>{(list: ApprovalList) => <Decided rows={list.approvals} labels={labels} />}</Loading>
      </Section>
      <Section title="Ran without asking">
        <p className="text-sm text-muted-foreground">
          What an agent did alone because what waits for your approval is &quot;acts alone inside its list&quot; on its tab of the <Link to="/agents">Agents page</Link>: each call would have waited for you under &quot;risky actions wait&quot;. Pause it there to make it ask again.
        </p>
        <Loading of={unasked}>{(list: ApprovalList) => <Decided rows={list.approvals} labels={labels} unasked />}</Loading>
      </Section>
    </Page>
  );
}
