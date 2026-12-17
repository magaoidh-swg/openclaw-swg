import type { ReactNode } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GameEvent, Story, ToolCall } from "@/lib/api";
import { ago, eventText, pretty, when } from "@/lib/format";
import type { Loaded } from "@/lib/live";
import { argLines, argSummary } from "@/lib/readable";
import { roleWord } from "@/lib/team";

/** The programs that are this application itself: its pages and the Studio's runner. Their name says nothing to a person. */
const OWN_CLIENTS = ["web", "swg-gamemaster-studio"];

/** Who made a call when no agent's key named one: a person in this application, the application's own work, else the role. */
const whoWord = (role: string): string => (role === "operator" ? "a person here" : role === "service" ? "this application" : roleWord(role));

/** A call's arguments as lines to read (principle 10: no page shows JSON). */
function ArgList({ args }: { args: string }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {argLines(args).map((l, i) => (
        <div key={i} className="contents">
          <dt className="text-muted-foreground" style={{ paddingLeft: `${l.depth}rem` }}>
            {l.label}
          </dt>
          <dd className="break-words">{l.value ?? ""}</dd>
        </div>
      ))}
    </dl>
  );
}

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

/**
 * Who made a call (#330): the agent by its name when it came with an agent's key, else its role in the pages' words; a
 * person in this application is "a person here". The program's own name shows only for a program outside this application.
 */
export const Who = ({ of }: { of: { role: string; client?: string; agent?: string; agentName?: string } }) => {
  const word = whoWord(of.role);
  const outside = of.client && !OWN_CLIENTS.includes(of.client) ? of.client : undefined;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {of.agent ? (
        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/activity?agent=${of.agent}`} title="Everything it did">
          {of.agentName ?? of.agent}
        </Link>
      ) : null}
      {!of.agent || word.toLowerCase() !== (of.agentName ?? "").toLowerCase() ? <Badge variant="outline">{word}</Badge> : null}
      {outside ? (
        <span className="text-muted-foreground" title="The name the program gave itself">
          {outside}
        </span>
      ) : null}
    </span>
  );
};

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

/** How long a call took, as a person reads it: 8 ms, 0.7 s, 6.5 s. */
const took = (ms: number) => (ms < 100 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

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
            <TableHead>Result</TableHead>
            <TableHead>Took</TableHead>
            <TableHead>For</TableHead>
            <TableHead className="w-2/5">What was asked</TableHead>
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
              <TableCell className="tabular-nums whitespace-nowrap">{took(c.ms)}</TableCell>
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
                <Expand summary={<span className="text-xs break-words">{argSummary(c.args, 90)}</span>}>
                  <ArgList args={c.args} />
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
