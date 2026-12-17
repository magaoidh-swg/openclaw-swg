// Agents: the AI agents of this server, one for each mode, defined by the product. Each can be
// switched off, which refuses it whatever key it comes with. Each runs in this application. The
// Tester and the Developer, which a coding agent connects as with a key, are on Connect a coding
// agent (connect.tsx). Agents made by hand are listed after them.
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Agent, type AgentList, type NewAgent } from "@/lib/api";
import { agentState, connectsWith, splitAgents } from "@/lib/agents";
import { KeyOnce } from "@/components/key-once";
import { ago, when } from "@/lib/format";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { useLoad } from "@/lib/live";
import { ActionsOff } from "@/pages/operate";
import { useAgain } from "@/components/password-again";

/** One of this server's own agents: what it is for, whether it is on, how it connects, and what a person can do. */
function AgentCard({ agent, list, title, onChanged, onKey }: { agent: Agent; list: AgentList; title: string; onChanged: () => void; onKey: (made: NewAgent) => void }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"off" | "key" | "disconnect">();
  const state = agentState(agent);
  // A key as good as a shell on the host asks for the web application's password again (#277).
  const again = useAgain();
  const connect = async () => onKey(await again((password) => api.connectAgent(agent.id, password)));
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(undefined);
  };
  const configured = list.fixed.find((f) => f.role === agent.defined);
  return (
    <Card id={agent.defined} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {agent.name}
          <Badge variant={state === "on" ? "default" : "outline"}>{state === "on" ? "on" : "off"}</Badge>
          <Badge variant="secondary">{agent.runs === "here" ? "runs in this application" : "a program that connects with a key"}</Badge>
        </CardTitle>
        <CardDescription>{agent.about}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>
          Mode: <Link to={`/modes#${agent.role}`}>{title}</Link>. {connectsWith(agent, list.fixed)}
        </p>
        {state === "off" ? (
          <p className="text-destructive">
            Switched off {when(agent.off ?? "")}
            {agent.offBy ? ` by ${agent.offBy}` : ""}: every request of it is refused{configured ? `, with its key made here and with ${configured.variable}` : ""}.
          </p>
        ) : null}
        <p className="text-muted-foreground">
          Last used: <span title={agent.lastUsed}>{agent.lastUsed ? ago(agent.lastUsed) : "never"}</span>.{" "}
          <Link to={`/activity?agent=${agent.id}`}>What it did</Link>
          {agent.waiting ? (
            <>
              {" · "}
              <Link to="/approvals">{agent.waiting} approval(s) waiting</Link>
            </>
          ) : null}
        </p>
        {agent.refused && list.actions ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{agent.refused}</p> : null}
        {list.actions ? (
          asking ? (
            <div className="flex flex-col gap-2 rounded-md border p-3">
              <p>
                {asking === "off"
                  ? `${agent.name} is refused from its next request on, until a person switches it on again.${agent.defined === "developer" ? " That includes your own coding agent, connected with SWG_MCP_TOKEN." : ""}${agent.runs === "here" ? " The Studio chat cannot read the game or save drafts while it is off." : ""}`
                  : asking === "key"
                    ? `A program that connects with the key made before is refused from now on. Give the new key to every program that should act as ${agent.name}.`
                    : `A program that connects with the key made here is refused from now on.${configured ? ` ${configured.variable} of the server's configuration keeps working.` : ""}`}
              </p>
              <div className="flex flex-wrap gap-2">
                {asking === "off" ? (
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => api.switchAgent(agent.id, false), `${agent.name} is off.`)}>
                    Switch {agent.name} off
                  </Button>
                ) : asking === "key" ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(connect, "A new key is made: copy it now.")
                    }
                  >
                    Make a new key
                  </Button>
                ) : (
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => api.disconnectAgent(agent.id), `${agent.name}'s key is taken away.`)}>
                    Take the key away
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(undefined)}>
                  Keep it as it is
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {state === "on" ? (
                <Button size="sm" variant="outline" onClick={() => setAsking("off")}>
                  Switch off
                </Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => void run(() => api.switchAgent(agent.id, true), `${agent.name} is on.`)}>
                  Switch on
                </Button>
              )}
              {agent.runs === "outside" ? (
                agent.refused ? null : agent.keyed ? (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setAsking("key")}>
                      Make a new key
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking("disconnect")}>
                      Take the key away
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(connect, "A key is made: copy it now.")}>
                    Connect a program
                  </Button>
                )
              ) : agent.keyed && !agent.refused ? (
                // a key made before this agent ran here: it is only taken away, never made again
                <Button size="sm" variant="ghost" onClick={() => setAsking("disconnect")}>
                  Take the key away
                </Button>
              ) : null}
            </div>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}

/** An agent made by hand: listed, switched, and withdrawn. */
function OtherRow({ agent, list, title, onChanged }: { agent: Agent; list: AgentList; title: string; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = agentState(agent);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(done);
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
      </TableCell>
      <TableCell>
        <Link to={`/modes#${agent.role}`}>{title}</Link>
      </TableCell>
      <TableCell>{state === "withdrawn" ? <Badge variant="outline">withdrawn {when(agent.revoked ?? "")}</Badge> : <Badge variant={state === "on" ? "default" : "outline"}>{state}</Badge>}</TableCell>
      <TableCell className="text-muted-foreground" title={agent.lastUsed}>
        {agent.lastUsed ? ago(agent.lastUsed) : "never"}
      </TableCell>
      <TableCell className="whitespace-normal">
        {agent.waiting ? (
          <div className="pb-1 text-sm">
            <Link to="/approvals">{agent.waiting} approval(s) waiting</Link>
          </div>
        ) : null}
        {state === "withdrawn" || !list.actions ? null : asking ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">Its key stops working at once and cannot be brought back.{agent.waiting ? ` What it asked for and still waits (${agent.waiting}) stays on the Approvals page and can only be refused.` : ""}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => api.withdrawAgent(agent.id), `${agent.name} is withdrawn.`)}>
                Withdraw {agent.name}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => api.switchAgent(agent.id, state !== "on"), state === "on" ? `${agent.name} is off.` : `${agent.name} is on.`)}>
              {state === "on" ? "Switch off" : "Switch on"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
              Withdraw
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

export function AgentsPage() {
  const loaded = useLoad(() => api.agents(), []);
  const modes = useLoad(() => api.modes(), []);
  useScrollToHash(Boolean(loaded.data));
  const [made, setMade] = useState<NewAgent>();
  const title = (role: string) => modes.data?.modes.find((m) => m.name === role)?.title ?? role;
  return (
    <Page
      title="Agents"
      hint={
        <>
          The AI agents of this server, one for each mode. Each works in its mode and nothing else, can be switched off, and is named in the activity log, the approvals and the budgets. A coding agent or a test runner you run connects with a Tester or a Developer key on{" "}
          <Link to="/connect">Connect a coding agent</Link>.
        </>
      }
    >
      <Loading of={loaded}>
        {(list: AgentList) => {
          // the Tester and the Developer are keys of Connect a coding agent (#332), not agents a player talks to
          const { others: inGame } = splitAgents(list.agents);
          const own = inGame.filter((a) => a.defined);
          const others = inGame.filter((a) => !a.defined);
          return (
            <>
              {made ? <KeyOnce made={made} onDone={() => setMade(undefined)} /> : null}
              {list.actions ? null : <ActionsOff />}
              {own.length ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  {own.map((a) => (
                    <AgentCard key={a.id} agent={a} list={list} title={title(a.role)} onChanged={loaded.reload} onKey={setMade} />
                  ))}
                </div>
              ) : (
                <Empty>This server&apos;s agents are made when the game master service starts. If none is listed, the service could not write to its database: see its log.</Empty>
              )}
              {others.length ? (
                <Section title="Agents made by hand">
                  <p className="text-sm text-muted-foreground">Agents a person added with a key of their own. They keep working; one of this server&apos;s agents above is the way to connect a new program.</p>
                  <div className="rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Agent</TableHead>
                          <TableHead>Mode</TableHead>
                          <TableHead>State</TableHead>
                          <TableHead>Last used</TableHead>
                          <TableHead className="w-1/3" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {others.map((a) => (
                          <OtherRow key={a.id} agent={a} list={list} title={title(a.role)} onChanged={loaded.reload} />
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </Section>
              ) : null}
              <p className="text-sm text-muted-foreground">
                A key set in the server&apos;s configuration (the environment variables <span className="font-mono text-xs">SWG_MCP_TOKEN</span> and <span className="font-mono text-xs">SWG_MCP_TOKEN_&lt;MODE&gt;</span>) belongs to its mode&apos;s agent above: what
                connects with it is recorded under that agent, and is refused while the agent is off. Such a key is changed in the configuration, not here.
              </p>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
