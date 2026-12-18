// The read pages: Now, Stories, one story, Characters, one character, Activity, Events.
import { BUILDER_TONE, bridgeWords, builderWords } from "@/lib/login";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { countLine } from "@/lib/modes";
import type { ModeList } from "@/lib/api";
import { Link, useParams, useSearchParams } from "react-router";
import { CallsTable, Empty, EventsTable, Expand, Code, Loading, Page, PlayerLink, Section, StateBadge, StoriesTable, storyState } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, studio, type AgentList, type Character, type FailingJob, type GameEvent, type Overview, type Participation, type Payout, type Story, type StoryNote, type StoryRun, type ToolCall } from "@/lib/api";
import { ago, eventText, pretty, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { stepWaits } from "@/lib/zones";
import { useHas } from "@/lib/server";
import { useWaitingApprovals } from "./approvals";
import { waitingNamesText } from "@/lib/names";
import { roleWord, teamAddress } from "@/lib/team";
import { CharacterActions, StopSwitch, StoryActions } from "@/pages/operate";
import { ScheduleLine } from "@/components/arc-schedule";
import { FeedbackBox } from "@/components/feedback";
import { BudgetCard, GiftsTable } from "@/pages/given";
import { ConversationsSection } from "./conversations";
import { PlayersSection } from "./players";
import type { BudgetLeft, Gift } from "@/lib/api";

const Stat = ({ value, label }: { value: number; label: string }) => (
  <Card>
    <CardHeader>
      <CardDescription>{label}</CardDescription>
      <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
    </CardHeader>
  </Card>
);

const JOB_WORDS: Record<string, string> = { chat: "Studio chat", story: "Writing a story", arc: "Writing an arc", voice: "A character answering a player" };

/** What needs a person's eye: a job whose model keeps failing, a character that has said all it may this hour. */
/** A line for each mode that acts alone, and a warning with Resume for each whose autonomy is paused. */
function AutonomyLines({ list, onSaved }: { list?: ModeList; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const shown = (list?.modes ?? []).filter((m) => m.autonomy && (m.policy === "autonomous" || m.autonomy.paused));
  if (!shown.length) return null;
  const resume = async (name: string, title: string) => {
    setBusy(true);
    try {
      await api.saveMode(name, { paused: false });
      toast.success(`${title} acts alone inside its list again.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    onSaved();
  };
  return (
    <div className="flex flex-col gap-2">
      {shown.map((m) =>
        m.autonomy?.paused ? (
          <div key={m.name} role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
            <span>
              <span className="font-medium">{m.title}</span>: what it may do alone is paused since {when(m.autonomy.paused.at)}, by {m.autonomy.paused.by}
              {m.autonomy.paused.why ? `: ${m.autonomy.paused.why}` : ""}. It asks you for everything risky until it is resumed.
            </span>
            {list?.actions ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void resume(m.name, m.title)}>
                Resume
              </Button>
            ) : null}
          </div>
        ) : (
          <p key={m.name} className="text-sm text-muted-foreground">
            <Link className="font-medium text-foreground underline-offset-4 hover:underline" to={teamAddress("modes", m.name)}>
              {m.title}
            </Link>{" "}
            acts alone inside its list: {(m.autonomy?.counts ?? []).map(countLine).join("; ")}. What it did is on the{" "}
            <Link className="underline-offset-4 hover:underline" to="/approvals">
              Approvals page
            </Link>
            .
          </p>
        ),
      )}
    </div>
  );
}

function Warnings({ failing, ceilings, waiting }: { failing: FailingJob[]; ceilings: NonNullable<Overview["voiceCeilings"]>; waiting?: string }) {
  if (!failing.length && !ceilings.length && !waiting) return null;
  return (
    <Card className="border-amber-500/60" role="alert">
      <CardHeader>
        <CardTitle className="text-base">Needs a look</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {waiting ? (
          // names kept from before every name was answered here (issue #229): nothing answers them until a person saves each
          <p>
            {waiting}{" "}
            <Link className="underline underline-offset-4" to="/agents">
              Names
            </Link>
          </p>
        ) : null}
        {failing.map((f) => (
          <p key={`job-${f.job}`}>
            <span className="font-medium">{JOB_WORDS[f.job] ?? f.job}</span> has failed {f.failures} times in a row since {when(f.since)} (<span className="font-mono text-xs">{f.error}</span>). See <Link className="underline underline-offset-4" to="/usage">Model use</Link>, and try its
            model on the <Link className="underline underline-offset-4" to="/settings">Settings page</Link>.
          </p>
        ))}
        {ceilings.map((c) => (
          <p key={`voice-${c.scene}`}>
            <span className="font-medium">{c.character ?? "A character that answers by itself"}</span> reached its hourly ceiling at {when(c.ts)} and says nothing more until the hour is over (<Link className="underline underline-offset-4" to={`/events?scene=${c.scene}`}>what it heard</Link>
            ). The ceiling keeps a crowd from spending without end; if one character is that busy, consider a second one.
          </p>
        ))}
      </CardContent>
    </Card>
  );
}

/** What waits for a person (#329): approvals and open tickets, each a link; nothing when nothing waits. */
function WaitsForYou() {
  const there = useHas();
  const waiting = useWaitingApprovals();
  const tickets = useLoad(() => (there("tickets") ? api.tickets("open").catch(() => undefined) : Promise.resolve(undefined)), [there("tickets")]);
  const open = tickets.data?.tickets.length ?? 0;
  if (!waiting && !open) return null;
  return (
    <div className="flex flex-wrap gap-3" role="status">
      {waiting ? (
        <Link to="/approvals" className="rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-sm font-medium">
          {waiting === 1 ? "1 approval waits for you" : `${waiting} approvals wait for you`}
        </Link>
      ) : null}
      {open ? (
        <Link to="/tickets" className="rounded-lg border px-3 py-2 text-sm font-medium">
          {open === 1 ? "1 open ticket" : `${open} open tickets`}
        </Link>
      ) : null}
    </div>
  );
}

export function NowPage() {
  // What this server has: a section for something it does not have is left out, and not asked for.
  const there = useHas();
  const overview = useLoad(() => api.get<Overview>("overview"), []);
  // The studio may not be running: then there is nothing to warn about from it, and nothing is shown.
  const failing = useLoad(() => (there("usage") ? studio.failing().catch(() => [] as FailingJob[]) : Promise.resolve([] as FailingJob[])), [there("usage")]);
  const stories = useLoad(() => (there("stories") ? api.get<Story[]>("stories?status=open") : Promise.resolve([] as Story[])), [there("stories")]);
  const calls = useLoad(() => api.get<ToolCall[]>("calls?limit=15"), []);
  const events = useLoad(() => (there("events") ? api.get<GameEvent[]>("events?limit=15") : Promise.resolve([] as GameEvent[])), [there("events")]);
  const modes = useLoad(() => (there("modes") ? api.modes() : Promise.resolve(undefined)), [there("modes")]);
  const names = useLoad(() => (there("names") ? api.names().catch(() => undefined) : Promise.resolve(undefined)), [there("names")]);
  return (
    <Page title="Home" hint="What the game master is doing on this server now, and what waits for you: approvals and open tickets first, then the last day in numbers, the server and the game, and the latest activity.">
      <WaitsForYou />
      <Loading of={overview}>
        {(o) => (
          <>
            <Warnings failing={failing.data ?? []} ceilings={o.voiceCeilings ?? []} waiting={waitingNamesText(names.data?.names ?? [])} />
            <AutonomyLines list={modes.data} onSaved={() => modes.reload()} />
            {there("arcs") ? <ScheduleLine /> : null}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {there("stories") ? <Stat value={o.last24h.openStories} label="open stories" /> : null}
              <Stat value={o.last24h.calls} label="tool calls, 24 h" />
              <Stat value={o.last24h.failedCalls} label="failed or refused, 24 h" />
              {there("events") ? <Stat value={o.last24h.events} label="game events, 24 h" /> : null}
              {there("tells") ? (
                <Link to="/tells" title="Every tell a player sent to one of this server's names">
                  <Stat value={o.last24h.tells ?? 0} label="tells from players, 24 h" />
                </Link>
              ) : null}
              {there("turns") && (o.last24h.turnsRunning ?? 0) > 0 ? (
                <Link to="/turns?state=running" title="Answers this application's agent is giving now: stop one on the Turns page">
                  <Stat value={o.last24h.turnsRunning ?? 0} label="turns running now" />
                </Link>
              ) : null}
            </div>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Server</CardTitle>
                <CardDescription>swg-gamemaster {o.version}, and the game it works in.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm">
                {bridgeWords(o.bridge)?.lacks.length ? (
                  <div className="text-amber-600 dark:text-amber-400">
                    Not in this game: {bridgeWords(o.bridge)?.lacks.join("; ")}. The game&apos;s scripts for the game master (bridge {bridgeWords(o.bridge)?.needs}) have {bridgeWords(o.bridge)?.lacks.length === 1 ? "it" : "them"}: update them, and until then the pages and
                    tools that need them say so.
                  </div>
                ) : null}
                {bridgeWords(o.bridge)?.scripts ? (
                  <div className={bridgeWords(o.bridge)?.scripts?.detached ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400"}>{bridgeWords(o.bridge)?.scripts?.text}.</div>
                ) : null}
                {builderWords(o.bridge) ? (
                  <div className={BUILDER_TONE[builderWords(o.bridge)?.level ?? "unknown"]} role={builderWords(o.bridge)?.level === "credits" || builderWords(o.bridge)?.level === "on" ? "alert" : undefined}>
                    {builderWords(o.bridge)?.text}.
                  </div>
                ) : null}
                {o.online ? <Code>{o.online}</Code> : null}
                {o.error ? <div className="text-muted-foreground">Server details unavailable: {o.error}</div> : null}
                <Expand summary="Details, for whoever runs it">
                  <div className="flex flex-col gap-1 text-muted-foreground">
                    <span>
                      {o.tools} tools for this game ({o.driver}); its own database: {o.store.kind} ({o.store.where}), version {o.store.schema}.
                    </span>
                    {there("modes") && there("agents") ? (
                      <span>
                        Keys set in the server&apos;s configuration: {["developer", ...(o.roles ?? [])].map((r) => roleWord(r)).join(", ")}. Each agent&apos;s switch and keys are on the{" "}
                        <Link className="underline-offset-4 hover:underline" to="/agents">
                          Agents page
                        </Link>
                        .
                      </span>
                    ) : null}
                    {bridgeWords(o.bridge) ? <span>The game&apos;s scripts for the game master (the GM bridge): {bridgeWords(o.bridge)?.text}.</span> : null}
                  </div>
                </Expand>
              </CardContent>
            </Card>
          </>
        )}
      </Loading>
      {there("stories") ? (
        <Section title="Stories in play">
          <Loading of={stories}>{(s) => <StoriesTable stories={s} empty="No open stories." />}</Loading>
        </Section>
      ) : null}
      <StopSwitch />
      <Section title="Latest agent activity">
        <Loading of={calls}>{(c) => <CallsTable calls={c} />}</Loading>
      </Section>
      {there("events") ? (
        <Section title="Latest from the game log">
          <Loading of={events}>{(e) => <EventsTable events={e} />}</Loading>
        </Section>
      ) : null}
    </Page>
  );
}

export function StoriesPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "open";
  const stories = useLoad(() => api.get<Story[]>(status === "archived" ? "stories?archived=only" : `stories?status=${status}`), [status]);
  return (
    <Page
      title="Stories in play"
      hint="One character's story as it is being played: the game master's plan for them, and what has happened so far. A playable story from the lore shows here once it is started for a character; so does a story an agent begins for a player."
      actions={
        <Select value={status} onValueChange={(v) => setParams({ status: v })}>
          <SelectTrigger className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>
      }
    >
      <Loading of={stories}>{(s) => <StoriesTable stories={s} />}</Loading>
    </Page>
  );
}

interface StoryDetail {
  story: Story;
  run?: StoryRun;
  notes: StoryNote[];
  calls: ToolCall[];
  events: GameEvent[];
}

export function StoryPage() {
  const { id = "" } = useParams();
  const detail = useLoad(() => api.get<StoryDetail>(`stories/${id}`), [id]);
  return (
    <Loading of={detail}>
      {(d) => {
        const items = [
          ...d.notes.map((n) => ({ ts: n.ts, kind: n.kind, body: <span className="whitespace-pre-wrap">{n.text}</span> })),
          ...d.calls.map((c) => ({
            ts: c.ts,
            kind: "call",
            body: (
              <Expand
                summary={
                  <span className="inline-flex items-center gap-2">
                    <span className="font-mono text-xs">{c.tool}</span>
                    <Badge variant="outline">{c.role}</Badge>
                    <StateBadge state={c.isError ? "failed" : "ok"} />
                  </span>
                }
              >
                <Code>{pretty(c.args)}</Code>
                <Code>{c.result}</Code>
              </Expand>
            ),
          })),
          ...d.events.map((e) => ({ ts: e.ts, kind: e.type, body: <span>{eventText(e.raw, Boolean(e.scene))}</span> })),
        ].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
        return (
          <Page
            title={
              <span className="inline-flex items-center gap-2">
                {d.story.title} <StateBadge state={storyState(d.story)} />
                {d.story.archived ? <Badge variant="outline">archived</Badge> : null}
              </span>
            }
            hint={
              <>
                For <PlayerLink player={d.story.player} /> · opened {when(d.story.created)} · last activity {ago(d.story.updated)} · <span className="font-mono text-xs">{d.story.id}</span>
              </>
            }
          >
            {d.run ? (
              <Section title="Run by the server">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {d.run.state === "running"
                        ? `Quest ${d.run.quest} of ${d.run.quests}${d.run.questTitle ? `: ${d.run.questTitle}` : ""}`
                        : d.run.state === "done"
                          ? "Played to the end"
                          : "Abandoned by the player"}
                    </CardTitle>
                    <CardDescription>
                      From <Link to={`/lore/${d.run.content}`}>{d.run.content}</Link>, version {d.run.version}. The server places what each step needs and completes it by rule; the in-game agent only answers when the player speaks to a character.
                    </CardDescription>
                  </CardHeader>
                  {d.run.state === "running" ? (
                    <CardContent className="flex flex-col gap-2 text-sm">
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-primary" style={{ width: `${d.run.steps ? Math.round((Math.max(0, d.run.step - 1) / d.run.steps) * 100) : 0}%` }} />
                      </div>
                      <p>
                        Step {d.run.step} of {d.run.steps}
                        {d.run.stepTitle ? `: ${d.run.stepTitle}` : ""} <Badge variant="secondary">{d.run.stepKind}</Badge>
                        {d.run.onTheWay ? " The player is on the way there." : ""}
                        {d.run.question === "open" ? " The question is open in a window." : d.run.question === "closed" ? " The player closed the window without an answer: it is asked again when they next arrive or speak." : ""}
                        {d.run.branch ? ` On the branch they chose: "${d.run.branch}".` : ""}
                        {d.run.scene ? (d.run.scene.played ? ` The scene has been played; ${d.run.scene.toDefeat} still to defeat.` : " The scene is being played.") : ""}
                      </p>
                      {d.run.waiting ? (
                        <p>
                          <Badge variant="secondary">waiting for {d.run.waiting.zone}</Badge> {stepWaits(d.run.waiting)} <Link to="/world">Zones</Link>
                        </p>
                      ) : null}
                    </CardContent>
                  ) : null}
                </Card>
              </Section>
            ) : null}
            <Section title="Brief">
              <Card>
                <CardContent className="text-sm whitespace-pre-wrap">{d.story.brief}</CardContent>
              </Card>
            </Section>
            <Section title="What you can do">
              <StoryActions story={d.story} onChanged={detail.reload} />
            </Section>
            <Section title="Your feedback">
              <FeedbackBox kind="story" subject={d.story.id} />
            </Section>
            <Section title={`Timeline (${items.length})`}>
              {items.length ? (
                <Card>
                  <CardContent className="flex flex-col divide-y">
                    {items.map((item, i) => (
                      <div key={`${item.ts}-${i}`} className="grid gap-1 py-2 text-sm md:grid-cols-[11rem_6rem_1fr] md:gap-3">
                        <span className="text-muted-foreground tabular-nums" title={item.ts}>
                          {when(item.ts)}
                        </span>
                        <span>
                          <Badge variant="secondary">{item.kind}</Badge>
                        </span>
                        <div className="min-w-0">{item.body}</div>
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

export function CharactersPage() {
  const there = useHas();
  const characters = useLoad(() => api.get<Character[]>("characters"), []);
  return (
    <Page title="Characters" hint="Characters the game master has dealt with: named in a story, a tool call or a game event.">
      <Loading of={characters}>
        {(rows) =>
          rows.length ? (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Character</TableHead>
                    <TableHead>Stories</TableHead>
                    <TableHead>Tool calls</TableHead>
                    <TableHead>Game events</TableHead>
                    <TableHead>Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((c) => (
                    <TableRow key={c.player}>
                      <TableCell>
                        <PlayerLink player={c.player} />
                      </TableCell>
                      <TableCell>
                        {c.stories}
                        {c.openStories ? ` (${c.openStories} open)` : ""}
                      </TableCell>
                      <TableCell>{c.calls}</TableCell>
                      <TableCell>{c.events}</TableCell>
                      <TableCell className="text-muted-foreground" title={c.lastSeen}>
                        {ago(c.lastSeen)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty>No characters yet.</Empty>
          )
        }
      </Loading>
      {/* what the names answered here remember about each character (#329: it was on the Memory page) */}
      {there("studio") ? <PlayersSection /> : null}
    </Page>
  );
}

/** The arcs a character took part in: one line per arc and phase, with what they counted and whether they were paid. */
function ArcsOf({ ledger, payouts }: { ledger: Participation[]; payouts: Payout[] }) {
  const rows = new Map<string, { arc: string; phase: number; amount: number }>();
  for (const l of ledger) {
    const key = `${l.arc} ${l.phase}`;
    const row = rows.get(key) ?? { arc: l.arc, phase: l.phase, amount: 0 };
    row.amount += l.amount;
    rows.set(key, row);
  }
  if (!rows.size) return <Empty>This character has not taken part in an arc.</Empty>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Arc</TableHead>
          <TableHead>Phase</TableHead>
          <TableHead>What</TableHead>
          <TableHead>Payout</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...rows.values()].map((r) => {
          const pay = payouts.find((x) => x.arc === r.arc && x.phase === r.phase);
          return (
            <TableRow key={`${r.arc} ${r.phase}`}>
              <TableCell>
                <Link to={`/arcs/${r.arc}`}>{r.arc}</Link>
              </TableCell>
              <TableCell className="tabular-nums">{r.phase + 1}</TableCell>
              <TableCell>{r.amount ? `counted ${r.amount}` : "took part"}</TableCell>
              <TableCell>{pay ? (pay.paid ? `${when(pay.paid)}: ${pay.result ?? ""}` : "at their next login") : <span className="text-muted-foreground">none</span>}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function CharacterPage() {
  const there = useHas();
  const { name = "" } = useParams();
  const detail = useLoad(() => api.get<{ player: string; stories: Story[]; calls: ToolCall[]; events: GameEvent[]; ledger?: Participation[]; payouts?: Payout[]; given?: Gift[]; budget?: BudgetLeft }>(`characters/${encodeURIComponent(name)}`), [name]);
  return (
    <Loading of={detail}>
      {(d) => (
        <Page title={d.player} hint={<Link to="/characters">All characters</Link>}>
          <Section title="Ask the game">
            <CharacterActions player={d.player} />
          </Section>
          {there("stories") ? (
            <Section title="Stories">
              <StoriesTable stories={d.stories} />
            </Section>
          ) : null}
          <PlayersSection player={d.player} />
          <ConversationsSection player={d.player} />
          {there("arcs") ? (
            <Section title="Arcs they took part in">
              <ArcsOf ledger={d.ledger ?? []} payouts={d.payouts ?? []} />
            </Section>
          ) : null}
          <Section title="What they were given">
            {d.budget ? (
              <BudgetCard
                title="Today's budget for this character"
                of={d.budget}
                hint="Grants, quest rewards (from the moment a quest is written) and arc payouts, in credits' worth. An agent's gift beyond what is left waits on the Approvals page; yours runs and is counted. A day is a UTC day."
              />
            ) : null}
            <GiftsTable gifts={d.given ?? []} character={false} empty="The game master has given this character nothing." />
          </Section>
          <Section title="What the game master did for this character">
            <CallsTable calls={d.calls} />
          </Section>
          <Section title="What the game reported">
            <EventsTable events={d.events} />
          </Section>
        </Page>
      )}
    </Loading>
  );
}

function Filter({ name, placeholder, params, setParams }: { name: string; placeholder: string; params: URLSearchParams; setParams: (p: URLSearchParams) => void }) {
  const [value, setValue] = useState(params.get(name) ?? "");
  const apply = () => {
    const next = new URLSearchParams(params);
    if (value.trim()) next.set(name, value.trim());
    else next.delete(name);
    setParams(next);
  };
  return <Input className="w-44" placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === "Enter" && apply()} />;
}

export function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const query = new URLSearchParams(params);
  query.set("limit", "200");
  const calls = useLoad(() => api.get<ToolCall[]>(`calls?${query}`), [params.toString()]);
  const agents = useLoad(() => api.agents().catch(() => ({ actions: false, agents: [], fixed: [] }) as AgentList), []);
  const agent = params.get("agent") ?? "";
  return (
    <Page title="Agent activity" hint="Every tool call, newest first: an agent's, a program's with a key, or a person's in this application (shown as a person here). Who made it, what was asked and what came back. Filter by agent, or to the calls that failed or were refused.">
      <div className="flex flex-wrap items-center gap-2">
        {agents.data?.agents.length || agent ? (
          <Select
            value={agent || "all"}
            onValueChange={(v) => {
              const next = new URLSearchParams(params);
              if (v === "all") next.delete("agent");
              else next.set("agent", v);
              setParams(next);
            }}
          >
            <SelectTrigger className="w-56" aria-label="Agent">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every agent</SelectItem>
              {(agents.data?.agents ?? []).map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                  {a.revoked ? " (withdrawn)" : ""}
                </SelectItem>
              ))}
              {agent && !agents.data?.agents.some((a) => a.id === agent) ? <SelectItem value={agent}>{agent}</SelectItem> : null}
            </SelectContent>
          </Select>
        ) : null}
        <Filter name="tool" placeholder="tool, e.g. actor" params={params} setParams={setParams} />
        <Filter name="role" placeholder="role" params={params} setParams={setParams} />
        <Filter name="player" placeholder="character" params={params} setParams={setParams} />
        <Filter name="story" placeholder="story id" params={params} setParams={setParams} />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={params.get("errors") === "1"}
            onChange={(e) => {
              const next = new URLSearchParams(params);
              if (e.target.checked) next.set("errors", "1");
              else next.delete("errors");
              setParams(next);
            }}
          />
          failed only
        </label>
      </div>
      <Loading of={calls}>{(c) => <CallsTable calls={c} empty="No calls match." />}</Loading>
    </Page>
  );
}

export function EventsPage() {
  const [params, setParams] = useSearchParams();
  const query = new URLSearchParams(params);
  query.set("limit", "300");
  const events = useLoad(() => api.get<GameEvent[]>(`events?${query}`), [params.toString()]);
  return (
    <Page title="Game log" hint="What the game server reported: logins, finished quests, results of calls, what a scene's characters heard and said. Not the server events you plan: those are written in the lore.">
      <div className="flex flex-wrap items-center gap-2">
        <Filter name="type" placeholder="type: login, scene, result" params={params} setParams={setParams} />
        <Filter name="player" placeholder="character" params={params} setParams={setParams} />
        <Filter name="scene" placeholder="scene id" params={params} setParams={setParams} />
      </div>
      <Loading of={events}>{(e) => <EventsTable events={e} empty="No events match." />}</Loading>
    </Page>
  );
}
