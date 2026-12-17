// Modes: what each kind of agent may do. A mode is a role, and a role is four things the service
// enforces: its tools, its limits, what of its calls waits for a person, and who it may act on.
// The approval policy of each mode and the list of test characters are chosen here; they are kept
// in the database and hold from the agent's next call on.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Expand, Loading, Page, PlayerLink, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type Mode, type ModeList } from "@/lib/api";
import { when } from "@/lib/format";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { useLoad } from "@/lib/live";
import { ACTS_WORDS, autonomyConfirm, countLine, parseNames, POLICIES, POLICY_WORDS, policySource, policyWords, toolLabel } from "@/lib/modes";
import { ActionsOff, useTools } from "@/pages/operate";
import { useAgain } from "@/components/password-again";

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
    {children}
  </div>
);

/** What of the mode's calls waits for a person, and the choice of another. */
function Policy({ mode, actions, onSaved }: { mode: Mode; actions: boolean; onSaved: (list: ModeList) => void }) {
  const [busy, setBusy] = useState(false);
  // Acting alone is confirmed once, with the list it allows in front of the person.
  const [confirming, setConfirming] = useState(false);
  // A policy that lets the mode act with nobody asked asks for the web application's password again (#277).
  const again = useAgain();
  const save = async (policy: string | null) => {
    setConfirming(false);
    setBusy(true);
    try {
      onSaved(await again((password) => api.saveMode(mode.name, { policy, ...(password ? { password } : {}) })));
      toast.success(policy === null ? `${mode.title}: what was chosen here is taken away. The policy shown now holds from its next call on.` : `${mode.title}: ${policyWords(policy).label.toLowerCase()}, from its next call on.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const words = policyWords(mode.policy);
  return (
    <Part title="What waits for your approval">
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`policy-${mode.name}`} className="sr-only">
            Approval policy of {mode.title}
          </Label>
          <Select value={confirming ? "autonomous" : mode.policy} disabled={busy} onValueChange={(v) => (v === "autonomous" && mode.policy !== "autonomous" ? setConfirming(true) : void save(v))}>
            <SelectTrigger id={`policy-${mode.name}`} className="w-56" aria-label={`Approval policy of ${mode.title}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POLICIES.filter((p) => (mode.policies ?? POLICIES).includes(p) || p === mode.policy).map((p) => (
                <SelectItem key={p} value={p}>
                  {POLICY_WORDS[p].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mode.policyFrom === "saved" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(null)} title="Take away what was chosen here: the settings file's policy, or the mode's own, stands again">
              Back to the default
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm font-medium">{words.label}</p>
      )}
      {confirming && mode.autonomy ? (
        <div className="flex flex-col gap-2 rounded-md border border-amber-500/50 p-3" role="alertdialog" aria-label={`Let ${mode.title} act alone`}>
          <p className="text-sm whitespace-pre-line">{autonomyConfirm(mode.title, mode.autonomy.rules ? [...mode.autonomy.may, mode.autonomy.rules] : mode.autonomy.may, mode.autonomy.counts)}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void save("autonomous")}>
              Let it act alone
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it as it is
            </Button>
          </div>
        </div>
      ) : null}
      <p className="text-sm">{words.means}</p>
      {mode.policySaid ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          &quot;{policyWords(mode.policySaid).label}&quot; was chosen for this mode, which only the developer and QA are offered: it is held to &quot;{words.label.toLowerCase()}&quot; instead, so large rewards, protected characters and what reaches everyone still wait for you.
        </p>
      ) : null}
      {mode.throughTickets ? (
        <p className="text-sm">
          This mode changes the game only through a ticket: it writes the fix as a plan, and what waits for you is the plan as a whole, on the Approvals page and on the ticket&apos;s page. A change it tries to make any other way is refused.
          {mode.policy === "none" ? " With this policy a plan does not wait: it is kept as approved, and the ticket says that nobody was asked." : ""}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {policySource(mode, when)}
        {mode.policy !== mode.policyBuiltIn ? ` The mode's own is "${policyWords(mode.policyBuiltIn).label.toLowerCase()}".` : ""}
        {mode.free.length ? ` Never kept: its own messages to a player.` : ""}
      </p>
      {mode.name === "developer" && mode.policy === "none" ? (
        <p className="text-xs text-muted-foreground">
          Safe only while no player&apos;s message can reach an agent that holds this token. If players can still write to it, choose &quot;Risky actions wait&quot; until a second agent answers them.
        </p>
      ) : null}
    </Part>
  );
}

/** What a mode may do alone, its counts today, and the switch that pauses it. */
function Autonomy({ mode, actions, onSaved }: { mode: Mode; actions: boolean; onSaved: (list: ModeList) => void }) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const auto = mode.autonomy;
  if (!auto) return null;
  const pause = async (paused: boolean) => {
    setBusy(true);
    try {
      onSaved(await api.saveMode(mode.name, { paused, ...(paused && why.trim() ? { why: why.trim() } : {}) }));
      toast.success(paused ? `${mode.title} asks again for everything risky, until it is resumed.` : `${mode.title} acts alone inside its list again.`);
      setWhy("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Part title="What it may do alone">
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        {auto.may.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      {auto.rules ? <p className="text-sm">{auto.rules}</p> : null}
      {auto.counts.map((c) => (
        <p key={c.words} className="text-sm">
          {countLine(c)}
          {c.used >= c.perDay ? ": the rest of today waits for you." : "."}
        </p>
      ))}
      <p className="text-xs text-muted-foreground">
        Used only when its approval policy is &quot;{POLICY_WORDS.autonomous.label.toLowerCase()}&quot;. The list is the mode&apos;s own and is not changed here. What it did is on the <Link to="/approvals">Approvals page</Link>, under ran without asking.
      </p>
      {auto.paused ? (
        <p className="text-sm text-amber-600 dark:text-amber-400" role="status">
          Paused by {auto.paused.by}, {when(auto.paused.at)}
          {auto.paused.why ? `: ${auto.paused.why}` : ""}. Until it is resumed, it asks as under &quot;risky actions wait&quot;.
        </p>
      ) : null}
      {actions ? (
        auto.paused ? (
          <div>
            <Button size="sm" disabled={busy} onClick={() => void pause(false)}>
              Resume
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Input className="w-full md:w-72" aria-label={`Why ${mode.title} is paused`} placeholder="Why (shown beside Resume)" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void pause(true)}>
              Pause
            </Button>
          </div>
        )
      ) : null}
    </Part>
  );
}

/** The characters QA may change: one list, typed as names. */
function TestCharacters({ mode, actions, onSaved }: { mode: Mode; actions: boolean; onSaved: (list: ModeList) => void }) {
  const list = mode.testCharacters;
  const saved = (list?.names ?? []).join(", ");
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  // under a ruleset that holds the test list, adding a character asks for the password again (#323)
  const again = useAgain();
  // what was saved (here or by someone else) replaces what is typed only when it changes
  useEffect(() => setText(saved), [saved]);
  if (!list) return null;
  const typed = parseNames(text);
  const changed = typed.names.join(",").toLowerCase() !== list.names.join(",").toLowerCase();
  const save = async (names: string[] | null) => {
    setBusy(true);
    try {
      onSaved(await again((password) => api.saveMode(mode.name, { testCharacters: names, ...(password ? { password } : {}) })));
      toast.success(names === null ? "The test list is the settings file's again." : names.length ? `Test characters: ${names.join(", ")}. From the next call on.` : "No test characters: this mode can change nobody.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Part title="Test characters">
      {list.names.length ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {list.names.map((n) => (
            <PlayerLink key={n} player={n} />
          ))}
        </div>
      ) : (
        <p className="text-sm">None yet: this mode can read everything and change nobody.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {list.from === "saved" ? "Chosen here." : list.from === "file" ? "From this server's settings file. Saving a list here replaces it." : "Add the first names of characters made for testing."} A protected character cannot be a test
        character.
      </p>
      {actions ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="test-characters">First names, with commas or spaces between them</Label>
          <Textarea id="test-characters" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Testa, Testb" />
          {typed.bad.length ? (
            <p className="text-sm text-destructive" role="alert">
              Not a character&apos;s first name: {typed.bad.join(", ")}. Letters, &apos; and - only.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !changed || typed.bad.length > 0} onClick={() => void save(typed.names)}>
              Save the list
            </Button>
            {list.from === "saved" ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(null)}>
                Back to the settings file&apos;s list
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Part>
  );
}

function ModeCard({ mode, actions, labels, onSaved }: { mode: Mode; actions: boolean; labels: ReadonlyMap<string, string | undefined>; onSaved: (list: ModeList) => void }) {
  const only = new Map(mode.only.map((o) => [o.tool, o]));
  return (
    <Card id={mode.name} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {mode.title}
          <span className="font-mono text-xs font-normal text-muted-foreground">{mode.name}</span>
          {mode.agents ? <Badge>{mode.agents === 1 ? "1 key made here" : `${mode.agents} keys made here`}</Badge> : null}
          {mode.token ? <Badge variant={mode.agents ? "secondary" : "default"}>key in the configuration</Badge> : mode.agents ? null : <Badge variant="outline">no key: nothing connects</Badge>}
          <Badge variant="secondary">acts on: {ACTS_WORDS[mode.acts] ?? mode.acts}</Badge>
        </CardTitle>
        <CardDescription>{mode.summary}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-5">
          <Part title="What it is for">
            <p className="text-sm">{mode.purpose}</p>
          </Part>
          <Part title="Its limits">
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {mode.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">The service refuses what is outside them, whatever the agent was told and whatever is approved.</p>
          </Part>
          <Part title="Who it may act on">
            <p className="text-sm">{mode.actsText}</p>
          </Part>
          <TestCharacters mode={mode} actions={actions} onSaved={onSaved} />
        </div>
        <div className="flex flex-col gap-5">
          <Policy mode={mode} actions={actions} onSaved={onSaved} />
          <Autonomy mode={mode} actions={actions} onSaved={onSaved} />
          <Part title={mode.everyTool ? `Its tools: all ${mode.tools.length}` : `Its tools: ${mode.tools.length}`}>
            {mode.everyTool ? (
              <p className="text-sm">
                Every tool on the <Link to="/tools">Tools page</Link>, including the ones that run code in the game, read the database and stop the server.
              </p>
            ) : null}
            <Expand summary={mode.everyTool ? "Show them" : mode.tools.map((t) => toolLabel(t, labels)).join(", ")}>
              <ul className="flex flex-col gap-1 text-sm">
                {mode.tools.map((t) => (
                  <li key={t}>
                    <Link className="underline-offset-4 hover:underline" to={`/tools/${t}`}>
                      {toolLabel(t, labels)}
                    </Link>{" "}
                    <span className="font-mono text-xs text-muted-foreground">{t}</span>
                    {only.has(t) ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · only {only.get(t)?.arg}: {only.get(t)?.values.join(", ")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Expand>
          </Part>
          <Part title="Who connects in this mode">
            <p className="text-sm">
              Its agent, and the switch that stops it, are on the <Link to={`/agents#${mode.name}`}>Agents page</Link>.{" "}
              {mode.agents ? `${mode.agents === 1 ? "One connection key was" : `${mode.agents} connection keys were`} made there for this mode.` : "No connection key was made there for this mode."}
            </p>
            <p className="text-sm">
              {mode.token ? "A key is also set in the server's configuration" : "No key is set in the server's configuration"} (the environment variable <span className="font-mono text-xs">{mode.tokenVariable}</span> of the game master service).
              {mode.token ? " Whatever connects with it is recorded under the mode's agent, and refused while that agent is off." : ""}
            </p>
            {mode.tokenAs ? (
              <p className="text-sm text-destructive" role="alert">
                The token is set under the old name <span className="font-mono text-xs">{mode.tokenAs}</span>. It works for this release; rename it to <span className="font-mono text-xs">{mode.tokenVariable}</span>.
              </p>
            ) : null}
            {mode.was.length && !mode.tokenAs ? <p className="text-xs text-muted-foreground">Before the modes it was called {mode.was.join(" and ")}: rows of the log from then carry that name.</p> : null}
          </Part>
        </div>
      </CardContent>
    </Card>
  );
}

export function ModesPage() {
  const loaded = useLoad(() => api.modes(), []);
  useScrollToHash(Boolean(loaded.data));
  // what a save answered is shown at once, until the next load replaces it
  const [saved, setSaved] = useState<ModeList>();
  useEffect(() => setSaved(undefined), [loaded.data]);
  const tools = useTools();
  const labels = new Map((tools?.tools ?? []).map((t) => [t.name, t.label]));
  return (
    <Page
      title="Modes"
      hint="What each kind of agent may do on this server. Each mode has one agent, on the Agents page, and the key it connects with carries its mode: its tools, its limits, what waits for your approval, and who it may act on. The service enforces all four; nothing here is a sentence in a prompt."
    >
      <Loading of={loaded}>
        {(first: ModeList) => {
          const list = saved ?? first;
          if (!list.modes.length) return <p className="text-sm text-muted-foreground">This server has no modes: its driver gives every agent the same tools.</p>;
          return (
            <>
              {list.actions ? null : <ActionsOff />}
              <Section title="Which message reaches which mode">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">A player&apos;s message must never reach the developer mode</CardTitle>
                    <CardDescription>
                      The mode is chosen by the key an agent connects with, and which agent a message reaches is chosen where the agent runs. The owner&apos;s own characters are bound to an agent with the developer token; everyone else reaches an agent
                      with the game master or the support token, which holds no tool that gives credits, runs code or stops the server. The set-up is in the documentation of the in-game channel.
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Section>
              <Section title="The modes">
                <div className="flex flex-col gap-4">
                  {list.modes.map((m) => (
                    <ModeCard key={m.name} mode={m} actions={list.actions} labels={labels} onSaved={setSaved} />
                  ))}
                </div>
              </Section>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
