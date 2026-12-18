// Connect a coding agent (#332): the MCP endpoint for a coding agent or a test runner the owner
// runs, with two kinds of key. A Tester key (the agent of the qa mode) reads everything and changes
// the test characters only; a Developer key (the developer mode) opens everything, and is made only
// after a warning. Each key is shown once (the server keeps a fingerprint), with the configuration a
// harness takes. The rules of #277 hold as on the Agents page: the service asks for the password
// again before it makes either key, and an open deployment is refused one.
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Policy } from "@/components/agent-parts";
import { KeyOnce } from "@/components/key-once";
import { useAgain } from "@/components/password-again";
import { DataTable } from "@/components/data-table";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableCell, TableRow } from "@/components/ui/table";
import { api, type Agent, type AgentList, type Mode, type ModeList, type NewAgent } from "@/lib/api";
import { agentState, keyKindOf, keyUnderRules, splitAgents, type KeyKind } from "@/lib/agents";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import type { RulesView } from "@/lib/rules";
import { ActionsOff } from "@/pages/operate";

/** The guide to automated tests with a Tester key, in the repository. */
const GUIDE = "https://github.com/magaoidh-swg/swg-gamemaster/blob/main/docs/testing-with-a-coding-agent.md";

/** One kind of key: what it may do, how it stands, and what a person can do with it. */
function KeyCard({ agent, kind, list, rules, tests, mode, modesActions, onModes, onChanged, onKey }: { agent: Agent; kind: KeyKind; list: AgentList; rules?: RulesView; tests?: string[]; mode?: Mode; modesActions: boolean; onModes: (m: ModeList) => void; onChanged: () => void; onKey: (made: NewAgent) => void }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"make" | "off" | "disconnect">();
  const state = agentState(agent);
  // A key as good as a shell on the host asks for the web application's password again (#277).
  const again = useAgain();
  const configured = list.fixed.find((f) => f.role === agent.defined);
  const ruled = keyUnderRules(kind, rules?.switches.find((s) => s.id === "code")?.value, rules?.ruleset);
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
  const make = () => run(async () => onKey(await again((password) => api.connectAgent(agent.id, password))), "A key is made: copy it now.");
  const ways = [...(agent.keyed ? ["a key made here"] : []), ...(configured ? [`the key ${configured.variable} of the server's configuration`] : [])];
  return (
    <Card id={agent.defined} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {kind.label}
          <Badge variant={state === "on" ? "default" : "outline"}>{state === "on" ? "on" : "off"}</Badge>
        </CardTitle>
        <CardDescription className="text-foreground">{kind.may}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted-foreground">{kind.use}</p>
        {kind.mode === "qa" ? (
          <p>
            Test characters: {tests?.length ? tests.join(", ") : "none yet"}. <Link to="/rules#test-list">Change the list</Link>
          </p>
        ) : null}
        {ruled ? <p className="rounded-md border p-3">{ruled}</p> : null}
        {/* its approval policy, which was on the Modes page (#328) */}
        {mode ? <Policy mode={mode} title={`The ${kind.label}`} actions={modesActions} onSaved={onModes} /> : null}
        <p>{ways.length ? `A coding agent connects with ${ways.join(", or with ")}.` : agent.lastUsed ? "No key now: the one it was used with is gone." : "No key yet."}</p>
        {state === "off" ? (
          <p className="text-destructive">
            Switched off {when(agent.off ?? "")}
            {agent.offBy ? ` by ${agent.offBy}` : ""}: every request with this key is refused{configured ? `, and with ${configured.variable}` : ""}.
          </p>
        ) : null}
        <p className="text-muted-foreground">
          Last used: <span title={agent.lastUsed}>{agent.lastUsed ? ago(agent.lastUsed) : "never"}</span>. <Link to={`/activity?who=${agent.id}`}>What it did</Link>
          {agent.waiting ? (
            <>
              {" · "}
              <Link to="/approvals">{agent.waiting} approval(s) waiting</Link>
            </>
          ) : null}
        </p>
        {agent.refused && list.actions ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{agent.refused}</p> : null}
        {!list.actions ? null : asking ? (
          <div className="flex flex-col gap-2 rounded-md border p-3">
            <p>
              {asking === "make"
                ? `${"warning" in kind ? `${kind.warning} ` : ""}${agent.keyed ? "A coding agent that connects with the key made before is refused from now on." : ""}`
                : asking === "off"
                  ? `Every request with the ${kind.label} is refused from its next one on, until a person switches it on again.${kind.mode === "developer" ? " That includes your own coding agent, connected with SWG_MCP_TOKEN." : ""}`
                  : `A coding agent that connects with the key made here is refused from now on.${configured ? ` ${configured.variable} of the server's configuration keeps working.` : ""}`}
            </p>
            <div className="flex flex-wrap gap-2">
              {asking === "make" ? (
                <Button size="sm" variant={kind.mode === "developer" ? "destructive" : "default"} disabled={busy} onClick={() => void make()}>
                  {kind.mode === "developer" ? "I understand: make a Developer key" : `Make a new ${kind.label}`}
                </Button>
              ) : asking === "off" ? (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => api.switchAgent(agent.id, false), `The ${kind.label} is off.`)}>
                  Switch the {kind.label} off
                </Button>
              ) : (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => api.disconnectAgent(agent.id), `The ${kind.label} made here is taken away.`)}>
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
            {agent.refused ? null : (
              <Button size="sm" variant={agent.keyed ? "outline" : "default"} disabled={busy} onClick={() => (agent.keyed || kind.mode === "developer" ? setAsking("make") : void make())}>
                {agent.keyed ? "Make a new key" : `Make a ${kind.label}`}
              </Button>
            )}
            {agent.keyed && !agent.refused ? (
              <Button size="sm" variant="ghost" onClick={() => setAsking("disconnect")}>
                Take the key away
              </Button>
            ) : null}
            {state === "on" ? (
              <Button size="sm" variant="ghost" onClick={() => setAsking("off")}>
                Switch off
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => api.switchAgent(agent.id, true), `The ${kind.label} is on.`)}>
                Switch on
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** An agent made by hand: listed, switched, and withdrawn. */
function ByHandRow({ agent, list, title, onChanged }: { agent: Agent; list: AgentList; title: string; onChanged: () => void }) {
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
        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/activity?who=${agent.id}`} title="What this agent did">
          {agent.name}
        </Link>
      </TableCell>
      <TableCell>{title}</TableCell>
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

export function ConnectPage() {
  const loaded = useLoad(() => api.agents(), []);
  const rules = useLoad(() => api.ruleset().catch(() => undefined), []);
  const modes = useLoad(() => api.modes().catch(() => undefined), []);
  const [made, setMade] = useState<NewAgent>();
  // what a save answered is shown at once, until the next load replaces it
  const [savedModes, setSavedModes] = useState<ModeList>();
  useEffect(() => setSavedModes(undefined), [modes.data]);
  const modeList = savedModes ?? (modes.data as ModeList | undefined);
  const tests = modeList?.modes.find((m) => m.name === "qa")?.testCharacters?.names;
  return (
    <Page
      title="Connect a coding agent"
      hint="Here you make the key a coding agent you run (Claude Code, Codex, a test runner) connects with, and choose what of its calls waits for you. With it the coding agent uses this server's game master in automated tests: set a test character up, run the change, read what happened. No player talks to it."
    >
      <Loading of={loaded}>
        {(list: AgentList) => {
          const { coding, others } = splitAgents(list.agents);
          // programs a person made by hand with a key of their own, before every agent was the product's (from the Agents page, #328)
          const byHand = others.filter((a) => !a.defined);
          const titleOf = (a: Agent) => modeList?.modes.find((m) => m.name === a.role)?.title ?? a.role;
          return (
            <>
              {made ? <KeyOnce made={made} onDone={() => setMade(undefined)} /> : null}
              {list.actions ? null : <ActionsOff />}
              {coding.length ? (
                <div className="grid gap-3 @min-[49rem]/main:grid-cols-2">
                  {coding.map((a) => {
                    const kind = keyKindOf(a);
                    const mode = modeList?.modes.find((m) => m.name === a.defined);
                    return kind ? <KeyCard key={a.id} agent={a} kind={kind} list={list} rules={rules.data} tests={tests} {...(mode ? { mode } : {})} modesActions={modeList?.actions ?? false} onModes={setSavedModes} onChanged={loaded.reload} onKey={setMade} /> : null;
                  })}
                </div>
              ) : (
                <Empty>This server has no key for a coding agent: its driver defines no tester or developer mode.</Empty>
              )}
              {byHand.length ? (
                <Section title="Agents made by hand">
                  <p className="text-sm text-muted-foreground">Programs a person added with a key of their own. They keep working; a Tester or a Developer key above is the way to connect a new one.</p>
                  <DataTable
                    rows={byHand}
                    rowKey={(a) => a.id}
                    columns={[
                      { id: "agent", head: "Agent", sort: (a) => a.name, cell: () => null },
                      { id: "as", head: "Works as", sort: (a) => titleOf(a), cell: () => null },
                      { id: "state", head: "State", sort: (a) => agentState(a), cell: () => null },
                      { id: "used", head: "Last used", sort: (a) => a.lastUsed, first: "desc", cell: () => null },
                      { id: "act", head: "", headClassName: "w-1/3", cell: () => null },
                    ]}
                    row={(a) => <ByHandRow agent={a} list={list} title={titleOf(a)} onChanged={loaded.reload} />}
                    filters={[
                      { id: "as", label: "Works as", value: (a) => titleOf(a) },
                      { id: "state", label: "State", value: (a) => agentState(a) },
                    ]}
                    text={(a) => `${a.name} ${titleOf(a)}`}
                    find="Agent, e.g. test runner"
                    empty="No agent was made by hand."
                  />
                </Section>
              ) : null}
              {tests !== undefined ? (
              <Section title="An automated test with a Tester key">
                <ol className="ml-5 list-decimal space-y-1 text-sm">
                  <li>Put a test character on the test list (Rules page), and make a Tester key here.</li>
                  <li>Give the coding agent the configuration above, and ask it to list the tools: it sees only what a Tester may do.</li>
                  <li>Set the test character up (move, give, start a quest), run the change, and read the result with the reading tools.</li>
                  <li>
                    Every call is in the <Link to="/activity">activity log</Link> under the key&apos;s name. A change to any other character is refused, and says so.
                  </li>
                </ol>
                <p className="text-sm text-muted-foreground">
                  The whole loop, with a worked example: the guide{" "}
                  <a href={GUIDE} target="_blank" rel="noreferrer">
                    Testing with a coding agent
                  </a>
                  . Every tool and its arguments: <Link to="/tools">Tools</Link>.
                </p>
              </Section>
              ) : null}
              <p className="text-sm text-muted-foreground">
                A key set in the server&apos;s configuration (<span className="font-mono text-xs">SWG_MCP_TOKEN</span> for the Developer key{tests !== undefined ? (
                  <>
                    , <span className="font-mono text-xs">SWG_MCP_TOKEN_QA</span> for the Tester key
                  </>
                ) : null}) works like a key made here, is recorded under the same name, and is changed in the configuration, not here.
              </p>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
