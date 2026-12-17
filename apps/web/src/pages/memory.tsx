// Memory: the server's lessons, each one line of how this server wants its agents to work, given to
// the next run of its scope after the prompt. Written, retired and restored by a person. The limits
// (how many, how long, no character's name) are the service's: a lesson is advice, and changes
// nothing the service allows.
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Lesson, type LessonList as LessonsView } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { isNames, LESSON_LIMITS, nameScope, SCOPES, scopeLine, toolOf } from "@/lib/lessons";
import { PlayersSection } from "./players";

function LessonRow({ l, actions, onChanged }: { l: Lesson; actions: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      await api.lessonAction(l.n, l.state === "active" ? "retire" : "restore");
      toast.success(l.state === "active" ? "Retired: the next run no longer gets it" : "Restored: the next run gets it again");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <span className={l.state === "retired" ? "text-muted-foreground line-through" : ""}>{l.text}</span>
      <span className="text-xs text-muted-foreground">
        no. {l.n} · {l.source === "person" ? `written by ${l.by}` : `from proposal ${l.proposal ?? ""}, approved by ${l.by}`}, {when(l.created)} ({ago(l.created)}) · given to {l.given} run{l.given === 1 ? "" : "s"}
        {l.feedback.length ? ` · rests on feedback ${l.feedback.join(", ")}` : ""}
        {l.retiredBy ? ` · retired by ${l.retiredBy}` : ""}
      </span>
      <span className="ml-auto">
        <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void flip()}>
          {l.state === "active" ? "Retire" : "Restore"}
        </Button>
      </span>
    </div>
  );
}

/** The lessons of one scope, or of one name with its tools, active first. */
export function LessonList({ lessons, actions, onChanged, toolOfLesson }: { lessons: Lesson[]; actions: boolean; onChanged: () => void; toolOfLesson?: (l: Lesson) => string | undefined }) {
  const active = lessons.filter((l) => l.state === "active");
  return (
    <>
      {lessons.length ? (
        <div className="flex flex-col divide-y rounded-lg border">
          {[...active, ...lessons.filter((l) => l.state === "retired")].map((l) => (
            <div key={l.n} className="flex flex-wrap items-center gap-2">
              {toolOfLesson?.(l) ? (
                <Badge variant="outline" className="ml-3">
                  {toolOfLesson(l)}
                </Badge>
              ) : null}
              <div className="min-w-0 flex-1">
                <LessonRow l={l} actions={actions} onChanged={onChanged} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty>No lesson yet.</Empty>
      )}
      {lessons.some((l) => l.state === "retired") ? <Badge variant="outline">retired lessons are kept, struck through, and can be restored</Badge> : null}
    </>
  );
}

const WHOLE = "(all of its work)";

export function MemoryPage() {
  const list = useLoad(() => api.lessons(), []);
  // the names answered here have lessons of their own, and for each of their mode's tools
  const names = useLoad(() => api.names(), []);
  const answered = (names.data?.names ?? []).filter((n) => n.answers);
  const toolsOf = (mode: string) => names.data?.modes.find((m) => m.name === mode)?.tools ?? [];
  const [text, setText] = useState("");
  const [scope, setScope] = useState<string>("all");
  const [tool, setTool] = useState<string>(WHOLE);
  const [busy, setBusy] = useState(false);
  const forName = answered.find((n) => nameScope(n.name) === scope);
  const add = async () => {
    setBusy(true);
    try {
      await api.addLesson({ text: text.trim(), scope: forName && tool !== WHOLE ? nameScope(forName.name, tool) : scope });
      toast.success("Kept: the next run of its scope gets it");
      setText("");
      list.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Page
      title="Memory"
      hint="What this server has learned about how its agents should work, one line each. The next run of a lesson's scope is given it after its prompt, under “What this server has learned”; a lesson for one of a name's tools is given under that tool's description. A lesson is advice: what an agent may do is held by the service, whatever a lesson says. A fact about the world belongs in the lore."
    >
      <Loading of={list}>
        {(d: LessonsView) => (
          <>
            <Section title="Write a lesson">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">One behaviour, one line</CardTitle>
                  <CardDescription>
                    Up to {LESSON_LIMITS.text} characters. {LESSON_LIMITS.all} lessons at most for every job and for every name, {LESSON_LIMITS.scope} for one job or one name with its tools. A lesson that names a character this server knows is refused: say &quot;a player&quot;. Retire one to
                    make room; nothing is deleted.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={scope}
                      onValueChange={(v) => {
                        setScope(v);
                        setTool(WHOLE);
                      }}
                      disabled={!d.actions}
                    >
                      <SelectTrigger className="w-56" aria-label="Who it is for">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCOPES.map(([s, label]) => (
                          <SelectItem key={s} value={s}>
                            {label}
                          </SelectItem>
                        ))}
                        {answered.map((n) => (
                          <SelectItem key={n.name} value={nameScope(n.name)}>
                            {`The name ${n.name}`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {forName ? (
                      <Select value={tool} onValueChange={setTool} disabled={!d.actions}>
                        <SelectTrigger className="w-48" aria-label="Its whole work, or one tool">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={WHOLE}>All of its work</SelectItem>
                          {toolsOf(forName.mode).map((t) => (
                            <SelectItem key={t} value={t}>
                              {`Its use of ${t}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                    <Input className="min-w-0 flex-1" aria-label="The lesson" placeholder="Players here are new: say where the shuttleport is." maxLength={LESSON_LIMITS.text} value={text} disabled={!d.actions} onChange={(e) => setText(e.target.value)} />
                    <Button disabled={busy || !d.actions || !text.trim()} onClick={() => void add()}>
                      Keep it
                    </Button>
                  </div>
                  {!d.actions ? <p className="text-sm text-muted-foreground">This server does not let the web application change its memory (SWG_MCP_WEB_ACTIONS): it can be read here.</p> : null}
                </CardContent>
              </Card>
            </Section>
            {SCOPES.map(([s, label]) => {
              const mine = d.lessons.filter((l) => l.scope === s);
              return (
                <Section key={s} title={label}>
                  <p className="text-sm text-muted-foreground">{scopeLine(s, mine.filter((l) => l.state === "active").length)}</p>
                  <LessonList lessons={mine} actions={d.actions} onChanged={() => list.reload()} />
                </Section>
              );
            })}
            {/* one section for each name answered here, and for lessons of a name no longer answered here, which no turn gets */}
            {[...new Set([...answered.map((n) => n.name.toLowerCase()), ...d.lessons.map((l) => /^name:([^:]+)/.exec(l.scope)?.[1]).filter((n): n is string => n !== undefined)])].map((key) => {
              const name = answered.find((n) => n.name.toLowerCase() === key);
              const mine = d.lessons.filter((l) => isNames(l.scope, key));
              return (
                <Section key={key} title={name ? `The name ${name.name}` : `The name ${key}, not answered here`}>
                  <p className="text-sm text-muted-foreground">
                    {name ? scopeLine(nameScope(key), mine.filter((l) => l.state === "active").length) : "No turn gets these: this name is not answered here. Save it on the Team page, or retire them."}
                  </p>
                  <LessonList lessons={mine} actions={d.actions} onChanged={() => list.reload()} toolOfLesson={(l) => toolOf(l.scope, key)} />
                </Section>
              );
            })}
          </>
        )}
      </Loading>
      <PlayersSection />
    </Page>
  );
}
