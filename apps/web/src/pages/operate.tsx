// What the operator does from the web application: run a tool, undo a change, act on a story or a
// character. Every action is a tool call: the same guards, and the same activity log, as an agent's.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { Code, Empty, Loading, Page, PlayerLink, Section, StateBadge } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, type Change, type Story, type Tool, type ToolParameter, type ToolRun } from "@/lib/api";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";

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
    const r = await act("nge_story", { ...args, story: story.id }, done);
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
  { label: "Situation", tool: "nge_situation", args: (player: string) => ({ player }), hint: "where they are, the war there, who is near" },
  { label: "Character", tool: "nge_inspect", args: (player: string) => ({ player }), hint: "profession, level, faction, what they carry" },
  { label: "Chronicles", tool: "nge_chronicle", args: (player: string) => ({ player, action: "status" }), hint: "the journal quests the game master wrote for them" },
] as const;

/** Ask the game about a character, and abandon a chronicle the game master wrote. The character must be online. */
/** The stop switch: every arc suspended, every live scene ended. One click after the owner's yes. */
export function StopSwitch() {
  const tools = useTools();
  const [owner, setOwner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  if (!tools?.actions || !tools.tools.some((t) => t.name === "nge_stop")) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stop everything</CardTitle>
        <CardDescription>Suspends every running arc and ends every live scene. World changes, quests in journals and every story&apos;s memory stay. An arc continues from its page.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} />I am the owner and I want everything stopped now
          </label>
          <Button
            variant="destructive"
            size="sm"
            disabled={busy || !owner}
            onClick={async () => {
              setBusy(true);
              const r = await act("nge_stop", { confirmed_by_owner: true, text: "stopped from the web application" }, "Stopped");
              setBusy(false);
              setOwner(false);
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
  const [confirm, setConfirm] = useState(false);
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
        {ASK.map((a) => (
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
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-56" aria-label="Chronicle id" placeholder="chronicle id, from Chronicles" value={chronicle} onChange={(e) => setChronicle(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I am the owner and confirm
        </label>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !/^\d+$/.test(chronicle.trim())}
          onClick={() => ask("Abandon chronicle", "nge_chronicle", { player, action: "abandon", chronicle: chronicle.trim(), ...(confirm ? { confirmed_by_owner: true } : {}) })}
        >
          Abandon this chronicle
        </Button>
      </div>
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
    await act("nge_undo", { id: c.id }, c.tool === "scene" ? "The scene's actors were removed" : "Undone");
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

const GROUPS: Array<{ title: string; match: (name: string) => boolean }> = [
  { title: "Tell a story", match: (n) => /_(story|chronicle|scene|actor|scene_events|narrate|situation|canon|draft)$/.test(n) },
  { title: "See the server", match: (n) => /_(status|online|logs|console|sql|events|activity|journal)$/.test(n) },
  { title: "Look things up", match: (n) => /_(catalog|find|read|guide)$/.test(n) },
  { title: "Everything else", match: () => true },
];

export function ToolsPage() {
  const tools = useTools();
  const [search, setSearch] = useState("");
  const groups = useMemo(() => {
    const left = (tools?.tools ?? []).filter((t) => !search.trim() || `${t.name} ${t.label ?? ""} ${t.description}`.toLowerCase().includes(search.trim().toLowerCase()));
    return GROUPS.map((g) => {
      const mine = left.filter((t) => g.match(t.name));
      for (const t of mine) left.splice(left.indexOf(t), 1);
      return { title: g.title, tools: mine };
    }).filter((g) => g.tools.length);
  }, [tools, search]);
  if (!tools) return null;
  return (
    <Page
      title="Tools"
      hint="Everything an agent can do on this server. Each role's token opens the tools marked with it; the main token opens them all. You can run a tool here: it is guarded and recorded exactly as an agent's call."
      actions={<Input className="w-56" placeholder="Search tools" value={search} onChange={(e) => setSearch(e.target.value)} />}
    >
      {tools.actions ? null : <ActionsOff />}
      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          <div className="grid gap-3 md:grid-cols-2">
            {g.tools.map((t) => (
              <Link key={t.name} to={`/tools/${t.name}`} className="rounded-lg border p-3 transition-colors hover:bg-muted/50">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.label ?? t.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{t.name}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{t.description.split("\n")[0]}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {t.roles.map((r) => (
                    <Badge key={r} variant="outline">
                      {r}
                    </Badge>
                  ))}
                  {t.blocked ? <Badge variant="secondary">agents only</Badge> : null}
                </div>
              </Link>
            ))}
          </div>
        </Section>
      ))}
    </Page>
  );
}

const LONG = new Set(["text", "brief", "code", "undo", "query", "sql", "message"]);

function Field({ name, spec, required, value, onChange }: { name: string; spec: ToolParameter; required: boolean; value: unknown; onChange: (v: unknown) => void }) {
  const id = `arg-${name}`;
  let control: ReactNode;
  if (name === "confirmed_by_owner" || spec.type === "boolean") {
    control = (
      <label className="flex items-center gap-2 text-sm">
        <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked ? true : undefined)} />
        {name === "confirmed_by_owner" ? "I am the owner and I confirm exactly this" : "yes"}
      </label>
    );
  } else if (spec.enum) {
    control = (
      <Select value={typeof value === "string" ? value : ""} onValueChange={(v) => onChange(v === "__none" ? undefined : v)}>
        <SelectTrigger id={id} className="w-full md:w-72">
          <SelectValue placeholder={required ? "choose" : "(not set)"} />
        </SelectTrigger>
        <SelectContent>
          {required ? null : <SelectItem value="__none">(not set)</SelectItem>}
          {spec.enum.map((v) => (
            <SelectItem key={v} value={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (spec.type === "integer" || spec.type === "number") {
    control = (
      <Input
        id={id}
        className="md:w-40"
        type="number"
        min={spec.minimum}
        max={spec.maximum}
        value={typeof value === "number" ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      />
    );
  } else if (spec.type === "object" || spec.type === "array") {
    control = <Textarea id={id} rows={6} className="font-mono text-xs" placeholder={spec.type === "array" ? "[ … ]  (JSON)" : "{ … }  (JSON)"} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  } else if (LONG.has(name)) {
    control = <Textarea id={id} rows={4} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  } else {
    control = <Input id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  }
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        <span className="font-mono text-xs">{name}</span>
        {required ? <span className="text-destructive">required</span> : null}
      </Label>
      {control}
      {spec.description ? <p className="text-xs text-muted-foreground">{spec.description}</p> : null}
    </div>
  );
}

export function ToolPage() {
  const { name = "" } = useParams();
  const tools = useTools();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [run, setRun] = useState<ToolRun & { ms: number }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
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
  const properties = tool.parameters.properties ?? {};
  const required = new Set(tool.parameters.required ?? []);
  const submit = async () => {
    setProblem("");
    const args: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined || value === "") continue;
      const type = properties[key]?.type;
      if ((type === "object" || type === "array") && typeof value === "string") {
        try {
          args[key] = JSON.parse(value);
        } catch {
          setProblem(`${key} is not valid JSON`);
          return;
        }
      } else args[key] = value;
    }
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
          <Link to="/tools">All tools</Link> · held by: the main token{tool.roles.length ? `, ${tool.roles.join(", ")}` : ""}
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
              {Object.keys(properties).length ? (
                Object.entries(properties).map(([key, spec]) => <Field key={key} name={key} spec={spec} required={required.has(key)} value={values[key]} onChange={(v) => setValues((old) => ({ ...old, [key]: v }))} />)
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
