// Given: everything the game master gave or promised, by day, by agent and by character, and how
// the budgets stand. Also the two pieces other pages show: a budget's bar and a table of gifts.
import { Link, useSearchParams } from "react-router";
import { Empty, Loading, Page, PlayerLink, Section, Who } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type BudgetLeft, type Gift, type Given } from "@/lib/api";
import { giftText, num, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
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
      <span>{g.source === "arc" ? "arc payout" : g.source === "quest" ? "quest reward" : g.source === "event" ? "event attendance" : "grant"}</span>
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

/** Gifts, newest first. */
export function GiftsTable({ gifts, empty = "Nothing was given.", character = true }: { gifts: Gift[]; empty?: string; character?: boolean }) {
  if (!gifts.length) return <Empty>{empty}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            {character ? <TableHead>To</TableHead> : null}
            <TableHead>What</TableHead>
            <TableHead className="text-right">Worth</TableHead>
            <TableHead>By</TableHead>
            <TableHead className="w-2/5">From</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {gifts.map((g) => (
            <TableRow key={g.n} className={cn("align-top", g.state === "dropped" && "text-muted-foreground line-through decoration-muted-foreground/50")}>
              <TableCell className="text-muted-foreground tabular-nums whitespace-nowrap" title={g.ts}>
                {when(g.ts)}
              </TableCell>
              {character ? (
                <TableCell>
                  <PlayerLink player={g.player} />
                </TableCell>
              ) : null}
              <TableCell className="whitespace-normal">
                {giftText(g)}
                {g.state !== "given" ? (
                  <Badge variant="outline" className="ml-2 no-underline" title={g.state === "promised" ? "The reward of a quest that is in their journal and not finished. It counts against the budgets already." : "Never paid: the quest was abandoned, or the game refused it. It does not count."}>
                    {g.state === "promised" ? "promised" : "not paid"}
                  </Badge>
                ) : null}
              </TableCell>
              <TableCell className="text-right tabular-nums">{num(g.value)}</TableCell>
              <TableCell className="whitespace-normal">
                <Who of={g} />
              </TableCell>
              <TableCell className="whitespace-normal">
                <Source g={g} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** One bar per day: how much was given, against the largest day of the span. */
function Days({ days }: { days: Given["totals"]["byDay"] }) {
  const most = Math.max(1, ...days.map((d) => d.value));
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Day (UTC)</TableHead>
            <TableHead className="text-right">Credits' worth</TableHead>
            <TableHead className="text-right">Gifts</TableHead>
            <TableHead className="w-1/2" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...days].reverse().map((d) => (
            <TableRow key={d.day}>
              <TableCell className="tabular-nums">{d.day}</TableCell>
              <TableCell className="text-right tabular-nums">{num(d.value)}</TableCell>
              <TableCell className="text-right tabular-nums">{d.count}</TableCell>
              <TableCell>
                <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.round((d.value / most) * 100)}%` }} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function GivenPage() {
  const [params, setParams] = useSearchParams();
  const days = ["1", "7", "30", "90"].includes(params.get("days") ?? "") ? (params.get("days") as string) : "7";
  const given = useLoad(() => api.get<Given>(`given?days=${days}`), [days]);
  return (
    <Page
      title="Given"
      hint="Everything the game master gave a character or promised as a quest's reward: grants, quest rewards, arc payouts and what an event's attendance paid, with the budgets and what is left of each. Counted in credits' worth: credits as they are, 10 experience = 1, an object or a badge = 1,000 (a holiday's coin = 100), a skill = 5,000, a buff = 100."
      actions={
        <Select value={days} onValueChange={(v) => setParams({ days: v })}>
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

            <Section title={`Each gift (${g.gifts.length}${g.gifts.length < g.totals.count ? ` of ${g.totals.count}` : ""}, newest first)`}>
              <GiftsTable gifts={g.gifts} empty="Nothing was given in these days." />
            </Section>
          </>
        )}
      </Loading>
    </Page>
  );
}
