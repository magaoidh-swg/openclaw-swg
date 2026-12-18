// Human approvals: the calls of agents that wait for a person, what of an agent's work waits and what does not (the
// service's own lists, GET /api/approvals), and what was decided. An approved call runs with exactly the arguments
// shown; a support ticket's plan is one approval for all its calls.
import { useAgain } from "@/components/password-again";
import { useState } from "react";
import { Check, Hourglass } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Arguments, PlanCalls, Verified } from "@/components/plan";
import { Code, Empty, Expand, Loading, Page, PlayerLink, Section, Who } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DataTable, type Column } from "@/components/data-table";
import { api, type Approval, type ApprovalList } from "@/lib/api";
import { HOW_IT_WORKS, runsGroups, waitsGroups } from "@/lib/approvals";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { argSummary } from "@/lib/readable";
import { serveOf } from "@/lib/serve";
import { SERVED } from "@/lib/served";
import type { TableFilter } from "@/lib/table";
import { roleWord } from "@/lib/team";
import { whoWord } from "@/lib/who";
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
            <Input className="w-full md:w-80" aria-label="Why it is refused: the agent reads this" placeholder="Why: the player already has this item" maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** How a decided call ended, as its badge says it. A plan's approval runs nothing: "done" means it was approved. */
const endWord = (a: Pick<Approval, "state" | "how" | "ticket">): string => (a.how === "autonomy" ? (a.state === "done" ? "done" : "failed") : a.ticket !== undefined && a.state === "done" ? "approved" : STATE[a.state].label);

/**
 * What was decided, or what ran without asking (`unasked`). Both grow with the game's traffic, so the service pages
 * them (#465): the filters and the sorting look at every one of them.
 */
function Decided({ labels, unasked = false, again }: { labels: Map<string, string | undefined>; unasked?: boolean; again: number }) {
  const columns: Column<Approval>[] = [
    { id: "no", head: "No.", sort: (a) => a.id, first: "desc", className: "tabular-nums", cell: (a) => a.id },
    { id: "ended", head: "How it ended", cell: (a) => <Badge variant={STATE[a.state].variant}>{endWord(a)}</Badge> },
    { id: "who", head: unasked ? "Made by" : "Asked by", cell: (a) => <Asker a={a} /> },
    {
      id: "by",
      head: unasked ? "Let through by" : "Decided by",
      cell: (a) => (a.how === "autonomy" ? `${roleWord(a.role)}, acting alone` : a.decidedBy === "operator" ? "a person here" : (a.decidedBy ?? <span className="text-muted-foreground">nobody</span>)),
    },
    {
      id: "when",
      head: "When",
      sort: (a) => a.decidedAt ?? a.updated,
      first: "desc",
      className: "text-muted-foreground tabular-nums whitespace-nowrap",
      cell: (a) => <span title={a.decidedAt ?? a.updated}>{when(a.decidedAt ?? a.updated)}</span>,
    },
    {
      id: "what",
      head: "What",
      headClassName: "w-1/2",
      className: "whitespace-normal",
      cell: (a) => (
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
      ),
    },
  ];
  const filters: TableFilter<Approval>[] = [
    { id: "ended", label: "How it ended", word: (state) => (unasked ? state : (STATE[state as Approval["state"]]?.label ?? state)) },
    { id: "who", label: unasked ? "Made by" : "Asked by", word: whoWord },
    { id: "tool", label: "Tool", word: (tool) => labels.get(tool) ?? tool },
  ];
  return (
    <DataTable<Approval>
      serve={{ ...serveOf<Approval>(SERVED.approvals, `state=${unasked ? "unasked" : "decided"}`), again }}
      prefix={unasked ? "unasked." : "decided."}
      rowKey={(a) => a.id}
      columns={columns}
      rowClassName={() => "align-top"}
      filters={filters}
      text
      find="Tool or character, e.g. grant"
      empty={unasked ? "Nothing has run without asking." : "Nothing has been decided yet."}
    />
  );
}

/** One list of the service's: each group under its heading, each line with its mark. */
function Marked({ groups, mark }: { groups: Array<{ title: string; items: string[] }>; mark: "waits" | "runs" }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        {groups.map((group) => (
          <div key={group.title} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-medium">{group.title}</h3>
            <ul className="flex flex-col gap-1.5 text-sm">
              {group.items.map((what) => (
                <li key={what} className="flex items-start gap-2">
                  {mark === "runs" ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-600" />}
                  <span>
                    <span className="sr-only">{mark === "runs" ? "Runs: " : "Waits: "}</span>
                    {what}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function ApprovalsPage() {
  const waiting = useLoad(() => api.approvals("waiting"), []);
  // counted up after a decision here: the two lists below are read again
  const [again, setAgain] = useState(0);
  const tools = useTools();
  const labels = new Map((tools?.tools ?? []).map((t) => [t.name, t.label]));
  const waits = waitsGroups(waiting.data?.waits ?? []);
  const runs = runsGroups(waiting.data?.runs ?? []);
  const reload = () => {
    waiting.reload();
    setAgain((n) => n + 1);
  };
  return (
    <Page title="Human approvals" hint="What an agent asked for that waits for a person.">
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
              <Empty>Nothing is waiting.</Empty>
            )
          }
        </Loading>
      </Section>
      <Section title="How it works">
        <Card>
          <CardContent>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
              {HOW_IT_WORKS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </Section>
      {waits.length || runs.length ? (
        <>
          <div className="grid items-start gap-6 @min-[49rem]/main:grid-cols-2">
            {waits.length ? (
              <Section title="Waits for a person">
                <Marked groups={waits} mark="waits" />
              </Section>
            ) : null}
            {runs.length ? (
              <Section title="Runs without asking">
                <Marked groups={runs} mark="runs" />
              </Section>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Each agent&apos;s approval policy changes what waits. It is on the agent&apos;s card:{" "}
            <Link className="underline underline-offset-4" to="/agents">
              Agents
            </Link>
            .
          </p>
        </>
      ) : null}
      <Section title="Decided">
        <Decided labels={labels} again={again} />
      </Section>
      <Section title="Ran without asking">
        <Decided labels={labels} again={again} unasked />
      </Section>
    </Page>
  );
}
