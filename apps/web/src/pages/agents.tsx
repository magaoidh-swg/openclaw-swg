// Agents: who holds a token. An agent is a name, a mode, and one token of its own: the activity
// log, the approvals and the budgets name it, and its token can be withdrawn without touching any
// other agent. A token is made here and shown once; the server keeps only a hash of it.
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Code, Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Agent, type AgentList, type Mode, type NewAgent } from "@/lib/api";
import { clientConfig } from "@/lib/agents";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { ActionsOff } from "@/pages/operate";

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error("This browser did not let the page copy it. Select the text and copy it by hand.");
  }
}

/** The one time a token is on the screen. */
function TokenOnce({ made, onDone }: { made: NewAgent; onDone: () => void }) {
  const config = clientConfig(window.location.origin, made.token);
  return (
    <Card className="border-amber-500/60" role="status">
      <CardHeader>
        <CardTitle className="text-base">The token of {made.agent.name}: copy it now</CardTitle>
        <CardDescription>
          This is the only time it is shown. The server keeps a hash of it and cannot show it again: if it is lost, withdraw this agent and add a new one. Anyone who has it can do what the {made.agent.role} mode may do, so put it only where the agent
          runs.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-token">Token</Label>
          <div className="flex flex-wrap gap-2">
            <Input id="new-token" readOnly className="max-w-xl font-mono text-xs" value={made.token} onFocus={(e) => e.target.select()} />
            <Button size="sm" onClick={() => void copy(made.token, "The token")}>
              Copy the token
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">For the agent&apos;s MCP client configuration</span>
          <Code>{config}</Code>
          <p className="text-xs text-muted-foreground">
            The address is where this page was opened from; use the one the agent can reach. A client that takes a header instead wants <span className="font-mono">Authorization: Bearer</span> followed by the token.
          </p>
          <div>
            <Button size="sm" variant="outline" onClick={() => void copy(config, "The configuration")}>
              Copy the configuration
            </Button>
          </div>
        </div>
        <div className="border-t pt-3">
          <Button size="sm" variant="outline" onClick={onDone}>
            I have copied it: hide the token
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AddAgent({ modes, onMade }: { modes: Mode[]; onMade: (made: NewAgent) => void }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = modes.find((m) => m.name === mode);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onMade(await api.addAgent(name, mode));
      setName("");
      setMode("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Add an agent</CardTitle>
        <CardDescription>One agent is one program that connects: the in-game game master, a support assistant, a test runner. Give each its own, so that the log tells them apart and one can be stopped alone.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="agent-name">Name</Label>
              <Input id="agent-name" className="w-72" maxLength={60} placeholder="Holocron for players" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="agent-mode">Mode</Label>
              <Select value={mode} onValueChange={setMode}>
                <SelectTrigger id="agent-mode" className="w-56" aria-label="Mode">
                  <SelectValue placeholder="Choose a mode" />
                </SelectTrigger>
                <SelectContent>
                  {modes.map((m) => (
                    <SelectItem key={m.name} value={m.name}>
                      {m.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={busy || !name.trim() || !mode}>
              Add it and show its token
            </Button>
          </div>
          {chosen ? (
            <p className="text-sm text-muted-foreground">
              {chosen.summary} <Link to={`/modes#${chosen.name}`}>What the {chosen.title} mode may do</Link>.
              {chosen.name === "developer" ? " This mode holds every tool: give it to an agent that only the owner can talk to." : ""}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

function AgentRow({ agent, title, actions, onChanged }: { agent: Agent; title: string; actions: boolean; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const withdraw = async () => {
    setBusy(true);
    try {
      await api.withdrawAgent(agent.id);
      toast.success(`${agent.name} is withdrawn: its token is refused from now on.${agent.waiting ? ` Its ${agent.waiting} waiting approval(s) stay on the Approvals page and can only be refused.` : ""}`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <TableRow className="align-top">
      <TableCell className="whitespace-normal">
        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/activity?agent=${agent.id}`} title="What this agent did">
          {agent.name}
        </Link>
        <div className="font-mono text-xs text-muted-foreground">{agent.id}</div>
      </TableCell>
      <TableCell>
        <Link to={`/modes#${agent.role}`}>{title}</Link>
      </TableCell>
      <TableCell>{agent.revoked ? <Badge variant="outline">withdrawn {when(agent.revoked)}</Badge> : <Badge>can connect</Badge>}</TableCell>
      <TableCell className="text-muted-foreground" title={agent.lastUsed}>
        {agent.lastUsed ? ago(agent.lastUsed) : "never"}
      </TableCell>
      <TableCell className="text-muted-foreground" title={agent.created}>
        {when(agent.created)}
      </TableCell>
      <TableCell className="whitespace-normal">
        {agent.waiting ? (
          <div className="pb-1 text-sm">
            <Link to="/approvals">{agent.waiting} approval(s) waiting</Link>
          </div>
        ) : null}
        {agent.revoked || !actions ? null : asking ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              Its token stops working at once and cannot be brought back.{agent.waiting ? ` What it asked for and still waits (${agent.waiting}) stays on the Approvals page, marked as from a withdrawn agent, and can only be refused.` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void withdraw()}>
                Withdraw the token of {agent.name}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
            Withdraw its token
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

export function AgentsPage() {
  const loaded = useLoad(() => api.agents(), []);
  const modes = useLoad(() => api.modes(), []);
  const [made, setMade] = useState<NewAgent>();
  const title = (role: string) => modes.data?.modes.find((m) => m.name === role)?.title ?? role;
  return (
    <Page
      title="Agents"
      hint="Who holds a token for this server. Each agent has a name, one mode and a token of its own: the activity log, the approvals and the budgets name the agent, and withdrawing its token stops that agent and no other."
    >
      <Loading of={loaded}>
        {(list: AgentList) => (
          <>
            {made ? <TokenOnce made={made} onDone={() => setMade(undefined)} /> : null}
            {list.actions ? (
              <AddAgent
                modes={modes.data?.modes ?? []}
                onMade={(m) => {
                  setMade(m);
                  loaded.reload();
                }}
              />
            ) : (
              <ActionsOff />
            )}
            <Section title="Agents with a token made here">
              {list.agents.length ? (
                <div className="rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Agent</TableHead>
                        <TableHead>Mode</TableHead>
                        <TableHead>Token</TableHead>
                        <TableHead>Last used</TableHead>
                        <TableHead>Added</TableHead>
                        <TableHead className="w-1/3" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {list.agents.map((a) => (
                        <AgentRow key={a.id} agent={a} title={title(a.role)} actions={list.actions} onChanged={loaded.reload} />
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <Empty>No agent has a token made here yet. Add one above: its calls are then recorded under its name.</Empty>
              )}
            </Section>
            <Section title="Tokens set in the server's configuration">
              {list.fixed.length ? (
                <ul className="flex flex-col divide-y rounded-lg border">
                  {list.fixed.map((f) => (
                    <li key={f.role} className="flex flex-col gap-1 p-3 text-sm">
                      <span>
                        <Link className="font-medium" to={`/modes#${f.role}`}>
                          {title(f.role)}
                        </Link>
                        : the environment variable <span className="font-mono text-xs break-all">{f.variable}</span> of the game master service.
                      </span>
                      <span className="text-muted-foreground">
                        It cannot be withdrawn here: remove the variable and restart the service. Its calls are recorded under the mode and the client&apos;s own name, not under an agent.
                        {f.role === "developer" ? " The service does not start without this one." : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No token is set in this server&apos;s configuration.</Empty>
              )}
              <p className="text-sm text-muted-foreground">
                These still work as they did. To tell two programs apart, or to be able to stop one, give each an agent of its own above and take its program off the shared token. The Studio&apos;s own token stays in the configuration: it is also the secret
                the two services share.
              </p>
            </Section>
          </>
        )}
      </Loading>
    </Page>
  );
}
