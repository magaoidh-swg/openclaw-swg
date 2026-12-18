// Model use: what the application's own model calls used, and what that is worth. Every run of a
// job in the Studio (chat, a story, an arc) and every line a character says by itself is counted:
// which model, the tokens in and out, how long, whether it worked. The cost is an estimate from a
// price list this application carries; a model that is not in the list is shown as unknown.
import { useState } from "react";
import { Link } from "react-router";
import { Empty, Expand, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, studio, type ModelUse, type UseLine } from "@/lib/api";
import { byAgent, byAgentAndModel, teamTitle, type AgentModelLine } from "@/lib/team";
import { costWords, dollars, tokenCount } from "@/lib/agents";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { unpricedText } from "@/lib/usage";

const PROVIDER: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", xai: "xAI", compatible: "OpenAI-compatible server", ollama: "Ollama" };

function Lines({ what, rows, empty }: { what: string; rows: Array<UseLine | AgentModelLine>; empty: string }) {
  // the rows of "By agent answered in game" carry their model (#363): a column of its own
  const withModel = rows.some((r) => "model" in r);
  const used = rows.filter((r) => r.calls > 0);
  if (!used.length) return <Empty>{empty}</Empty>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{what}</TableHead>
            {withModel ? <TableHead>Model</TableHead> : null}
            <TableHead className="text-right">Runs</TableHead>
            <TableHead className="text-right">Failed</TableHead>
            <TableHead className="text-right">Tokens in</TableHead>
            <TableHead className="text-right">Tokens out</TableHead>
            <TableHead className="text-right">Read from cache</TableHead>
            <TableHead className="text-right">Written to cache</TableHead>
            <TableHead className="text-right">Time</TableHead>
            <TableHead>Estimated cost</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {used.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="whitespace-normal">{"agent" in r ? r.agent : r.label}</TableCell>
              {withModel ? <TableCell className="whitespace-nowrap">{"model" in r ? r.model : ""}</TableCell> : null}
              <TableCell className="text-right tabular-nums" title={`${r.requests} request(s) to the model`}>
                {r.calls}
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.failures ? <Badge variant="destructive">{r.failures}</Badge> : "0"}</TableCell>
              <TableCell className="text-right tabular-nums" title={String(r.input)}>
                {tokenCount(r.input)}
              </TableCell>
              <TableCell className="text-right tabular-nums" title={String(r.output)}>
                {tokenCount(r.output)}
              </TableCell>
              <TableCell className="text-right tabular-nums" title={String(r.cache_read)}>
                {tokenCount(r.cache_read)}
              </TableCell>
              <TableCell className="text-right tabular-nums" title={String(r.cache_write)}>
                {tokenCount(r.cache_write)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.seconds >= 90 ? `${Math.round(r.seconds / 60)} min` : `${Math.round(r.seconds)} s`}</TableCell>
              <TableCell className="whitespace-normal">{costWords(r)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ModelUsePage() {
  const [days, setDays] = useState("7");
  const use = useLoad(() => studio.usage(Number(days)), [days]);
  // a name's agent, to add the runner's turns up by agent (#328)
  const names = useLoad(() => api.names().catch(() => undefined), []);
  return (
    <Page
      title="Model use"
      hint="What this application's own model calls used: the Studio's jobs, the characters that answer by themselves, and the agents' answers in game. Tokens are what the provider counted. The cost is an estimate, and shown only where the model's price is known. A program you connect yourself, such as your own coding agent, is not counted here."
      actions={
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-40" aria-label="How many days">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">The last 7 days</SelectItem>
            <SelectItem value="30">The last 30 days</SelectItem>
          </SelectContent>
        </Select>
      }
    >
      <Loading of={use}>
        {(u: ModelUse) => (
          <>
            {u.failing.map((f) => (
              <Card key={f.job} className="border-destructive/60" role="alert">
                <CardHeader>
                  <CardTitle className="text-base">
                    {u.by_job.find((j) => j.key === f.job)?.label ?? f.job}: the last {f.failures} runs failed
                  </CardTitle>
                  <CardDescription>
                    Since {when(f.since)}, each time with <span className="font-mono text-xs">{f.error}</span>. Try the job&apos;s model on the <Link to="/settings">Settings page</Link>: it shows what the provider answers.
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                { label: `runs in ${u.days} days`, value: String(u.total.calls) },
                { label: "failed", value: String(u.total.failures) },
                { label: "tokens in and out", value: tokenCount(u.total.input + u.total.output + u.total.cache_read + u.total.cache_write) },
                { label: "estimated cost", value: u.total.calls ? costWords(u.total) : "nothing yet" },
              ].map((s) => (
                <Card key={s.label}>
                  <CardHeader>
                    <CardDescription>{s.label}</CardDescription>
                    <CardTitle className="text-xl tabular-nums">{s.value}</CardTitle>
                  </CardHeader>
                </Card>
              ))}
            </div>
            {u.unknown.length ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Models with no known price</CardTitle>
                  <CardDescription>Their tokens are counted above. Their cost is not estimated: a wrong price would be worse than none. Read it on the provider&apos;s own bill.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                    {u.unknown.map((m) => (
                      <li key={`${m.provider}/${m.model}`}>
                        <span className="font-mono text-xs">{m.model}</span> ({PROVIDER[m.provider] ?? m.provider}), {m.calls} run(s). {m.why}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}
            <Section title="By job">
              <Lines what="Job" rows={u.by_job} empty="No model was called in these days." />
            </Section>
            {u.by_name ? (
              <Section title="By agent answered in game">
                <p className="text-sm text-muted-foreground">
                  The runs of &quot;Answering a player in game&quot;, by the agent whose name was told and the model it answered on: each agent runs on its own model when its tab on the <Link to="/agents">Agents page</Link> gives it one, and an agent that changed model in these days has a row for each.
                </p>
                <Lines
                  what="Agent"
                  rows={u.by_name_model ? byAgentAndModel(u.by_name_model, names.data?.names ?? [], (role) => teamTitle(role)) : byAgent(u.by_name, names.data?.names ?? [], (role) => teamTitle(role))}
                  empty="No player was answered in these days."
                />
              </Section>
            ) : null}
            <Section title="By model">
              <Lines what="Model" rows={u.by_model} empty="No model was called in these days." />
            </Section>
            <Section title="By day (UTC)">
              <Lines what="Day" rows={[...u.by_day].reverse()} empty="No model was called in these days." />
            </Section>
            <Section title="How the cost is estimated">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Tokens times the price, from a list written on {u.prices_written}</CardTitle>
                  <CardDescription>
                    {u.prices_source}. A price can change after that day, and a provider may bill differently (a discount, a long prompt, a longer cache): the provider&apos;s bill is the truth. Models on your own machine ({u.local.map((p) => PROVIDER[p] ?? p).join(", ")})
                    cost nothing per token. {unpricedText(u.prices)} Never recorded: what was asked of a model and what it answered.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Expand summary={`The price list: ${u.prices.length} models`}>
                    <div className="rounded-lg border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Model</TableHead>
                            <TableHead className="text-right">In, per million tokens</TableHead>
                            <TableHead className="text-right">Out</TableHead>
                            <TableHead className="text-right">Read from cache</TableHead>
                            <TableHead className="text-right">Written to cache</TableHead>
                            <TableHead />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {u.prices.map((p) => (
                            <TableRow key={`${p.provider}/${p.family}`}>
                              <TableCell className="font-mono text-xs">{p.family}</TableCell>
                              <TableCell className="text-right tabular-nums">{dollars(p.input)}</TableCell>
                              <TableCell className="text-right tabular-nums">{dollars(p.output)}</TableCell>
                              <TableCell className="text-right tabular-nums">{dollars(p.cache_read)}</TableCell>
                              <TableCell className="text-right tabular-nums">{dollars(p.cache_write)}</TableCell>
                              <TableCell className="text-xs whitespace-normal text-muted-foreground">{p.note}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Where the list has no cache price for a model, reading from the cache is counted at a tenth of the input price and writing to it at a quarter more than the input price, which is the provider&apos;s general rule.
                    </p>
                  </Expand>
                </CardContent>
              </Card>
            </Section>
          </>
        )}
      </Loading>
    </Page>
  );
}
