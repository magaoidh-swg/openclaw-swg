// What the operator does from the web application: run a tool, undo a change, act on a story or a
// character. Every action is a tool call: the same guards, and the same activity log, as an agent's.
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { Code, Empty, Loading, Page, PlayerLink, Section, StateBadge } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Group } from "@/components/schema-form";
import { api, type Change, type Mode, type Story, type Tool, type ToolRun } from "@/lib/api";
import { isRecord, tidy, type FieldSpec } from "@/lib/schema";
import { when } from "@/lib/format";
import { heldBy, modeTitle } from "@/lib/modes";
import { roleWord, teamAddress } from "@/lib/team";
import { useLoad } from "@/lib/live";
import { toolGroup, TOOL_GROUPS } from "@/lib/features";
import { useHas } from "@/lib/server";

/** The tools and whether this server lets the web application run them. Loaded once. */
export function useTools(): { actions: boolean; tools: Tool[] } | undefined {
  const [value, setValue] = useState<{ actions: boolean; tools: Tool[] }>();
  useEffect(() => {
    let current = true;
    api.tools().then(
      (v) => current && setValue(v),
      () => current && setValue({ actions: false, tools: [] }),
    );
    return () => {
      current = false;
    };
  }, []);
  return value;
}

/** The server's modes, for their titles. Loaded once; nothing on a server without modes. */
function useModeList(): Mode[] | undefined {
  const [value, setValue] = useState<Mode[]>();
  useEffect(() => {
    let current = true;
    api.modes().then(
      (v) => current && setValue(v.modes),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return value;
}

/** A mode a tool is marked with: its title, opening the mode on the Team page. */
function ModeBadge({ name, modes }: { name: string; modes: Mode[] | undefined }) {
  return (
    <Badge asChild variant="outline">
      <Link to={teamAddress("modes", name)} className="relative z-10" title="What this agent may do, on its card">
        {roleWord(name, modeTitle(name, modes))}
      </Link>
    </Badge>
  );
}

/** Run a tool and say how it went. The text is returned for the caller to show. */
export async function act(name: string, args: Record<string, unknown>, done?: string): Promise<ToolRun | undefined> {
  try {
    const run = await api.runTool(name, args);
    if (run.isError) toast.error(run.text.replace(/^error: /, ""));
    else if (done) toast.success(done);
    return run;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
    return undefined;
  }
}

export const ActionsOff = () => (
  <p className="text-sm text-muted-foreground">
    This server does not let the web application run tools (<span className="font-mono text-xs">SWG_MCP_WEB_ACTIONS</span>). The pages are read-only.
  </p>
);

// ---------------------------------------------------------------- a story

const RESULTS = [
  { value: "done", label: "Done: it reached an ending" },
  { value: "failed", label: "Failed: it broke down or went wrong" },
  { value: "abandoned", label: "Abandoned: the player walked away" },
] as const;

export function StoryActions({ story, onChanged }: { story: Story; onChanged: () => void }) {
  const tools = useTools();
  const [note, setNote] = useState("");
  const [brief, setBrief] = useState<string>();
  const [outcome, setOutcome] = useState("");
  const [result, setResult] = useState<string>("done");
  const [busy, setBusy] = useState(false);
  if (!tools) return null;
  if (!tools.actions) return <ActionsOff />;
  const run = async (args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await act("story", { ...args, story: story.id }, done);
    setBusy(false);
    if (r && !r.isError) onChanged();
    return r && !r.isError;
  };
  if (story.status !== "open") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => run({ action: "archive", restore: story.archived === true }, story.archived ? "Back in the lists" : "Archived")}>
          {story.archived ? "Bring back from the archive" : "Archive"}
        </Button>
        <span className="text-sm text-muted-foreground">{story.archived ? "Archived: kept, and left out of the lists." : "A closed story stays in the lists until it is archived."}</span>
      </div>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a note</CardTitle>
          <CardDescription>The agent reads the log before it continues the story: tell it what you want next, or what it got wrong.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Textarea aria-label="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The owner wants Dravis to survive this chapter." />
          <div>
            <Button size="sm" disabled={busy || !note.trim()} onClick={async () => (await run({ action: "note", text: note.trim() }, "Noted")) && setNote("")}>
              Add note
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Close the story</CardTitle>
          <CardDescription>With how it ended. A closed story can be archived.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Select value={result} onValueChange={setResult}>
            <SelectTrigger aria-label="How it ended">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESULTS.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Textarea aria-label="Outcome" rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="The outcome, in a sentence or two." />
          <div>
            <Button size="sm" variant="outline" disabled={busy || !outcome.trim()} onClick={() => run({ action: "close", text: outcome.trim(), result }, "Story closed")}>
              Close story
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Rewrite the brief</CardTitle>
          <CardDescription>The plan the agent works from. Replacing it is logged in the story.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {brief === undefined ? (
            <div>
              <Button size="sm" variant="outline" onClick={() => setBrief(story.brief)}>
                Edit the brief
              </Button>
            </div>
          ) : (
            <>
              <Textarea aria-label="Brief" rows={10} value={brief} onChange={(e) => setBrief(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" disabled={busy || !brief.trim() || brief === story.brief} onClick={async () => (await run({ action: "brief", brief: brief.trim() }, "Brief replaced")) && setBrief(undefined)}>
                  Save the brief
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setBrief(undefined)}>
                  Cancel
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- a character

const ASK = [
  { label: "Situation", tool: "situation", args: (player: string) => ({ player }), hint: "where they are, the war there, who is near" },
  { label: "Character", tool: "inspect", args: (player: string) => ({ player }), hint: "profession, level, faction, what they carry" },
  { label: "Its quests from the game master", tool: "chronicle", args: (player: string) => ({ player, action: "status" }), hint: "the quests (the game's chronicles) the game master wrote into their journal" },
] as const;

/** Ask the game about a character, and abandon a chronicle the game master wrote. The character must be online. */
/** The stop switch: every arc suspended, every live scene ended. One click: the operator is the person an agent's stop would wait for. */
export function StopSwitch() {
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  if (!tools?.actions || !tools.tools.some((t) => t.name === "stop")) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stop everything</CardTitle>
        <CardDescription>
          Suspends every running arc, ends every live scene, and holds the roadmap: no arc starts or ends by itself until a person releases it, here on Home. What was placed in the world, quests in journals and every story&apos;s memory stay. An arc goes on from its own page.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="destructive"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await act("stop", { text: "stopped from the web application" }, "Stopped");
              setBusy(false);
              if (r && !r.isError) setDone(r.text);
            }}
          >
            Stop everything
          </Button>
        </div>
        {done ? <p className="text-sm whitespace-pre-wrap text-muted-foreground">{done}</p> : null}
      </CardContent>
    </Card>
  );
}

export function CharacterActions({ player }: { player: string }) {
  const tools = useTools();
  const [answer, setAnswer] = useState<{ label: string; text: string; isError: boolean }>();
  const [busy, setBusy] = useState(false);
  const [chronicle, setChronicle] = useState("");
  if (!tools) return null;
  if (!tools.actions) return <ActionsOff />;
  const ask = async (label: string, tool: string, args: Record<string, unknown>) => {
    setBusy(true);
    try {
      const run = await api.runTool(tool, args);
      setAnswer({ label, ...run });
    } catch (e) {
      setAnswer({ label, text: e instanceof Error ? e.message : String(e), isError: true });
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {ASK.filter((a) => tools.tools.some((t) => t.name === a.tool)).map((a) => (
          <Button key={a.label} size="sm" variant="outline" disabled={busy} title={a.hint} onClick={() => ask(a.label, a.tool, a.args(player))}>
            {a.label}
          </Button>
        ))}
        <span className="text-sm text-muted-foreground">Read from the game now. The character must be online.</span>
      </div>
      {answer ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">
            {answer.label} {answer.isError ? <StateBadge state="failed" /> : null}
          </span>
          <Code>{answer.text}</Code>
        </div>
      ) : null}
      {tools.tools.some((t) => t.name === "chronicle") ? (
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-56" aria-label="Chronicle id" placeholder="the quest's id, from its quests above" value={chronicle} onChange={(e) => setChronicle(e.target.value)} />
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !/^\d+$/.test(chronicle.trim())}
          onClick={() => ask("Abandon chronicle", "chronicle", { player, action: "abandon", chronicle: chronicle.trim() })}
        >
          Abandon this quest
        </Button>
      </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- changes

const CHANGE_KIND: Record<string, string> = { scene: "scene", chronicle: "chronicle", prop: "something to find", spawn: "spawn", grant: "grant", eval: "code", undo: "undo", narrate: "narration", tell: "tell" };

export function ChangesPage() {
  const tools = useTools();
  const changes = useLoad(() => api.get<Change[]>("changes?limit=300"), []);
  const [only, setOnly] = useState("all");
  const [busy, setBusy] = useState<string>();
  const undo = async (c: Change) => {
    setBusy(c.id);
    await act("undo", { id: c.id }, c.tool === "scene" ? "The scene's actors were removed" : "Undone");
    setBusy(undefined);
    changes.reload();
  };
  return (
    <Page
      title="Changes"
      hint="What the game master changed in the game, newest first: scenes it cast, quests it wrote, things it granted or spawned. What can be undone has a button."
      actions={
        <Select value={only} onValueChange={setOnly}>
          <SelectTrigger className="w-40" aria-label="Kind of change">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All changes</SelectItem>
            <SelectItem value="scene">Scenes</SelectItem>
            <SelectItem value="chronicle">Chronicles</SelectItem>
            <SelectItem value="undoable">Can be undone</SelectItem>
          </SelectContent>
        </Select>
      }
    >
      {tools && !tools.actions ? <ActionsOff /> : null}
      <Loading of={changes}>
        {(all) => {
          const rows = all.filter((c) => only === "all" || (only === "undoable" ? c.undoable && !c.undone && c.ok !== false : c.tool === only));
          if (!rows.length) return <Empty>{all.length ? "No changes of this kind." : "The game master has changed nothing yet."}</Empty>;
          return (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead />
                    <TableHead>For</TableHead>
                    <TableHead>What</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((c) => (
                    <TableRow key={`${c.id}-${c.t}`}>
                      <TableCell className="text-muted-foreground tabular-nums whitespace-nowrap" title={c.id}>
                        {when(c.t)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{CHANGE_KIND[c.tool] ?? c.tool}</Badge>
                      </TableCell>
                      <TableCell>
                        <StateBadge state={c.ok === undefined ? "pending" : c.ok ? "ok" : "failed"} />
                      </TableCell>
                      <TableCell>
                        <PlayerLink player={c.player} />
                      </TableCell>
                      <TableCell className="max-w-xl text-sm whitespace-normal">
                        {c.detail}
                        {c.objects?.length ? <span className="text-muted-foreground"> · {c.objects.length} object(s)</span> : null}
                        {c.undoes ? <span className="text-muted-foreground"> · undoes {c.undoes}</span> : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {c.undone ? (
                          <span className="text-sm text-muted-foreground">undone</span>
                        ) : c.undoable && c.ok !== false && tools?.actions ? (
                          <Button size="sm" variant="outline" disabled={busy !== undefined} onClick={() => undo(c)}>
                            {busy === c.id ? "…" : c.tool === "scene" ? "End scene" : c.tool === "prop" ? "Remove" : "Undo"}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          );
        }}
      </Loading>
    </Page>
  );
}

// ---------------------------------------------------------------- tools

export function ToolsPage() {
  const tools = useTools();
  const [search, setSearch] = useState("");
  const groups = useMemo(() => {
    const left = (tools?.tools ?? []).filter((t) => !search.trim() || `${t.name} ${t.label ?? ""} ${t.description}`.toLowerCase().includes(search.trim().toLowerCase()));
    return TOOL_GROUPS.map((title) => ({ title, tools: left.filter((t) => toolGroup(t.name) === title) })).filter((g) => g.tools.length);
  }, [tools, search]);
  const there = useHas();
  const modes = useModeList();
  if (!tools) return null;
  return (
    <Page
      title="Tools"
      hint={
        there("modes")
          ? "Everything an agent can do on this server, and the reference for a coding agent. Each agent or key may use only its own tools; what each may do with them is on its card on the Team page or on Connect a coding agent. You can run a tool here: it is checked and recorded exactly as an agent's call."
          : "Everything an agent can do on this server. You can run a tool here: it is guarded and recorded exactly as an agent's call."
      }
      actions={<Input className="w-56" placeholder="Search tools" value={search} onChange={(e) => setSearch(e.target.value)} />}
    >
      {tools.actions ? null : <ActionsOff />}
      {there("modes") ? (
        <p className="mb-4 text-sm text-muted-foreground">
          The badges on a tool say which agents and keys may use it. The Developer key may use every tool, so it has no badge. A badge opens its card.
        </p>
      ) : null}
      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          <div className="grid gap-3 md:grid-cols-2">
            {g.tools.map((t) => (
              <div key={t.name} className="relative min-w-0 rounded-lg border p-3 transition-colors hover:bg-muted/50">
                <div className="flex flex-wrap items-center gap-2">
                  {/* the title's link covers the card, so the whole card opens the tool; the badges sit above it */}
                  <Link to={`/tools/${t.name}`} className="font-medium after:absolute after:inset-0 after:rounded-lg">
                    {t.label ?? t.name}
                  </Link>
                  <span className="font-mono text-xs text-muted-foreground">{t.name}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm break-words text-muted-foreground">{t.description.split("\n")[0]}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {t.roles
                    .filter((r) => !modes?.find((m) => m.name === r)?.everyTool && r !== "developer")
                    .map((r) => (
                      <ModeBadge key={r} name={r} modes={modes} />
                    ))}
                  {t.blocked ? <Badge variant="secondary">agents only</Badge> : null}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </Page>
  );
}

/** The fields of a quest. A quest that follows another has them too: the schema leaves that open, the form does not. */
const QUEST_FIELDS = ["title", "text", "by", "tasks", "rewards"];

/** A tool's arguments as one group. */
function formOf(tool: Tool): FieldSpec {
  const properties = { ...tool.parameters.properties };
  const then = properties.then;
  if (tool.name === "chronicle" && then?.type === "object" && !then.properties) {
    const quest: FieldSpec = { type: "object", description: then.description, additionalProperties: false, required: ["title", "text", "tasks"] };
    quest.properties = { ...Object.fromEntries(QUEST_FIELDS.flatMap((name) => (properties[name] ? [[name, { ...properties[name], description: properties[name]?.description?.replace(/^create: /, "") }]] : []))), then: quest };
    properties.then = quest;
  }
  return { type: "object", additionalProperties: false, properties, required: tool.parameters.required ?? [] };
}

export function ToolPage() {
  const { name = "" } = useParams();
  const tools = useTools();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [run, setRun] = useState<ToolRun & { ms: number }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const modes = useModeList();
  useEffect(() => {
    setValues({});
    setRun(undefined);
    setProblem("");
  }, [name]);
  if (!tools) return null;
  const tool = tools.tools.find((t) => t.name === name);
  if (!tool) {
    return (
      <Page title="No such tool" hint={<Link to="/tools">All tools</Link>}>
        <Empty>This server has no tool named {name}.</Empty>
      </Page>
    );
  }
  const form = formOf(tool);
  const submit = async () => {
    setProblem("");
    const sent = tidy(values);
    const args = isRecord(sent) ? sent : {};
    setBusy(true);
    const started = performance.now();
    try {
      const done = await api.runTool(tool.name, args);
      setRun({ ...done, ms: Math.round(performance.now() - started) });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Page
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          {tool.label ?? tool.name} <span className="font-mono text-sm font-normal text-muted-foreground">{tool.name}</span>
        </span>
      }
      hint={
        <>
          <Link to="/tools">All tools</Link> · who may use it: {heldBy(tool.roles, modes, roleWord)}
        </>
      }
    >
      <Section title="What an agent is told">
        <Card>
          <CardContent className="text-sm whitespace-pre-wrap">{tool.description}</CardContent>
        </Card>
      </Section>
      <Section title="Run it">
        {tool.blocked ? (
          <Empty>Not from here: {tool.blocked}.</Empty>
        ) : !tools.actions ? (
          <ActionsOff />
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-4">
              {Object.keys(form.properties ?? {}).length ? (
                <Group key={tool.name} id="arg" spec={form} value={values} onChange={(v) => setValues(isRecord(v) ? v : {})} />
              ) : (
                <p className="text-sm text-muted-foreground">It takes no arguments.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={busy} onClick={submit}>
                  {busy ? "Running…" : "Run"}
                </Button>
                <span className="text-sm text-muted-foreground">Recorded in the activity log as the operator's call.</span>
              </div>
              {problem ? (
                <p className="text-sm text-destructive" role="alert">
                  {problem}
                </p>
              ) : null}
            </CardContent>
          </Card>
        )}
      </Section>
      {run ? (
        <Section title={`Result (${run.ms} ms)`}>
          <div className="flex flex-col gap-2">
            <div>
              <StateBadge state={run.isError ? "failed" : "ok"} />
            </div>
            <Code>{run.text}</Code>
          </div>
        </Section>
      ) : null}
    </Page>
  );
}
