// The owner's audit report (issue #333): read only, asked for with the password every time.
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Page, PlayerLink, Section } from "@/components/rows";
import { NotGiven, useAgain } from "@/components/password-again";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type AuditReport, type GameLogRow } from "@/lib/api";
import { AUDIT_DAYS, fileRead, housekeepingLine, LOG_LINES_TO_ADD, logKind, recordState } from "@/lib/audit";
import { when } from "@/lib/format";

const num = (n: number) => n.toLocaleString("en-US");

/** Lines of the game's own log about the team, newest first. */
function GameLogRows({ rows }: { rows: readonly GameLogRow[] }) {
  return (
    <div className="flex flex-col divide-y">
      {rows.map((a, i) => (
        <div key={`${a.ts}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <span className="text-muted-foreground tabular-nums">{when(a.ts)}</span>
          <PlayerLink player={a.who} />
          {a.outside ? (
            <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
              on neither list
            </Badge>
          ) : null}
          <Badge variant={a.kind === "refused" ? "outline" : "secondary"}>{a.housekeeping ? "client housekeeping" : logKind(a.kind)}</Badge>
          <span className="min-w-0 break-all font-mono text-xs">{a.what}</span>
          {a.on ? <span className="text-muted-foreground">target: {a.on}</span> : null}
        </div>
      ))}
    </div>
  );
}

export function AuditPage() {
  const again = useAgain();
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<AuditReport>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  // the client's own requests in god mode (#389): counted, listed only when asked
  const [chores, setChores] = useState(false);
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
                <CardDescription>Since {when(report.since)}. Counted in credits&apos; worth, as the budgets count it. A gift the game refused is left out.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                {report.given.byGiver.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Who gave</TableHead>
                        <TableHead className="text-right">Gifts</TableHead>
                        <TableHead className="text-right">Worth</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.given.byGiver.map((g) => (
                        <TableRow key={g.giver}>
                          <TableCell>{g.giver}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(g.gifts)}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(g.value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-muted-foreground">Nothing was given.</p>
                )}
                {report.given.recent.length ? (
                  <div className="flex flex-col divide-y">
                    {report.given.recent.map((g, i) => (
                      <div key={`${g.ts}-${i}`} className="flex flex-wrap items-center gap-3 py-1.5">
                        <span className="text-muted-foreground tabular-nums">{when(g.ts)}</span>
                        <span>{g.giver}</span>
                        <span className="text-muted-foreground">gave</span>
                        <PlayerLink player={g.player} />
                        <span className="font-mono text-xs">{g.what}</span>
                        <Badge variant="outline">{g.state}</Badge>
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </Section>
          <Section title="Calls that changed the game">
            <Card>
              <CardContent className="flex flex-col divide-y text-sm">
                {report.changes.length ? (
                  report.changes.map((c, i) => (
                    <div key={`${c.ts}-${i}`} className="flex flex-wrap items-center gap-3 py-1.5">
                      <span className="text-muted-foreground tabular-nums">{when(c.ts)}</span>
                      <span>{c.who}</span>
                      <Badge variant="secondary">{c.tool}</Badge>
                      {c.player ? <PlayerLink player={c.player} /> : null}
                      <span className="text-muted-foreground">{c.result}</span>
                    </div>
                  ))
                ) : (
                  <p className="py-2 text-muted-foreground">None.</p>
                )}
              </CardContent>
            </Card>
          </Section>
          <Section title="The test list's changes">
            <Card>
              <CardContent className="flex flex-col divide-y text-sm">
                {report.testList.length ? (
                  report.testList.map((t, i) => (
                    <div key={`${t.ts}-${i}`} className="flex flex-wrap items-center gap-3 py-1.5">
                      <span className="text-muted-foreground tabular-nums">{when(t.ts)}</span>
                      <span>{t.who}</span>
                      <span className="text-muted-foreground">{t.result}</span>
                    </div>
                  ))
                ) : (
                  <p className="py-2 text-muted-foreground">None.</p>
                )}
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
                {report.team.accounts.map((a) => (
                  <div key={a.account} className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{a.account}</Badge>
                    {a.characters.map((c) => (
                      <PlayerLink key={c} player={c} />
                    ))}
                  </div>
                ))}
                <p className="font-medium">Their bazaar listings now</p>
                {report.team.listings.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Seller</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead className="text-right">Buy now</TableHead>
                        <TableHead className="text-right">Minimum bid</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.team.listings.map((l, i) => (
                        <TableRow key={`${l.seller}-${i}`}>
                          <TableCell>
                            {l.seller} <span className="text-muted-foreground">({l.account})</span>
                          </TableCell>
                          <TableCell>{l.item || "(no name)"}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(l.buyNow)}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(l.minBid)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-muted-foreground">{report.team.why ? "Not known." : "None."}</p>
                )}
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
                    {report.gameLog.actions.length ? (
                      <GameLogRows rows={report.gameLog.actions} />
                    ) : (
                      <p className="text-muted-foreground">Nothing of the team in the period.</p>
                    )}
                    {report.gameLog.team > report.gameLog.actions.length ? (
                      <p className="text-muted-foreground">
                        The newest {num(report.gameLog.actions.length)} of {num(report.gameLog.team)} are shown.
                      </p>
                    ) : null}
                    {report.gameLog.housekeeping?.count ? (
                      <div className="flex flex-col gap-1 border-t pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="min-w-0 flex-1 text-muted-foreground">{housekeepingLine(report.gameLog.housekeeping, chores)}</p>
                          <Button size="sm" variant="outline" onClick={() => setChores(!chores)} aria-expanded={chores}>
                            {chores ? "Hide them" : "Show them"}
                          </Button>
                        </div>
                        {chores ? <GameLogRows rows={report.gameLog.housekeeping.actions} /> : null}
                        {chores && report.gameLog.housekeeping.count > report.gameLog.housekeeping.actions.length ? (
                          <p className="text-muted-foreground">
                            The newest {num(report.gameLog.housekeeping.actions.length)} of {num(report.gameLog.housekeeping.count)} are shown.
                          </p>
                        ) : null}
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
              <CardContent className="flex flex-col divide-y text-sm">
                {report.notCovered.map((n) => {
                  const s = recordState(n.state);
                  return (
                    <div key={n.source} className="flex flex-col gap-1 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{n.source}</span>
                        <Badge variant={s.tone === "good" ? "secondary" : "outline"} className={s.tone === "bad" ? "border-amber-500 text-amber-700 dark:text-amber-400" : undefined}>
                          {s.label}
                        </Badge>
                      </div>
                      <span className="text-muted-foreground">{n.what}</span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </Section>
        </>
      )}
    </Page>
  );
}
