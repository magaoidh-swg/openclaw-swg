// The owner's audit report (issue #333): read only, asked for with the password every time.
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Page, PlayerLink, Section } from "@/components/rows";
import { NotGiven, useAgain } from "@/components/password-again";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type AuditReport } from "@/lib/api";
import { AUDIT_DAYS, recordState } from "@/lib/audit";
import { when } from "@/lib/format";

const num = (n: number) => n.toLocaleString("en-US");

export function AuditPage() {
  const again = useAgain();
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<AuditReport>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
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
      hint="For the owner alone. What this application knows about what was given and changed and by whom, the team's characters by account and what they sell on the bazaar, and what the game itself does not record. Read only. It names characters and accounts: nothing of it belongs in a public place."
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
        !refused ? <Empty>Choose how far back to look. It asks for the web application&apos;s password first; on one with no password it says what to set instead.</Empty> : null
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
          <Section title="Not covered">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">What this report cannot see</CardTitle>
                <CardDescription>
                  Read from the game&apos;s own logging configuration: the game sends its log to its log server: {recordState(report.logging.toLogServer).label}. Turning the game&apos;s logs on is a change to the game, made in its configuration and with a restart.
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
