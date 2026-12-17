// The Team page (#328): one card for each agent this server has (Support, the Game Master, the
// Sandbox, the Writer), with everything about it in one place: what it is for, its names in game and
// who may use each, what it may do alone and what waits for a person, the ruleset's part, its limits,
// its switch, its model, and each name's prompt and lessons. It replaces the Modes, Agents and Names
// pages, whose addresses open it at the right card. The Tester and Developer keys are on Connect a
// coding agent; the reviewer's switch beside Review feedback.
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Autonomy, Part, Policy } from "@/components/agent-parts";
import { EFFORT_LABEL, ModelFields, useModelFields } from "@/components/model-picker";
import { Empty, Expand, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { agentState, connectsWith } from "@/lib/agents";
import { api, studio, type Agent, type AgentList, type BuiltInPrompt, type Lesson, type LessonList as Lessons, type Mode, type ModeList, type NameList, type PromptSlotView, type PromptsView, type StudioSettings, type TellName } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { LESSON_LIMITS, isNames, nameScope, SCOPES, scopeLine, toolOf } from "@/lib/lessons";
import { useLoad } from "@/lib/live";
import { toolLabel } from "@/lib/modes";
import { intakeText, waitingNamesText } from "@/lib/names";
import type { RulesView } from "@/lib/rules";
import { lastAnswered, modelOf, namesOf, rulesFor, runsRecommended, teamAgents, teamTitle, type AgentModel } from "@/lib/team";
import { useHas } from "@/lib/server";
import { LessonList } from "@/pages/memory";
import { NameForm, NameRow } from "@/pages/names";
import { ActionsOff, useTools } from "@/pages/operate";
import { jobSlot, nameSlot, SlotCard } from "@/pages/prompts";

/** What the whole page read once, for every card. */
interface Shared {
  agents: AgentList;
  modes?: ModeList;
  names?: NameList;
  rules?: RulesView;
  turns?: Array<{ name: string; mode: string; state: string; ended?: string }>;
  prompts?: PromptsView;
  built?: BuiltInPrompt[];
  lessons?: Lessons;
  settings?: StudioSettings;
  /** The Studio did not answer: no model can be shown or chosen. */
  studioProblem?: string;
  /** This server has the Model use page (the Studio's jobs or the runner's turns). */
  usage: boolean;
  /** This server plays stories, so a rehearsal can be on. */
  stories: boolean;
  labels: ReadonlyMap<string, string | undefined>;
  reload: () => void;
  setModes: (m: ModeList) => void;
  setSettings: (s: StudioSettings) => void;
}

/** The agent's own model and effort, or the job's it follows, with the recommended one and a try. */
function ModelPart({ role, title, model, shared }: { role: string; title: string; model: AgentModel; shared: Shared }) {
  const providers = shared.settings?.providers ?? [];
  const f = useModelFields({ provider: model.provider as never, model: model.model, effort: model.effort as never });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [tried, setTried] = useState<{ ok: boolean; seconds: number; text: string }>();
  const changed = !model.own || f.provider !== model.provider || f.model !== model.model || f.effort !== model.effort;
  const act = async (work: () => Promise<StudioSettings>, done: string) => {
    setBusy(true);
    try {
      shared.setSettings(await work());
      setTried(undefined);
      setOpen(false);
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const label = (id: string) => providers.find((p) => p.id === id)?.label ?? id;
  const r = model.recommended;
  return (
    <Part title="Its model">
      <p className="text-sm">
        <span className="font-medium">{model.model || "no model"}</span> ({label(model.provider)}), effort {EFFORT_LABEL[model.effort] ?? model.effort}.{" "}
        {model.own ? (
          <span className="text-muted-foreground">Chosen for {title}.</span>
        ) : (
          <span className="text-muted-foreground">
            None of its own: it follows the job &quot;Answering a player in game&quot; on <Link to="/settings#job-answer">Settings</Link>.
          </span>
        )}
        {model.priced === false ? <span className="text-muted-foreground"> This model has no known price: a cents limit cannot be held on it.</span> : null}
      </p>
      {model.problem ? <p className="text-sm text-destructive">{model.problem}</p> : null}
      {model.warning ? <p className="text-sm text-destructive">{model.warning}</p> : null}
      {r && !runsRecommended(model) ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">
            Recommended for {title}: {r.model} ({label(r.provider)}) at {r.effort} effort.
          </span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => studio.saveAgentModel(role, { provider: r.provider as never, model: r.model, effort: r.effort as never }), `${title} runs on ${r.model} from its next turn.`)}>
            Use it
          </Button>
        </div>
      ) : null}
      {open ? (
        <div className="flex flex-col gap-3 rounded-md border p-3">
          <ModelFields id={`agent-${role}`} label={`${title}'s`} f={f} providers={providers} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !f.model.trim() || !changed} onClick={() => void act(() => studio.saveAgentModel(role, { provider: f.provider, model: f.model.trim(), effort: f.effort }), `${title} runs on ${f.model.trim()} from its next turn.`)}>
              Save
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy || !providers.length} onClick={() => setOpen(true)}>
            {model.own ? "Change its model" : "Give it a model of its own"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setTried(undefined);
              try {
                setTried(await studio.tryAgentModel(role));
              } catch (e) {
                toast.error(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Working…" : "Try it"}
          </Button>
          {model.own ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => studio.clearAgentModel(role), `${title} follows "Answering a player in game" again.`)}>
              Follow the job&apos;s model
            </Button>
          ) : null}
        </div>
      )}
      {tried ? (
        <p className={tried.ok ? "text-sm" : "text-sm text-destructive"}>
          {tried.ok ? `It answered in ${tried.seconds} s: ` : `It did not answer (${tried.seconds} s): `}
          {tried.text}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Each turn is listed on the Turns page with the model that answered{shared.usage ? ", and counted on Model use" : ""}. Each name&apos;s limits hold whichever model answers.
      </p>
    </Part>
  );
}

/** A job of the Studio's that belongs to this agent, read only: its model is chosen on Settings. */
function JobLine({ job, shared, why }: { job: string; shared: Shared; why: string }) {
  const j = shared.settings?.jobs.find((x) => x.job === job);
  if (!j) return null;
  return (
    <p className="text-sm">
      <span className="font-medium">{j.label}</span>: {j.model || "no model"} ({shared.settings?.providers.find((p) => p.id === j.provider)?.label ?? j.provider}), effort {EFFORT_LABEL[j.effort] ?? j.effort}. <span className="text-muted-foreground">{why}</span>{" "}
      <Link to={`/settings#job-${job}`}>Settings</Link>
    </p>
  );
}

/** A prompt, in versions: the card of the Team page, for one slot. */
function PromptOf({ slot, shared }: { slot: ReturnType<typeof nameSlot>; shared: Shared }) {
  const [saved, setSaved] = useState<PromptSlotView>();
  const views = shared.prompts;
  if (!views) return null;
  const view = saved ?? [...views.slots, ...views.names].find((s) => s.slot === slot.slot) ?? { slot: slot.slot, versions: [] };
  return (
    <SlotCard
      key={`${slot.slot}-${view.live?.version ?? 0}-${view.versions.length}`}
      builtIn={slot}
      view={view}
      actions={views.actions}
      onSaved={(v) => {
        setSaved(v);
        shared.reload();
      }}
    />
  );
}

/** The lessons of one scope or one name with its tools, and a line to write one. `tools`: a name's tools, for a lesson about one. */
function LessonsOf({ scope, label, tools, shared }: { scope: string; label: string; tools?: string[]; shared: Shared }) {
  const [text, setText] = useState("");
  const [tool, setTool] = useState("");
  const [busy, setBusy] = useState(false);
  const all = shared.lessons;
  if (!all) return null;
  const forName = scope.startsWith("name:");
  const key = scope.slice("name:".length);
  const mine: Lesson[] = all.lessons.filter((l) => (forName ? isNames(l.scope, key) : l.scope === scope));
  const add = async () => {
    setBusy(true);
    try {
      await api.addLesson({ text: text.trim(), scope: forName && tool ? nameScope(key, tool) : scope });
      toast.success("Kept: the next run of its scope gets it");
      setText("");
      shared.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        {label}: {scopeLine(scope, mine.filter((l) => l.state === "active").length, label)}
      </p>
      <LessonList lessons={mine} actions={all.actions} onChanged={shared.reload} toolOfLesson={forName ? (l) => toolOf(l.scope, key) : undefined} />
      {all.actions ? (
        <div className="flex flex-wrap items-center gap-2">
          {forName && tools?.length ? (
            <Select value={tool || "whole"} onValueChange={(v) => setTool(v === "whole" ? "" : v)}>
              <SelectTrigger className="w-48" aria-label="Its whole work, or one tool">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="whole">All of its work</SelectItem>
                {tools.map((t) => (
                  <SelectItem key={t} value={t}>
                    {`Its use of ${t}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Input className="min-w-0 flex-1" aria-label={`A lesson: ${label}`} placeholder="Players here are new: say where the shuttleport is." maxLength={LESSON_LIMITS.text} value={text} onChange={(e) => setText(e.target.value)} />
          <Button size="sm" disabled={busy || !text.trim()} onClick={() => void add()}>
            Keep it
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The switch that turns an agent off or on, with the sentence that says what off does. */
function OnOff({ agent, title, shared }: { agent: Agent; title: string; shared: Shared }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = agentState(agent);
  const list = shared.agents;
  const configured = list.fixed.find((f) => f.role === agent.defined);
  const run = async (on: boolean) => {
    setBusy(true);
    try {
      await api.switchAgent(agent.id, on);
      toast.success(`${title} is ${on ? "on" : "off"}.`);
      shared.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <Part title="On or off">
      {state === "off" ? (
        <p className="text-sm text-destructive">
          Switched off {when(agent.off ?? "")}
          {agent.offBy ? ` by ${agent.offBy}` : ""}: every request of it is refused{configured ? `, with its key made here and with ${configured.variable}` : ""}.
        </p>
      ) : (
        <p className="text-sm">On: it answers its names and works as this card says.</p>
      )}
      {!list.actions ? null : asking ? (
        <div className="flex flex-col gap-2 rounded-md border p-3">
          <p className="text-sm">
            {title} is refused from its next request on, until a person switches it on again.{agent.defined === "author" ? " The Studio chat cannot read the game or save drafts while it is off." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(false)}>
              Switch {title} off
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
              Keep it as it is
            </Button>
          </div>
        </div>
      ) : (
        <div>
          {state === "on" ? (
            <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
              Switch off
            </Button>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => void run(true)}>
              Switch on
            </Button>
          )}
        </div>
      )}
    </Part>
  );
}

/**
 * Whether the card shows its keys: only when a program can connect as the agent, or when something is wrong. An agent that
 * runs here with no key left to take away, or the Writer with the Studio's key, has nothing to set up.
 */
function keysToShow(agent: Agent, mode: Mode | undefined, fixed: ReadonlyArray<{ role: string; variable: string }>): boolean {
  if (mode?.tokenAs || agent.revoked || agent.runs !== "here") return true;
  const configured = fixed.some((f) => f.role === agent.defined);
  if (agent.defined === "author") return !configured;
  return agent.keyed || configured;
}

/** How a program could still connect as the agent: the key of the configuration, or a key made before every agent ran here. */
function Keys({ agent, mode, shared }: { agent: Agent; mode?: Mode; shared: Shared }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const takeAway = async () => {
    setBusy(true);
    try {
      await api.disconnectAgent(agent.id);
      toast.success("The key made before is taken away.");
      shared.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <Part title="Keys">
      <p className="text-sm">{connectsWith(agent, shared.agents.fixed)}</p>
      {mode?.tokenAs ? (
        <p className="text-sm text-destructive" role="alert">
          Its key is set under the old name <span className="font-mono text-xs">{mode.tokenAs}</span>. It works for this release; rename it to <span className="font-mono text-xs">{mode.tokenVariable}</span>.
        </p>
      ) : null}
      {agent.keyed && !agent.refused && shared.agents.actions ? (
        asking ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
            <span>A program that connects with the key made here is refused from now on.</span>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void takeAway()}>
              Take the key away
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        ) : (
          <div>
            <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
              Take the key away
            </Button>
          </div>
        )
      ) : null}
    </Part>
  );
}

/** One name of an agent, with its prompt and lessons under it. */
function NameOf({ name, role, inside, model, shared, tools }: { name: TellName; role: string; inside: boolean; model?: AgentModel; shared: Shared; tools: string[] }) {
  const list = shared.names as NameList;
  const prompt = shared.prompts?.names.find((p) => p.name.toLowerCase() === name.name.toLowerCase());
  return (
    <NameRow name={name} list={list} {...(inside ? { agent: role } : {})} answer={model} onChanged={shared.reload}>
      {name.answers && (prompt || shared.lessons) ? (
        <div className="flex flex-col gap-2">
          {prompt ? (
            <Expand summary={`Its prompt: ${prompt.live ? `version ${prompt.live.version}, live` : "the built-in one"}`}>
              <PromptOf slot={{ ...nameSlot(prompt), id: `prompt-${name.name.toLowerCase()}`, label: `The prompt of ${name.name}` }} shared={shared} />
            </Expand>
          ) : null}
          {shared.lessons ? (
            <Expand summary={`Its lessons: ${shared.lessons.lessons.filter((l) => l.state === "active" && isNames(l.scope, name.name.toLowerCase())).length} active`}>
              <LessonsOf scope={nameScope(name.name)} label={name.name} tools={tools} shared={shared} />
            </Expand>
          ) : null}
        </div>
      ) : null}
    </NameRow>
  );
}

/** The card of one agent. */
function AgentCard({ agent, shared }: { agent: Agent; shared: Shared }) {
  const role = agent.defined as string;
  const title = teamTitle(role, agent.name);
  const mode = shared.modes?.modes.find((m) => m.name === role);
  const listed = shared.names?.modes.find((m) => m.name === role);
  // answered in game: what the names say of the agent; on a service that reads no tells, every agent but the Writer
  const inside = listed ? listed.inside === true : role !== "author";
  const names = namesOf(shared.names?.names ?? [], role);
  const answer = shared.settings?.jobs.find((j) => j.job === "answer");
  const model = inside ? modelOf(role, shared.settings?.agents, answer) : undefined;
  const ruled = rulesFor(role, shared.rules).filter((r) => r.id !== "rehearsals" || shared.stories);
  const last = lastAnswered(shared.turns ?? [], shared.names?.names ?? [], shared.names?.words ?? {}, role);
  const [adding, setAdding] = useState(false);
  const only = new Map((mode?.only ?? []).map((o) => [o.tool, o]));
  const sandboxOff = role === "staff" && shared.rules?.switches.find((s) => s.id === "sandbox")?.value === "nobody";
  return (
    <Card id={role} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          {title}
          <Badge variant={agentState(agent) === "on" ? "default" : "outline"}>{agentState(agent) === "on" ? "on" : "off"}</Badge>
          {sandboxOff ? <Badge variant="destructive">off under this server&apos;s ruleset</Badge> : null}
          {inside ? <Badge variant="secondary">{names.length === 1 ? "1 name in game" : `${names.length} names in game`}</Badge> : <Badge variant="secondary">in the web application</Badge>}
        </CardTitle>
        <CardDescription className="text-foreground">{agent.about ?? mode?.summary}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <p className="text-sm text-muted-foreground">
          {inside ? (
            <>
              Last answered a player: <span title={last}>{last ? ago(last) : "not among the latest turns"}</span>.{" "}
            </>
          ) : null}
          {agent.lastUsed ? (
            <>
              Last call with a key of its own: <span title={agent.lastUsed}>{ago(agent.lastUsed)}</span>.{" "}
            </>
          ) : null}
          <Link to={`/activity?agent=${agent.id}`}>What it did</Link>
          {agent.waiting ? (
            <>
              {" · "}
              <Link to="/approvals">{agent.waiting} approval(s) waiting</Link>
            </>
          ) : null}
        </p>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-5">
            {mode ? (
              <Part title="What it is for">
                <p className="text-sm">{mode.purpose}</p>
              </Part>
            ) : null}
            {ruled.length ? (
              <Part title="The ruleset's part">
                <Expand summary={ruled.map((r) => `${r.title}: ${r.label}`).join(" · ")}>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {ruled.map((r) => (
                      <li key={r.id}>
                        <span className="font-medium">{r.title}</span>: {r.label}. <span className="text-muted-foreground">{r.means}</span>
                      </li>
                    ))}
                  </ul>
                </Expand>
                <p className="text-xs text-muted-foreground">
                  The same for every agent and every person: changed on <Link to="/rules">Rules</Link>.
                </p>
              </Part>
            ) : null}
            {mode ? (
              <Part title="Its limits">
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                  {mode.limits.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Anything outside them is refused, whatever the agent is told and whatever a person approves.</p>
              </Part>
            ) : null}
            {mode ? (
              <Part title="Who it may act on">
                <p className="text-sm">{mode.actsText}</p>
              </Part>
            ) : null}
            {mode ? (
              <Part title={`Its tools: ${mode.tools.length}`}>
                <Expand summary={mode.tools.map((t) => toolLabel(t, shared.labels)).join(", ")}>
                  <ul className="flex flex-col gap-1 text-sm">
                    {mode.tools.map((t) => (
                      <li key={t}>
                        <Link className="underline-offset-4 hover:underline" to={`/tools/${t}`}>
                          {toolLabel(t, shared.labels)}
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
            ) : null}
          </div>
          <div className="flex flex-col gap-5">
            {mode ? <Policy mode={mode} title={title} actions={shared.modes?.actions ?? false} onSaved={shared.setModes} {...(role === "author" ? { note: "It saves drafts and changes nothing in the game: every draft waits for you on the Lore page, whatever is chosen here." } : {})} /> : null}
            {mode ? <Autonomy mode={mode} title={title} actions={shared.modes?.actions ?? false} onSaved={shared.setModes} /> : null}
            <OnOff agent={agent} title={title} shared={shared} />
            {keysToShow(agent, mode, shared.agents.fixed) ? <Keys agent={agent} mode={mode} shared={shared} /> : null}
          </div>
        </div>
        {model ? <ModelPart key={`${model.provider}-${model.model}-${model.effort}-${model.own}`} role={role} title={title} model={model} shared={shared} /> : null}
        {inside && !model ? (
          <Part title="Its model">
            <p className="text-sm text-muted-foreground">{shared.studioProblem ? `The Studio service is not answering: ${shared.studioProblem}` : "This stack has no Studio job that answers players: nothing in game is answered here."}</p>
          </Part>
        ) : null}
        {role === "gamemaster" && shared.settings?.jobs.some((j) => j.job === "voice") ? (
          <Part title="Its characters' voices">
            <JobLine job="voice" shared={shared} why="Every character that answers by itself, placed in the world or in a scene of a story the server runs: one line, no tools." />
          </Part>
        ) : null}
        {role === "author" && shared.settings?.jobs.some((j) => ["chat", "story", "arc"].includes(j.job)) ? (
          <Part title="Its models">
            <JobLine job="chat" shared={shared} why="The Studio chat; a conversation can choose another." />
            <JobLine job="story" shared={shared} why="Write a story." />
            <JobLine job="arc" shared={shared} why="An arc and a season." />
          </Part>
        ) : null}
        {inside && !listed ? (
          <Part title="Its names in game">
            <p className="text-sm text-muted-foreground">This application does not read this game&apos;s tells, so no name in game reaches an agent.</p>
          </Part>
        ) : inside ? (
          <Part title="Its names in game">
            {names.length ? (
              <ul className="flex flex-col divide-y rounded-lg border">
                {names.map((n) => (
                  <NameOf key={n.name} name={n} role={role} inside={inside} {...(model ? { model } : {})} shared={shared} tools={listed?.tools ?? []} />
                ))}
              </ul>
            ) : (
              <Empty>
                No name yet: players cannot reach {title}.{" "}
                {shared.names?.names.length ? "" : `The game's chat server writes tells for the name ${shared.names?.chatName}: add it here, or on another agent's card.`}
              </Empty>
            )}
            {shared.names?.actions ? (
              adding ? (
                <div className="rounded-md border p-3">
                  <NameForm list={shared.names} agent={role} {...(model ? { answer: model } : {})} onSaved={() => { setAdding(false); shared.reload(); }} onCancel={() => setAdding(false)} />
                </div>
              ) : (
                <div>
                  <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                    Add a name for {title}
                  </Button>
                </div>
              )
            ) : null}
            <p className="text-xs text-muted-foreground">
              Players can write to these names only: {(shared.names?.chatNames?.length ? shared.names.chatNames : [shared.names?.chatName ?? ""]).join(", ")}. Another is added in the game&apos;s own settings (agentChatName).
              {mode?.everyTool ? " An agent that holds every tool can never be given a name everyone may use." : ""}
              {listed?.forStaff ? " A Sandbox name is never wider than this server's ruleset lets it be (Rules)." : ""}
            </p>
          </Part>
        ) : names.length ? (
          <Part title="Names kept from before">
            <ul className="flex flex-col divide-y rounded-lg border">
              {names.map((n) => (
                <NameOf key={n.name} name={n} role={role} inside={false} shared={shared} tools={[]} />
              ))}
            </ul>
          </Part>
        ) : null}
        {role === "author" && shared.built ? (
          <Part title="Its prompts">
            <p className="text-sm text-muted-foreground">What each of its jobs works from, in versions. A prompt cannot let it do more: it reads the game and the lore, saves drafts, and can neither approve anything nor change the game.</p>
            {shared.built
              .filter((b) => ["chat", "story", "arc"].includes(b.job))
              .map((b) => (
                <Expand key={b.slot} summary={b.label}>
                  <PromptOf slot={jobSlot(b)} shared={shared} />
                </Expand>
              ))}
          </Part>
        ) : null}
        {role === "author" && shared.lessons ? (
          <Part title="Its lessons">
            {SCOPES.filter(([s]) => ["all", "job:chat", "job:story", "job:arc"].includes(s)).map(([s, label]) => (
              <Expand key={s} summary={`${label}: ${shared.lessons?.lessons.filter((l) => l.scope === s && l.state === "active").length ?? 0} active`}>
                <LessonsOf scope={s} label={label} shared={shared} />
              </Expand>
            ))}
          </Part>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function TeamPage() {
  const there = useHas();
  const agents = useLoad(() => api.agents(), []);
  const modes = useLoad(() => api.modes().catch(() => undefined), []);
  const names = useLoad(() => api.names().catch(() => undefined), []);
  const rules = useLoad(() => api.ruleset().catch(() => undefined), []);
  const turns = useLoad(() => (there("turns") ? api.turns().catch(() => undefined) : Promise.resolve(undefined)), [there("turns")]);
  const prompts = useLoad(() => (there("studio") ? api.prompts().catch(() => undefined) : Promise.resolve(undefined)), [there("studio")]);
  const lessons = useLoad(() => (there("studio") ? api.lessons().catch(() => undefined) : Promise.resolve(undefined)), [there("studio")]);
  const built = useLoad(() => (there("studio") ? studio.prompts().catch(() => undefined) : Promise.resolve(undefined)), [there("studio")]);
  const tools = useTools();
  const [settings, setSettings] = useState<StudioSettings>();
  const [studioProblem, setStudioProblem] = useState<string>();
  useEffect(() => {
    studio.settings().then(setSettings, (e: unknown) => setStudioProblem(e instanceof Error ? e.message : String(e)));
  }, []);
  // what a save answered is shown at once, until the next load replaces it
  const [savedModes, setSavedModes] = useState<ModeList>();
  useEffect(() => setSavedModes(undefined), [modes.data]);
  useScrollToHash(Boolean(agents.data && names.data !== undefined));
  const reload = () => {
    agents.reload();
    names.reload();
    prompts.reload();
    lessons.reload();
    built.reload();
  };
  return (
    <Page
      title="Team"
      hint="This server's agents, one card each. On a card you switch the agent on or off, give it the names players write to in game, choose what waits for your approval, give it a model, and change its prompt and lessons. What every agent may do at all is set on Rules."
    >
      <Loading of={agents}>
        {(list: AgentList) => {
          const team = teamAgents(list.agents);
          const shared: Shared = {
            agents: list,
            ...(savedModes ?? modes.data ? { modes: savedModes ?? modes.data } : {}),
            ...(names.data ? { names: names.data } : {}),
            ...(rules.data ? { rules: rules.data } : {}),
            ...(turns.data ? { turns: turns.data.turns } : {}),
            ...(prompts.data ? { prompts: prompts.data } : {}),
            ...(built.data ? { built: built.data } : {}),
            ...(lessons.data ? { lessons: lessons.data } : {}),
            ...(settings ? { settings } : {}),
            ...(studioProblem ? { studioProblem } : {}),
            usage: there("usage"),
            stories: there("stories"),
            labels: new Map((tools?.tools ?? []).map((t) => [t.name, t.label])),
            reload,
            setModes: setSavedModes,
            setSettings,
          };
          const waiting = names.data ? waitingNamesText(names.data.names) : undefined;
          return (
            <>
              {list.actions ? null : <ActionsOff />}
              {names.data && names.data.intake !== "off" ? (
                <p className="text-sm text-muted-foreground">
                  {intakeText(names.data.intake)} Every tell and what was decided about it is on the <Link to="/tells">Tells page</Link>.
                </p>
              ) : null}
              {waiting ? (
                <p className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm" role="alert">
                  {waiting}
                </p>
              ) : null}
              {team.length ? (
                <div className="flex flex-col gap-4">
                  {team.map((a) => (
                    <AgentCard key={a.id} agent={a} shared={shared} />
                  ))}
                </div>
              ) : (
                <Empty>This server&apos;s agents are made when this application starts. If none is listed, it could not write to its database: see its log.</Empty>
              )}
              {shared.lessons && team.some((a) => shared.names?.modes.find((m) => m.name === a.defined)?.inside) ? (
                <Section title="For every name in game">
                  <LessonsOf scope="names" label={SCOPES.find(([s]) => s === "names")?.[1] ?? "Every name in game"} shared={shared} />
                </Section>
              ) : null}
              <p className="text-sm text-muted-foreground">
                A coding agent or a test runner you run connects with {shared.modes?.modes.some((m) => m.name === "qa") ? "a Tester key or a Developer key" : "a Developer key"}, on <Link to="/connect">Connect a coding agent</Link>.
                {shared.modes?.modes.some((m) => m.name === "reviewer") ? (
                  <>
                    {" "}
                    Review feedback is a button on the <Link to="/feedback">Feedback page</Link>.
                  </>
                ) : null}
              </p>
            </>
          );
        }}
      </Loading>
    </Page>
  );
}
