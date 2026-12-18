// Given: everything the game master gave or promised, by day, by agent and by character, and how
// the budgets stand. Also the two pieces other pages show: a budget's bar and a table of gifts.
import { Link, useSearchParams } from "react-router";
import { DataTable, type Column } from "@/components/data-table";
import { serveOf, type Serve } from "@/lib/serve";
import { Empty, Loading, Page, PlayerLink, Section, Who } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type BudgetLeft, type Gift, type Given } from "@/lib/api";
import { giftText, num, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { SERVED } from "@/lib/served";
import type { TableFilter } from "@/lib/table";
import { cn } from "@/lib/utils";
import { roleWord } from "@/lib/team";

/** How much of a budget is used: a bar, and the numbers in words. */
export function BudgetBar({ label, spent, budget, hint }: { label: string; spent: number; budget: number; hint?: string }) {
  const part = budget > 0 ? Math.min(1, spent / budget) : 1;
  const over = spent > budget;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {num(spent)} of {num(budget)} credits · {over ? <span className="text-destructive">{num(spent - budget)} over</span> : `${num(budget - spent)} left`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${Math.round(part * 100)}% of the budget used`}>
        <div className={cn("h-full", over ? "bg-destructive" : part > 0.8 ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.round(part * 100)}%` }} />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** A budget as other pages show it: one card. */
export function BudgetCard({ title, of, hint }: { title: string; of: BudgetLeft; hint: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <BudgetBar label={title} spent={of.spent} budget={of.budget} hint={hint} />
      </CardContent>
    </Card>
  );
}

/** Where a gift came from, with a link to it: the story, the arc, the approval. */
function Source({ g }: { g: Gift }) {
  const link = "text-primary underline-offset-4 hover:underline";
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span>{sourceWord(g)}</span>
      {g.text ? <span className="text-muted-foreground">{g.source === "quest" ? `"${g.text}"` : g.text}</span> : null}
      {g.arc && g.source === "event" ? (
        <Link className={link} to={`/lore/${g.arc}`}>
          {g.arc}
        </Link>
      ) : g.arc ? (
        <Link className={link} to={`/arcs/${g.arc}`}>
          {g.arc}
        </Link>
      ) : null}
      {g.story ? (
        <Link className={link} to={`/stories/${g.story}`}>
          {g.story}
        </Link>
      ) : null}
      {g.approval !== undefined ? (
        <Link className={link} to="/approvals" title={`Released by approval ${g.approval}${g.person ? `, approved by ${g.person}` : ""}`}>
          approval {g.approval}
        </Link>
      ) : g.person ? (
        <span className="text-muted-foreground">by {g.person}, a person</span>
      ) : null}
    </span>
  );
}

const sourceWordOf = (source: string) => (source === "arc" ? "arc payout" : source === "quest" ? "quest reward" : source === "event" ? "event attendance" : "grant");
const sourceWord = (g: Gift) => sourceWordOf(g.source);

const stateWordOf = (state: string) => (state === "given" ? "given" : state === "promised" ? "promised" : "not paid");
const stateWord = (g: Gift) => stateWordOf(g.state);

const GIFT_COLUMNS: Column<Gift>[] = [
  { id: "when", head: "When", sort: (g) => g.ts, first: "desc", className: "text-muted-foreground tabular-nums whitespace-nowrap", cell: (g) => <span title={g.ts}>{when(g.ts)}</span> },
  { id: "to", head: "To", sort: (g) => g.player, cell: (g) => <PlayerLink player={g.player} /> },
  {
    id: "what",
    head: "What",
    className: "whitespace-normal",
    cell: (g) => (
      <>
        {giftText(g)}
        {g.state !== "given" ? (
          <Badge variant="outline" className="ml-2 no-underline" title={g.state === "promised" ? "The reward of a quest that is in their journal and not finished. It counts against the budgets already." : "Never paid: the quest was abandoned, or the game refused it. It does not count."}>
            {stateWord(g)}
          </Badge>
        ) : null}
      </>
    ),
  },
  { id: "worth", head: "Worth", sort: (g) => g.value, first: "desc", headClassName: "text-right", className: "text-right tabular-nums", cell: (g) => num(g.value) },
  { id: "by", head: "By", className: "whitespace-normal", cell: (g) => <Who of={g} /> },
  { id: "from", head: "From", headClassName: "w-2/5", className: "whitespace-normal", cell: (g) => <Source g={g} /> },
];

const GIFT_FILTERS: TableFilter<Gift>[] = [
  { id: "from", label: "From", value: sourceWord },
  { id: "is", label: "State", value: stateWord },
];

/** The gifts' selects as the service takes them (#455): where a gift came from, and how it stands. */
const GIFT_SERVED_FILTERS: TableFilter<Gift>[] = [
  { id: "source", label: "From", word: sourceWordOf },
  { id: "state", label: "State", word: stateWordOf },
];

const GIFT_FIND = "Character or gift, e.g. credits";
const dropped = (g: Gift) => (g.state === "dropped" ? "text-muted-foreground line-through decoration-muted-foreground/50" : undefined);

/** Gifts, newest first: `gifts` read whole inside another record, or `serve` for the Given page's own list, which the service pages. */
export function GiftsTable({ gifts = [], serve, empty = "Nothing was given.", character = true }: { gifts?: Gift[]; serve?: Serve<Gift>; empty?: string; character?: boolean }) {
  if (serve) return <DataTable serve={serve} rowKey={(g) => g.n} columns={GIFT_COLUMNS} rowClassName={dropped} filters={GIFT_SERVED_FILTERS} text find={GIFT_FIND} empty={empty} />;
  return (
    <DataTable
      rows={gifts}
      rowKey={(g) => g.n}
      columns={character ? GIFT_COLUMNS : GIFT_COLUMNS.filter((c) => c.id !== "to")}
      rowClassName={dropped}
      filters={GIFT_FILTERS}
      text={(g) => `${g.player} ${giftText(g)} ${g.text ?? ""} ${g.agentName ?? ""} ${g.story ?? ""} ${g.arc ?? ""}`}
      find={GIFT_FIND}
      empty={empty}
      inner
    />
  );
}

type Day = Given["totals"]["byDay"][number];

/** One bar per day: how much was given, against the largest day of the span. */
function Days({ days }: { days: Given["totals"]["byDay"] }) {
  const most = Math.max(1, ...days.map((d) => d.value));
  const columns: Column<Day>[] = [
    { id: "day", head: "Day (UTC)", sort: (d) => d.day, first: "desc", className: "tabular-nums", cell: (d) => d.day },
    { id: "value", head: "Credits' worth", sort: (d) => d.value, first: "desc", headClassName: "text-right", className: "text-right tabular-nums", cell: (d) => num(d.value) },
    { id: "count", head: "Gifts", sort: (d) => d.count, first: "desc", headClassName: "text-right", className: "text-right tabular-nums", cell: (d) => d.count },
    { id: "bar", head: "", headClassName: "w-1/2", className: "align-middle", cell: (d) => <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.round((d.value / most) * 100)}%` }} /> },
  ];
  return <DataTable rows={[...days].reverse()} rowKey={(d) => d.day} columns={columns} empty="Nothing was given in these days." inner />;
}

export function GivenPage() {
  const [params, setParams] = useSearchParams();
  const days = ["1", "7", "30", "90"].includes(params.get("days") ?? "") ? (params.get("days") as string) : "7";
  // the sums only: each gift is the list below, which the service pages
  const given = useLoad(() => api.get<Given>(`given?days=${days}&limit=1`), [days]);
  return (
    <Page
      title="Given"
      hint="Everything the game master gave a character or promised as a quest's reward: grants, quest rewards, arc payouts and what an event's attendance paid, with the budgets and what is left of each. Counted in credits' worth: credits as they are, 10 experience = 1, an object or a badge = 1,000 (a holiday's coin = 100), a skill = 5,000, a buff = 100."
      actions={
        <Select
          value={days}
          onValueChange={(v) => {
            const next = new URLSearchParams(params);
            next.set("days", v);
            next.delete("page");
            setParams(next);
          }}
        >
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1">Today</SelectItem>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
          </SelectContent>
        </Select>
      }
    >
      <Loading of={given}>
        {(g) => (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                { label: g.days === 1 ? "credits' worth, today" : `credits' worth, ${g.days} days`, value: num(g.totals.total) },
                { label: "gifts and promises", value: num(g.totals.count) },
                { label: "characters who received", value: num(g.totals.byCharacter.length) },
                { label: "agents who gave", value: num(g.totals.byAgent.length) },
              ].map((s) => (
                <Card key={s.label}>
                  <CardHeader>
                    <CardDescription>{s.label}</CardDescription>
                    <CardTitle className="text-2xl tabular-nums">{s.value}</CardTitle>
                  </CardHeader>
                </Card>
              ))}
            </div>

            <Section title="By day">
              <Days days={g.totals.byDay} />
            </Section>

            <Section title="Budgets, today">
              <Card>
                <CardHeader>
                  {g.capped === false ? (
                    <p className="text-sm text-amber-600 dark:text-amber-400" role="note">
                      Not held now: this server's <Link to="/rules">rules</Link> turn the reward caps and budgets off. Everything given is still recorded here.
                    </p>
                  ) : null}
                  <CardDescription>
                    A gift that would go over one of these is not made by an agent: its call waits on the <Link to="/approvals">Approvals</Link> page with the numbers. What you do yourself runs and is recorded. The budgets are settings of the server: {num(g.budgets.characterDay)} for one character in a day, {num(g.budgets.agentDay)} for one agent in a day, {num(g.budgets.arc)} for one arc in all. A day is a UTC day.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {g.today.characters.length || g.today.agents.length || g.today.arcs.length ? null : <p className="text-sm text-muted-foreground">Nothing was given today, and no arc is running.</p>}
                  {g.today.characters.slice(0, 8).map((c) => (
                    <BudgetBar key={`c-${c.player}`} label={`${c.player}, today`} spent={c.spent} budget={g.budgets.characterDay} />
                  ))}
                  {g.today.agents.map((a) => (
                    <BudgetBar key={`a-${a.agent ?? ""}-${a.role}-${a.client}`} label={`${a.agent ? (a.agentName ?? a.agent) : a.role === "operator" ? "A person here" : a.role === "service" ? "This application's own payouts" : roleWord(a.role)}, today`} spent={a.spent} budget={g.budgets.agentDay} hint={a.role === "service" ? "What this application pays by itself: a story's quest rewards and an arc's phases. They are counted, and held to the arc's budget." : a.role === "operator" ? "What a person did in this application. It is counted and not stopped." : undefined} />
                  ))}
                  {g.today.arcs.map((a) => (
                    <BudgetBar key={`arc-${a.arc}`} label={`Arc: ${a.title} (${a.state}), in all`} spent={a.spent} budget={g.budgets.arc} />
                  ))}
                </CardContent>
              </Card>
            </Section>

            <div className="grid gap-6 md:grid-cols-2">
              <Section title="Largest receivers">
                {g.totals.byCharacter.length ? (
                  <div className="rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Character</TableHead>
                          <TableHead className="text-right">Credits' worth</TableHead>
                          <TableHead className="text-right">Gifts</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {g.totals.byCharacter.slice(0, 10).map((c) => (
                          <TableRow key={c.player}>
                            <TableCell>
                              <PlayerLink player={c.player} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{num(c.value)}</TableCell>
                            <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <Empty>Nobody received anything.</Empty>
                )}
              </Section>
              <Section title="By agent">
                {g.totals.byAgent.length ? (
                  <div className="rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Who gave</TableHead>
                          <TableHead className="text-right">Credits' worth</TableHead>
                          <TableHead className="text-right">Gifts</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {g.totals.byAgent.map((a) => (
                          <TableRow key={`${a.agent ?? ""}-${a.role}-${a.client}`}>
                            <TableCell className="whitespace-normal">
                              <Who of={a} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{num(a.value)}</TableCell>
                            <TableCell className="text-right tabular-nums">{a.count}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <Empty>No agent gave anything.</Empty>
                )}
              </Section>
            </div>

            <Section title="Each gift">
              <GiftsTable serve={serveOf(SERVED.gifts, `days=${days}`)} empty="Nothing was given in these days." />
            </Section>
          </>
        )}
      </Loading>
    </Page>
  );
}
