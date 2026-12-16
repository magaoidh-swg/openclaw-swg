// The parts of a support ticket that two pages show: a call's arguments as lines to read, what
// was verified with the calls that were read, and a plan's calls. Used by the Approvals page
// (a plan is one approval) and by a ticket's own page.
import type { ReactNode } from "react";
import { Code, Expand, PlayerLink } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import type { PlannedCall, ReadCall, TicketEntry } from "@/lib/api";
import { when } from "@/lib/format";
import { argLines, argSummary } from "@/lib/readable";

/** A call's arguments as lines to read. */
export function Arguments({ args }: { args: unknown }) {
  const lines = argLines(args);
  const player = lines.find((l) => l.depth === 0 && l.label === "player")?.value;
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {lines.map((l, i) => (
        <div key={i} className="contents">
          <dt className="text-muted-foreground" style={{ paddingLeft: `${l.depth * 1.25}rem` }}>
            {l.label}
          </dt>
          <dd className="break-words whitespace-pre-wrap">{l.depth === 0 && l.label === "player" && player ? <PlayerLink player={player} /> : (l.value ?? "")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the agent found by reading, each with the calls it read with. */
export function Verified({ entries, empty }: { entries: TicketEntry[]; empty: string }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-col gap-3">
      {entries.map((e) => {
        const reads = (e.data.calls ?? []) as ReadCall[];
        return (
          <div key={e.n} className="flex flex-col gap-1 text-sm">
            <p className="whitespace-pre-wrap">
              {e.kind === "unverified" ? (
                <Badge variant="destructive" className="mr-2">
                  not verified
                </Badge>
              ) : null}
              {e.text}
            </p>
            <p className="text-xs text-muted-foreground" title={e.ts}>
              {e.who} · {when(e.ts)} · {reads.length ? `${reads.length} read call${reads.length === 1 ? "" : "s"}` : "no read call"}
            </p>
            {reads.map((r, i) => (
              <Expand
                key={i}
                summary={
                  <span>
                    <span className="font-mono text-xs text-foreground">{r.tool}</span> <span className="break-all">{argSummary(r.args)}</span>
                    {r.ok ? null : (
                      <Badge variant="destructive" className="ml-2">
                        failed
                      </Badge>
                    )}
                  </span>
                }
              >
                <Code>{r.result}</Code>
              </Expand>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** A plan's calls, numbered, each with its arguments as lines. `standing` says where each one stands. */
export function PlanCalls({ calls, labels, standing }: { calls: PlannedCall[]; labels?: Map<string, string | undefined>; standing?: (index: number) => ReactNode }) {
  return (
    <ol className="flex flex-col gap-3">
      {calls.map((c, i) => (
        <li key={i} className="flex flex-col gap-1 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="tabular-nums text-muted-foreground">
              Call {i + 1} of {calls.length}
            </span>
            <span className="font-medium">{labels?.get(c.tool) ?? c.tool}</span>
            <span className="font-mono text-xs text-muted-foreground">{c.tool}</span>
            {standing?.(i)}
          </div>
          <Arguments args={c.args} />
        </li>
      ))}
    </ol>
  );
}
