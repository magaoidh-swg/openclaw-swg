import type { ReactNode } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GameEvent, Story, ToolCall } from "@/lib/api";
import { ago, eventText, pretty, when } from "@/lib/format";
import type { Loaded } from "@/lib/live";

export function Page({ title, hint, actions, children }: { title: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** Shows a loading or error line until there is data. */
export function Loading<T>({ of, children }: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  if (of.data !== undefined) return <>{children(of.data)}</>;
  if (of.error) return <p className="text-sm text-destructive">Could not load: {of.error}</p>;
  return <p className="text-sm text-muted-foreground">Loading…</p>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{children}</p>;

export const PlayerLink = ({ player }: { player?: string }) =>
  player ? (
    <Link className="text-primary underline-offset-4 hover:underline" to={`/characters/${encodeURIComponent(player)}`}>
      {player}
    </Link>
  ) : null;

/** Who made a call: the agent by its name when it came with an agent's token, then the mode, then the client's own name. */
export const Who = ({ of }: { of: { role: string; client?: string; agent?: string; agentName?: string } }) => (
  <span className="inline-flex flex-wrap items-center gap-1">
    {of.agent ? (
      <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/activity?agent=${of.agent}`} title={`The agent ${of.agent}: everything it did`}>
        {of.agentName ?? of.agent}
      </Link>
    ) : null}
    <Badge variant="outline">{of.role}</Badge>
    {of.client ? <span className="text-muted-foreground">{of.client}</span> : null}
  </span>
);

export const StateBadge = ({ state }: { state: string }) => (
  <Badge variant={state === "failed" || state === "cancelled" ? "destructive" : state === "open" || state === "ok" || state === "active" || state === "approved" || state === "running" ? "default" : "secondary"}>{state}</Badge>
);

const Code = ({ children }: { children: string }) => <pre className="max-h-80 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words">{children}</pre>;

export function Expand({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="cursor-pointer text-muted-foreground marker:text-muted-foreground">{summary}</summary>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </details>
  );
}

/** open, or how a closed story ended. */
export const storyState = (s: Story) => (s.status === "open" ? "open" : (s.result ?? "closed"));

export function StoriesTable({ stories, empty = "No stories." }: { stories: Story[]; empty?: string }) {
  if (!stories.length) return <Empty>{empty}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Story</TableHead>
            <TableHead />
            <TableHead>For</TableHead>
            <TableHead>Notes</TableHead>
            <TableHead>Opened</TableHead>
            <TableHead>Last activity</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stories.map((s) => (
            <TableRow key={s.id}>
              <TableCell>
                <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/stories/${s.id}`}>
                  {s.title}
                </Link>
              </TableCell>
              <TableCell>
                <span className="inline-flex gap-1">
                  <StateBadge state={storyState(s)} />
                  {s.archived ? <Badge variant="outline">archived</Badge> : null}
                </span>
              </TableCell>
              <TableCell>
                <PlayerLink player={s.player} />
              </TableCell>
              <TableCell>{s.notes ?? ""}</TableCell>
              <TableCell className="text-muted-foreground tabular-nums">{when(s.created)}</TableCell>
              <TableCell className="text-muted-foreground" title={s.lastNote ?? s.updated}>
                {ago(s.lastNote ?? s.updated)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function CallsTable({ calls, empty = "No tool calls yet." }: { calls: ToolCall[]; empty?: string }) {
  if (!calls.length) return <Empty>{empty}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Who</TableHead>
            <TableHead>Tool</TableHead>
            <TableHead />
            <TableHead>ms</TableHead>
            <TableHead>For</TableHead>
            <TableHead className="w-2/5">Call</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {calls.map((c, i) => (
            <TableRow key={`${c.ts}-${i}`} className="align-top">
              <TableCell className="text-muted-foreground tabular-nums whitespace-nowrap" title={c.ts}>
                {when(c.ts)}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Who of={c} />
              </TableCell>
              <TableCell className="font-mono text-xs">{c.tool}</TableCell>
              <TableCell>
                <StateBadge state={c.isError ? "failed" : "ok"} />
              </TableCell>
              <TableCell className="tabular-nums">{c.ms}</TableCell>
              <TableCell className="whitespace-normal">
                <PlayerLink player={c.player} />
                {c.story ? (
                  <>
                    {c.player ? " · " : ""}
                    <Link className="text-primary underline-offset-4 hover:underline" to={`/stories/${c.story}`}>
                      {c.story}
                    </Link>
                  </>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Expand summary={<span className="font-mono text-xs break-all">{c.args.length > 90 ? `${c.args.slice(0, 90)}…` : c.args}</span>}>
                  <Code>{pretty(c.args)}</Code>
                  <Code>{c.result}</Code>
                </Expand>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function EventsTable({ events, empty = "No game events yet." }: { events: GameEvent[]; empty?: string }) {
  if (!events.length) return <Empty>{empty}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Character</TableHead>
            <TableHead>Scene</TableHead>
            <TableHead className="w-1/2">What</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((e) => (
            <TableRow key={e.n} className="align-top">
              <TableCell className="text-muted-foreground tabular-nums whitespace-nowrap" title={e.ts}>
                {when(e.ts)}
              </TableCell>
              <TableCell>
                <Badge variant="outline">{e.type}</Badge>
              </TableCell>
              <TableCell>
                <PlayerLink player={e.player} />
              </TableCell>
              <TableCell>{e.scene ?? ""}</TableCell>
              <TableCell className="whitespace-normal">
                <Expand summary={eventText(e.raw, Boolean(e.scene)).slice(0, 160)}>
                  <Code>{pretty(e.raw)}</Code>
                </Expand>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export { Code };
