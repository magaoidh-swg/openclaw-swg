// The owner's audit report (issue #333): read only, asked for with the password every time.
import { useState } from "react";
import { toast } from "sonner";
import { DataTable, type Column } from "@/components/data-table";
import { Empty, Page, PlayerLink, Section } from "@/components/rows";
import { NotGiven, useAgain } from "@/components/password-again";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type AuditReport, type GameLogRow } from "@/lib/api";
import { AUDIT_DAYS, fileRead, housekeepingLine, LOG_LINES_TO_ADD, logKind, recordState } from "@/lib/audit";
import { when } from "@/lib/format";
import { useTools } from "@/pages/operate";

const num = (n: number) => n.toLocaleString("en-US");

/** A report's rows have no number of their own: their place in the report is their key. */
const numbered = <T,>(rows: readonly T[]): Array<T & { i: number }> => rows.map((row, i) => ({ ...row, i }));
type Numbered<T> = T & { i: number };

const WHEN = "text-muted-foreground tabular-nums whitespace-nowrap";
const RIGHT = "text-right tabular-nums";

type Report = AuditReport;
type Giver = Report["given"]["byGiver"][number];
type GiftRow = Numbered<Report["given"]["recent"][number]>;
type ChangeRow = Numbered<Report["changes"][number]>;
type TestRow = Numbered<Report["testList"][number]>;
type Account = Report["team"]["accounts"][number];
type Listing = Numbered<Report["team"]["listings"][number]>;
type Uncovered = Report["notCovered"][number];

const GIVER_COLUMNS: Column<Giver>[] = [
  { id: "giver", head: "Who gave", sort: (g) => g.giver, cell: (g) => g.giver },
  { id: "gifts", head: "Gifts", sort: (g) => g.gifts, first: "desc", className: RIGHT, headClassName: "text-right", cell: (g) => num(g.gifts) },
  { id: "worth", head: "Worth", sort: (g) => g.value, first: "desc", className: RIGHT, headClassName: "text-right", cell: (g) => num(g.value) },
];

const GIFT_COLUMNS: Column<GiftRow>[] = [
  { id: "when", head: "When", sort: (g) => g.ts, first: "desc", className: WHEN, cell: (g) => when(g.ts) },
  { id: "giver", head: "Who gave", sort: (g) => g.giver, cell: (g) => g.giver },
  { id: "to", head: "To", sort: (g) => g.player, cell: (g) => <PlayerLink player={g.player} /> },
  { id: "what", head: "What", className: "font-mono text-xs whitespace-normal", cell: (g) => g.what },
  { id: "worth", head: "Worth", sort: (g) => g.value, first: "desc", className: RIGHT, headClassName: "text-right", cell: (g) => num(g.value) },
  { id: "state", head: "State", sort: (g) => g.state, cell: (g) => <Badge variant="outline">{g.state}</Badge> },
];

/** `label`: a tool by the name the Tools page gives it. */
const changeColumns = (label: (tool: string) => string): Column<ChangeRow>[] => [
  { id: "when", head: "When", sort: (c) => c.ts, first: "desc", className: WHEN, cell: (c) => when(c.ts) },
  { id: "who", head: "Who", sort: (c) => c.who, cell: (c) => c.who },
  { id: "tool", head: "Tool", sort: (c) => label(c.tool), cell: (c) => <Badge variant="secondary">{label(c.tool)}</Badge> },
  { id: "character", head: "Character", sort: (c) => c.player, cell: (c) => (c.player ? <PlayerLink player={c.player} /> : null) },
  { id: "result", head: "Result", className: "whitespace-normal text-muted-foreground", cell: (c) => c.result },
];

const TEST_COLUMNS: Column<TestRow>[] = [
  { id: "when", head: "When", sort: (t) => t.ts, first: "desc", className: WHEN, cell: (t) => when(t.ts) },
  { id: "who", head: "Who", sort: (t) => t.who, cell: (t) => t.who },
  { id: "result", head: "What changed", className: "whitespace-normal text-muted-foreground", cell: (t) => t.result },
];

const ACCOUNT_COLUMNS: Column<Account>[] = [
  { id: "account", head: "Account", sort: (a) => a.account, cell: (a) => <Badge variant="outline">{a.account}</Badge> },
  {
    id: "characters",
    head: "Characters",
    sort: (a) => a.characters.length,
    first: "desc",
    className: "whitespace-normal",
    cell: (a) => (
      <span className="flex flex-wrap gap-2">
        {a.characters.map((c) => (
          <PlayerLink key={c} player={c} />
        ))}
      </span>
    ),
  },
];

const LISTING_COLUMNS: Column<Listing>[] = [
  {
    id: "seller",
    head: "Seller",
    sort: (l) => l.seller,
    cell: (l) => (
      <>
        {l.seller} <span className="text-muted-foreground">({l.account})</span>
      </>
    ),
  },
  { id: "item", head: "Item", sort: (l) => l.item, className: "whitespace-normal", cell: (l) => l.item || "(no name)" },
  { id: "buy", head: "Buy now", sort: (l) => l.buyNow, first: "desc", className: RIGHT, headClassName: "text-right", cell: (l) => num(l.buyNow) },
  { id: "bid", head: "Minimum bid", sort: (l) => l.minBid, first: "desc", className: RIGHT, headClassName: "text-right", cell: (l) => num(l.minBid) },
];

const kindOf = (a: GameLogRow): string => (a.housekeeping ? "client housekeeping" : logKind(a.kind));

const LOG_COLUMNS: Column<Numbered<GameLogRow>>[] = [
  { id: "when", head: "When", sort: (a) => a.ts, first: "desc", className: WHEN, cell: (a) => when(a.ts) },
  {
    id: "who",
    head: "Character",
    sort: (a) => a.who,
    cell: (a) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        <PlayerLink player={a.who} />
        {a.outside ? (
          <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
            on neither list
          </Badge>
        ) : null}
      </span>
    ),
  },
  { id: "kind", head: "Kind", sort: kindOf, cell: (a) => <Badge variant={a.kind === "refused" ? "outline" : "secondary"}>{kindOf(a)}</Badge> },
  { id: "what", head: "What", className: "font-mono text-xs break-all whitespace-normal", cell: (a) => a.what },
  { id: "on", head: "Target", sort: (a) => a.on, className: "text-muted-foreground", cell: (a) => a.on ?? "" },
];

/** Lines of the game's own log about the team. `of`: how many there are in the period, when the report holds only the newest. */
function GameLogRows({ rows, of, prefix, empty }: { rows: readonly GameLogRow[]; of: number; prefix: string; empty: string }) {
  return (
    <DataTable
      rows={numbered(rows)}
      rowKey={(a) => a.i}
      columns={LOG_COLUMNS}
      filters={[
        { id: "who", label: "Character", value: (a) => a.who },
        { id: "kind", label: "Kind", value: kindOf },
        { id: "list", label: "Listed", value: (a) => (a.outside ? "on neither list" : "on a list") },
      ]}
      text={(a) => `${a.who} ${a.what} ${a.on ?? ""}`}
      find="Command, e.g. setGodMode"
      sort={{ by: "when", dir: "desc" }}
      empty={empty}
      prefix={prefix}
      {...(of > rows.length ? { note: `The newest ${num(rows.length)} of ${num(of)}` } : {})}
    />
  );
}

const UNCOVERED_COLUMNS: Column<Uncovered>[] = [
  { id: "source", head: "Source", sort: (n) => n.source, className: "font-medium whitespace-normal", cell: (n) => n.source },
  {
    id: "state",
    head: "State",
    sort: (n) => recordState(n.state).label,
    cell: (n) => {
      const s = recordState(n.state);
      return (
        <Badge variant={s.tone === "good" ? "secondary" : "outline"} className={s.tone === "bad" ? "border-amber-500 text-amber-700 dark:text-amber-400" : undefined}>
          {s.label}
        </Badge>
      );
    },
  },
  { id: "what", head: "What it would show", className: "whitespace-normal text-muted-foreground", cell: (n) => n.what },
];

export function AuditPage() {
  const again = useAgain();
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<AuditReport>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  // the client's own requests in god mode (#389): counted, listed only when asked
  const [chores, setChores] = useState(false);
  const tools = useTools();
  const toolLabel = (tool: string): string => tools?.tools.find((t) => t.name === tool)?.label ?? tool;
  const show = async (d: number) => {
    setBusy(true);
    setDays(d);
    try {
      setReport(await again((password) => api.audit(d, password)));
      setRefused(undefined);
    } catch (e) {
      if (!(e instanceof NotGiven)) setRefused(e instanceof Error ? e.message : String(e));
      else toast.message(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Audit"
      hint="For the owner alone. What this application knows about what was given and changed and by whom, the team's characters by account and what they sell on the bazaar, what the game's own logs say the team did as administrators, and what none of it records. Read only. It names characters and accounts: nothing of it belongs in a public place."
      actions={
        <div className="flex flex-wrap gap-2">
          {AUDIT_DAYS.map((d) => (
            <Button key={d} variant={report && days === d ? "default" : "outline"} disabled={busy} onClick={() => void show(d)}>
              Last {d} days
            </Button>
          ))}
        </div>
      }
    >
      {refused ? (
        <Card className="border-amber-500">
          <CardContent className="text-sm text-amber-700 dark:text-amber-400">{refused}</CardContent>
        </Card>
      ) : null}
      {!report ? (
        !refused ? <Empty>Choose how far back to look. Behind a password it asks for the password first, every time; declared private it shows the report, since only the owner can reach this page; open, with no password, it says what to set instead.</Empty> : null
      ) : (
        <>
          <Section title="What was given, by whom">
            <Card>
              <CardHeader>
                <CardDescription>Since {when(report.since)}. The budgets count {num(report.given.budget.spent)} credits&apos; worth.
                {" "}{num(report.given.budget.given)} given · {num(report.given.budget.promised)} promised · {num(report.given.budget.reserved)} reserved for story starts</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <DataTable rows={report.given.byGiver} rowKey={(g) => g.giver} columns={GIVER_COLUMNS} text={(g) => g.giver} find="Who gave, e.g. Support" sort={{ by: "worth", dir: "desc" }} empty="Nothing was given." prefix="givers." />
                <DataTable
                  rows={numbered(report.given.recent)}
                  rowKey={(g) => g.i}
                  columns={GIFT_COLUMNS}
                  filters={[
                    { id: "giver", label: "Who gave", value: (g) => g.giver },
                    { id: "state", label: "State", value: (g) => g.state },
                  ]}
                  text={(g) => `${g.giver} ${g.player} ${g.what}`}
                  find="Character or gift, e.g. credits"
                  sort={{ by: "when", dir: "desc" }}
                  empty="No gift in these days."
                  prefix="gifts."
                />
              </CardContent>
            </Card>
          </Section>
          <Section title="Calls that changed the game">
            <Card>
              <CardContent className="text-sm">
                <DataTable
                  rows={numbered(report.changes)}
                  rowKey={(c) => c.i}
                  columns={changeColumns(toolLabel)}
                  filters={[
                    { id: "who", label: "Who", value: (c) => c.who },
                    { id: "tool", label: "Tool", value: (c) => toolLabel(c.tool) },
                  ]}
                  text={(c) => `${c.who} ${c.tool} ${toolLabel(c.tool)} ${c.player ?? ""} ${c.result}`}
                  find="Tool or character, e.g. grant"
                  sort={{ by: "when", dir: "desc" }}
                  empty="No call changed the game."
                  prefix="calls."
                />
              </CardContent>
            </Card>
          </Section>
          <Section title="The test list's changes">
            <Card>
              <CardContent className="text-sm">
                <DataTable
                  rows={numbered(report.testList)}
                  rowKey={(t) => t.i}
                  columns={TEST_COLUMNS}
                  filters={[{ id: "who", label: "Who", value: (t) => t.who }]}
                  text={(t) => `${t.who} ${t.result}`}
                  find="Who or what changed, e.g. added"
                  sort={{ by: "when", dir: "desc" }}
                  empty="The test list was not changed."
                  prefix="tests."
                />
              </CardContent>
            </Card>
          </Section>
          <Section title="The team, by account">
            <Card>
              <CardHeader>
                <CardDescription>
                  Found from the test list and the staff characters ({report.team.from.join(", ") || "none"}), with every other character of their accounts, read from the game&apos;s database. An account is a short label, never its id.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {report.team.why ? <p className="text-amber-700 dark:text-amber-400">Not read: {report.team.why}</p> : null}
                <DataTable
                  rows={report.team.accounts}
                  rowKey={(a) => a.account}
                  columns={ACCOUNT_COLUMNS}
                  text={(a) => `${a.account} ${a.characters.join(" ")}`}
                  find="Character, e.g. kira"
                  empty={report.team.why ? "Not known." : "No account was found."}
                  prefix="accounts."
                />
                <p className="font-medium">Their bazaar listings now</p>
                <DataTable
                  rows={numbered(report.team.listings)}
                  rowKey={(l) => l.i}
                  columns={LISTING_COLUMNS}
                  filters={[{ id: "seller", label: "Seller", value: (l) => l.seller }]}
                  text={(l) => `${l.seller} ${l.item}`}
                  find="Seller or item, e.g. rifle"
                  empty={report.team.why ? "Not known." : "The team sells nothing on the bazaar."}
                  prefix="bazaar."
                />
              </CardContent>
            </Card>
          </Section>
          <Section title="What the team did, from the game's own logs">
            <Card>
              <CardHeader>
                <CardDescription>
                  Admin commands, god mode, trades and credits of the team&apos;s characters since {when(report.since)}, read from the newest end of the game&apos;s customer service and god mode logs. A character on neither list shows here when the log shows it using an admin power. No account and no address is shown.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {report.gameLog.why ? <p className="text-amber-700 dark:text-amber-400">Not read: {report.gameLog.why}.</p> : null}
                {report.logging.customerService === "off" && report.logging.godMode === "off" ? (
                  <div className="flex flex-col gap-1">
                    <p className="text-muted-foreground">
                      To turn them on, add these lines to the game&apos;s <span className="font-mono text-xs">exe/linux/localOptions.cfg</span> (on a deployment that adds a custom folder&apos;s .cfg files to it, a .cfg file there), then restart the game with nobody online. Each of the game&apos;s programs then writes the two files itself in its <span className="font-mono text-xs">logs</span> folder, which must exist.
                    </p>
                    <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">{LOG_LINES_TO_ADD.join("\n")}</pre>
                  </div>
                ) : null}
                {report.gameLog.problems.map((p) => (
                  <p key={p} className="text-amber-700 dark:text-amber-400">
                    Not read: {p}
                  </p>
                ))}
                {report.gameLog.files.length ? (
                  <>
                    <p className="text-muted-foreground">
                      Read: {report.gameLog.files.map((f) => `${fileRead(f)} (${f.log})`).join("; ")}. {num(report.gameLog.team)} of {num(report.gameLog.lines)} lines of the period are the team&apos;s, matched{" "}
                      {report.gameLog.matched === "account" ? "by character and account" : "by first name, because the game's database was not read"}.
                    </p>
                    <GameLogRows rows={report.gameLog.actions} of={report.gameLog.team} prefix="log." empty="Nothing of the team in the period." />
                    {report.gameLog.housekeeping?.count ? (
                      <div className="flex flex-col gap-1 border-t pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="min-w-0 flex-1 text-muted-foreground">{housekeepingLine(report.gameLog.housekeeping, chores)}</p>
                          <Button size="sm" variant="outline" onClick={() => setChores(!chores)} aria-expanded={chores}>
                            {chores ? "Hide them" : "Show them"}
                          </Button>
                        </div>
                        {chores ? <GameLogRows rows={report.gameLog.housekeeping.actions} of={report.gameLog.housekeeping.count} prefix="chores." empty="None." /> : null}
                      </div>
                    ) : null}
                  </>
                ) : null}
              </CardContent>
            </Card>
          </Section>
          <Section title="Not covered">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">What this report cannot see</CardTitle>
                <CardDescription>
                  Read from the game&apos;s own logging configuration and logs. The customer service log is {recordState(report.logging.customerService).label} and the god mode log is {recordState(report.logging.godMode).label}. Turning them on is a change to the game, made in its configuration and with a restart.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                <DataTable
                  rows={report.notCovered}
                  rowKey={(n) => n.source}
                  columns={UNCOVERED_COLUMNS}
                  filters={[{ id: "state", label: "State", value: (n) => recordState(n.state).label }]}
                  text={(n) => `${n.source} ${n.what}`}
                  find="Source, e.g. trade"
                  empty="Nothing is left out."
                  prefix="not."
                />
              </CardContent>
            </Card>
          </Section>
        </>
      )}
    </Page>
  );
}
